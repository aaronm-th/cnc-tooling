<script setup lang="ts">
// 3D-Ansicht für STEP/IGES mit Messwerkzeugen (Durchmesser/Radius, Abstand, Punkt–Punkt)
import { computed, markRaw, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import {
  Box as BoxIcon, Circle, Crosshair, Eye, Layers, Move3d, Ruler, Scissors, Trash2, X,
} from 'lucide-vue-next';
import {
  edgeOfSegment, faceOfTriangle, fmt, measureDiameter, measurePair, type EdgeInfo, type FaceInfo, type Measurement, type Pick, type Vec3,
} from '../lib/step/geometry';
import { loadModel, type Model } from '../lib/step/load';
import { formatOf } from '../lib/step/parse';
import { MATERIALS, densityOf, formatWeight, guessMaterial, weightGrams } from '../lib/step/material';
import { apiService } from '../services/api';
import type { Attachment } from '../types';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// material: Werkstoff aus dem Auftrag (Freitext) – daraus wird die Dichte fürs Gewicht vorgeschlagen
// attachment: der Anhang dazu – Volumen und Werkstoffwahl werden dort gespeichert (für das Gewicht in der Auftragsliste)
const props = defineProps<{ url: string; name: string; dark?: boolean; material?: string; attachment?: Attachment | null }>();
const emit = defineEmits<{ (e: 'updated', a: Attachment): void }>();

type Tool = 'orbit' | 'diameter' | 'distance' | 'points';
const TOOLS: { id: Tool; label: string; title: string; icon: unknown }[] = [
  { id: 'orbit', label: 'Ansehen', title: 'Drehen (linke Maustaste), Verschieben (rechte/mittlere), Zoom (Rad). Doppelklick setzt den Drehpunkt.', icon: Move3d },
  { id: 'diameter', label: 'Ø / Radius', title: 'Bohrung, Welle, Fase, Rundung oder Kreiskante anklicken (gerade Kante: Länge)', icon: Circle },
  { id: 'distance', label: 'Abstand', title: 'Zwei Flächen, Kanten, Bohrungen oder Ecken anklicken: Abstand, Achsabstand oder Winkel', icon: Ruler },
  { id: 'points', label: 'Punkt–Punkt', title: 'Zwei Punkte anklicken (fängt Ecken und Kanten): direkter Abstand mit ΔX/ΔY/ΔZ', icon: Crosshair },
];
const VIEWS: { id: string; label: string; dir: Vec3 }[] = [
  { id: 'iso', label: 'Iso', dir: [1, -1.2, 0.9] },
  { id: 'front', label: 'Vorne', dir: [0, -1, 0] },
  { id: 'top', label: 'Oben', dir: [0, -1e-4, 1] },
  { id: 'right', label: 'Rechts', dir: [1, 0, 0] },
  { id: 'left', label: 'Links', dir: [-1, 0, 0] },
  { id: 'back', label: 'Hinten', dir: [0, 1, 0] },
  { id: 'bottom', label: 'Unten', dir: [0, 1e-4, -1] },
];

const host = ref<HTMLDivElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const status = ref<'loading' | 'ready' | 'error'>('loading');
const progress = ref(0);
const error = ref('');
const tool = ref<Tool>('orbit');
const showEdges = ref(true);
const xray = ref(false);
const section = ref<'' | 'x' | 'y' | 'z'>('');
const sectionPos = ref(0.5);
const hint = ref('');
const model = shallowRef<Model | null>(null);

interface Shown { id: number; m: Measurement; group: THREE.Group }
const measurements = ref<Shown[]>([]);
const labels = ref<{ id: number; x: number; y: number; text: string; visible: boolean }[]>([]);
// Achsenkreuz unten rechts: Richtung von X/Y/Z in der aktuellen Ansicht (hinten liegende Achsen zuerst zeichnen)
const GIZMO_AXES = [
  { name: 'X', dir: new THREE.Vector3(1, 0, 0), color: '#ef4444' },
  { name: 'Y', dir: new THREE.Vector3(0, 1, 0), color: '#22c55e' },
  { name: 'Z', dir: new THREE.Vector3(0, 0, 1), color: '#3b82f6' },
];
const gizmo = ref<{ name: string; color: string; x: number; y: number; lx: number; ly: number; depth: number }[]>([]);
let nextId = 1;

// --- three.js (bewusst nicht reaktiv)
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let camera: THREE.OrthographicCamera;
let controls: OrbitControls;
let content: THREE.Group;
let meshes: THREE.Mesh[] = [];
let edgeLines: THREE.LineSegments[] = [];
let highlight: THREE.Mesh | null = null;
let marker: THREE.Points | null = null;
let pending: Pick | null = null;
let pendingMarker: THREE.Points | null = null;
let pendingEdge: LineSegments2 | null = null;
let edgeHighlight: LineSegments2 | null = null;
let size = 100;
const clipPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
const raycaster = new THREE.Raycaster();
raycaster.params.Line = { threshold: 0 };
let frame = 0;

const MEASURE_COLOR = 0xf59e0b;
const baseMaterial = new THREE.MeshStandardMaterial({
  color: 0xaeb8c4, metalness: 0.2, roughness: 0.55, side: THREE.FrontSide,
  polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
});
// Rückseiten sichtbar dunkler: so erkennt man im Schnitt die angeschnittenen Wände
const backMaterial = new THREE.MeshBasicMaterial({ color: 0x64748b, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x1e293b });
// Kanten unter der Maus / ausgewählte Kante: breite Linie (WebGL-Linien sind sonst nur 1 px)
const edgeHlMaterial = new LineMaterial({ color: 0x0ea5e9, linewidth: 4, depthTest: false });
const edgePickMaterial = new LineMaterial({ color: MEASURE_COLOR, linewidth: 4, depthTest: false });
const hlMaterial = new THREE.MeshBasicMaterial({
  color: 0x0ea5e9, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});

function requestRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!renderer) return;
    renderer.render(scene, camera);
    updateLabels();
    updateGizmo();
  });
}

