<script setup lang="ts">
// Verfahrweg-Anzeige auf Canvas 2D: schnell auch bei großen Programmen.
// Pfade werden einmal pro Ansicht als Path2D-Blöcke aufgebaut; Verschieben/Zoomen ändert nur die Transformation.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Box, Crosshair, Eye, EyeOff, Layers, Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-vue-next';
import { SEGF_AXIAL, SEGF_MILL, SEGF_SUB, SEG_DWELL, SEG_RAPID, type ToolInfo, type Toolpath } from '../lib/gcode/types';
import type { Stock } from '../types';
import type { PartGeometry } from '../lib/step/placement';
import { rasterizeSolid, type SolidView } from '../lib/step/raster';
import { formatDuration } from '../utils';
import { innerToolUses, turnCutPolygons } from '../lib/gcode/turnCut';
import { Heightfield, profileContours, profileExtents, revolve, type Mesh, type ProfileImage } from '../lib/gcode/stock3d';

const props = defineProps<{
  toolpath: Toolpath | null;
  stock: Stock;
  tools: ToolInfo[];
  /** Zeile (0-basiert), auf der der Cursor im Editor steht */
  cursorLine: number;
  /** Fertigteil aus dem 3D-Modell des Auftrags (Kanten, beim Drehen der Achsschnitt) */
  part?: PartGeometry | null;
}>();
const emit = defineEmits<{
  (e: 'playLine', line: number): void;
  (e: 'pick', line: number): void;
}>();

type View = 'XZ' | 'XY' | 'ZX' | 'ZY' | 'ISO' | 'FACE' | 'MANTLE';
const isLathe = computed(() => props.toolpath?.kind === 'lathe' || (!props.toolpath && props.stock.shape === 'cylinder'));
const view = ref<View>('XY');
const views = computed<{ id: View; label: string }[]>(() =>
  isLathe.value
    ? props.toolpath?.hasMill
      ? [
          { id: 'XZ', label: 'Drehen X/Z' },
          { id: 'FACE', label: 'Stirnseite' },
          { id: 'MANTLE', label: 'Mantel' },
          { id: 'ISO', label: '3D' },
        ]
      : [{ id: 'XZ', label: 'Drehen X/Z' }, { id: 'ISO', label: '3D' }]
    : [
        { id: 'XY', label: 'Oben' },
        { id: 'ZX', label: 'Vorne' },
        { id: 'ZY', label: 'Seite' },
        { id: 'ISO', label: '3D' },
      ],
);
watch(isLathe, (l) => (view.value = l ? 'XZ' : 'XY'), { immediate: true });
// Ansicht gibt es nicht mehr (z. B. C-Achse aus dem Programm gelöscht) -> zurück zur Grundansicht
watch(views, (v) => {
  if (!v.some((x) => x.id === view.value)) view.value = v[0].id;
});
// Drehen mit Gegenspindel: welche Spindel wird gezeigt
const spindle = ref<'main' | 'sub'>('main');
const hasSub = computed(() => isLathe.value && !!props.toolpath?.hasSub);
watch(hasSub, (h) => { if (!h) spindle.value = 'main'; });
/** Segment gehört zur gezeigten Spindel? */
/** Erster Satz an der Gegenspindel: alles davor an der Hauptspindel gehört zum übergebenen (abgestochenen) Teil */
const firstSubSeg = computed(() => {
  const tp = props.toolpath;
  if (!tp?.hasSub) return -1;
  for (let k = 0; k < tp.count; k++) if (tp.flags[k] & SEGF_SUB) return k;
  return -1;
});
/** Gegenspindel mit abgestochenem Teil: Länge L, Hauptspindel-Z wird zu -Z - L (Teil gewendet) */
function subTransfer(): { first: number; len: number } | null {
  const tp = props.toolpath;
  if (spindle.value !== 'sub' || !isLathe.value || !tp || tp.subPartLength == null || firstSubSeg.value < 0) return null;
  return { first: firstSubSeg.value, len: tp.subPartLength };
}
const onSpindle = (k: number) => !hasSub.value || ((props.toolpath!.flags[k] & SEGF_SUB) !== 0) === (spindle.value === 'sub');
/** Rohteil der gezeigten Spindel: an der Gegenspindel das abgestochene Teil */
function curStock(): Stock {
  // Drehen: Rohteil ist immer Stangenmaterial (auch wenn im Programm noch „Quader“ eingestellt ist)
  const s: Stock = isLathe.value && props.stock.shape !== 'cylinder' ? { ...props.stock, shape: 'cylinder' } : props.stock;
  if (spindle.value !== 'sub' || !isLathe.value) return s;
  return { ...s, l: props.toolpath?.subPartLength ?? s.l, f: 0 };
}

/** Bezugsradius für die Mantelabwicklung (Rohteil) */
const mantleR = () => Math.max(props.stock.d / 2, 1);

const showRapid = ref(true);
/** Vorschubbahnen zeigen – aus (mit Eilgang aus) bleibt nur der Rohteilabtrag */
const showFeed = ref(true);
const showMaterial = ref(true);
/** 3D-Ansicht: Fertigteil als Volumenmodell (sonst nur Kanten) */
const showSolid = ref(true);
const playing = ref(false);
const speed = ref(10);
const cursorT = ref(Number.POSITIVE_INFINITY); // Simulationszeit; ∞ = alles fertig
const totalTime = computed(() => props.toolpath?.stats.totalTime ?? 0);
const shownT = computed(() => Math.min(cursorT.value, totalTime.value));

const wrap = ref<HTMLDivElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
let ctx: CanvasRenderingContext2D | null = null;
let dpr = 1;
let W = 0;
let H = 0;

// Kamera: Bildschirm = (u - cu) * scale + W/2, v nach oben
let scale = 4;
let cu = 0;
let cv = 0;
// 3D-Ansicht: Drehmatrix Welt → Ansicht (Zeilen u = rechts, v = oben, w = zum Betrachter), frei drehbar wie im Model Viewer
const ISO_START = (() => {
  const yaw = -0.6, pitch = 0.55, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [cy, -sy, 0, sy * sp, cy * sp, cp, -sy * cp, -cy * cp, sp];
})();
let rot = [...ISO_START];
/** Drehpunkt (Programmkoordinaten): Mitte von Rohteil, Fertigteil und Bahn – bleibt beim Drehen stehen */
let pivot: [number, number, number] = [0, 0, 0];

// Projektion & Pfad-Blöcke
let proj = new Float32Array(0);
const CHUNK = 2048;
interface Chunk { start: number; end: number; rapid: Path2D; feed: Map<number, Path2D> }
let chunks: Chunk[] = [];
let toolColors = new Map<number, string>();
const PALETTE = ['#38bdf8', '#4ade80', '#facc15', '#c084fc', '#fb923c', '#2dd4bf', '#f472b6', '#a3e635'];

// Material (Abtrag) als eigenes Canvas
const matCanvas = document.createElement('canvas');
const matCtx = matCanvas.getContext('2d')!;
let matState = { scale: 0, cu: 0, cv: 0, upto: -1, valid: false, view: '' as string };
let matTimer: number | undefined;
let interacting = false;

// Pfade (alle fertigen/offenen Blöcke) als Bild zwischenspeichern: beim Abspielen ändert sich nur ein Block
const pathCanvas = document.createElement('canvas');
const pathCtx = pathCanvas.getContext('2d')!;
let pathState = { key: '', scale: 0, cu: 0, cv: 0, valid: false };
let buildId = 0;

let dirty = true;
let raf = 0;
let lastFrame = 0;

// Fertigteil (3D-Modell) als Linien
let partPath: Path2D | null = null;
// Fertigteil als Volumenmodell (3D-Ansicht): Dreiecke in Ansichtskoordinaten, gerastert mit Z-Buffer
// (Fertigteil und Materialabtrag in der 3D-Ansicht: je eine Ebene mit eigenem Zwischenbild)
interface SolidLayer {
  solid: SolidView | null;
  version: number;
  size: number;
  base?: [number, number, number];
  /** Bis zu dieser Größe wird beim Drehen live gerechnet, sonst erst danach (vorher Kanten) */
  liveTris: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  buf?: { img: ImageData; z: Float32Array };
  state: { key: string; scale: number; cu: number; cv: number; valid: boolean; full: boolean };
}
function makeLayer(liveTris: number, base?: [number, number, number]): SolidLayer {
  const canvas = document.createElement('canvas');
  return { solid: null, version: 0, size: 1, base, liveTris, canvas, ctx: canvas.getContext('2d')!,
    state: { key: '', scale: 0, cu: 0, cv: 0, valid: false, full: false } };
}
const partLayer = makeLayer(40000);
const matLayer = makeLayer(250000, [168, 180, 198]);

// 3D-Abtrag (Weltkoordinaten): Drehen über den Achsschnitt in einem eigenen Bild, Fräsen in Z als Höhenfeld
const profCanvas = document.createElement('canvas');
const profCtx = profCanvas.getContext('2d', { willReadFrequently: true })!;
let m3: {
  key: string; mode: 'revolve' | 'height' | 'mill'; upto: number;
  prof: { z0: number; r0: number; res: number; w: number; h: number } | null;
  hf: Heightfield | null; mesh: Mesh | null; meshUpto: number; profChanged: boolean; at: number; rot: string;
} | null = null;
let m3Timer: number | undefined;
/** zählt neue Programme/Werkzeuge hoch (buildId ändert sich auch beim Drehen der Ansicht) */
let tpVersion = 0;
/** Hinweis in der 3D-Ansicht, was der Abtrag dort zeigt */
const mat3Note = ref('');

// ---------------------------------------------------------------- Projektion

