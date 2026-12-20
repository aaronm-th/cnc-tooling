// 3D-Modell in die Simulation legen: vom CAD-Koordinatensystem in das Werkstück-Koordinatensystem des Programms.
// Drehen: Drehachse aus den Zylinder-/Kegelflächen erkennen, auf Z legen, Z0 an die rechte Planfläche.
// Fräsen: Modellachse nach oben wählen, um Z drehen, Nullpunkt an eine Ecke/Mitte des Modells legen.
import { cross, dot, len, norm, type Box, type FaceInfo, type MeshData, type Vec3 } from './geometry.ts';

/** Einstellung am Programm (wird mit dem Programm gespeichert) */
export interface PartSetup {
  /** Anhang mit dem 3D-Modell; null = erstes 3D-Modell des Auftrags */
  attachment_id: number | null;
  show: boolean;
  /** Drehen: Teil umgedreht (zweite Seite / Gegenspindel) */
  flip: boolean;
  /** Fräsen: welche Modellachse nach oben (Z+) zeigt */
  up: '+z' | '-z' | '+y' | '-y' | '+x' | '-x';
  /** Drehung um Z (Drehen: um die Drehachse) in Grad */
  turn: number;
  /** Fräsen: Nullpunkt am Modell */
  ref_x: 'min' | 'center' | 'max';
  ref_y: 'min' | 'center' | 'max';
  ref_z: 'min' | 'center' | 'max';
  /** Zusätzlicher Versatz in mm */
  dx: number;
  dy: number;
  dz: number;
}

export const defaultPartSetup = (): PartSetup => ({
  attachment_id: null, show: true, flip: false, up: '+z', turn: 0, ref_x: 'min', ref_y: 'min', ref_z: 'max', dx: 0, dy: 0, dz: 0,
});

export interface ModelInput {
  meshes: MeshData[];
  faces: FaceInfo[][];
  edges: { positions: Float32Array }[];
  /** exakte Abmessungen aus den CAD-Flächen (das Dreiecksnetz liegt an Rundungen knapp innen) */
  box?: Box;
}

/** Drehung (Zeilen) und Verschiebung: p' = R·p + t */
export interface Transform { r: number[]; t: Vec3 }

export interface PartGeometry {
  /** CAD-Kanten im Werkstück-Koordinatensystem, je Segment x1 y1 z1 x2 y2 z2 */
  edges: Float32Array;
  /** Drehen: Schnitt durch die Drehachse (Ebene Y=0), je Segment z1 x1 z2 x2 */
  section: Float32Array | null;
  /** Dreiecke im Werkstück-Koordinatensystem, je Dreieck x y z ×3 (Volumenmodell in der 3D-Ansicht) */
  tris: Float32Array;
  /** Normalen an den Ecken der Dreiecke (gleicher Aufbau wie tris; 0 = unbekannt) für weiche Schattierung */
  normals: Float32Array;
  box: Box;
}

export interface TurnAxis { dir: Vec3; point: Vec3; weight: number }

const apply = (m: Transform, p: Vec3): Vec3 => [
  m.r[0] * p[0] + m.r[1] * p[1] + m.r[2] * p[2] + m.t[0],
  m.r[3] * p[0] + m.r[4] * p[1] + m.r[5] * p[2] + m.t[1],
  m.r[6] * p[0] + m.r[7] * p[1] + m.r[8] * p[2] + m.t[2],
];

/** a·b für 3×3-Matrizen (zeilenweise) */
function mul(a: number[], b: number[]): number[] {
  const out = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return out;
}

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const rotZ = (deg: number) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  // 90°-Schritte exakt halten (cos 90° ist sonst 6e-17)
  return [c, -s, 0, s, c, 0, 0, 0, 1].map((v) => (Math.abs(v) < 1e-12 ? 0 : v));
};
/** 180° um X: Teil umdrehen */
const FLIP = [1, 0, 0, 0, -1, 0, 0, 0, -1];

/** Drehung, die die Richtung d auf +Z legt (kürzester Weg) */
export function alignToZ(d: Vec3): number[] {
  const z: Vec3 = [0, 0, 1];
  const c = dot(d, z);
  if (c > 1 - 1e-12) return [...I3];
  if (c < -1 + 1e-12) return [...FLIP];
  const v = cross(d, z);
  const k = 1 / (1 + c);
  const [x, y, w] = v;
  // Rodrigues: R = I + [v]× + [v]×² / (1 + c)
  return [
    1 - k * (y * y + w * w), -w + k * x * y, y + k * x * w,
    w + k * x * y, 1 - k * (x * x + w * w), -x + k * y * w,
    -y + k * x * w, x + k * y * w, 1 - k * (x * x + y * y),
  ];
}