function setupScene() {
  renderer = new THREE.WebGLRenderer({ canvas: canvas.value!, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.localClippingEnabled = true;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(props.dark ? 0x1e293b : 0xeef2f6);
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  camera.up.set(0, 0, 1); // Z nach oben wie im CAD
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a3, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(0.4, 0.6, 1);
  camera.add(sun); // Licht wandert mit der Kamera: Flächen sind immer gut beleuchtet
  scene.add(camera);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.zoomToCursor = true;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
  controls.addEventListener('change', requestRender);
  content = new THREE.Group();
  scene.add(content);
}

function buildModel(m: Model) {
  for (let i = 0; i < m.meshes.length; i++) {
    const md = m.meshes[i];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(md.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(md.normals, 3));
    g.setIndex(new THREE.BufferAttribute(md.index, 1));
    g.computeBoundingSphere();
    const mat = md.color ? baseMaterial.clone() : baseMaterial;
    if (md.color) (mat as THREE.MeshStandardMaterial).color.setRGB(md.color[0], md.color[1], md.color[2]);
    const mesh = new THREE.Mesh(g, mat);
    mesh.userData.index = i;
    const back = new THREE.Mesh(g, backMaterial);
    back.raycast = () => {};
    content.add(mesh, back);
    meshes.push(mesh);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(m.edges[i].positions, 3));
    const lines = new THREE.LineSegments(eg, edgeMaterial);
    lines.raycast = () => {};
    content.add(lines);
    edgeLines.push(lines);
  }
  const b = m.box;
  size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) || 1;
  // Suchbaum für schnelles Anklicken erst nach dem ersten Bild bauen
  // indirect: Dreiecksreihenfolge bleibt erhalten, sonst passen die B-Rep-Flächen nicht mehr zu den Dreiecken
  setTimeout(() => meshes.forEach((mesh) => mesh.geometry.computeBoundsTree({ indirect: true })), 30);
  applyMaterials();
  setView('iso');
}

function applyMaterials() {
  const planes = section.value ? [clipPlane] : [];
  for (const mat of [baseMaterial, backMaterial, edgeMaterial, ...meshes.map((m) => m.material as THREE.Material)]) {
    mat.clippingPlanes = planes;
  }
  baseMaterial.transparent = xray.value;
  baseMaterial.opacity = xray.value ? 0.35 : 1;
  baseMaterial.depthWrite = !xray.value;
  for (const m of meshes) {
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.transparent = xray.value;
    mat.opacity = xray.value ? 0.35 : 1;
    mat.depthWrite = !xray.value;
    mat.needsUpdate = true;
  }
  backMaterial.visible = !xray.value;
  for (const l of edgeLines) l.visible = showEdges.value;
  updateClip();
  requestRender();
}

function updateClip() {
  const m = model.value;
  if (!m || !section.value) return;
  const k = { x: 0, y: 1, z: 2 }[section.value];
  // Weggeschnitten wird die Seite zur passenden Standardansicht hin:
  // Y → Ansicht Vorne, X → Ansicht Rechts, Z → Ansicht Oben
  const sign = k === 1 ? 1 : -1;
  const n = new THREE.Vector3(...([0, 1, 2].map((j) => (j === k ? sign : 0)) as Vec3));
  const pos = m.box.min[k] + (m.box.max[k] - m.box.min[k]) * sectionPos.value;
  clipPlane.set(n, -sign * pos);
  requestRender();
}