function project(x: number, y: number, z: number, section = false): [number, number] {
  switch (view.value) {
    // Drehen: Abstand von der Drehachse (bei C-/Y-Bahnen außerhalb der X-Ebene); Fräser in Z (stirnseitig) wie der
    // Abtrag als Schnitt in der Ebene Y=0, also mit Vorzeichen – unterhalb der Drehmitte wird unten gezeichnet
    case 'XZ': return [z, section || (y === 0 && !props.toolpath?.hasMill) ? x : Math.hypot(x, y)];
    // Blick auf die Stirnseite (von der Z+-Seite), C0 liegt rechts
    case 'FACE': return [x, y];
    // Mantel abgewickelt: Umfangsweg auf dem Rohteilradius über Z, C0 in der Mitte
    case 'MANTLE': return [z, Math.atan2(y, x) * mantleR()];
    case 'XY': return [x, y];
    case 'ZX': return [x, z];
    case 'ZY': return [y, z];
    default: {
      // Drehen: Spindelachse waagrecht, X nach oben
      if (isLathe.value) [x, y, z] = [z, y, x];
      return [rot[0] * x + rot[1] * y + rot[2] * z, rot[3] * x + rot[4] * y + rot[5] * z];
    }
  }
}

/** 3D-Ansicht: wie project(), dazu die Tiefe w (größer = näher am Betrachter) */
function view3(x: number, y: number, z: number): [number, number, number] {
  if (isLathe.value) [x, y, z] = [z, y, x];
  return [rot[0] * x + rot[1] * y + rot[2] * z, rot[3] * x + rot[4] * y + rot[5] * z, rot[6] * x + rot[7] * y + rot[8] * z];
}

/** 3D-Ansicht drehen: a um die senkrechte, b um die waagrechte Bildschirmachse (das Teil folgt der Maus) */
function rotateView(a: number, b: number) {
  const [pu, pv] = project(...pivot);
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // M = Rx(b) · Ry(a) in Ansichtskoordinaten, angewendet auf die Zeilen der Drehmatrix
  const m = [ca, 0, sa, -sb * sa, cb, sb * ca, -cb * sa, -sb, cb * ca];
  const n = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) n[i * 3 + j] = m[i * 3] * rot[j] + m[i * 3 + 1] * rot[3 + j] + m[i * 3 + 2] * rot[6 + j];
  // Rundungsfehler aufräumen (Zeilen orthonormal halten)
  const norm = (o: number) => { const l = Math.hypot(n[o], n[o + 1], n[o + 2]) || 1; n[o] /= l; n[o + 1] /= l; n[o + 2] /= l; };
  norm(0);
  const d = n[0] * n[3] + n[1] * n[4] + n[2] * n[5];
  n[3] -= d * n[0]; n[4] -= d * n[1]; n[5] -= d * n[2];
  norm(3);
  n[6] = n[1] * n[5] - n[2] * n[4]; n[7] = n[2] * n[3] - n[0] * n[5]; n[8] = n[0] * n[4] - n[1] * n[3];
  rot = n;
  const [qu, qv] = project(...pivot);
  cu += qu - pu;
  cv += qv - pv;
}

function resetIso() {
  rot = [...ISO_START];
  rebuild();
  fit();
  requestFrame();
}

function rebuild() {
  const tp = props.toolpath;
  chunks = [];
  if (!tp) {
    proj = new Float32Array(0);
    buildPart();
    dirty = true;
    return;
  }
  const n = tp.count;
  proj = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) {
    const o = k * 6;
    const axial = (tp.flags[k] & (SEGF_MILL | SEGF_AXIAL)) === (SEGF_MILL | SEGF_AXIAL);
    const a = project(tp.pts[o], tp.pts[o + 1], tp.pts[o + 2], axial);
    const b = project(tp.pts[o + 3], tp.pts[o + 4], tp.pts[o + 5], axial);
    proj[k * 4] = a[0]; proj[k * 4 + 1] = a[1]; proj[k * 4 + 2] = b[0]; proj[k * 4 + 3] = b[1];
    // Abwicklung: Segmente über die Naht (±180°) nicht quer übers Bild ziehen
    if (view.value === 'MANTLE' && Math.abs(b[1] - a[1]) > Math.PI * mantleR()) proj[k * 4] = NaN;
    if (!onSpindle(k)) proj[k * 4] = NaN;
  }
  buildId++;
  buildPart();
  const tools = [...new Set(tp.tool)].sort((a, b) => a - b);
  toolColors = new Map(tools.map((t, i) => [t, PALETTE[i % PALETTE.length]]));
  for (let s = 0; s < n; s += CHUNK) {
    const e = Math.min(n, s + CHUNK);
    chunks.push({ start: s, end: e, ...buildPaths(s, e) });
  }
  dirty = true;
}

/** Fertigteil an der Gegenspindel: umgedreht, Z0 an der früheren Abstichseite */
function partPoint(x: number, y: number, z: number): [number, number, number] {
  if (spindle.value !== 'sub' || !props.part) return [x, y, z];
  return [x, -y, props.part.box.min[2] - z];
}

/** Linien des Fertigteils für die aktuelle Ansicht: Drehansicht = Achsschnitt, sonst die CAD-Kanten */
function buildPart() {
  const g = props.part;
  partPath = null;
  if (!g) return;
  const p = new Path2D();
  if (view.value === 'XZ' && g.section) {
    const S = g.section;
    for (let i = 0; i < S.length; i += 4) {
      const [, , za] = partPoint(S[i + 1], 0, S[i]);
      const [, , zb] = partPoint(S[i + 3], 0, S[i + 2]);
      p.moveTo(za, S[i + 1]);
      p.lineTo(zb, S[i + 3]);
    }
  } else {
    const E = g.edges;
    const seam = Math.PI * mantleR();
    for (let i = 0; i < E.length; i += 6) {
      const a = project(...partPoint(E[i], E[i + 1], E[i + 2]));
      const b = project(...partPoint(E[i + 3], E[i + 4], E[i + 5]));
      if (view.value === 'MANTLE' && Math.abs(b[1] - a[1]) > seam) continue;
      p.moveTo(a[0], a[1]);
      p.lineTo(b[0], b[1]);
    }
  }
  partPath = p;
  buildSolid();
}

/** Dreiecke und Kanten des Fertigteils in Ansichtskoordinaten (nur 3D-Ansicht) */
function buildSolid() {
  const g = props.part;
  partLayer.solid = null;
  partLayer.version++;
  if (!g || view.value !== 'ISO' || !showSolid.value || !g.tris?.length) return;
  const map = (src: Float32Array) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
      const q = view3(...partPoint(src[i], src[i + 1], src[i + 2]));
      out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2];
    }
    return out;
  };
  // Normalen sind Richtungen: an der Gegenspindel nur drehen (wie partPoint, ohne Verschiebung)
  const sub = spindle.value === 'sub';
  const nrm = new Float32Array(g.normals.length);
  for (let i = 0; i < nrm.length; i += 3) {
    const q = view3(g.normals[i], sub ? -g.normals[i + 1] : g.normals[i + 1], sub ? -g.normals[i + 2] : g.normals[i + 2]);
    nrm[i] = q[0]; nrm[i + 1] = q[1]; nrm[i + 2] = q[2];
  }
  partLayer.solid = { tris: map(g.tris), edges: map(g.edges), normals: nrm };
  partLayer.size = Math.max(...[0, 1, 2].map((k) => g.box.max[k] - g.box.min[k]), 1);
}

/** Volumenmodell ins Zwischenbild rastern (bei gleicher Kamera nur einmal) */
function renderLayer(L: SolidLayer) {
  const solid = L.solid, st = L.state;
  if (!solid) return;
  const key = `${L.version}|${W}x${H}x${dpr}`;
  const same = st.valid && st.key === key && st.scale === scale && st.cu === cu && st.cv === cv;
  if (same && (st.full || interacting)) return;
  // Verschieben/Zoomen: altes Bild skalieren; Drehen großer Modelle: erst nach dem Loslassen neu rechnen
  if (interacting && st.valid && (st.key === key || solid.tris.length / 9 > L.liveTris)) return;
  // Beim Drehen mit halber Auflösung rechnen (4× weniger Pixel), danach scharf
  const res = interacting ? 0.5 : 1;
  const w = Math.round(W * dpr * res), h = Math.round(H * dpr * res);
  if (!w || !h) return;
  if (L.canvas.width !== w || L.canvas.height !== h) {
    L.canvas.width = w;
    L.canvas.height = h;
  }
  const k = dpr * res;
  L.buf = rasterizeSolid(solid, w, h, { a: scale * k, e: (W / 2 - cu * scale) * k, f: (H / 2 + cv * scale) * k },
    L.size * 0.004, L.buf, L.base);
  L.ctx.putImageData(L.buf.img, 0, 0);
  L.state = { key, scale, cu, cv, valid: true, full: res === 1 };
}

/** Volumenmodell zeichnen; false = (noch) nicht möglich -> Kanten zeichnen */
function drawLayer(c: CanvasRenderingContext2D, L: SolidLayer, alpha = 0.95): boolean {
  if (!L.solid) return false;
  renderLayer(L);
  if (!L.state.valid) return false;
  // beim Drehen großer Modelle: bis zum Loslassen Kanten statt eines veralteten Bildes
  if (L.state.key !== `${L.version}|${W}x${H}x${dpr}`) return false;
  c.globalAlpha = alpha;
  drawCached(c, L.canvas, L.state);
  c.globalAlpha = 1;
  setWorldTransform(c);
  return true;
}

function drawPart(c: CanvasRenderingContext2D, px: number) {
  if (!partPath) return;
  c.setLineDash([]);
  c.lineJoin = 'round';
  if (view.value === 'XZ') {
    c.strokeStyle = '#34d399';
    c.lineWidth = 1.8 * px;
  } else {
    c.strokeStyle = 'rgba(52,211,153,0.8)';
    c.lineWidth = 1.2 * px;
  }
  c.stroke(partPath);
}

/** Vorschubsegment mit echter Länge (im Raum), das nur in der Projektion zum Punkt wird */
function isDrillMove(k: number) {
  const tp = props.toolpath!;
  if (isLathe.value && !(tp.flags[k] & SEGF_MILL)) return false; // Drehen mit stehendem Werkzeug: kein Bohrbild
  const o = k * 6;
  return Math.hypot(tp.pts[o + 3] - tp.pts[o], tp.pts[o + 4] - tp.pts[o + 1], tp.pts[o + 5] - tp.pts[o + 2]) > 1e-3;
}