/** Richtung mit festem Vorzeichen: größte Komponente positiv */
function canonical(d: Vec3): Vec3 {
  const n = norm(d);
  const i = [0, 1, 2].reduce((b, k) => (Math.abs(n[k]) > Math.abs(n[b]) + 1e-9 ? k : b), 0);
  return n[i] < 0 ? [-n[0], -n[1], -n[2]] : n;
}

/** Drehachse eines Drehteils: die Achse, auf der die meisten Zylinder-/Kegel-/Torusflächen liegen (nach Fläche gewichtet) */
export function findTurnAxis(faces: FaceInfo[][]): TurnAxis | null {
  const lines: TurnAxis[] = [];
  for (const f of faces.flat()) {
    let w = 0;
    if (f.type === 'cylinder') w = 2 * Math.PI * f.radius * f.length * (f.span / 360);
    else if (f.type === 'cone') w = (Math.PI * (f.dMin + f.dMax) / 2) * f.length;
    else if (f.type === 'torus') w = 2 * Math.PI * f.major * f.minor;
    else continue;
    if (!(w > 0)) continue;
    // Außenflächen (Welle, Bund) zählen mehr als Bohrungen
    if ((f.type === 'cylinder' || f.type === 'cone') && f.inner) w *= 0.5;
    if (f.type === 'torus' && f.concave) w *= 0.5;
    const dir = canonical(f.axis);
    // Punkt der Achse, der dem Ursprung am nächsten liegt – damit vergleichbar
    const t = dot(f.center, dir);
    const point: Vec3 = [f.center[0] - t * dir[0], f.center[1] - t * dir[1], f.center[2] - t * dir[2]];
    const hit = lines.find((l) => dot(l.dir, dir) > 1 - 1e-6 && len([l.point[0] - point[0], l.point[1] - point[1], l.point[2] - point[2]]) < 0.01);
    if (hit) hit.weight += w;
    else lines.push({ dir, point, weight: w });
  }
  lines.sort((a, b) => b.weight - a.weight);
  return lines[0] ?? null;
}

/** Matrix für „Modellachse zeigt nach oben“ (alle rechtshändig) */
const UP: Record<PartSetup['up'], number[]> = {
  '+z': I3,
  '-z': FLIP,
  '+y': [1, 0, 0, 0, 0, -1, 0, 1, 0],
  '-y': [1, 0, 0, 0, 0, 1, 0, -1, 0],
  '+x': [0, 1, 0, 0, 0, 1, 1, 0, 0],
  '-x': [0, 1, 0, 0, 0, -1, -1, 0, 0],
};

function boundsOf(meshes: MeshData[], m: Transform, exact?: Box): Box {
  // Achsparallel gedreht: die exakte Box bleibt exakt – ihre Ecken umrechnen
  if (exact && m.r.every((v) => Math.abs(v) < 1e-9 || Math.abs(Math.abs(v) - 1) < 1e-9)) {
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const q = apply(m, [i & 1 ? exact.max[0] : exact.min[0], i & 2 ? exact.max[1] : exact.min[1], i & 4 ? exact.max[2] : exact.min[2]]);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], q[k]); max[k] = Math.max(max[k], q[k]); }
    }
    return { min, max };
  }
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    const P = mesh.positions;
    for (let i = 0; i < P.length; i += 3) {
      const q = apply(m, [P[i], P[i + 1], P[i + 2]]);
      for (let k = 0; k < 3; k++) {
        if (q[k] < min[k]) min[k] = q[k];
        if (q[k] > max[k]) max[k] = q[k];
      }
    }
  }
  return { min, max };
}

const refValue = (ref: 'min' | 'center' | 'max', lo: number, hi: number) => (ref === 'min' ? lo : ref === 'max' ? hi : (lo + hi) / 2);