watch([showEdges, xray, section], applyMaterials);
watch(sectionPos, updateClip);

function resize() {
  const el = host.value;
  if (!el || !renderer) return;
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  edgeHlMaterial.resolution.set(w, h);
  edgePickMaterial.resolution.set(w, h);
  const aspect = w / h;
  const half = size * 0.85;
  camera.left = -half * aspect;
  camera.right = half * aspect;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
  requestRender();
}

function setView(id: string) {
  const m = model.value;
  if (!m) return;
  const v = VIEWS.find((x) => x.id === id)!;
  const c = new THREE.Vector3(...m.box.min).add(new THREE.Vector3(...m.box.max)).multiplyScalar(0.5);
  const dir = new THREE.Vector3(...v.dir).normalize();
  controls.target.copy(c);
  camera.position.copy(c).addScaledVector(dir, size * 3);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
  resize();
}

// --- Anklicken
const pointer = new THREE.Vector2();
function hitAt(ev: PointerEvent | MouseEvent): { point: THREE.Vector3; mesh: number; face: number } | null {
  if (!renderer) return null;
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  raycaster.firstHitOnly = !section.value;
  const hits = raycaster.intersectObjects(meshes, false);
  const hit = hits.find((h) => !section.value || clipPlane.distanceToPoint(h.point) >= -1e-6);
  if (!hit || hit.faceIndex == null) return null;
  const mi = hit.object.userData.index as number;
  return { point: hit.point.clone(), mesh: mi, face: faceOfTriangle(model.value!.meshes[mi].faces, hit.faceIndex) };
}

/** Bildschirmlage eines Modellpunkts (Pixel relativ zur Zeichenfläche) */
const viewProj = new THREE.Matrix4();
function projector(): (x: number, y: number, z: number) => [number, number] {
  const r = renderer!.domElement.getBoundingClientRect();
  camera.updateMatrixWorld();
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = viewProj.elements, W = r.width, H = r.height;
  return (x, y, z) => {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    return [(((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2) * W, ((1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) / 2) * H];
  };
}

/** Ist der Punkt (auf der Oberfläche) zu sehen – nicht verdeckt und nicht weggeschnitten? */
const rayNdc = new THREE.Vector2();
function visible(p: THREE.Vector3): boolean {
  if (section.value && clipPlane.distanceToPoint(p) < -1e-6) return false;
  if (xray.value) return true;
  const ndc = p.clone().project(camera);
  rayNdc.set(ndc.x, ndc.y);
  raycaster.setFromCamera(rayNdc, camera);
  raycaster.firstHitOnly = !section.value;
  const hit = raycaster.intersectObjects(meshes, false).find((h) => !section.value || clipPlane.distanceToPoint(h.point) >= -1e-6);
  if (!hit) return true;
  const along = p.clone().sub(raycaster.ray.origin).dot(raycaster.ray.direction);
  return hit.distance > along - size * 2e-3;
}

/** Auf eine Ecke (Ende einer Kante) fangen, wenn sie auf dem Bildschirm nahe am Mauszeiger liegt */
function snapCorner(ev: PointerEvent | MouseEvent): THREE.Vector3 | null {
  const m = model.value;
  if (!m || !renderer) return null;
  const r = renderer.domElement.getBoundingClientRect();
  const mx = ev.clientX - r.left, my = ev.clientY - r.top;
  const proj = projector();
  const found: { d: number; p: THREE.Vector3 }[] = [];
  for (const e of m.edges) {
    const C = e.corners;
    for (let i = 0; i < C.length; i += 3) {
      const [sx, sy] = proj(C[i], C[i + 1], C[i + 2]);
      const d = Math.hypot(sx - mx, sy - my);
      if (d < 12) found.push({ d, p: new THREE.Vector3(C[i], C[i + 1], C[i + 2]) });
    }
  }
  found.sort((x, y) => x.d - y.d);
  return found.slice(0, 6).find((f) => visible(f.p))?.p ?? null;
}

interface EdgeHit { mesh: number; edge: number; point: THREE.Vector3 }
/** Kante nahe am Mauszeiger (auf dem Bildschirm), mit dem nächsten Punkt auf der Kante */
function edgeAt(ev: PointerEvent | MouseEvent): EdgeHit | null {
  const m = model.value;
  if (!m || !renderer) return null;
  const r = renderer.domElement.getBoundingClientRect();
  const mx = ev.clientX - r.left, my = ev.clientY - r.top;
  const proj = projector();
  const found: { d: number; mesh: number; seg: number; t: number }[] = [];
  for (let mi = 0; mi < m.edges.length; mi++) {
    const P = m.edges[mi].positions;
    for (let i = 0; i < P.length; i += 6) {
      const [ax, ay] = proj(P[i], P[i + 1], P[i + 2]);
      const [bx, by] = proj(P[i + 3], P[i + 4], P[i + 5]);
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((mx - ax) * dx + (my - ay) * dy) / l2)) : 0;
      const d = Math.hypot(ax + t * dx - mx, ay + t * dy - my);
      if (d < 7) found.push({ d, mesh: mi, seg: i / 6, t });
    }
  }
  found.sort((x, y) => x.d - y.d);
  for (const f of found.slice(0, 8)) {
    const P = m.edges[f.mesh].positions, i = f.seg * 6;
    // Kamera ist orthografisch: auf dem Bildschirm linear = im Raum linear
    const p = new THREE.Vector3(P[i], P[i + 1], P[i + 2]).lerp(new THREE.Vector3(P[i + 3], P[i + 4], P[i + 5]), f.t);
    if (visible(p)) return { mesh: f.mesh, edge: edgeOfSegment(m.edges[f.mesh].list, f.seg), point: p };
  }
  return null;
}