function buildPaths(s: number, e: number) {
  const tp = props.toolpath!;
  const rapid = new Path2D();
  const feed = new Map<number, Path2D>();
  let lastR = -1;
  let lastF = new Map<number, number>();
  for (let k = s; k < e; k++) {
    const t = tp.type[k];
    if (t === SEG_DWELL) continue;
    const o = k * 4;
    if (Number.isNaN(proj[o])) { lastR = -1; lastF.clear(); continue; }
    if (t === SEG_RAPID) {
      if (lastR !== k - 1) rapid.moveTo(proj[o], proj[o + 1]);
      rapid.lineTo(proj[o + 2], proj[o + 3]);
      lastR = k;
    } else {
      const tool = tp.tool[k];
      let p = feed.get(tool);
      if (!p) feed.set(tool, (p = new Path2D()));
      // Bohrung in Blickrichtung (z. B. stirnseitig in der Stirnansicht): als Kreis im Werkzeugdurchmesser zeigen
      if (Math.abs(proj[o + 2] - proj[o]) + Math.abs(proj[o + 3] - proj[o + 1]) < 1e-4 && isDrillMove(k)) {
        const r = Math.max((toolOf(tool)?.diameter || 6) / 2, 0.5);
        p.moveTo(proj[o] + r, proj[o + 1]);
        p.arc(proj[o], proj[o + 1], r, 0, Math.PI * 2);
        lastF.set(tool, -1);
        continue;
      }
      if (lastF.get(tool) !== k - 1) p.moveTo(proj[o], proj[o + 1]);
      p.lineTo(proj[o + 2], proj[o + 3]);
      lastF.set(tool, k);
    }
  }
  return { rapid, feed };
}

// ---------------------------------------------------------------- Kamera

function stockBounds(): { min: [number, number, number]; max: [number, number, number] } {
  const s = curStock();
  if (s.shape === 'cylinder') {
    const ry = view.value === 'XZ' ? 0 : s.d / 2;
    return { min: [-s.d / 2, -ry, -s.l], max: [s.d / 2, ry, s.f || 0] };
  }
  return { min: [s.x0, s.y0, -s.t], max: [s.x0 + s.w, s.y0 + s.h, 0] };
}

let needsFit = true;

function fit() {
  // Unsichtbar (z. B. Handy-Reiter) -> einpassen, sobald die Anzeige eine Größe hat
  if (!W || !H) {
    needsFit = true;
    return;
  }
  needsFit = false;
  const boxes = [stockBounds()];
  if (props.part) {
    const b = props.part.box;
    const lo = partPoint(b.min[0], b.min[1], b.min[2]), hi = partPoint(b.max[0], b.max[1], b.max[2]);
    boxes.push({ min: [Math.min(lo[0], hi[0]), Math.min(lo[1], hi[1]), Math.min(lo[2], hi[2])],
                 max: [Math.max(lo[0], hi[0]), Math.max(lo[1], hi[1]), Math.max(lo[2], hi[2])] });
  }
  const tp = props.toolpath;
  if (tp?.feedBounds) boxes.push(tp.feedBounds);
  else if (tp?.bounds) boxes.push(tp.bounds);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.min[k]); hi[k] = Math.max(hi[k], b.max[k]); }
  pivot = lo.every(Number.isFinite) ? [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as [number, number, number] : [0, 0, 0];
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (const b of boxes) {
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? b.max[0] : b.min[0];
      const y = i & 2 ? b.max[1] : b.min[1];
      const z = i & 4 ? b.max[2] : b.min[2];
      const [u, v] = project(x, y, z);
      umin = Math.min(umin, u); umax = Math.max(umax, u);
      vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
    }
  }
  if (view.value === 'XZ') vmin = Math.min(vmin, -vmax); // Drehen: beide Hälften zeigen
  if (view.value === 'MANTLE') { vmin = -Math.PI * mantleR(); vmax = Math.PI * mantleR(); }
  const w = Math.max(umax - umin, 1), h = Math.max(vmax - vmin, 1);
  // Oben Platz für die Knöpfe (~70 px), unten für die Wiedergabeleiste (~60 px)
  const top = 74, bottom = 64, side = 24;
  scale = Math.min((W - 2 * side) / w, (H - top - bottom) / h);
  cu = (umin + umax) / 2;
  cv = (vmin + vmax) / 2 + ((top - bottom) / 2) / scale;
  invalidateMaterial();
  dirty = true;
}

const toScreen = (u: number, v: number): [number, number] => [(u - cu) * scale + W / 2, H / 2 - (v - cv) * scale];
const toWorld = (sx: number, sy: number): [number, number] => [(sx - W / 2) / scale + cu, (H / 2 - sy) / scale + cv];

function setWorldTransform(c: CanvasRenderingContext2D) {
  c.setTransform(scale * dpr, 0, 0, -scale * dpr, (W / 2 - cu * scale) * dpr, (H / 2 + cv * scale) * dpr);
}

// ---------------------------------------------------------------- Simulation / Zeit