/** Lage des Modells im Werkstück-Koordinatensystem */
export function placement(model: ModelInput, setup: PartSetup, kind: 'lathe' | 'mill'): Transform {
  if (kind === 'lathe') {
    const axis = findTurnAxis(model.faces);
    let r = axis ? alignToZ(axis.dir) : [...I3];
    if (setup.flip) r = mul(FLIP, r);
    r = mul(rotZ(setup.turn || 0), r);
    // Drehachse auf X0/Y0
    const p = apply({ r, t: [0, 0, 0] }, axis?.point ?? [0, 0, 0]);
    const m: Transform = { r, t: [-p[0], -p[1], 0] };
    if (!axis) {
      // keine Drehflächen: Mitte des Modells auf die Achse
      const b = boundsOf(model.meshes, m);
      m.t = [-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, 0];
    }
    // Z0 an der rechten Planfläche
    const b = boundsOf(model.meshes, m, model.box);
    m.t = [m.t[0], m.t[1], -b.max[2] + (setup.dz || 0)];
    return m;
  }
  const r = mul(rotZ(setup.turn || 0), UP[setup.up] ?? I3);
  const b = boundsOf(model.meshes, { r, t: [0, 0, 0] }, model.box);
  return {
    r,
    t: [
      -refValue(setup.ref_x, b.min[0], b.max[0]) + (setup.dx || 0),
      -refValue(setup.ref_y, b.min[1], b.max[1]) + (setup.dy || 0),
      -refValue(setup.ref_z, b.min[2], b.max[2]) + (setup.dz || 0),
    ],
  };
}

/** Kanten (und beim Drehen den Achsschnitt) für die Simulation berechnen */
export function partGeometry(model: ModelInput, m: Transform, kind: 'lathe' | 'mill'): PartGeometry {
  const total = model.edges.reduce((s, e) => s + e.positions.length, 0);
  const edges = new Float32Array(total);
  let o = 0;
  for (const e of model.edges) {
    const P = e.positions;
    for (let i = 0; i < P.length; i += 3) {
      const q = apply(m, [P[i], P[i + 1], P[i + 2]]);
      edges[o++] = q[0]; edges[o++] = q[1]; edges[o++] = q[2];
    }
  }
  const box = boundsOf(model.meshes, m, model.box);

  // Eckpunkte ins Werkstück-Koordinatensystem; daraus die Dreiecke und (Drehen) der Achsschnitt
  const placed = model.meshes.map((mesh) => {
    const P = mesh.positions;
    const n = P.length / 3;
    const T = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const q = apply(m, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      T[i * 3] = q[0]; T[i * 3 + 1] = q[1]; T[i * 3 + 2] = q[2];
    }
    const N = mesh.normals, r = m.r;
    const TN = new Float32Array(n * 3);
    for (let i = 0; i < n && N.length >= n * 3; i++) {
      const x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2];
      TN[i * 3] = r[0] * x + r[1] * y + r[2] * z;
      TN[i * 3 + 1] = r[3] * x + r[4] * y + r[5] * z;
      TN[i * 3 + 2] = r[6] * x + r[7] * y + r[8] * z;
    }
    return { T, TN, I: mesh.index };
  });
  const tris = new Float32Array(placed.reduce((sum, p) => sum + p.I.length * 3, 0));
  const normals = new Float32Array(tris.length);
  let ti = 0;
  for (const { T, TN, I } of placed) {
    for (let k = 0; k < I.length; k++) {
      const v = I[k] * 3;
      normals[ti] = TN[v]; normals[ti + 1] = TN[v + 1]; normals[ti + 2] = TN[v + 2];
      tris[ti++] = T[v]; tris[ti++] = T[v + 1]; tris[ti++] = T[v + 2];
    }
  }
  if (kind !== 'lathe') return { edges, section: null, tris, normals, box };

  // Schnitt mit der Ebene Y=0 (enthält die Drehachse): Kontur oben und unten wie in der Drehansicht
  const out: number[] = [];
  for (const { T, I } of placed) {
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      const pts: [number, number][] = [];
      for (let k = 0; k < 3; k++) {
        const a = v[k], b = v[(k + 1) % 3];
        const ya = T[a * 3 + 1], yb = T[b * 3 + 1];
        if ((ya < 0) === (yb < 0)) continue;
        const f = ya / (ya - yb);
        pts.push([T[a * 3 + 2] + f * (T[b * 3 + 2] - T[a * 3 + 2]), T[a * 3] + f * (T[b * 3] - T[a * 3])]);
      }
      if (pts.length === 2) out.push(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    }
  }
  return { edges, section: new Float32Array(out), tris, normals, box };
}