function edgeInfo(h: EdgeHit): EdgeInfo {
  return model.value!.edges[h.mesh].list[h.edge];
}

function fatEdge(h: EdgeHit, material: LineMaterial): LineSegments2 {
  const e = edgeInfo(h);
  const g = new LineSegmentsGeometry().setPositions(model.value!.edges[h.mesh].positions.subarray(e.first * 6, (e.first + e.count) * 6));
  const line = new LineSegments2(g, material);
  line.renderOrder = 15;
  line.raycast = () => {};
  line.userData.key = `${h.mesh}:${h.edge}`;
  return line;
}

function setEdgeHighlight(h: EdgeHit | null) {
  const key = h ? `${h.mesh}:${h.edge}` : '';
  if ((edgeHighlight?.userData.key ?? '') === key) return;
  if (edgeHighlight) { content.remove(edgeHighlight); edgeHighlight.geometry.dispose(); edgeHighlight = null; }
  if (h) { edgeHighlight = fatEdge(h, edgeHlMaterial); content.add(edgeHighlight); }
  requestRender();
}

function faceInfo(mesh: number, face: number): FaceInfo | null {
  return model.value?.faces[mesh]?.[face] ?? null;
}

function setHighlight(mesh: number, face: number) {
  const key = `${mesh}:${face}`;
  if (highlight?.userData.key === key) return;
  clearHighlight();
  const md = model.value!.meshes[mesh];
  const g = new THREE.BufferGeometry();
  const src = meshes[mesh].geometry;
  g.setAttribute('position', src.getAttribute('position'));
  g.setIndex(new THREE.BufferAttribute(md.index.subarray(md.faces[face * 2] * 3, (md.faces[face * 2 + 1] + 1) * 3), 1));
  highlight = new THREE.Mesh(g, hlMaterial);
  highlight.userData.key = key;
  highlight.raycast = () => {};
  hlMaterial.clippingPlanes = section.value ? [clipPlane] : [];
  content.add(highlight);
  requestRender();
}

function clearHighlight() {
  if (!highlight) return;
  content.remove(highlight);
  highlight.geometry.dispose();
  highlight = null;
  requestRender();
}

function pointMarker(p: THREE.Vector3, color = MEASURE_COLOR): THREE.Points {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([p.x, p.y, p.z], 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size: 9, sizeAttenuation: false, depthTest: false }));
  pts.renderOrder = 20;
  pts.raycast = () => {};
  return pts;
}

function setMarker(p: THREE.Vector3 | null) {
  if (marker) { content.remove(marker); marker.geometry.dispose(); marker = null; }
  if (p) { marker = pointMarker(p, 0x0ea5e9); content.add(marker); }
  requestRender();
}

let moveQueued: PointerEvent | null = null;
function onPointerMove(ev: PointerEvent) {
  if (tool.value === 'orbit' || ev.buttons) return;
  if (!moveQueued) requestAnimationFrame(() => {
    const e = moveQueued!;
    moveQueued = null;
    if (!model.value) return;
    // Vorrang: Ecke, dann Kante, dann Fläche
    const corner = tool.value !== 'diameter' ? snapCorner(e) : null;
    const edge = corner ? null : edgeAt(e);
    const hit = corner || edge ? null : hitAt(e);
    if (tool.value === 'points') {
      clearHighlight();
      setEdgeHighlight(edge);
      setMarker(corner ?? edge?.point ?? hit?.point ?? null);
      return;
    }
    setMarker(corner);
    setEdgeHighlight(edge);
    if (hit) setHighlight(hit.mesh, hit.face);
    else clearHighlight();
  });
  moveQueued = ev;
}