function segmentAt(t: number): number {
  const tp = props.toolpath;
  if (!tp || !tp.count) return -1;
  if (t >= tp.stats.totalTime) return tp.count - 1;
  let lo = 0, hi = tp.count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tp.tEnd[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Werkzeugposition zur Zeit t (interpoliert) */
function toolPosAt(t: number): { seg: number; pos: [number, number, number] } | null {
  const tp = props.toolpath;
  if (!tp || !tp.count) return null;
  const k = segmentAt(t);
  const t0 = k > 0 ? tp.tEnd[k - 1] : 0;
  const t1 = tp.tEnd[k];
  const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  const o = k * 6;
  return {
    seg: k,
    pos: [
      tp.pts[o] + (tp.pts[o + 3] - tp.pts[o]) * f,
      tp.pts[o + 1] + (tp.pts[o + 4] - tp.pts[o + 1]) * f,
      tp.pts[o + 2] + (tp.pts[o + 5] - tp.pts[o + 2]) * f,
    ],
  };
}

let lastEmittedLine = -1;
function emitLine(seg: number) {
  const tp = props.toolpath;
  const line = tp && seg >= 0 ? tp.line[seg] : -1;
  if (line !== lastEmittedLine) {
    lastEmittedLine = line;
    emit('playLine', line);
  }
}

function togglePlay() {
  if (!props.toolpath?.count) return;
  if (playing.value) {
    playing.value = false;
    return;
  }
  if (cursorT.value >= totalTime.value) {
    cursorT.value = 0;
    invalidateMaterial();
  }
  playing.value = true;
  lastFrame = performance.now();
  requestFrame();
}

function stepBlock(dir: 1 | -1) {
  const tp = props.toolpath;
  if (!tp?.count) return;
  playing.value = false;
  const t = shownT.value;
  const eps = 1e-9;
  if (dir > 0) {
    // bis zum Ende des nächsten noch nicht fertigen Satzes
    let k = segmentAt(t);
    if (tp.tEnd[k] <= t + eps) k++;
    if (k >= tp.count) return;
    const line = tp.line[k];
    while (k + 1 < tp.count && tp.line[k + 1] === line) k++;
    setTime(tp.tEnd[k]);
  } else {
    // an den Anfang des aktuellen Satzes = Ende des vorherigen
    let k = segmentAt(Math.max(0, t - eps));
    const line = tp.line[k];
    while (k > 0 && tp.line[k - 1] === line) k--;
    setTime(k > 0 ? tp.tEnd[k - 1] : 0);
  }
}

function setTime(t: number) {
  const back = t < cursorT.value;
  cursorT.value = Math.max(0, t);
  if (back) invalidateMaterial();
  emitLine(segmentAt(shownT.value));
  if (t < totalTime.value) followSpindle(segmentAt(shownT.value));
  dirty = true;
  requestFrame();
}

function jumpToEnd() {
  playing.value = false;
  cursorT.value = Number.POSITIVE_INFINITY;
  emit('playLine', -1);
  lastEmittedLine = -1;
  dirty = true;
  requestFrame();
}

/** Von außen: Simulation bis zum Ende der angegebenen Zeile */
function runToLine(line: number) {
  const tp = props.toolpath;
  if (!tp || line < 0 || line >= tp.lineCount) return;
  let k = tp.lineLast[line];
  for (let l = line; k < 0 && l >= 0; l--) k = tp.lineLast[l];
  playing.value = false;
  setTime(k >= 0 ? tp.tEnd[k] : 0);
}
defineExpose({ runToLine, fit });

const slider = computed({
  get: () => (totalTime.value ? Math.round((shownT.value / totalTime.value) * 1000) : 1000),
  set: (v: number) => {
    playing.value = false;
    setTime((v / 1000) * totalTime.value);
  },
});

// ---------------------------------------------------------------- Material

function invalidateMaterial() {
  matState.valid = false;
  dirty = true;
}

function materialSupported() {
  return showMaterial.value && (view.value === 'XZ' || view.value === 'XY' || (view.value === 'FACE' && isLathe.value));
}

function toolOf(num: number): { kind: string; diameter: number; corner_radius: number } | undefined {
  const t = props.tools.find((x) => x.number === num);
  if (t) return t;
  // nicht im Rüstplan: aus den Kommentaren geraten; sonst ein Werkzeug, das nur in Z auf der Drehmitte fährt, als Bohrer behandeln
  const g = props.toolpath?.tools.find((x) => x.number === num && x.guessed);
  return g ? { kind: g.kind, diameter: g.diameter, corner_radius: g.corner_radius ?? 0 } : undefined;
}

/** Drehen: je Segment geschätzt innen (1) oder außen (0) – für Werkzeuge ohne Angabe im Rüstplan */
let innerCache: { tp: unknown; inner: Uint8Array } | null = null;
function innerSegs(): Uint8Array {
  const tp = props.toolpath!;
  if (innerCache?.tp !== tp) innerCache = { tp, inner: innerToolUses(tp, SEG_RAPID, SEG_DWELL, SEGF_SUB) };
  return innerCache.inner;
}

/** Stirnseite: tiefste Stelle der axialen Fräsbahnen an der gezeigten Spindel (für die Grauabstufung) */
let faceDepthCache: { tp: unknown; key: string; depth: number } | null = null;
function faceDepth(): number {
  const tp = props.toolpath!;
  if (faceDepthCache?.tp === tp && faceDepthCache.key === spindle.value) return faceDepthCache.depth;
  // Durchbrüche zählen nicht mit, sonst wären flache Stellen neben einer Durchgangsbohrung nicht zu unterscheiden
  const len = Math.max(curStock().l, 0.1);
  let d = 0.1;
  for (let k = 0; k < tp.count; k++) {
    if (tp.type[k] === SEG_RAPID || (tp.flags[k] & (SEGF_MILL | SEGF_AXIAL)) !== (SEGF_MILL | SEGF_AXIAL) || !onSpindle(k)) continue;
    const z = -Math.min(tp.pts[k * 6 + 2], tp.pts[k * 6 + 5]);
    if (z < len - 0.01) d = Math.max(d, z);
  }
  faceDepthCache = { tp, key: spindle.value, depth: d };
  return d;
}

/** Abtrag der Segmente [from, to) in das Material-Canvas zeichnen */
function cutSegments(from: number, to: number, c = matCtx, mode: View = view.value, transform: (c: CanvasRenderingContext2D) => void = setWorldTransform,
  millSection = true) {
  const tp = props.toolpath;
  if (!tp || to <= from) return;
  transform(c);
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  c.strokeStyle = '#000';
  if (mode === 'XZ') {
    const BIG = 1e4;
    let path = new Path2D();
    let count = 0;
    const tr = subTransfer();
    for (let k = from; k < to; k++) {
      // an der Gegenspindel zuerst die Hauptspindel-Bearbeitung des übergebenen Teils (gewendet)
      const fromMain = !!tr && k < tr.first && !(tp.flags[k] & SEGF_SUB);
      if (tp.type[k] === SEG_RAPID || tp.type[k] === SEG_DWELL || (!fromMain && !onSpindle(k))) continue;
      const o = k * 6;
      // Fräsen/Bohren mit angetriebenem Werkzeug außerhalb der Drehmitte trägt nicht rotationssymmetrisch ab:
      // stirnseitig (Fräser in Z) wird der Schnitt in der Ebene Y=0 gezeigt, radial (Mantel) gar nicht
      if (tp.flags[k] & SEGF_MILL && (Math.hypot(tp.pts[o], tp.pts[o + 1]) > 0.01 || Math.hypot(tp.pts[o + 3], tp.pts[o + 4]) > 0.01)) {
        if (tp.flags[k] & SEGF_AXIAL && millSection) {
          const R = Math.max((toolOf(tp.tool[k])?.diameter || 6) / 2, 0.25);
          const [x0, y0, z0, x1, y1, z1] = tp.pts.subarray(o, o + 6);
          const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (R / 3)));
          for (let i = 0; i <= n; i++) {
            const f = i / n;
            const y = y0 + (y1 - y0) * f;
            if (Math.abs(y) >= R) continue;
            const x = x0 + (x1 - x0) * f;
            let z = z0 + (z1 - z0) * f;
            const h = Math.sqrt(R * R - y * y);
            // Fräser reicht von der Spitze bis vor die Stirnseite; gewendet (fromMain) zeigt die Seite nach -Z
            if (fromMain) { z = -z - tr!.len; path.rect(z - BIG, x - h, BIG, 2 * h); } else path.rect(z, x - h, BIG, 2 * h);
          }
          if (++count >= 400) { c.fill(path); path = new Path2D(); count = 0; }
        }
        continue;
      }
      let za = tp.pts[o + 2], zb = tp.pts[o + 5];
      const ra = tp.pts[o], rb = tp.pts[o + 3];
      if (fromMain) { za = -za - tr!.len; zb = -zb - tr!.len; }
      const tool = toolOf(tp.tool[k]);
      // Rüstplan-Eintrag mit Art (bei „Sonstiges“ wird wie ohne Eintrag aus der Bahn geschätzt)
      let planned = props.tools.some((t) => t.number === tp.tool[k] && t.kind !== 'other');
      // Werkzeug ohne Rüstplan-Eintrag, das (nahezu) auf der Drehmitte in Z fährt: Bohrer/Zentrierer – nicht als
      // Drehmeißel alles außen abtragen. Etwas Spiel, weil Bohrer oft mit kleinem Versatz programmiert sind (z. B. X0.5).
      const nearAxis = Math.abs(ra) < 0.6 && Math.abs(rb) < 0.6 && Math.abs(zb - za) > 0.01;
      let kind = planned ? tool!.kind : nearAxis ? 'drill' : tool?.kind && tool.kind !== 'other' ? tool.kind : '';
      // Bohrer laut Rüstplan, der außerhalb der Mitte dreht (Art falsch eingetragen): wie ohne Eintrag schätzen
      const offAxis = !(tp.flags[k] & SEGF_MILL) && Math.abs(ra) > 0.6 && Math.abs(rb) > 0.6;
      if (planned && offAxis && (kind === 'drill' || kind === 'tap')) { kind = ''; planned = false; }
      if (kind === 'drill' || kind === 'tap' || (kind === 'mill' && Math.abs(ra) < 0.01 && Math.abs(rb) < 0.01)) {
        const r = Math.max((tool?.diameter || 4) / 2, 0.5);
        path.rect(Math.min(za, zb), -r, Math.abs(zb - za), 2 * r);
      } else {
        // Schneidenbreite: Stechwerkzeug nach Breite (Ø-Feld), Bezug teileseitig, reicht also nach -Z;
        // Drehmeißel mit Spitze vorn (Breite aus dem Eckenradius) reicht nach +Z. Gewendet spiegelt sich die Richtung.
        let width = kind === 'grooving' && (tool?.diameter ?? 0) > 0
          ? -tool!.diameter
          : Math.max(2 * (tool?.corner_radius ?? 0.4), 0.4);
        if (fromMain) width = -width;
        // innen/außen: Bohrstange laut Rüstplan; ohne Rüstplan-Eintrag (und bei Gewindemeißeln, die beides können) aus der Bahn geschätzt
        const inner = kind === 'boring' || ((!planned || kind === 'threading') && kind !== 'grooving' && innerSegs()[k] === 1);
        for (const poly of turnCutPolygons(za, ra, zb, rb, width, inner, BIG)) {
          for (const sg of [1, -1]) {
            poly.forEach(([z, r], i) => (i ? path.lineTo(z, sg * r) : path.moveTo(z, sg * r)));
            path.closePath();
          }
        }
      }
      if (++count >= 400) { c.fill(path); path = new Path2D(); count = 0; }
    }
    c.fill(path);
  } else {
    // Fräsen von oben: Tiefe als Grauwert. "darken" behält immer die tiefste Stelle, egal in welcher Reihenfolge.
    // Drehmaschine, Ansicht Stirnseite: nur Fräser in Z (axial) an der gezeigten Spindel; Tiefe ab Stirnseite,
    // Grauwert über die tiefste Stelle gestreckt, durch geht es erst bei der Teilelänge
    const face = mode === 'FACE';
    const st0 = curStock();
    const thick = face ? Math.max(st0.l, 0.1) : Math.max(props.stock.t, 0.1);
    const shade = face ? faceDepth() : thick;
    const groups = new Map<string, { width: number; depth: number; path: Path2D }>();
    let prevKey = '';
    let prevEnd = -1;
    for (let k = from; k < to; k++) {
      if (tp.type[k] === SEG_RAPID || tp.type[k] === SEG_DWELL) { prevEnd = -1; continue; }
      if (face && ((tp.flags[k] & (SEGF_MILL | SEGF_AXIAL)) !== (SEGF_MILL | SEGF_AXIAL) || !onSpindle(k))) { prevEnd = -1; continue; }
      const o = k * 6;
      const z = Math.min(tp.pts[o + 2], tp.pts[o + 5]);
      if (z >= -0.001) { prevEnd = -1; continue; } // über dem Rohteil
      const width = Math.max(toolOf(tp.tool[k])?.diameter || 6, 0.5);
      const through = -z >= thick - 0.01;
      const bucket = through ? -1 : Math.min(31, Math.round((-z / shade) * 31));
      const key = `${width}|${bucket}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { width, depth: bucket, path: new Path2D() }));
      if (prevEnd !== k - 1 || prevKey !== key) g.path.moveTo(tp.pts[o], tp.pts[o + 1]);
      // Bohren in Blickrichtung ist in XY nur ein Punkt: minimal versetzen, sonst verwirft der Browser einen Pfad ohne Ausdehnung
      const dot = Math.abs(tp.pts[o + 3] - tp.pts[o]) + Math.abs(tp.pts[o + 4] - tp.pts[o + 1]) < 1e-6;
      g.path.lineTo(tp.pts[o + 3] + (dot ? 1e-3 : 0), tp.pts[o + 4]);
      prevEnd = k;
      prevKey = key;
    }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.save();
    const st = props.stock;
    c.beginPath();
    if (face) c.arc(0, 0, st0.d / 2, 0, Math.PI * 2);
    else c.rect(st.x0, st.y0, st.w, st.h);
    c.clip();
    for (const through of [false, true]) {
      c.globalCompositeOperation = through ? 'destination-out' : 'darken';
      for (const g of groups.values()) {
        if ((g.depth < 0) !== through) continue;
        // hell (oben) -> dunkel (tief)
        const l = Math.round(face ? 74 - (g.depth / 31) * 34 : 78 - (g.depth / 31) * 55);
        c.strokeStyle = through ? '#000' : `hsl(215 20% ${l}%)`;
        c.lineWidth = g.width;
        c.stroke(g.path);
      }
    }
    c.restore();
  }
  c.globalCompositeOperation = 'source-over';
}

/** Zwischengespeichertes Bild (mit evtl. anderer Kamera gerechnet) passend zur aktuellen Kamera zeichnen */
function drawCached(c: CanvasRenderingContext2D, img: HTMLCanvasElement, st: { scale: number; cu: number; cv: number }) {
  if (!img.width || !img.height) return; // z. B. beim Drucken ausgeblendet
  const k = scale / st.scale;
  c.setTransform(dpr * k, 0, 0, dpr * k,
    dpr * (W / 2 - (W / 2 + (cu - st.cu) * st.scale) * k),
    dpr * (H / 2 - (H / 2 - (cv - st.cv) * st.scale) * k));
  c.drawImage(img, 0, 0, W, H);
}

function renderPaths(doneChunk: number, split: number) {
  const key = `${buildId}|${spindle.value}|${view.value}|${showRapid.value}|${showFeed.value}|${doneChunk}|${split}|${W}x${H}x${dpr}`;
  const fresh = pathState.valid && pathState.key === key && pathState.scale === scale && pathState.cu === cu && pathState.cv === cv;
  if (fresh) return;
  // Beim Ziehen/Zoomen das alte Bild weiterverwenden (wird skaliert), neu gerechnet wird danach
  if (interacting && pathState.valid && pathState.key === key) return;
  if (pathCanvas.width !== W * dpr || pathCanvas.height !== H * dpr) {
    pathCanvas.width = W * dpr;
    pathCanvas.height = H * dpr;
  }
  const c = pathCtx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, pathCanvas.width, pathCanvas.height);
  setWorldTransform(c);
  c.lineJoin = 'round';
  const px = 1 / scale;
  chunks.forEach((ch, i) => {
    if (i === split) return;
    drawChunk(c, ch, i < doneChunk ? 1 : 0.18, px);
  });
  pathState = { key, scale, cu, cv, valid: true };
}

function renderMaterial(upto: number) {
  if (!matState.valid || matState.scale !== scale || matState.cu !== cu || matState.cv !== cv || matState.view !== view.value + spindle.value
      || upto < matState.upto || matCanvas.width !== W * dpr || matCanvas.height !== H * dpr) {
    if (matCanvas.width !== W * dpr || matCanvas.height !== H * dpr) {
      matCanvas.width = W * dpr;
      matCanvas.height = H * dpr;
    }
    const c = matCtx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, matCanvas.width, matCanvas.height);
    setWorldTransform(c);
    c.fillStyle = view.value === 'XZ' ? '#94a3b8' : 'hsl(215 20% 82%)';
    const s = curStock();
    const tr = view.value === 'XZ' ? subTransfer() : null;
    // abgestochenes Teil: Rohteil inkl. Planzugabe, gewendet; der Abtrag der Hauptspindel folgt in cutSegments
    if (tr) c.fillRect(-tr.len - (props.stock.f || 0), -s.d / 2, tr.len + (props.stock.f || 0), s.d);
    else if (view.value === 'XZ') c.fillRect(-s.l, -s.d / 2, s.l + (s.f || 0), s.d);
    else if (view.value === 'FACE') { c.beginPath(); c.arc(0, 0, s.d / 2, 0, Math.PI * 2); c.fill(); }
    else c.fillRect(s.x0, s.y0, s.w, s.h);
    matState = { scale, cu, cv, upto: 0, valid: true, view: view.value + spindle.value };
  }
  if (upto > matState.upto) {
    cutSegments(matState.upto, upto);
    matState.upto = upto;
  }
}


// ---------------------------------------------------------------- Materialabtrag 3D

/** Fräser in Z außerhalb der Drehmitte an der gezeigten Spindel (Stirnseite) – dann Höhenfeld statt Drehkörper */
function axialOffCenter(k: number) {
  const tp = props.toolpath!;
  if ((tp.flags[k] & (SEGF_MILL | SEGF_AXIAL)) !== (SEGF_MILL | SEGF_AXIAL) || tp.type[k] === SEG_RAPID || tp.type[k] === SEG_DWELL) return false;
  const o = k * 6;
  return Math.hypot(tp.pts[o], tp.pts[o + 1]) > 0.01 || Math.hypot(tp.pts[o + 3], tp.pts[o + 4]) > 0.01;
}

function invalidate3d() {
  tpVersion++;
  m3 = null;
  matLayer.solid = null;
  matLayer.version++;
}

/** Achsschnitt-Bild in festen Weltkoordinaten (Pixel: z nach rechts, r nach oben, Zeile 0 = größter Radius) */
function profTransform(c: CanvasRenderingContext2D) {
  const p = m3!.prof!;
  c.setTransform(1 / p.res, 0, 0, -1 / p.res, -p.z0 / p.res, p.r0 / p.res);
}

function profImage(): ProfileImage {
  const p = m3!.prof!;
  const data = profCtx.getImageData(0, 0, p.w, p.h).data;
  const v = new Float32Array(p.w * p.h);
  for (let i = 0; i < v.length; i++) v[i] = data[i * 4 + 3] / 255;
  return { ...p, v };
}

/** Abtrag bis Segment `upto` als Volumen für die 3D-Ansicht; false = (noch) nichts zu zeigen */
function material3d(upto: number): boolean {
  const tp = props.toolpath!;
  const s = curStock();
  const key = `${tpVersion}|${spindle.value}|${JSON.stringify(props.stock)}`;
  if (!m3 || m3.key !== key || upto < m3.upto) {
    const lathe = isLathe.value;
    let mode: 'revolve' | 'height' | 'mill' = 'mill';
    let prof: { z0: number; r0: number; res: number; w: number; h: number } | null = null;
    if (lathe) {
      mode = 'revolve';
      for (let k = 0; k < tp.count; k++) if (onSpindle(k) && axialOffCenter(k)) { mode = 'height'; break; }
      const R = s.d / 2;
      const tr = subTransfer();
      const zLo = tr ? -tr.len - (props.stock.f || 0) : -s.l, zHi = tr ? 0 : s.f || 0;
      const z0 = zLo - 2, len = zHi + 2 - z0;
      let res = Math.max(Math.max(len, R) / 900, 0.02);
      const r0 = R + 1;
      const w = Math.ceil(len / res), h = Math.ceil((r0 + 3 * res) / res);
      prof = { z0, r0, res, w, h };
      profCanvas.width = w;
      profCanvas.height = h;
      profCtx.setTransform(1, 0, 0, 1, 0, 0);
      profCtx.clearRect(0, 0, w, h);
      m3 = { key, mode, upto: 0, prof, hf: null, mesh: null, meshUpto: -1, profChanged: true, at: 0, rot: '' };
      profTransform(profCtx);
      profCtx.globalCompositeOperation = 'source-over';
      profCtx.fillStyle = '#000';
      profCtx.fillRect(zLo, -R, zHi - zLo, 2 * R);
      res = 0;
    } else {
      const b = stockBounds();
      m3 = { key, mode, upto: 0, prof: null, hf: Heightfield.box(b.min[0], b.min[1], b.max[0] - b.min[0], b.max[1] - b.min[1], 0, -Math.max(props.stock.t, 0.1)),
        mesh: null, meshUpto: -1, profChanged: false, at: 0, rot: '' };
    }
    mat3Note.value = mode === 'height'
      ? 'Abtrag in 3D: Drehkontur und Fräsen von der Stirnseite. Einstiche hinter Absätzen und Fräsen am Mantel erscheinen hier nicht – dafür die Ansichten „Drehen“ und „Mantel“.'
      : mode === 'revolve' ? 'Abtrag in 3D: Drehkontur, rotiert (wie in „Drehen X/Z“).' : 'Abtrag in 3D: von oben gefräst (2,5D), ohne Hinterschnitte.';
  }
  const st = m3;
  if (upto > st.upto) {
    if (st.prof) {
      // Drehkontur: nur ändern, wenn im neuen Abschnitt auch gedreht/gebohrt wird
      let turns = false;
      for (let k = st.upto; k < upto && !turns; k++) {
        if (tp.type[k] === SEG_RAPID || tp.type[k] === SEG_DWELL) continue;
        if (!(tp.flags[k] & SEGF_MILL) || !axialOffCenter(k)) turns = true;
      }
      if (turns) {
        cutSegments(st.upto, upto, profCtx, 'XZ', profTransform, false);
        st.profChanged = true;
      }
    }
    if (st.mode === 'mill') {
      for (let k = st.upto; k < upto; k++) millCut(st.hf!, k);
    } else if (st.mode === 'height' && st.hf && !st.profChanged) {
      for (let k = st.upto; k < upto; k++) if (onSpindle(k) && axialOffCenter(k)) millCut(st.hf, k);
    }
    st.upto = upto;
  }
  // Netz neu: höchstens alle 200 ms (beim Abspielen), danach noch einmal mit dem Endstand
  const now = performance.now();
  if (st.meshUpto !== st.upto || !st.mesh) {
    if (st.mesh && now - st.at < 200) {
      clearTimeout(m3Timer);
      m3Timer = window.setTimeout(() => { dirty = true; requestFrame(); }, 210 - (now - st.at));
    } else {
      if (st.mode === 'revolve') {
        st.mesh = revolve(profileContours(profImage()), 72);
      } else if (st.mode === 'height') {
        if (st.profChanged || !st.hf) {
          // Drehkontur geändert: Höhenfeld aus der Kontur neu, Fräsbahnen bis hier erneut abziehen
          st.hf = Heightfield.disc(s.d / 2, profileExtents(profImage()));
          for (let k = 0; k < st.upto; k++) if (onSpindle(k) && axialOffCenter(k)) millCut(st.hf, k);
          st.profChanged = false;
        }
        st.mesh = st.hf.mesh();
      } else {
        st.mesh = st.hf!.mesh();
      }
      st.meshUpto = st.upto;
      st.at = now;
      st.rot = '';
    }
  }
  // in Ansichtskoordinaten (bei jeder Drehung der Ansicht neu)
  const rk = rot.join();
  if (st.mesh && st.rot !== rk) {
    const T = st.mesh.tris, N = st.mesh.normals, E = st.mesh.edges;
    const t = new Float32Array(T.length), n = new Float32Array(N.length), ed = new Float32Array(E.length);
    for (let i = 0; i < E.length; i += 3) {
      const a = view3(E[i], E[i + 1], E[i + 2]);
      ed[i] = a[0]; ed[i + 1] = a[1]; ed[i + 2] = a[2];
    }
    for (let i = 0; i < T.length; i += 3) {
      const a = view3(T[i], T[i + 1], T[i + 2]);
      t[i] = a[0]; t[i + 1] = a[1]; t[i + 2] = a[2];
      const b = view3(N[i], N[i + 1], N[i + 2]);
      n[i] = b[0]; n[i + 1] = b[1]; n[i + 2] = b[2];
    }
    matLayer.solid = { tris: t, edges: ed, normals: n, shade: st.mesh.shade };
    matLayer.size = Math.max(s.d || 0, s.l || 0, props.stock.w || 0, props.stock.h || 0, 1);
    matLayer.version++;
    st.rot = rk;
  }
  return !!matLayer.solid;
}

/** Fräsbahn k ins Höhenfeld (Fräser mit flacher Stirn im Durchmesser laut Rüstplan) */
function millCut(hf: Heightfield, k: number) {
  const tp = props.toolpath!;
  if (tp.type[k] === SEG_RAPID || tp.type[k] === SEG_DWELL) return;
  const o = k * 6;
  const R = Math.max((toolOf(tp.tool[k])?.diameter || 6) / 2, 0.25);
  hf.cut(tp.pts[o], tp.pts[o + 1], tp.pts[o + 2], tp.pts[o + 3], tp.pts[o + 4], tp.pts[o + 5], R);
}

// ---------------------------------------------------------------- Zeichnen

function requestFrame() {
  if (!raf) raf = requestAnimationFrame(frame);
}

function frame(now: number) {
  raf = 0;
  if (playing.value) {
    const dt = Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    cursorT.value = Math.min(cursorT.value + dt * speed.value, totalTime.value);
    if (cursorT.value >= totalTime.value) playing.value = false;
    dirty = true;
  }
  if (dirty) draw();
  if (playing.value) requestFrame();
}

function draw() {
  dirty = false;
  const c = ctx;
  if (!c) return;
  const tp = props.toolpath;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#0f172a';
  c.fillRect(0, 0, W, H);
  drawGrid(c);

  const done = cursorT.value >= totalTime.value;
  const at = tp && tp.count ? toolPosAt(shownT.value) : null;
  const doneSeg = done ? (tp?.count ?? 0) : at ? at.seg : 0;
  if (playing.value && at) {
    emitLine(at.seg);
    followSpindle(at.seg);
  }

  // Rohteil
  const s = curStock();
  setWorldTransform(c);
  const px = 1 / scale;
  if (view.value === 'XZ') {
    c.fillStyle = 'rgba(148,163,184,0.10)';
    c.fillRect(-s.l, -s.d / 2, s.l + (s.f || 0), s.d);
  }
  if (materialSupported() && tp) {
    if (!interacting) renderMaterial(doneSeg);
    if (matState.valid) {
      // Material-Canvas wurde evtl. mit anderer Kamera gerechnet -> umrechnen (beim Ziehen)
      c.globalAlpha = view.value === 'XZ' ? 0.85 : 0.75;
      drawCached(c, matCanvas, matState);
      c.globalAlpha = 1;
      setWorldTransform(c);
    }
  }
  drawStockOutline(c, px);
  // 3D mit Abtrag: Werkstück als Volumen, Fertigteil als Kanten darüber
  if (view.value === 'ISO' && showMaterial.value && tp && material3d(doneSeg) && drawLayer(c, matLayer, 1)) drawPart(c, px);
  else if (!drawLayer(c, partLayer)) drawPart(c, px);

  if (tp && tp.count) {
    c.lineJoin = 'round';
    // Fertige und offene Blöcke kommen aus dem Zwischenspeicher, nur der angeschnittene Block wird live gezeichnet
    const doneChunk = Math.floor(doneSeg / CHUNK);
    const split = doneSeg % CHUNK !== 0 && doneChunk < chunks.length ? doneChunk : -1;
    renderPaths(doneChunk, split);
    drawCached(c, pathCanvas, pathState);
    setWorldTransform(c);
    if (split >= 0) {
      const ch = chunks[split];
      drawChunk(c, buildPaths(ch.start, doneSeg), 1, px);
      drawChunk(c, buildPaths(doneSeg, ch.end), 0.18, px);
    }
    // Zeile unter dem Editor-Cursor hervorheben
    const line = props.cursorLine;
    if (line >= 0 && line < tp.lineCount && tp.lineFirst[line] >= 0) {
      const hp = new Path2D();
      for (let k = tp.lineFirst[line]; k <= tp.lineLast[line]; k++) {
        if (tp.line[k] !== line) continue;
        const o = k * 4;
        hp.moveTo(proj[o], proj[o + 1]);
        hp.lineTo(proj[o + 2], proj[o + 3]);
      }
      c.strokeStyle = '#fde047';
      c.lineWidth = 4 * px;
      c.setLineDash([]);
      c.globalAlpha = 0.9;
      c.stroke(hp);
      c.globalAlpha = 1;
    }
    if (view.value === 'XZ') {
      // Mittellinie
      c.strokeStyle = 'rgba(226,232,240,0.35)';
      c.lineWidth = px;
      c.setLineDash([12 * px, 4 * px, 2 * px, 4 * px]);
      const [u0] = toWorld(0, 0), [u1] = toWorld(W, 0);
      c.beginPath(); c.moveTo(u0, 0); c.lineTo(u1, 0); c.stroke();
      c.setLineDash([]);
    }
    if (view.value === 'XZ' && hasSub.value && spindle.value === 'main') drawSubChuck(c, px);
    if (at && onSpindle(at.seg)) drawTool(c, at.pos, tp.tool[at.seg], px, tp.flags[at.seg]);
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (tp && at) drawReadout(c, at.pos);
  drawAxes(c);
}

/** Achsenkreuz unten rechts (wie im Model Viewer): wohin X/Y/Z in der aktuellen Ansicht zeigen */
const AXES = [
  { name: 'X', dir: [1, 0, 0], color: '#ef4444' },
  { name: 'Y', dir: [0, 1, 0], color: '#22c55e' },
  { name: 'Z', dir: [0, 0, 1], color: '#3b82f6' },
] as const;
function drawAxes(c: CanvasRenderingContext2D) {
  if (view.value === 'MANTLE') return; // abgewickelt: keine echten Achsen
  const L = 28, cx = W - 52, cy = H - 100;
  const axes = AXES.flatMap((a) => {
    // Drehen ohne C/Y-Achse (Seitenansicht XZ, Stirnseite): Y kommt nicht vor
    if (a.name === 'Y' && view.value === 'XZ') return [];
    let u: number, v: number, w = 0;
    if (view.value === 'ISO') [u, v, w] = view3(a.dir[0], a.dir[1], a.dir[2]);
    else [u, v] = project(a.dir[0], a.dir[1], a.dir[2]);
    if (Math.hypot(u, v) < 1e-6 && view.value !== 'ISO') return []; // zeigt in den Bildschirm
    return [{ ...a, x: u * L, y: -v * L, depth: w }];
  }).sort((p, q) => p.depth - q.depth);
  c.save();
  c.lineCap = 'round';
  c.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#334155'; c.strokeStyle = '#64748b'; c.lineWidth = 1;
  c.beginPath(); c.arc(cx, cy, 5, 0, Math.PI * 2); c.fill(); c.stroke();
  for (const a of axes) {
    const k = (L + 9) / L;
    c.globalAlpha = a.depth < -0.3 ? 0.45 : 1;
    c.strokeStyle = a.color; c.lineWidth = 3;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + a.x, cy + a.y); c.stroke();
    c.fillStyle = a.color;
    c.beginPath(); c.arc(cx + a.x * k, cy + a.y * k, 7, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff';
    c.fillText(a.name, cx + a.x * k, cy + a.y * k + 0.5);
  }
  c.restore();
}

function drawChunk(c: CanvasRenderingContext2D, ch: { rapid: Path2D; feed: Map<number, Path2D> }, alpha: number, px: number) {
  c.globalAlpha = alpha;
  if (showRapid.value) {
    c.strokeStyle = '#f87171';
    c.lineWidth = px;
    c.setLineDash([5 * px, 4 * px]);
    c.stroke(ch.rapid);
    c.setLineDash([]);
  }
  c.lineWidth = 1.6 * px;
  if (showFeed.value) for (const [tool, p] of ch.feed) {
    c.strokeStyle = toolColors.get(tool) ?? PALETTE[0];
    c.stroke(p);
  }
  c.globalAlpha = 1;
}

function drawStockOutline(c: CanvasRenderingContext2D, px: number) {
  const s = curStock();
  c.strokeStyle = 'rgba(203,213,225,0.55)';
  c.lineWidth = px;
  c.setLineDash([]);
  if (view.value === 'XZ') {
    c.strokeRect(-s.l, -s.d / 2, s.l + (s.f || 0), s.d);
    // Spannfutter andeuten
    c.fillStyle = 'rgba(100,116,139,0.6)';
    const jaw = Math.max(s.d * 0.18, 4);
    c.fillRect(-s.l - 12, s.d / 2 - 0.1, 14, jaw);
    c.fillRect(-s.l - 12, -s.d / 2 + 0.1 - jaw, 14, jaw);
    return;
  }
  if (isLathe.value) {
    drawLatheStock(c, px);
    return;
  }
  const b = stockBounds();
  const corners: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    corners.push(project(i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]));
  }
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  c.beginPath();
  for (const [a, e] of edges) {
    c.moveTo(corners[a][0], corners[a][1]);
    c.lineTo(corners[e][0], corners[e][1]);
  }
  c.stroke();
  // Werkstücknullpunkt
  const [u, v] = project(0, 0, 0);
  c.strokeStyle = '#e2e8f0';
  c.beginPath();
  c.arc(u, v, 4 * px, 0, Math.PI * 2);
  c.moveTo(u - 7 * px, v); c.lineTo(u + 7 * px, v);
  c.moveTo(u, v - 7 * px); c.lineTo(u, v + 7 * px);
  c.stroke();
}

/** Lage der Gegenspindel (Futterstirnseite in Z) zur Simulationszeit */
function subPosAt(t: number): number | null {
  const m = props.toolpath?.subMoves;
  if (!m?.length) return null;
  let z: number | null = null;
  for (let i = 0; i < m.length; i += 4) {
    if (m[i] > t) break;
    const f = m[i + 1] > m[i] ? Math.min(1, (t - m[i]) / (m[i + 1] - m[i])) : 1;
    z = m[i + 2] + (m[i + 3] - m[i + 2]) * f;
  }
  return z === null || Number.isNaN(z) ? null : z;
}

/** Gegenspindelfutter in der Drehansicht der Hauptspindel */
function drawSubChuck(c: CanvasRenderingContext2D, px: number) {
  const z = subPosAt(shownT.value);
  if (z === null) return;
  // Lage nur zeichnen, wenn sie zum Werkstückkoordinatensystem passt. Viele Maschinen (z. B. Tsugami: A-500) geben
  // die Gegenspindel in Maschinenkoordinaten an – dann lieber kein Futter als eines an falscher Stelle.
  const l = props.stock.l || 100;
  if (z < -(l + 50) || z > l + 300) return;
  const r = props.stock.d / 2;
  const jaw = Math.max(props.stock.d * 0.18, 4);
  c.fillStyle = 'rgba(56,189,248,0.35)';
  c.strokeStyle = 'rgba(125,211,252,0.8)';
  c.lineWidth = px;
  c.setLineDash([]);
  for (const sg of [1, -1]) {
    const y0 = sg > 0 ? r : -r - jaw;
    c.fillRect(z, y0, 14, jaw);
    c.strokeRect(z, y0, 14, jaw);
  }
  c.beginPath();
  c.moveTo(z, -r - jaw - 4 * px); c.lineTo(z, r + jaw + 4 * px);
  c.stroke();
  c.save();
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const [sx, sy] = toScreen(z, r + jaw);
  c.fillStyle = 'rgba(125,211,252,0.9)';
  c.font = '11px ui-monospace, monospace';
  c.fillText('Gegenspindel', sx + 2, sy - 6);
  c.restore();
}

/** Beim Abspielen/Schrittweise automatisch die Spindel des aktuellen Satzes zeigen */
function followSpindle(seg: number) {
  const tp = props.toolpath;
  if (!hasSub.value || !tp || seg < 0 || seg >= tp.count) return;
  const want = tp.flags[seg] & SEGF_SUB ? 'sub' : 'main';
  if (want !== spindle.value) spindle.value = want;
}

/** Rohteil (Zylinder) in Stirn-, Mantel- und 3D-Ansicht */
function drawLatheStock(c: CanvasRenderingContext2D, px: number) {
  const s = curStock();
  const r = s.d / 2;
  const z0 = -s.l, z1 = s.f || 0;
  c.beginPath();
  if (view.value === 'FACE') {
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.moveTo(-r - 6 * px, 0); c.lineTo(r + 6 * px, 0);
    c.moveTo(0, -r - 6 * px); c.lineTo(0, r + 6 * px);
  } else if (view.value === 'MANTLE') {
    const h = Math.PI * mantleR();
    c.rect(z0, -h, z1 - z0, 2 * h);
  } else {
    // 3D: Stirnkreise und vier Mantellinien
    for (const z of [z0, z1]) {
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const [u, v] = project(r * Math.cos(a), r * Math.sin(a), z);
        if (i) c.lineTo(u, v); else c.moveTo(u, v);
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const [ua, va] = project(r * Math.cos(a), r * Math.sin(a), z0);
      const [ub, vb] = project(r * Math.cos(a), r * Math.sin(a), z1);
      c.moveTo(ua, va); c.lineTo(ub, vb);
    }
    const [ax0, ay0] = project(0, 0, z0 - 10), [ax1, ay1] = project(0, 0, z1 + 10);
    c.stroke();
    c.beginPath();
    c.setLineDash([12 * px, 4 * px, 2 * px, 4 * px]);
    c.moveTo(ax0, ay0); c.lineTo(ax1, ay1);
  }
  c.stroke();
  c.setLineDash([]);
  // Winkelangaben (C) als Text in Bildschirmkoordinaten
  if (view.value === 'FACE' || view.value === 'MANTLE') {
    const marks: [number, number, string][] = view.value === 'FACE'
      ? [[r, 0, 'C0'], [0, r, 'C90'], [-r, 0, 'C180'], [0, -r, 'C270']]
      : [-180, -90, 0, 90, 180].map((d) => [z1, (d / 180) * Math.PI * mantleR(), `C${d}`] as [number, number, string]);
    if (view.value === 'MANTLE') {
      c.strokeStyle = 'rgba(203,213,225,0.18)';
      c.beginPath();
      for (const [, v] of marks) { c.moveTo(z0, v); c.lineTo(z1, v); }
      c.stroke();
    }
    c.save();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = 'rgba(203,213,225,0.75)';
    c.font = '11px ui-monospace, monospace';
    for (const [u, v, t] of marks) {
      const [sx, sy] = toScreen(u, v);
      c.fillText(t, sx + 5, sy - 4);
    }
    c.restore();
  }
}

function drawTool(c: CanvasRenderingContext2D, p: [number, number, number], toolNum: number, px: number, flags = 0) {
  const axial = isLathe.value && (flags & (SEGF_MILL | SEGF_AXIAL)) === (SEGF_MILL | SEGF_AXIAL);
  const [u, v] = project(p[0], p[1], p[2], axial);
  const tool = toolOf(toolNum);
  c.setLineDash([]);
  c.fillStyle = '#f97316';
  c.strokeStyle = '#fff7ed';
  c.lineWidth = 1.5 * px;
  if (view.value === 'XZ' && axial) {
    // Fräser in Z von der Seite: Schneide an der Spitze, Schaft nach +Z (aus dem Teil heraus)
    const r = Math.max((tool?.diameter || 6) / 2, 3 * px);
    c.globalAlpha = 0.5;
    c.fillRect(u, v - r, Math.max(3 * r, 20 * px), 2 * r);
    c.globalAlpha = 1;
    c.strokeRect(u, v - r, Math.max(3 * r, 20 * px), 2 * r);
  } else if (view.value === 'XZ') {
    // Schneidplatte als kleines Dreieck nach außen
    const sz = 6 * px;
    c.beginPath();
    c.moveTo(u, v);
    c.lineTo(u + sz * 0.6, v + sz * 1.8);
    c.lineTo(u + sz * 2, v + sz * 1.2);
    c.closePath();
    c.fill();
    c.stroke();
  } else if (isLathe.value && view.value === 'FACE' && (flags & SEGF_AXIAL)) {
    // Fräser in Z von vorn gesehen: Kreis in Werkzeuggröße
    const r = Math.max((tool?.diameter || 6) / 2, 3 * px);
    c.globalAlpha = 0.5;
    c.beginPath(); c.arc(u, v, r, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1;
    c.stroke();
  } else if (isLathe.value) {
    c.beginPath(); c.arc(u, v, 4 * px, 0, Math.PI * 2); c.fill(); c.stroke();
  } else {
    const r = Math.max((tool?.diameter || 6) / 2, 3 * px);
    if (view.value === 'XY') {
      c.globalAlpha = 0.5;
      c.beginPath(); c.arc(u, v, r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
      c.stroke();
    } else if (view.value === 'ISO') {
      c.beginPath(); c.arc(u, v, 4 * px, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(u, v); c.lineTo(u + 40 * px * rot[2], v + 40 * px * rot[5]); c.stroke();
    } else {
      c.globalAlpha = 0.6;
      c.fillRect(u - r, v, 2 * r, 30);
      c.globalAlpha = 1;
      c.strokeRect(u - r, v, 2 * r, 30);
    }
  }
}

function drawGrid(c: CanvasRenderingContext2D) {
  // Raster mit "runder" Teilung abhängig vom Zoom
  const target = 60 / scale;
  const pow = Math.pow(10, Math.floor(Math.log10(target)));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= target) ?? pow * 10;
  const [u0, v1] = toWorld(0, 0);
  const [u1, v0] = toWorld(W, H);
  c.strokeStyle = 'rgba(148,163,184,0.08)';
  c.lineWidth = 1;
  c.beginPath();
  for (let u = Math.ceil(u0 / step) * step; u <= u1; u += step) {
    const [x] = toScreen(u, 0);
    c.moveTo(Math.round(x) + 0.5, 0); c.lineTo(Math.round(x) + 0.5, H);
  }
  for (let v = Math.ceil(v0 / step) * step; v <= v1; v += step) {
    const [, y] = toScreen(0, v);
    c.moveTo(0, Math.round(y) + 0.5); c.lineTo(W, Math.round(y) + 0.5);
  }
  c.stroke();
  // Maßstab
  c.fillStyle = 'rgba(203,213,225,0.7)';
  c.font = '11px ui-monospace, monospace';
  c.fillText(`Raster ${step >= 1 ? step : step.toFixed(2)} mm`, 10, 18);
}

function drawReadout(c: CanvasRenderingContext2D, p: [number, number, number]) {
  const tp = props.toolpath!;
  const lathe = isLathe.value;
  const r = tp.hasMill ? Math.hypot(p[0], p[1]) : p[0];
  const x = lathe && tp.diameterMode ? r * 2 : r;
  const cDeg = Math.atan2(p[1], p[0]) * 180 / Math.PI;
  const text = lathe
    ? tp.hasMill
      ? `X ${x.toFixed(3)}   Z ${p[2].toFixed(3)}   C ${(Math.abs(cDeg) < 5e-4 ? 0 : cDeg).toFixed(3)}`
      : `X ${x.toFixed(3)}   Z ${p[2].toFixed(3)}`
    : `X ${p[0].toFixed(3)}   Y ${p[1].toFixed(3)}   Z ${p[2].toFixed(3)}`;
  c.font = '12px ui-monospace, monospace';
  const w = c.measureText(text).width + 16;
  c.fillStyle = 'rgba(15,23,42,0.8)';
  c.fillRect(W - w - 10, 8, w, 22);
  c.fillStyle = '#e2e8f0';
  c.fillText(text, W - w - 2, 23);
}

// ---------------------------------------------------------------- Maus & Touch

let drag: { x: number; y: number; moved: boolean; rotate: boolean } | null = null;
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;

function endInteractionSoon() {
  clearTimeout(matTimer);
  matTimer = window.setTimeout(() => {
    interacting = false;
    dirty = true;
    requestFrame();
  }, 160);
}

function onPointerDown(e: PointerEvent) {
  canvas.value?.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
  }
  drag = { x: e.offsetX, y: e.offsetY, moved: false, rotate: view.value === 'ISO' && e.button === 0 && !e.shiftKey };
}

function onPointerMove(e: PointerEvent) {
  if (!drag) return;
  const prev = pointers.get(e.pointerId);
  pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinchDist);
    pinchDist = d;
    drag.moved = true;
    return;
  }
  const dx = e.offsetX - (prev?.x ?? drag.x), dy = e.offsetY - (prev?.y ?? drag.y);
  if (Math.abs(e.offsetX - drag.x) + Math.abs(e.offsetY - drag.y) > 3) drag.moved = true;
  if (!drag.moved) return;
  interacting = true;
  if (drag.rotate) {
    rotateView(dx * 0.01, dy * 0.01);
    rebuild();
  } else {
    cu -= dx / scale;
    cv += dy / scale;
  }
  dirty = true;
  requestFrame();
  endInteractionSoon();
}

function onPointerUp(e: PointerEvent) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchDist = 0;
  if (drag && !drag.moved && pointers.size === 0) pick(e.offsetX, e.offsetY);
  if (pointers.size === 0) drag = null;
}

function zoomAt(sx: number, sy: number, factor: number) {
  const [u, v] = toWorld(sx, sy);
  scale = Math.min(Math.max(scale * factor, 0.02), 2000);
  const [u2, v2] = toWorld(sx, sy);
  cu += u - u2;
  cv += v - v2;
  interacting = true;
  dirty = true;
  requestFrame();
  endInteractionSoon();
}

function onWheel(e: WheelEvent) {
  e.preventDefault();
  zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015));
}

/** Klick auf den Pfad: nächstes Segment suchen und Zeile im Editor anspringen */
function pick(sx: number, sy: number) {
  const tp = props.toolpath;
  if (!tp) return;
  const [u, v] = toWorld(sx, sy);
  const tol = 8 / scale;
  let best = -1, bestD = tol * tol;
  for (let k = 0; k < tp.count; k++) {
    if (!(tp.type[k] === SEG_RAPID ? showRapid.value : showFeed.value)) continue;
    const o = k * 4;
    const ax = proj[o], ay = proj[o + 1], bx = proj[o + 2], by = proj[o + 3];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((u - ax) * dx + (v - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = ax + dx * t - u, ey = ay + dy * t - v;
    const d = ex * ex + ey * ey;
    if (d < bestD) { bestD = d; best = k; }
  }
  if (best >= 0) emit('pick', tp.line[best]);
}

function onKey(e: KeyboardEvent) {
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stepBlock(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); stepBlock(-1); }
}

// ---------------------------------------------------------------- Lebenszyklus

let ro: ResizeObserver | null = null;

function resize() {
  const el = wrap.value, cv2 = canvas.value;
  if (!el || !cv2) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = el.clientWidth;
  H = el.clientHeight;
  cv2.width = Math.round(W * dpr);
  cv2.height = Math.round(H * dpr);
  cv2.style.width = `${W}px`;
  cv2.style.height = `${H}px`;
  if (needsFit && props.toolpath) fit();
  invalidateMaterial();
  dirty = true;
  requestFrame();
}

onMounted(() => {
  ctx = canvas.value!.getContext('2d');
  ro = new ResizeObserver(resize);
  ro.observe(wrap.value!);
  resize();
});
onBeforeUnmount(() => {
  ro?.disconnect();
  cancelAnimationFrame(raf);
  clearTimeout(matTimer);
  clearTimeout(m3Timer);
});

watch(() => props.toolpath, (tp, old) => {
  invalidate3d();
  rebuild();
  if (!old || needsFit) fit();
  if (cursorT.value > (tp?.stats.totalTime ?? 0)) cursorT.value = Number.POSITIVE_INFINITY;
  invalidateMaterial();
  requestFrame();
});
watch(spindle, () => {
  invalidate3d();
  rebuild();
  fit();
  invalidateMaterial();
  requestFrame();
});
watch(view, () => {
  rebuild();
  fit();
  requestFrame();
});
watch(() => props.stock, () => { invalidate3d(); invalidateMaterial(); requestFrame(); }, { deep: true });
watch(() => props.part, (g, old) => {
  buildPart();
  // erstes Laden: Modell mit ins Bild nehmen
  if (g && !old) fit();
  dirty = true;
  requestFrame();
});
watch(() => props.tools, () => { invalidate3d(); invalidateMaterial(); requestFrame(); }, { deep: true });
watch(showMaterial, () => { invalidateMaterial(); requestFrame(); });
watch(showSolid, () => { buildSolid(); dirty = true; requestFrame(); });
watch([() => props.cursorLine, showRapid, showFeed], () => {
  dirty = true;
  requestFrame();
});
</script>

<template>
  <div class="relative w-full h-full select-none bg-slate-900 outline-none" tabindex="0" @keydown="onKey">
    <div ref="wrap" class="absolute inset-0">
      <canvas
        ref="canvas"
        class="block touch-none cursor-crosshair"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @wheel="onWheel"
        @dblclick="fit"
        @contextmenu.prevent
      ></canvas>
    </div>

    <!-- Ansicht & Optionen -->
    <div class="absolute top-9 left-2 right-2 flex flex-wrap items-center gap-1.5 pointer-events-none">
      <div class="flex bg-slate-800/90 rounded-lg p-0.5 pointer-events-auto border border-slate-700">
        <button
          v-for="v in views" :key="v.id" @click="view = v.id"
          class="px-2.5 py-1 text-xs font-semibold rounded-md transition cursor-pointer"
          :class="view === v.id ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'"
        >{{ v.label }}</button>
      </div>
      <div v-if="hasSub" class="flex bg-slate-800/90 rounded-lg p-0.5 pointer-events-auto border border-slate-700" title="Welche Spindel gezeigt wird – beim Abspielen automatisch">
        <button
          v-for="sp in (['main', 'sub'] as const)" :key="sp" @click="spindle = sp"
          class="px-2.5 py-1 text-xs font-semibold rounded-md transition cursor-pointer"
          :class="spindle === sp ? 'bg-cyan-600 text-white' : 'text-slate-300 hover:text-white'"
        >{{ sp === 'main' ? 'Hauptspindel' : 'Gegenspindel' }}</button>
      </div>
      <button class="viewer-btn" @click="fit" title="Ansicht einpassen (Doppelklick)"><Crosshair class="h-3.5 w-3.5" /></button>
      <button class="viewer-btn" :class="showRapid ? '' : 'opacity-50'" @click="showRapid = !showRapid" title="Eilgänge ein/aus">
        <component :is="showRapid ? Eye : EyeOff" class="h-3.5 w-3.5" /><span class="text-red-400">Eilgang</span>
      </button>
      <button class="viewer-btn" :class="showFeed ? '' : 'opacity-50'" @click="showFeed = !showFeed" title="Vorschubbahnen ein/aus – mit Eilgang aus bleibt nur der Rohteilabtrag">
        <component :is="showFeed ? Eye : EyeOff" class="h-3.5 w-3.5" /><span class="text-sky-300">Vorschub</span>
      </button>
      <button
        v-if="view === 'XZ' || view === 'XY' || view === 'ISO' || (view === 'FACE' && isLathe)" class="viewer-btn" :class="showMaterial ? '' : 'opacity-50'"
        @click="showMaterial = !showMaterial" title="Materialabtrag anzeigen"
      ><Layers class="h-3.5 w-3.5" />Abtrag</button>
      <button
        v-if="view === 'ISO' && part" class="viewer-btn" :class="showSolid ? '' : 'opacity-50'"
        @click="showSolid = !showSolid" title="Fertigteil als Volumenmodell (aus: nur Kanten)"
      ><Box class="h-3.5 w-3.5" />Volumen</button>
      <slot />
      <button v-if="view === 'ISO'" class="viewer-btn" title="Ausgangsansicht (isometrisch)" @click="resetIso">Iso</button>
      <span v-if="view === 'ISO'" class="text-[11px] text-slate-400 ml-1 hidden sm:inline">Links drehen · Rechts verschieben · Rad zoomen</span>
      <span v-if="view === 'ISO' && showMaterial && mat3Note" class="basis-full text-[11px] text-slate-400">{{ mat3Note }}</span>
    </div>

    <!-- Wiedergabe -->
    <div class="absolute bottom-2 left-2 right-2 bg-slate-800/95 border border-slate-700 rounded-xl px-2 py-1.5 flex items-center gap-1.5 text-slate-200">
      <button class="viewer-icon" @click="setTime(0); playing = false" title="Zum Anfang"><SkipBack class="h-4 w-4" /></button>
      <button class="viewer-icon" @click="stepBlock(-1)" title="Satz zurück (←)"><StepBack class="h-4 w-4" /></button>
      <button class="viewer-icon bg-sky-600 hover:bg-sky-500 text-white" @click="togglePlay" :title="playing ? 'Pause (Leertaste)' : 'Abspielen (Leertaste)'">
        <Pause v-if="playing" class="h-4 w-4" /><Play v-else class="h-4 w-4" />
      </button>
      <button class="viewer-icon" @click="stepBlock(1)" title="Satz vor (→)"><StepForward class="h-4 w-4" /></button>
      <button class="viewer-icon" @click="jumpToEnd" title="Ganzes Programm"><SkipForward class="h-4 w-4" /></button>
      <input v-model.number="slider" type="range" min="0" max="1000" class="flex-1 min-w-16 accent-sky-500 cursor-pointer" />
      <span class="text-[11px] font-mono tabular-nums text-slate-300 whitespace-nowrap">
        {{ formatDuration(shownT) }} / {{ formatDuration(totalTime) }}
      </span>
      <select v-model.number="speed" class="bg-slate-700 text-xs rounded-md px-1 py-1 border-0 cursor-pointer" title="Geschwindigkeit">
        <option :value="1">1×</option>
        <option :value="5">5×</option>
        <option :value="10">10×</option>
        <option :value="30">30×</option>
        <option :value="100">100×</option>
        <option :value="500">500×</option>
      </select>
    </div>
  </div>
</template>

<style scoped>
@reference "../index.css";
.viewer-btn {
  @apply pointer-events-auto flex items-center gap-1 bg-slate-800/90 border border-slate-700 text-slate-200 hover:text-white
         text-xs font-semibold rounded-lg px-2 py-1 cursor-pointer transition;
}
.viewer-icon {
  @apply h-7 w-7 rounded-lg flex items-center justify-center hover:bg-slate-700 cursor-pointer transition shrink-0;
}
</style>