let downAt: { x: number; y: number } | null = null;
function onPointerDown(ev: PointerEvent) { downAt = { x: ev.clientX, y: ev.clientY }; }
function onPointerUp(ev: PointerEvent) {
  if (!downAt || ev.button !== 0) return;
  const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
  downAt = null;
  if (moved > 4 || tool.value === 'orbit') return;
  const corner = tool.value !== 'diameter' ? snapCorner(ev) : null;
  const edge = corner ? null : edgeAt(ev);
  const hit = corner || edge ? null : hitAt(ev);
  if (!corner && !edge && !hit) return;
  const pick: Pick = {
    point: (corner ?? edge?.point ?? hit!.point).toArray() as Vec3,
    face: tool.value === 'points' || !hit ? null : faceInfo(hit.mesh, hit.face),
    vertex: !!corner,
    edge: tool.value === 'points' || !edge ? null : edgeInfo(edge),
  };
  if (tool.value === 'diameter') {
    const r = measureDiameter(pick);
    if (typeof r === 'string') hint.value = r;
    else addMeasurement(r);
    return;
  }
  if (!pending) {
    pending = pick;
    pendingMarker = pointMarker(new THREE.Vector3(...pick.point));
    content.add(pendingMarker);
    if (pick.edge && edge) { pendingEdge = fatEdge(edge, edgePickMaterial); content.add(pendingEdge); }
    hint.value = 'Zweite Stelle anklicken (Esc bricht ab)';
    requestRender();
    return;
  }
  addMeasurement(measurePair(pending, pick, tool.value === 'points'));
  cancelPending();
}

function onDoubleClick(ev: MouseEvent) {
  // Drehpunkt auf die angeklickte Stelle setzen
  const hit = hitAt(ev);
  if (!hit) return;
  const delta = hit.point.clone().sub(controls.target);
  controls.target.add(delta);
  camera.position.add(delta);
  controls.update();
}

function cancelPending() {
  pending = null;
  if (pendingMarker) { content.remove(pendingMarker); pendingMarker.geometry.dispose(); pendingMarker = null; }
  if (pendingEdge) { content.remove(pendingEdge); pendingEdge.geometry.dispose(); pendingEdge = null; }
  hint.value = '';
  requestRender();
}

function onKey(ev: KeyboardEvent) {
  if (ev.key === 'Escape') {
    if (pending) cancelPending();
    else tool.value = 'orbit';
  }
}

watch(tool, () => {
  cancelPending();
  clearHighlight();
  setEdgeHighlight(null);
  setMarker(null);
  hint.value = tool.value === 'orbit' ? '' : TOOLS.find((t) => t.id === tool.value)!.title;
  if (renderer) renderer.domElement.style.cursor = tool.value === 'orbit' ? '' : 'crosshair';
});

// --- Messungen anzeigen
function addMeasurement(m: Measurement) {
  const group = new THREE.Group();
  const lineMat = new THREE.LineBasicMaterial({ color: MEASURE_COLOR, depthTest: false });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...m.a), new THREE.Vector3(...m.b)]), lineMat);
  line.renderOrder = 10;
  group.add(line, pointMarker(new THREE.Vector3(...m.a)), pointMarker(new THREE.Vector3(...m.b)));
  if (m.circle) {
    const { center, axis, radius } = m.circle;
    const a = new THREE.Vector3(...axis);
    const u = new THREE.Vector3().crossVectors(a, Math.abs(a.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const v = new THREE.Vector3().crossVectors(a, u);
    const pts = Array.from({ length: 97 }, (_, k) => {
      const t = (k / 96) * Math.PI * 2;
      return new THREE.Vector3(...center).addScaledVector(u, Math.cos(t) * radius).addScaledVector(v, Math.sin(t) * radius);
    });
    const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
    ring.renderOrder = 10;
    group.add(ring);
  }
  group.traverse((o) => (o.raycast = () => {}));
  content.add(group);
  // markRaw: sonst liefert die reaktive Liste einen Proxy, den content.remove() nicht wiederfindet
  measurements.value.unshift({ id: nextId++, m, group: markRaw(group) });
  hint.value = '';
  requestRender();
}

function removeMeasurement(id: number) {
  const i = measurements.value.findIndex((x) => x.id === id);
  if (i < 0) return;
  const { group } = measurements.value[i];
  content.remove(group);
  group.traverse((o) => {
    if (o instanceof THREE.Line || o instanceof THREE.Points) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  measurements.value.splice(i, 1);
  requestRender();
}

function clearMeasurements() {
  for (const x of [...measurements.value]) removeMeasurement(x.id);
}

function updateGizmo() {
  const L = 28;
  gizmo.value = GIZMO_AXES.map((a) => {
    const v = a.dir.clone().transformDirection(camera.matrixWorldInverse);
    const k = (L + 9) / L;
    return { name: a.name, color: a.color, x: v.x * L, y: -v.y * L, lx: v.x * L * k, ly: -v.y * L * k, depth: v.z };
  }).sort((p, q) => p.depth - q.depth);
}

function updateLabels() {
  const el = renderer?.domElement;
  if (!el) return;
  const w = el.clientWidth, h = el.clientHeight;
  labels.value = measurements.value.map((x) => {
    const mid = new THREE.Vector3(...x.m.a).add(new THREE.Vector3(...x.m.b)).multiplyScalar(0.5).project(camera);
    return { id: x.id, x: ((mid.x + 1) / 2) * w, y: ((1 - mid.y) / 2) * h, text: x.m.value, visible: Math.abs(mid.x) <= 1.05 && Math.abs(mid.y) <= 1.05 };
  });
}

const dims = computed(() => {
  const b = model.value?.box;
  if (!b) return null;
  return [0, 1, 2].map((k) => b.max[k] - b.min[k]);
});
// --- Volumen & Gewicht
// gewählter Werkstoff wird am Anhang gespeichert; ohne Wahl aus dem Werkstoff des Auftrags raten
const savedMat = props.attachment?.material ?? '';
const materialId = ref(savedMat === 'custom' || MATERIALS.some((m) => m.id === savedMat) ? savedMat : guessMaterial(props.material));
const customDensity = ref(props.attachment?.density ?? 7.85);
let saveTimer = 0;
watch([materialId, customDensity], ([id, d]) => {
  const a = props.attachment;
  if (!a || (id === 'custom' && !(d > 0))) return;
  clearTimeout(saveTimer);
  // kurz warten: beim Tippen der Dichte nicht jeden Tastendruck speichern
  saveTimer = window.setTimeout(async () => {
    try {
      emit('updated', await apiService.updateAttachment(a.id, id === 'custom' ? { material: 'custom', density: d } : { material: id }));
    } catch { /* Anzeige stimmt trotzdem, nur die Liste kennt die Wahl nicht */ }
  }, 600);
});
const density = computed(() => densityOf(materialId.value, customDensity.value, props.material));
/** Volumen am Anhang speichern, wenn es dort noch fehlt oder abweicht */
async function saveVolume(m: Model) {
  const a = props.attachment;
  const v = m.volume ?? 0;
  if (!a || (a.volume != null && Math.abs(a.volume - v) <= 1e-6 * v)) return;
  try {
    emit('updated', await apiService.updateAttachment(a.id, { volume: v }));
  } catch { /* nicht schlimm: wird beim nächsten Öffnen erneut versucht */ }
}
const fmtNum = (v: number, digits: number) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const massText = computed(() => {
  const m = model.value;
  if (!m) return null;
  const area = `${fmtNum(m.area / 100, 2)} cm²`;
  if (m.volume == null) return { volume: null, area, weight: '' };
  return { volume: `${fmtNum(m.volume / 1000, 2)} cm³`, area, weight: formatWeight(weightGrams(m.volume, density.value || 0)) };
});

const stats = computed(() => {
  const m = model.value;
  if (!m) return '';
  const tris = m.meshes.reduce((s, x) => s + x.index.length / 3, 0);
  const faces = m.faces.reduce((s, x) => s + x.length, 0);
  return `${m.meshes.length} Körper · ${faces} Flächen · ${tris.toLocaleString('de-DE')} Dreiecke`;
});

// --- Laden
let observer: ResizeObserver | null = null;
async function load() {
  status.value = 'loading';
  progress.value = 0;
  error.value = '';
  const format = formatOf(props.name);
  if (!format) {
    status.value = 'error';
    error.value = 'Dieses Format kann die 3D-Ansicht nicht öffnen (STEP, IGES und BREP gehen).';
    return;
  }
  try {
    const m = await loadModel(props.url, format, (f) => (progress.value = f));
    model.value = m;
    status.value = 'ready';
    buildModel(m);
    saveVolume(m);
  } catch (e) {
    status.value = 'error';
    error.value = e instanceof Error ? e.message : String(e);
  }
}

function disposeModel() {
  clearMeasurements();
  cancelPending();
  clearHighlight();
  setEdgeHighlight(null);
  setMarker(null);
  for (const m of meshes) { m.geometry.disposeBoundsTree?.(); m.geometry.dispose(); if (m.material !== baseMaterial) (m.material as THREE.Material).dispose(); }
  for (const l of edgeLines) l.geometry.dispose();
  content?.clear();
  meshes = [];
  edgeLines = [];
  model.value = null;
}

onMounted(() => {
  setupScene();
  observer = new ResizeObserver(resize);
  observer.observe(host.value!);
  window.addEventListener('keydown', onKey);
  load();
});
watch(() => props.url, () => { disposeModel(); load(); });
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('keydown', onKey);
  if (frame) cancelAnimationFrame(frame);
  disposeModel();
  controls?.dispose();
  renderer?.dispose();
  renderer = null;
});

const fmtDim = (v: number) => fmt(v, 2);
</script>

<template>
  <div ref="host" class="relative h-full w-full overflow-hidden select-none" :class="dark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'">
    <canvas
      ref="canvas" class="absolute inset-0 w-full h-full block outline-none touch-none"
      @pointermove="onPointerMove" @pointerdown="onPointerDown" @pointerup="onPointerUp" @dblclick="onDoubleClick"
      @pointerleave="clearHighlight(); setEdgeHighlight(null); setMarker(null)" @contextmenu.prevent
    ></canvas>

    <!-- Maßzahlen -->
    <div
      v-for="l in labels" v-show="l.visible" :key="l.id"
      class="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-amber-400 text-slate-900 text-xs font-bold font-mono shadow whitespace-nowrap"
      :style="{ left: l.x + 'px', top: l.y + 'px' }"
    >{{ l.text }}</div>

    <!-- Laden / Fehler -->
    <div v-if="status === 'loading'" class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm">
      <div class="animate-spin rounded-full h-8 w-8 border-4 border-slate-300 border-t-sky-600"></div>
      <span>{{ progress > 0 && progress < 1 ? `Lade Modell … ${Math.round(progress * 100)} %` : 'Modell wird gelesen …' }}</span>
    </div>
    <div v-else-if="status === 'error'" class="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-rose-600">{{ error }}</div>

    <template v-if="status === 'ready'">
      <!-- Werkzeugleiste -->
      <div class="absolute top-2 left-2 right-2 flex flex-wrap gap-1.5 pointer-events-none">
        <div class="tb pointer-events-auto">
          <button
            v-for="t in TOOLS" :key="t.id" class="tb-btn" :class="{ active: tool === t.id }" :title="t.title"
            @click="tool = t.id"
          ><component :is="t.icon" class="h-3.5 w-3.5" /> <span class="hidden sm:inline">{{ t.label }}</span></button>
        </div>
        <div class="tb pointer-events-auto">
          <button v-for="v in VIEWS" :key="v.id" class="tb-btn" :title="`Ansicht ${v.label}`" @click="setView(v.id)">{{ v.label }}</button>
        </div>
        <div class="tb pointer-events-auto">
          <button class="tb-btn" :class="{ active: showEdges }" title="Kanten anzeigen" @click="showEdges = !showEdges"><BoxIcon class="h-3.5 w-3.5" /></button>
          <button class="tb-btn" :class="{ active: xray }" title="Durchsichtig – innenliegende Bohrungen sehen" @click="xray = !xray"><Eye class="h-3.5 w-3.5" /></button>
          <button class="tb-btn" :class="{ active: !!section }" title="Schnitt" @click="section = section ? '' : 'y'"><Scissors class="h-3.5 w-3.5" /></button>
          <template v-if="section">
            <button v-for="k in (['x', 'y', 'z'] as const)" :key="k" class="tb-btn uppercase" :class="{ active: section === k }" :title="`Schnitt senkrecht zu ${k.toUpperCase()}`" @click="section = k">{{ k }}</button>
            <input v-model.number="sectionPos" type="range" min="0" max="1" step="0.005" class="w-24 sm:w-32 mx-1" title="Lage der Schnittebene" />
          </template>
        </div>
      </div>

      <p v-if="hint" class="absolute top-12 left-2 max-w-[70%] text-xs px-2 py-1 rounded bg-sky-600 text-white shadow pointer-events-none">{{ hint }}</p>

      <!-- Messergebnisse -->
      <div v-if="measurements.length" class="absolute top-12 right-2 w-64 max-h-[calc(100%-6rem)] overflow-auto rounded-lg shadow-lg text-xs" :class="dark ? 'bg-slate-900/95' : 'bg-white/95'">
        <div class="flex items-center px-2.5 py-1.5 border-b" :class="dark ? 'border-slate-700' : 'border-slate-200'">
          <Layers class="h-3.5 w-3.5 mr-1.5 opacity-60" /><b class="mr-auto">Messungen</b>
          <button class="opacity-60 hover:opacity-100 hover:text-rose-500" title="Alle löschen" @click="clearMeasurements"><Trash2 class="h-3.5 w-3.5" /></button>
        </div>
        <div v-for="x in measurements" :key="x.id" class="px-2.5 py-1.5 border-b last:border-0 group" :class="dark ? 'border-slate-800' : 'border-slate-100'">
          <div class="flex items-start gap-1">
            <div class="flex-1 min-w-0">
              <div class="opacity-70">{{ x.m.title }}</div>
              <div class="font-mono font-bold text-sm">{{ x.m.value }}</div>
            </div>
            <button class="opacity-40 group-hover:opacity-100 hover:text-rose-500" title="Messung löschen" @click="removeMeasurement(x.id)"><X class="h-3.5 w-3.5" /></button>
          </div>
          <div v-for="(d, i) in x.m.details" :key="i" class="font-mono opacity-70">{{ d }}</div>
        </div>
      </div>

      <!-- Abmessungen -->
      <div class="absolute bottom-2 left-2 text-[11px] leading-tight px-2 py-1 rounded space-y-0.5" :class="dark ? 'bg-slate-900/80' : 'bg-white/85'">
        <div v-if="dims" class="font-mono font-semibold" title="Achsparallele Abmessungen des Modells">
          X {{ fmtDim(dims[0]) }} × Y {{ fmtDim(dims[1]) }} × Z {{ fmtDim(dims[2]) }} mm
        </div>
        <template v-if="massText">
          <div v-if="massText.volume" class="font-mono" title="Aus dem 3D-Modell berechnet (Abweichung unter 0,2 %)">
            V {{ massText.volume }} · Oberfl. {{ massText.area }}
          </div>
          <div v-else class="text-amber-600" title="Das Modell ist kein geschlossener Körper (z. B. reines Flächenmodell)">Kein geschlossener Körper – Volumen nicht bestimmbar</div>
          <div v-if="massText.volume" class="flex items-center gap-1">
            <select
              v-model="materialId" class="rounded border px-1 py-0 text-[11px] cursor-pointer"
              :class="dark ? 'bg-slate-800 border-slate-600 text-slate-200' : 'bg-white border-slate-300'" title="Werkstoff für das Gewicht"
            >
              <option v-for="m in MATERIALS" :key="m.id" :value="m.id">{{ m.label }} ({{ fmt(m.density, 2) }} g/cm³)</option>
              <option value="custom">Eigene Dichte …</option>
            </select>
            <template v-if="materialId === 'custom'">
              <input
                v-model.number="customDensity" type="number" min="0.1" max="25" step="0.01" class="w-14 rounded border px-1 py-0 text-[11px]"
                :class="dark ? 'bg-slate-800 border-slate-600 text-slate-200' : 'bg-white border-slate-300'"
              /><span>g/cm³</span>
            </template>
            <span class="font-mono font-bold ml-1" title="Gewicht = Volumen × Dichte">≈ {{ massText.weight }}</span>
          </div>
        </template>
        <div class="opacity-70">{{ stats }}</div>
      </div>
      <!-- Achsenkreuz: zeigt, wohin X/Y/Z (und damit ΔX/ΔY/ΔZ) in der aktuellen Ansicht zeigen -->
      <svg class="absolute bottom-6 right-3 pointer-events-none" width="96" height="96" viewBox="-48 -48 96 96" aria-label="Koordinatensystem">
        <circle r="5" :fill="dark ? '#334155' : '#ffffff'" :stroke="dark ? '#64748b' : '#94a3b8'" stroke-width="1" />
        <g v-for="a in gizmo" :key="a.name" :opacity="a.depth < -0.3 ? 0.45 : 1">
          <line x1="0" y1="0" :x2="a.x" :y2="a.y" :stroke="a.color" stroke-width="3" stroke-linecap="round" />
          <circle :cx="a.lx" :cy="a.ly" r="7" :fill="a.color" />
          <text
            :x="a.lx" :y="a.ly" dy="0.35em" text-anchor="middle" font-size="9" font-weight="700" fill="#fff"
          >{{ a.name }}</text>
        </g>
      </svg>
      <div class="absolute bottom-2 right-2 text-[10px] opacity-60 pointer-events-none hidden sm:block">Doppelklick: Drehpunkt · Esc: Messen beenden</div>
    </template>
  </div>
</template>

<style scoped>
.tb {
  display: flex;
  align-items: center;
  gap: 1px;
  border-radius: 0.5rem;
  padding: 2px;
  background: rgb(255 255 255 / 0.92);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
  color: #334155;
}
.tb-btn {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.tb-btn:hover { background: #f1f5f9; }
.tb-btn.active { background: #0284c7; color: white; }
</style>
