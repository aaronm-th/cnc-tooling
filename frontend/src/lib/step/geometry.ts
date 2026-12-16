// Geometrie für den 3D-Viewer: Flächen eines STEP-Modells erkennen (Ebene, Zylinder) und Maße berechnen.
// Die Eckpunkte der Triangulierung liegen exakt auf der CAD-Fläche – Durchmesser stimmen daher bis auf Rundung.

export type Vec3 = [number, number, number];
export interface Box { min: Vec3; max: Vec3 }

/** Triangulierte Teilgeometrie, wie sie der Worker liefert */
export interface MeshData {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  index: Uint32Array;
  /** B-Rep-Flächen als Paare [erstes Dreieck, letztes Dreieck] */
  faces: Int32Array;
  color: Vec3 | null;
}

export type FaceInfo =
  | { type: 'plane'; normal: Vec3; point: Vec3; area: number }
  | {
      type: 'cylinder'; axis: Vec3; center: Vec3; radius: number; length: number;
      /** true = Bohrung (Fläche zeigt zur Achse), false = Welle/Zapfen */
      inner: boolean;
      /** überstrichener Winkel in Grad (360 = voller Zylinder, kleiner = Rundung) */
      span: number;
      box?: Box;
    }
  | {
      type: 'cone'; axis: Vec3; center: Vec3;
      /** Winkel zwischen Mantellinie und Achse in Grad (45 = Fase 45°) */
      halfAngle: number;
      dMin: number; dMax: number; length: number; inner: boolean;
      box?: Box;
    }
  | {
      type: 'torus'; axis: Vec3; center: Vec3;
      /** Radius der Rundung */
      minor: number;
      /** Abstand der Rundungsmitte von der Achse */
      major: number;
      /** true = Hohlkehle (Innenradius), false = Kantenrundung */
      concave: boolean;
      box?: Box;
    }
  | { type: 'sphere'; center: Vec3; radius: number; inner: boolean; box?: Box }
  | { type: 'other'; area: number };

/** Flächen mit Drehachse (Bohrung, Welle, Kegel, Rundung) */
export type AxialFace = Extract<FaceInfo, { type: 'cylinder' | 'cone' | 'torus' }>;
export const isAxial = (f: FaceInfo | null | undefined): f is AxialFace =>
  !!f && (f.type === 'cylinder' || f.type === 'cone' || f.type === 'torus');

// ---------------------------------------------------------------- Vektoren

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Eigenwerte/-vektoren einer symmetrischen 3×3-Matrix (Jacobi), aufsteigend sortiert */
export function eigenSym3(m: number[][]): { values: number[]; vectors: Vec3[] } {
  const a = m.map((r) => [...r]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
    if (off < 1e-15) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return {
    values: order.map((i) => a[i][i]),
    vectors: order.map((i) => [v[0][i], v[1][i], v[2][i]] as Vec3),
  };
}

/** Kreis durch Punkte in der Ebene (algebraische Ausgleichsrechnung nach Kåsa) */
export function fitCircle(pts: [number, number][]): { cx: number; cy: number; r: number } | null {
  if (pts.length < 3) return null;
  // Schwerpunkt abziehen: numerisch stabiler
  let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x; my += y; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0, sz = 0, n = 0;
  for (const [x0, y0] of pts) {
    const x = x0 - mx, y = y0 - my, z = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sxz += x * z; syz += y * z; sz += z; n++;
  }
  // Mittelpunkt (a, b): 2·[sxx sxy; sxy syy]·[a b] = [sxz syz]
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-18) return null;
  const a = (sxz * syy - syz * sxy) / (2 * det);
  const b = (syz * sxx - sxz * sxy) / (2 * det);
  const r = Math.sqrt(a * a + b * b + sz / n);
  return { cx: a + mx, cy: b + my, r };
}

// ---------------------------------------------------------------- Flächen

/** B-Rep-Fläche zu einem Dreieck (binäre Suche in den Dreiecksbereichen) */
export function faceOfTriangle(faces: Int32Array, tri: number): number {
  let lo = 0, hi = faces.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tri < faces[mid * 2]) hi = mid - 1;
    else if (tri > faces[mid * 2 + 1]) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function faceVertices(mesh: MeshData, face: number): number[] {
  const first = mesh.faces[face * 2], last = mesh.faces[face * 2 + 1];
  const set = new Set<number>();
  for (let t = first; t <= last; t++) for (let k = 0; k < 3; k++) set.add(mesh.index[t * 3 + k]);
  return [...set];
}

function faceArea(mesh: MeshData, face: number): number {
  const P = mesh.positions, I = mesh.index;
  let area = 0;
  for (let t = mesh.faces[face * 2]; t <= mesh.faces[face * 2 + 1]; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const u: Vec3 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
    const v: Vec3 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    area += len(cross(u, v)) / 2;
  }
  return area;
}

/** Erkennt, ob eine Fläche eben oder zylindrisch ist, und liefert ihre Kenngrößen. */
export function analyzeFace(mesh: MeshData, face: number): FaceInfo {
  const verts = faceVertices(mesh, face);
  const P = mesh.positions, N = mesh.normals;
  const pts: Vec3[] = verts.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
  const nrm: Vec3[] = verts.map((i) => norm([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]));
  const area = faceArea(mesh, face);
  if (pts.length < 3) return { type: 'other', area };

  let size = 0;
  const c0 = pts[0];
  for (const p of pts) size = Math.max(size, len(sub(p, c0)));
  const tol = Math.max(1e-4, size * 2e-5);

  // Ebene: alle Normalen gleich (zweitgrößte Streuung der Normalen verschwindet)
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const n of nrm) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += n[i] * n[j] / nrm.length;
  const { values } = eigenSym3(M);

  if (values[1] < 1e-6) {
    let mean: Vec3 = [0, 0, 0];
    for (const n of nrm) mean = add(mean, n);
    const normal = norm(mean);
    const centroid = scale(pts.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3), 1 / pts.length);
    if (pts.every((p) => Math.abs(dot(sub(p, centroid), normal)) < tol)) {
      return { type: 'plane', normal, point: centroid, area };
    }
    return { type: 'other', area };
  }

  return analyzeCurved(pts, nrm, size, tol, area);
}

/** Basis (u, v) der Ebene senkrecht zu a */
function basis(a: Vec3): [Vec3, Vec3] {
  const u = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]));
  return [u, cross(a, u)];
}

function covariance(vs: Vec3[]): { mean: Vec3; values: number[]; vectors: Vec3[] } {
  let mean: Vec3 = [0, 0, 0];
  for (const v of vs) mean = add(mean, v);
  mean = scale(mean, 1 / vs.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const v of vs) {
    const d = sub(v, mean);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j] / vs.length;
  }
  return { mean, ...eigenSym3(C) };
}

/** Kugel durch Punkte (linear: x²+y²+z² + Dx + Ey + Fz + G = 0) */
export function fitSphere(pts: Vec3[]): { center: Vec3; r: number; resid: number } | null {
  if (pts.length < 4) return null;
  const c = covariance(pts).mean;
  // 4×4-Normalgleichungen, gelöst mit Gauß
  const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const B = [0, 0, 0, 0];
  for (const p0 of pts) {
    const p = sub(p0, c);
    const row = [p[0], p[1], p[2], 1];
    const rhs = -(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
    for (let i = 0; i < 4; i++) {
      B[i] += row[i] * rhs;
      for (let j = 0; j < 4; j++) A[i][j] += row[i] * row[j];
    }
  }
  const x = solve(A, B);
  if (!x) return null;
  const center: Vec3 = [-x[0] / 2 + c[0], -x[1] / 2 + c[1], -x[2] / 2 + c[2]];
  const r2 = (x[0] * x[0] + x[1] * x[1] + x[2] * x[2]) / 4 - x[3];
  if (!(r2 > 0)) return null;
  const r = Math.sqrt(r2);
  return { center, r, resid: Math.max(...pts.map((p) => Math.abs(len(sub(p, center)) - r))) };
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Punkte nach ihrer Lage auf der Achse in Ringe gruppieren */
function rings(pts: Vec3[], axis: Vec3, gap: number): number[][] {
  const order = pts.map((p, i) => ({ t: dot(p, axis), i })).sort((a, b) => a.t - b.t);
  const out: number[][] = [];
  let cur: number[] = [];
  let last = -Infinity;
  for (const o of order) {
    if (o.t - last > gap && cur.length) { out.push(cur); cur = []; }
    cur.push(o.i);
    last = o.t;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Abweichung des Profils (Achsposition t, Achsabstand rho) von einer Geraden bzw. einem Kreisbogen */
function profileFit(ts: number[], rho: number[]) {
  const n = ts.length;
  const mt = ts.reduce((a, b) => a + b, 0) / n, mr = rho.reduce((a, b) => a + b, 0) / n;
  let stt = 0, str = 0, srr = 0;
  for (let k = 0; k < n; k++) { stt += (ts[k] - mt) ** 2; str += (ts[k] - mt) * (rho[k] - mr); srr += (rho[k] - mr) ** 2; }
  // Gerade (Zylinder: waagrecht, Kegel: schräg) – orthogonale Regression
  const ang = 0.5 * Math.atan2(2 * str, stt - srr);
  const dirT = Math.cos(ang), dirR = Math.sin(ang);
  let lineMax = 0, lineSq = 0;
  for (let k = 0; k < n; k++) {
    const d = Math.abs(-(ts[k] - mt) * dirR + (rho[k] - mr) * dirT);
    lineMax = Math.max(lineMax, d);
    lineSq += d * d;
  }
  const circle = fitCircle(ts.map((t, k) => [t, rho[k]]));
  let circMax = Infinity, circSq = Infinity;
  if (circle) {
    circMax = 0; circSq = 0;
    for (let k = 0; k < n; k++) {
      const d = Math.abs(Math.hypot(ts[k] - circle.cx, rho[k] - circle.cy) - circle.r);
      circMax = Math.max(circMax, d);
      circSq += d * d;
    }
  }
  return { mt, mr, slope: Math.abs(dirT) > 1e-12 ? dirR / dirT : Infinity, lineMax, lineRms: Math.sqrt(lineSq / n), circle, circMax, circRms: Math.sqrt(circSq / n) };
}

/** Achse (Richtung a, Punkt c) so verbessern, dass das Profil möglichst genau Gerade oder Kreisbogen ist (Nelder-Mead) */
function refineAxis(pts: Vec3[], a0: Vec3, c0: Vec3, size: number): { axis: Vec3; point: Vec3 } {
  const [u0, v0] = basis(a0);
  const make = (x: number[]) => {
    const axis = norm(add(a0, add(scale(u0, x[0]), scale(v0, x[1]))));
    return { axis, point: add(c0, add(scale(u0, x[2]), scale(v0, x[3]))) };
  };
  const cost = (x: number[]) => {
    const { axis, point } = make(x);
    const [u, v] = basis(axis);
    const cx = dot(point, u), cy = dot(point, v);
    const ts = pts.map((p) => dot(p, axis));
    const rho = pts.map((p) => Math.hypot(dot(p, u) - cx, dot(p, v) - cy));
    const f = profileFit(ts, rho);
    return Math.min(f.lineRms, f.circRms);
  };
  let x = [0, 0, 0, 0];
  for (const step of [[0.03, 0.03, size * 0.03, size * 0.03], [0.002, 0.002, size * 0.002, size * 0.002]]) {
    x = nelderMead(cost, x, step, 300);
  }
  return make(x);
}

function nelderMead(f: (x: number[]) => number, x0: number[], step: number[], iters: number): number[] {
  const n = x0.length;
  let simplex = [x0, ...step.map((s, i) => x0.map((v, j) => (i === j ? v + s : v)))].map((x) => ({ x, f: f(x) }));
  for (let it = 0; it < iters; it++) {
    simplex.sort((a, b) => a.f - b.f);
    const best = simplex[0], worst = simplex[n];
    if (Math.abs(worst.f - best.f) < 1e-12) break;
    const cen = x0.map((_, j) => simplex.slice(0, n).reduce((sm, p) => sm + p.x[j], 0) / n);
    const at = (t: number) => cen.map((c, j) => c + t * (worst.x[j] - c));
    const r = { x: at(-1), f: 0 }; r.f = f(r.x);
    if (r.f < best.f) {
      const e = { x: at(-2), f: 0 }; e.f = f(e.x);
      simplex[n] = e.f < r.f ? e : r;
    } else if (r.f < simplex[n - 1].f) {
      simplex[n] = r;
    } else {
      const c = { x: at(0.5), f: 0 }; c.f = f(c.x);
      if (c.f < worst.f) simplex[n] = c;
      else simplex = simplex.map((p, i) => (i === 0 ? p : { x: p.x.map((v, j) => best.x[j] + 0.5 * (v - best.x[j])), f: 0 })).map((p, i) => (i === 0 ? p : { x: p.x, f: f(p.x) }));
    }
  }
  simplex.sort((a, b) => a.f - b.f);
  return simplex[0].x;
}

/**
 * Drehflächen (Zylinder, Kegel, Torus, Kugelkappe) über die Eckpunkte erkennen – die liegen exakt auf der
 * CAD-Fläche, die Normalen von OpenCascade dagegen sind nur gemittelt. Die Achse kommt aus einem ebenen Ring von
 * Eckpunkten (exakt) oder wird numerisch nachgeführt. Achsabstand über Achsposition: konstant = Zylinder,
 * linear = Kegel, Kreisbogen = Torus (Rundung) bzw. Kugel.
 */
function analyzeCurved(pts: Vec3[], nrm: Vec3[], size: number, tol: number, area: number): FaceInfo {
  // Näherung der Achse aus den Normalen: senkrecht zur kleinsten Streuung
  const nc = covariance(nrm);
  if (!(nc.values[1] > 1e-6)) return sphereOrOther(pts, nrm, tol, area);
  let axis = norm(nc.vectors[0]);
  let point: Vec3 | null = null;

  // 1. Weg: Punkte in Ringe teilen; die Ebene eines Rings steht exakt senkrecht auf der Achse
  const gap = Math.max(size * 3e-3, 0.005);
  let best: { cv: ReturnType<typeof covariance>; g: number[] } | null = null;
  for (const g of rings(pts, axis, gap)) {
    if (g.length < 3) continue;
    const cv = covariance(g.map((i) => pts[i]));
    if (cv.values[1] < tol * tol || cv.values[0] > tol * tol) continue; // Linie bzw. nicht eben
    if (!best || cv.values[1] > best.cv.values[1]) best = { cv, g };
  }
  if (best) {
    const a = norm(best.cv.vectors[0]);
    const [u, v] = basis(a);
    const c = fitCircle(best.g.map((i) => [dot(pts[i], u), dot(pts[i], v)]));
    if (c) {
      axis = dot(a, axis) < 0 ? scale(a, -1) : a;
      point = add(scale(u, c.cx), scale(v, c.cy));
    }
  }
  // 2. Weg: Achse numerisch nachführen (z. B. Rundungen mit eng liegenden Ringen)
  const check = (ax: Vec3, pt: Vec3) => {
    const [u, v] = basis(ax);
    const cx = dot(pt, u), cy = dot(pt, v);
    const ts = pts.map((p) => dot(p, ax));
    const rho = pts.map((p) => Math.hypot(dot(p, u) - cx, dot(p, v) - cy));
    return { u, v, cx, cy, ts, rho, fit: profileFit(ts, rho) };
  };
  let res = point ? check(axis, point) : null;
  const rtolOf = (r: { rho: number[] }) => Math.max(tol * 5, Math.max(...r.rho) * 1e-4);
  if (!res || Math.min(res.fit.lineMax, res.fit.circMax) > rtolOf(res)) {
    // Startpunkt: Schnitt der Normalenlinien in der Ebene senkrecht zur Achse
    const [u0, v0] = basis(axis);
    const x = intersect2d(pts.map((p, k) => [dot(p, u0), dot(p, v0), dot(nrm[k], u0), dot(nrm[k], v0)]));
    const start: Vec3 = x ? add(scale(u0, x[0]), scale(v0, x[1])) : covariance(pts).mean;
    const r = refineAxis(pts, axis, start, size);
    axis = dot(r.axis, axis) < 0 ? scale(r.axis, -1) : r.axis;
    res = check(axis, r.point);
  }
  const { u, v, cx, cy, ts, rho, fit } = res;
  const rtol = rtolOf(res);
  const tMin = Math.min(...ts), tMax = Math.max(...ts);
  const center = add(add(scale(u, cx), scale(v, cy)), scale(axis, (tMin + tMax) / 2));
  const rmin = Math.min(...rho), rmax = Math.max(...rho);
  let outward = 0;
  pts.forEach((p, k) => {
    outward += ((dot(p, u) - cx) * dot(nrm[k], u) + (dot(p, v) - cy) * dot(nrm[k], v)) / (rho[k] || 1);
  });
  // Überstrichener Winkel: größte Lücke zwischen den Punkten um die Achse
  const angles = pts.map((p) => Math.atan2(dot(p, v) - cy, dot(p, u) - cx)).sort((a, b) => a - b);
  let g = angles[0] + 2 * Math.PI - angles[angles.length - 1];
  for (let k = 1; k < angles.length; k++) g = Math.max(g, angles[k] - angles[k - 1]);
  const span = g < 0.6 ? 360 : Math.round((360 - (g * 180) / Math.PI) * 10) / 10;
  // Exakte Ausdehnung voller Drehflächen: jeder Punkt steht für seinen ganzen Kreis (Sehnen der Triangulierung zählen nicht)
  let box: Box | undefined;
  if (span >= 360) {
    box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const ext = [0, 1, 2].map((j) => Math.sqrt(Math.max(0, 1 - axis[j] * axis[j])));
    const base = add(scale(u, cx), scale(v, cy));
    ts.forEach((t, k) => {
      const c = add(base, scale(axis, t));
      for (let j = 0; j < 3; j++) {
        box!.min[j] = Math.min(box!.min[j], c[j] - rho[k] * ext[j]);
        box!.max[j] = Math.max(box!.max[j], c[j] + rho[k] * ext[j]);
      }
    });
  }

  if (fit.lineMax < rtol) {
    if (rmax - rmin < rtol) {
      const r = (rmax + rmin) / 2;
      return { type: 'cylinder', axis, center, radius: r, length: tMax - tMin, inner: outward < 0, span, box };
    }
    if (tMax - tMin > rtol) {
      const halfAngle = (Math.atan(Math.abs(fit.slope)) * 180) / Math.PI;
      return { type: 'cone', axis, center, halfAngle, dMin: 2 * rmin, dMax: 2 * rmax, length: tMax - tMin, inner: outward < 0, box };
    }
    return { type: 'other', area }; // Kreisring in einer Ebene wäre eine Ebene
  }
  const m = fit.circle;
  if (m && fit.circMax < rtol) {
    let convex = 0;
    pts.forEach((p, k) => {
      const ru = (dot(p, u) - cx) / (rho[k] || 1), rv = (dot(p, v) - cy) / (rho[k] || 1);
      const nr = dot(nrm[k], u) * ru + dot(nrm[k], v) * rv;
      convex += (ts[k] - m.cx) * dot(nrm[k], axis) + (rho[k] - m.cy) * nr;
    });
    const tc = add(add(scale(u, cx), scale(v, cy)), scale(axis, m.cx));
    if (Math.abs(m.cy) < rtol) return { type: 'sphere', center: tc, radius: m.r, inner: convex < 0, box };
    return { type: 'torus', axis, center: tc, minor: m.r, major: m.cy, concave: convex < 0, box };
  }
  return sphereOrOther(pts, nrm, tol, area);
}

/** Schnittpunkt vieler 2D-Geraden (Punkt px,py mit Richtung dx,dy) im Sinne kleinster Quadrate */
function intersect2d(lines: [number, number, number, number][]): [number, number] | null {
  let a = 0, b = 0, d = 0, e = 0, f = 0, n = 0;
  for (const [px, py, dx0, dy0] of lines) {
    const l = Math.hypot(dx0, dy0);
    if (l < 0.05) continue;
    const dx = dx0 / l, dy = dy0 / l;
    const m11 = 1 - dx * dx, m12 = -dx * dy, m22 = 1 - dy * dy;
    a += m11; b += m12; d += m22;
    e += m11 * px + m12 * py;
    f += m12 * px + m22 * py;
    n++;
  }
  const det = a * d - b * b;
  if (n < 2 || Math.abs(det) < 1e-9 * n * n) return null;
  return [(e * d - b * f) / det, (a * f - b * e) / det];
}

/** Letzter Versuch: ganze Kugel (deren Ringe nicht zur Näherungsachse passen) */
function sphereOrOther(pts: Vec3[], nrm: Vec3[], tol: number, area: number): FaceInfo {
  const sphere = fitSphere(pts);
  // Punkte dürfen nicht nur auf einem Kreis liegen (der passt auf beliebig viele Kugeln)
  if (sphere && sphere.resid < Math.max(tol * 5, sphere.r * 1e-5) && covariance(pts).values[0] > (sphere.r * 0.05) ** 2) {
    let out = 0;
    pts.forEach((p, k) => { out += dot(sub(p, sphere.center), nrm[k]); });
    return { type: 'sphere', center: sphere.center, radius: sphere.r, inner: out < 0 };
  }
  return { type: 'other', area };
}

/** Kante des CAD-Modells: Grenze zwischen zwei B-Rep-Flächen. first/count: Bereich in den Liniensegmenten */
export type EdgeShape =
  | { type: 'line'; a: Vec3; b: Vec3; dir: Vec3; length: number }
  | { type: 'circle'; center: Vec3; axis: Vec3; radius: number; span: number; closed: boolean; length: number }
  | { type: 'other'; length: number };
export type EdgeInfo = EdgeShape & { first: number; count: number };

export interface Edges {
  /** Liniensegmente (je 6 Werte), nach Kanten sortiert */
  positions: Float32Array;
  list: EdgeInfo[];
  /** Eckpunkte (Enden der Kanten) zum Fangen, je 3 Werte */
  corners: Float32Array;
  /** Anzahl offener Kantensegmente (nur an einer Fläche) – 0 bei einem geschlossenen Volumenkörper */
  open: number;
}

/**
 * Kanten zwischen den B-Rep-Flächen (ohne Nähte und ohne Dreiecksdiagonalen), zu ganzen Kanten zusammengefasst
 * und erkannt: Gerade, Kreis/Bogen oder sonstige Kurve. Die Punkte liegen exakt auf der CAD-Kante.
 */
export function featureEdges(mesh: MeshData): Edges {
  const P = mesh.positions, I = mesh.index;
  const q = 1e-3; // gleiche Lage bis 1 µm = gleicher Punkt
  const ids = new Map<string, number>();
  const canon = new Int32Array(P.length / 3);
  const coords: number[] = [];
  for (let i = 0; i < canon.length; i++) {
    const key = `${Math.round(P[i * 3] / q)},${Math.round(P[i * 3 + 1] / q)},${Math.round(P[i * 3 + 2] / q)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = coords.length / 3;
      ids.set(key, id);
      coords.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    }
    canon[i] = id;
  }
  const n = coords.length / 3;
  // je Segment: erste Fläche und zweite Fläche (-1: nur einmal gesehen, -2: innen/Naht)
  const seg = new Map<number, [number, number]>();
  const faceCount = mesh.faces.length / 2;
  for (let f = 0; f < faceCount; f++) {
    for (let t = mesh.faces[f * 2]; t <= mesh.faces[f * 2 + 1]; t++) {
      for (let k = 0; k < 3; k++) {
        const a = canon[I[t * 3 + k]], b = canon[I[t * 3 + ((k + 1) % 3)]];
        if (a === b) continue;
        const key = a < b ? a * n + b : b * n + a;
        const seen = seg.get(key);
        if (seen === undefined) seg.set(key, [f, -1]);
        else if (seen[1] === -1) seen[1] = seen[0] === f ? -2 : f;
      }
    }
  }
  // nach Flächenpaar gruppieren, dann zusammenhängende Stücke = eine Kante
  const groups = new Map<number, number[]>();
  let open = 0;
  for (const [key, [f1, f2]] of seg) {
    if (f2 === -2) continue;
    if (f2 === -1) open++;
    const g = f2 < 0 ? f1 * (faceCount + 1) + faceCount : Math.min(f1, f2) * (faceCount + 1) + Math.max(f1, f2);
    let list = groups.get(g);
    if (!list) groups.set(g, (list = []));
    list.push(key);
  }
  const out: number[] = [];
  const list: EdgeInfo[] = [];
  const cornerIds = new Set<number>();
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (x !== r) { const nx = parent.get(x)!; parent.set(x, r); x = nx; }
    return r;
  };
  for (const keys of groups.values()) {
    parent.clear();
    for (const key of keys) {
      const a = Math.floor(key / n), b = key - a * n;
      if (!parent.has(a)) parent.set(a, a);
      if (!parent.has(b)) parent.set(b, b);
      parent.set(find(a), find(b));
    }
    const parts = new Map<number, number[]>();
    for (const key of keys) {
      const r = find(Math.floor(key / n));
      let l = parts.get(r);
      if (!l) parts.set(r, (l = []));
      l.push(key);
    }
    for (const part of parts.values()) {
      const first = out.length / 6;
      const degree = new Map<number, number>();
      for (const key of part) {
        const a = Math.floor(key / n), b = key - a * n;
        degree.set(a, (degree.get(a) ?? 0) + 1);
        degree.set(b, (degree.get(b) ?? 0) + 1);
        out.push(coords[a * 3], coords[a * 3 + 1], coords[a * 3 + 2], coords[b * 3], coords[b * 3 + 1], coords[b * 3 + 2]);
      }
      const pts = [...degree.keys()].map((v) => [coords[v * 3], coords[v * 3 + 1], coords[v * 3 + 2]] as Vec3);
      const closed = [...degree.values()].every((d) => d === 2);
      for (const [v, d] of degree) if (d === 1) cornerIds.add(v);
      let length = 0;
      for (let i = first * 6; i < out.length; i += 6) length += Math.hypot(out[i] - out[i + 3], out[i + 1] - out[i + 4], out[i + 2] - out[i + 5]);
      list.push({ first, count: part.length, ...classifyEdge(pts, closed, length) });
    }
  }
  const corners = Float32Array.from([...cornerIds].flatMap((v) => [coords[v * 3], coords[v * 3 + 1], coords[v * 3 + 2]]));
  return { positions: Float32Array.from(out), list, corners, open };
}

function classifyEdge(pts: Vec3[], closed: boolean, length: number): EdgeShape {
  const cov = covariance(pts);
  let extent = 0;
  for (const p of pts) extent = Math.max(extent, len(sub(p, cov.mean)));
  const tol = 2e-4 + extent * 2e-5; // Float32-Genauigkeit der Punkte
  // Gerade
  const dir = cov.vectors[2];
  let off = 0, tMin = Infinity, tMax = -Infinity;
  for (const p of pts) {
    const d = sub(p, cov.mean), t = dot(d, dir);
    off = Math.max(off, len(sub(d, scale(dir, t))));
    tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
  }
  if (!closed && off < tol) {
    const a = add(cov.mean, scale(dir, tMin)), b = add(cov.mean, scale(dir, tMax));
    return { type: 'line', a, b, dir, length: tMax - tMin };
  }
  // Kreis / Bogen: eben und gleicher Abstand zum Mittelpunkt
  if (pts.length >= 3) {
    const axis = cov.vectors[0];
    let flat = 0;
    for (const p of pts) flat = Math.max(flat, Math.abs(dot(sub(p, cov.mean), axis)));
    if (flat < tol) {
      const [u, v] = basis(axis);
      const c2 = fitCircle(pts.map((p) => { const d = sub(p, cov.mean); return [dot(d, u), dot(d, v)] as [number, number]; }));
      if (c2) {
        const center = add(cov.mean, add(scale(u, c2.cx), scale(v, c2.cy)));
        let dev = 0;
        const angles: number[] = [];
        for (const p of pts) {
          const d = sub(p, center);
          dev = Math.max(dev, Math.abs(len(d) - c2.r));
          angles.push(Math.atan2(dot(d, v), dot(d, u)));
        }
        if (dev < tol + c2.r * 1e-5) {
          angles.sort((x, y) => x - y);
          let gap = angles[0] + 2 * Math.PI - angles[angles.length - 1];
          for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
          const span = closed ? 360 : ((2 * Math.PI - gap) * 180) / Math.PI;
          return { type: 'circle', center, axis, radius: c2.r, span, closed, length: closed ? 2 * Math.PI * c2.r : (span / 180) * Math.PI * c2.r };
        }
      }
    }
  }
  return { type: 'other', length };
}

/** Kante zu einem Liniensegment (binäre Suche in den Kantenbereichen) */
export function edgeOfSegment(list: EdgeInfo[], segment: number): number {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].first <= segment) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Volumen (mm³) und Oberfläche (mm²) aus dem Dreiecksnetz (Gaußscher Satz). Die Ecken liegen exakt auf der CAD-Fläche,
 * die Sehnen weichen bei der gewählten Auflösung um etwa 0,1–0,2 % vom echten Volumen ab – für das Gewicht genau genug.
 */
export function massProps(mesh: MeshData, origin: Vec3 = [0, 0, 0]): { volume: number; area: number } {
  const P = mesh.positions, I = mesh.index;
  const [ox, oy, oz] = origin;
  let v = 0, area = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = P[a] - ox, ay = P[a + 1] - oy, az = P[a + 2] - oz;
    const bx = P[b] - ox, by = P[b + 1] - oy, bz = P[b + 2] - oz;
    const cx = P[c] - ox, cy = P[c + 1] - oy, cz = P[c + 2] - oz;
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  return { volume: Math.abs(v / 6), area };
}

/** Alle Flächen auswerten (im Worker, damit Messen später ohne Rechenzeit geht) */
export function analyzeAll(meshes: MeshData[]): FaceInfo[][] {
  return meshes.map((m) => Array.from({ length: m.faces.length / 2 }, (_, i) => analyzeFace(m, i)));
}

/** Achsparallele Abmessungen des Modells – mit den Flächen exakt (runde Flächen ohne Sehnenfehler) */
export function bounds(meshes: MeshData[], faces?: FaceInfo[][]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    const P = m.positions;
    for (let i = 0; i < P.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (P[i + k] < min[k]) min[k] = P[i + k];
        if (P[i + k] > max[k]) max[k] = P[i + k];
      }
    }
  }
  for (const list of faces ?? []) {
    for (const f of list) {
      if (f.type === 'plane' || f.type === 'other' || !f.box) continue;
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], f.box.min[k]);
        max[k] = Math.max(max[k], f.box.max[k]);
      }
    }
  }
  return { min, max };
}

// ---------------------------------------------------------------- Messen

export interface Pick {
  point: Vec3;
  face: FaceInfo | null;
  /** auf eine Ecke gefangen */
  vertex: boolean;
  /** angeklickte Kante (hat Vorrang vor der Fläche) */
  edge?: EdgeShape | null;
}

export interface Measurement {
  title: string;
  value: string;
  details: string[];
  /** Maßlinie von a nach b (bei Durchmesser: über den Kreis) */
  a: Vec3;
  b: Vec3;
  /** Kreis für die Anzeige des Durchmessers */
  circle?: { center: Vec3; axis: Vec3; radius: number };
}

export const fmt = (v: number, digits = 3) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits).replace('.', ',');
const mm = (v: number) => `${fmt(v)} mm`;
const deg = (v: number) => `${fmt(v, 2)}°`;
const PAR = Math.cos((0.2 * Math.PI) / 180); // parallel bis 0,2°
const PERP = Math.sin((0.2 * Math.PI) / 180);

/** Fußpunkt von p auf der Geraden (c, a) */
const onAxis = (p: Vec3, c: Vec3, a: Vec3): Vec3 => add(c, scale(a, dot(sub(p, c), a)));

/** Ø / Radius / Kegel einer angeklickten Fläche */
export function measureDiameter(pick: Pick): Measurement | string {
  if (pick.edge) return measureEdge(pick.edge, pick.point);
  const f = pick.face;
  if (!f || f.type === 'plane' || f.type === 'other') {
    return 'Keine runde Fläche oder Kante – bitte auf eine Bohrung, Welle, Fase, Rundung oder Kante klicken.';
  }
  if (f.type === 'sphere') {
    const radial = norm(sub(pick.point, f.center));
    return {
      title: 'Kugel', value: `R ${mm(f.radius)}`, details: [`Ø ${mm(2 * f.radius)}`, f.inner ? 'Kugelpfanne (innen)' : 'Kugel (außen)'],
      a: f.center, b: add(f.center, scale(radial, f.radius)),
    };
  }
  const c = onAxis(pick.point, f.center, f.axis);
  const radial = norm(sub(pick.point, c));
  if (f.type === 'cone') {
    return {
      title: f.inner ? 'Kegel / Fase (innen)' : 'Kegel / Fase',
      value: `${fmt(f.halfAngle, 2)}° zur Achse`,
      details: [
        `Kegelwinkel ${fmt(2 * f.halfAngle, 2)}°`, `${fmt(90 - f.halfAngle, 2)}° zur Planfläche`,
        `Ø ${mm(f.dMin)} … Ø ${mm(f.dMax)}`, `Länge ${mm(f.length)}`, `Breite radial ${mm((f.dMax - f.dMin) / 2)}`,
      ],
      a: c, b: pick.point,
    };
  }
  if (f.type === 'torus') {
    // Rundungsmitte in der Schnittebene des Klickpunkts
    const tube = add(f.center, scale(radial, f.major));
    return {
      title: f.concave ? 'Radius (Hohlkehle)' : 'Radius (Kantenrundung)',
      value: `R ${mm(f.minor)}`,
      details: [`Mitte auf Ø ${mm(2 * f.major)}`, `Ø ${mm(2 * (f.major - f.minor))} … Ø ${mm(2 * (f.major + f.minor))}`],
      a: tube, b: add(tube, scale(norm(sub(pick.point, tube)), f.minor)),
    };
  }
  const full = f.span >= 359;
  const details = [
    full ? (f.inner ? 'Bohrung' : 'Welle / Zapfen') : `Rundung über ${fmt(f.span, 1)}°`,
    `Radius ${mm(f.radius)}`,
    `Länge ${mm(f.length)}`,
  ];
  return {
    title: full ? 'Durchmesser' : 'Radius',
    value: full ? `Ø ${mm(2 * f.radius)}` : `R ${mm(f.radius)}`,
    details: full ? details : [`Ø ${mm(2 * f.radius)}`, ...details.filter((d) => !d.startsWith('Radius'))],
    a: full ? add(c, scale(radial, -f.radius)) : c,
    b: add(c, scale(radial, f.radius)),
    circle: { center: c, axis: f.axis, radius: f.radius },
  };
}

/** Kante im Ø-Werkzeug: Kreis → Ø/R, Gerade → Länge */
export function measureEdge(e: EdgeShape, point: Vec3): Measurement {
  if (e.type === 'circle') {
    const radial = norm(sub(point, e.center));
    const full = e.closed || e.span >= 359;
    return {
      title: full ? 'Durchmesser (Kante)' : 'Radius (Kante)',
      value: full ? `Ø ${mm(2 * e.radius)}` : `R ${mm(e.radius)}`,
      details: full
        ? [`Radius ${mm(e.radius)}`, `Umfang ${mm(e.length)}`]
        : [`Ø ${mm(2 * e.radius)}`, `Bogen über ${fmt(e.span, 1)}°`, `Bogenlänge ${mm(e.length)}`],
      a: full ? add(e.center, scale(radial, -e.radius)) : e.center,
      b: add(e.center, scale(radial, e.radius)),
      circle: { center: e.center, axis: e.axis, radius: e.radius },
    };
  }
  if (e.type === 'line') {
    const d = sub(e.b, e.a);
    return {
      title: 'Kantenlänge', value: mm(e.length),
      details: [`ΔX ${mm(Math.abs(d[0]))}`, `ΔY ${mm(Math.abs(d[1]))}`, `ΔZ ${mm(Math.abs(d[2]))}`],
      a: e.a, b: e.b,
    };
  }
  return { title: 'Kantenlänge (Kurve)', value: mm(e.length), details: ['entlang der Kante gemessen'], a: point, b: point };
}

/** Kreiskante als „Zylinder“ ohne Länge – damit gelten Achsabstand & Co. auch für Kanten */
const circleAsAxis = (e: Extract<EdgeShape, { type: 'circle' }>): AxialFace =>
  ({ type: 'cylinder', axis: e.axis, center: e.center, radius: e.radius, length: 0, inner: false, span: e.span });

/** Fußpunkt von p auf der Geraden durch a mit Richtung d */
const footOnLine = (p: Vec3, a: Vec3, d: Vec3): Vec3 => add(a, scale(d, dot(sub(p, a), d)));

/** Messungen, bei denen eine Kante beteiligt ist (e = Kante, o = das andere Element) */
function measureWithEdge(ep: Pick, o: Pick): Measurement | null {
  const e = ep.edge!;
  const oe = o.vertex ? null : o.edge ?? null;
  const of = o.vertex || o.edge ? null : o.face;
  const direct = `Punkt–Punkt ${mm(len(sub(o.point, ep.point)))}`;
  const isPoint = !oe && !of || oe?.type === 'other';
  if (e.type === 'circle') {
    const dia = `Ø ${mm(2 * e.radius)}`;
    if (oe?.type === 'circle') {
      const c = Math.abs(dot(e.axis, oe.axis));
      if (c > PAR) {
        const along = dot(sub(oe.center, e.center), e.axis);
        const b = sub(oe.center, scale(e.axis, along));
        const d = len(sub(b, e.center));
        if (d < 1e-3) {
          return {
            title: 'Abstand Kreis–Kreis (koaxial)', value: mm(Math.abs(along)),
            details: [`${dia} und Ø ${mm(2 * oe.radius)}`, `radial ${mm(Math.abs(e.radius - oe.radius))}`],
            a: e.center, b: oe.center,
          };
        }
        const details = [`Kante–Kante innen ${mm(d - e.radius - oe.radius)}`, `außen ${mm(d + e.radius + oe.radius)}`, `${dia} / Ø ${mm(2 * oe.radius)}`];
        if (Math.abs(along) > 1e-3) details.push(`Versatz entlang der Achse ${mm(Math.abs(along))}`);
        return { title: 'Achsabstand', value: mm(d), details, a: e.center, b };
      }
      return { title: 'Winkel Achse–Achse', value: deg((Math.acos(Math.min(1, c)) * 180) / Math.PI), details: [direct], a: e.center, b: oe.center };
    }
    if (of?.type === 'plane' && Math.abs(dot(e.axis, of.normal)) > PAR) {
      const d = dot(sub(e.center, of.point), of.normal);
      return { title: 'Abstand Kreis–Fläche', value: mm(Math.abs(d)), details: [dia], a: e.center, b: sub(e.center, scale(of.normal, d)) };
    }
    if (oe?.type === 'line') {
      const foot = footOnLine(e.center, oe.a, oe.dir);
      return { title: 'Abstand Kreismitte–Kante', value: mm(len(sub(foot, e.center))), details: [dia], a: e.center, b: foot };
    }
    if (isPoint) {
      const d = sub(o.point, e.center);
      return {
        title: 'Abstand Kreismitte–Punkt', value: mm(len(d)),
        details: [dia, `ΔX ${mm(Math.abs(d[0]))}`, `ΔY ${mm(Math.abs(d[1]))}`, `ΔZ ${mm(Math.abs(d[2]))}`],
        a: e.center, b: o.point,
      };
    }
    return null; // Achse–Fläche, Achse–Bohrung: wie ein Zylinder weiter unten
  }
  if (e.type === 'line') {
    if (oe?.type === 'line') {
      const c = Math.abs(dot(e.dir, oe.dir));
      if (c > PAR) {
        const b = footOnLine(ep.point, oe.a, oe.dir);
        return { title: 'Abstand Kante–Kante', value: mm(len(sub(b, ep.point))), details: ['Kanten parallel', direct], a: ep.point, b };
      }
      // Winkel, bei windschiefen Kanten zusätzlich der kürzeste Abstand
      const angle = (Math.acos(Math.min(1, c)) * 180) / Math.PI;
      const nrm = norm(cross(e.dir, oe.dir));
      const skew = Math.abs(dot(sub(oe.a, e.a), nrm));
      const details = [`Ergänzungswinkel ${deg(180 - angle)}`];
      if (skew > 1e-3) details.push(`kürzester Abstand ${mm(skew)}`);
      return { title: 'Winkel Kante–Kante', value: deg(angle), details, a: ep.point, b: o.point };
    }
    if (of?.type === 'plane') {
      const s2 = Math.abs(dot(e.dir, of.normal));
      if (s2 < PERP) {
        const d = dot(sub(ep.point, of.point), of.normal);
        return { title: 'Abstand Kante–Fläche', value: mm(Math.abs(d)), details: ['Kante parallel zur Fläche', direct], a: ep.point, b: sub(ep.point, scale(of.normal, d)) };
      }
      const angle = (Math.asin(Math.min(1, s2)) * 180) / Math.PI;
      return { title: 'Winkel Kante–Fläche', value: deg(angle), details: [`zur Flächennormalen ${deg(90 - angle)}`], a: ep.point, b: o.point };
    }
    const axial = isAxial(of) ? of : oe?.type === 'circle' ? circleAsAxis(oe) : null;
    if (axial && Math.abs(dot(e.dir, axial.axis)) > PAR) {
      const a = onAxis(ep.point, axial.center, axial.axis);
      const d = len(sub(ep.point, a));
      const details = [radiusNote(axial)];
      if (axial.type === 'cylinder') details.unshift(`Kante nah ${mm(Math.abs(d - axial.radius))}`, `Kante fern ${mm(d + axial.radius)}`);
      return { title: 'Abstand Achse–Kante', value: mm(d), details, a, b: ep.point };
    }
    if (isPoint) {
      const foot = footOnLine(o.point, e.a, e.dir);
      return { title: 'Abstand Punkt–Kante', value: mm(len(sub(o.point, foot))), details: [direct], a: o.point, b: foot };
    }
  }
  return null;
}

const radiusNote = (f: AxialFace) => (f.type === 'cylinder' ? `Ø ${mm(2 * f.radius)}` : f.type === 'cone' ? `Kegel Ø ${mm(f.dMin)}…${mm(f.dMax)}` : `R ${mm(f.minor)}`);

function pointToPoint(p: Pick, q: Pick): Measurement {
  const d = sub(q.point, p.point);
  return {
    title: 'Abstand Punkt–Punkt',
    value: mm(len(d)),
    details: [`ΔX ${mm(Math.abs(d[0]))}`, `ΔY ${mm(Math.abs(d[1]))}`, `ΔZ ${mm(Math.abs(d[2]))}`],
    a: p.point, b: q.point,
  };
}

/**
 * Abstand zwischen zwei angeklickten Stellen. „Klug“: parallele Flächen, Achsen von Bohrungen, Achse zu Fläche,
 * Ecke zu Fläche, Winkel zwischen Flächen – sonst Punkt zu Punkt.
 */
export function measurePair(p: Pick, q: Pick, pointsOnly = false): Measurement {
  if (pointsOnly) return pointToPoint(p, q);
  if (p.edge || q.edge) {
    // Kreiskanten zuerst, dann Geraden
    const rank = (x: Pick) => (x.vertex || !x.edge ? 9 : x.edge.type === 'circle' ? 0 : x.edge.type === 'line' ? 1 : 9);
    const [e, o] = rank(p) <= rank(q) ? [p, q] : [q, p];
    if (!e.vertex && e.edge) {
      const r = measureWithEdge(e, o);
      if (r) return r;
    }
    // sonst: Kreiskante wie eine Bohrung behandeln, andere Kanten wie einen Punkt
    const asFace = (x: Pick): Pick => (x.edge ? { ...x, edge: null, face: x.edge.type === 'circle' ? circleAsAxis(x.edge) : null } : x);
    p = asFace(p);
    q = asFace(q);
  }
  const fp = p.vertex ? null : p.face, fq = q.vertex ? null : q.face;
  const direct = `Punkt–Punkt ${mm(len(sub(q.point, p.point)))}`;

  // Fläche – Fläche
  if (fp?.type === 'plane' && fq?.type === 'plane') {
    const c = Math.abs(dot(fp.normal, fq.normal));
    if (c > PAR) {
      const d = dot(sub(q.point, p.point), fp.normal);
      return {
        title: 'Abstand Fläche–Fläche', value: mm(Math.abs(d)), details: ['Flächen parallel', direct],
        a: p.point, b: add(p.point, scale(fp.normal, d)),
      };
    }
    const angle = (Math.acos(Math.min(1, c)) * 180) / Math.PI;
    return {
      title: 'Winkel Fläche–Fläche', value: deg(angle), details: [`Ergänzungswinkel ${deg(180 - angle)}`, direct],
      a: p.point, b: q.point,
    };
  }
  // Achse – Achse (Bohrungen, Zapfen): Achsabstand (Lochabstand)
  if (isAxial(fp) && isAxial(fq)) {
    if (Math.abs(dot(fp.axis, fq.axis)) > PAR) {
      const a1 = onAxis(p.point, fp.center, fp.axis);
      const a2 = onAxis(a1, fq.center, fq.axis);
      const d = len(sub(a2, a1));
      if (d < 1e-3) {
        const b2 = onAxis(q.point, fq.center, fq.axis);
        const details = [`${radiusNote(fp)} und ${radiusNote(fq)}`, `Abstand entlang der Achse ${mm(Math.abs(dot(sub(q.point, p.point), fp.axis)))}`];
        if (fp.type === 'cylinder' && fq.type === 'cylinder') details.push(`Wandstärke ${mm(Math.abs(fp.radius - fq.radius))}`);
        return { title: 'Koaxial', value: mm(0), details, a: a1, b: b2 };
      }
      const details = [`${radiusNote(fp)} / ${radiusNote(fq)}`];
      if (fp.type === 'cylinder' && fq.type === 'cylinder') {
        details.unshift(`Kante–Kante innen ${mm(d - fp.radius - fq.radius)}`, `außen ${mm(d + fp.radius + fq.radius)}`);
      }
      return { title: 'Achsabstand', value: mm(d), details, a: a1, b: a2 };
    }
    const angle = (Math.acos(Math.min(1, Math.abs(dot(fp.axis, fq.axis)))) * 180) / Math.PI;
    return { title: 'Winkel Achse–Achse', value: deg(angle), details: [direct], a: p.point, b: q.point };
  }
  // Achse – Fläche
  const ax = isAxial(fp) ? { f: fp, pick: p } : isAxial(fq) ? { f: fq, pick: q } : null;
  const pl = fp?.type === 'plane' ? { f: fp, pick: p } : fq?.type === 'plane' ? { f: fq, pick: q } : null;
  if (ax && pl && pl.f.type === 'plane') {
    if (Math.abs(dot(ax.f.axis, pl.f.normal)) < PERP) {
      const a = onAxis(ax.pick.point, ax.f.center, ax.f.axis);
      const d = dot(sub(a, pl.f.point), pl.f.normal);
      const details = [radiusNote(ax.f)];
      if (ax.f.type === 'cylinder') details.unshift(`Kante nah ${mm(Math.abs(d) - ax.f.radius)}`, `Kante fern ${mm(Math.abs(d) + ax.f.radius)}`);
      return { title: 'Abstand Achse–Fläche', value: mm(Math.abs(d)), details, a, b: sub(a, scale(pl.f.normal, d)) };
    }
    if (Math.abs(dot(ax.f.axis, pl.f.normal)) > PAR && (ax.f.type === 'cylinder' || ax.f.type === 'cone')) {
      // Fläche senkrecht zur Achse: Abstand zu beiden Enden (z. B. Bohrungstiefe, Absatzlänge)
      const half = scale(ax.f.axis, ax.f.length / 2);
      const ends = [sub(ax.f.center, half), add(ax.f.center, half)];
      const d = ends.map((e) => Math.abs(dot(sub(e, pl.f.point), pl.f.normal)));
      const far = d[0] > d[1] ? 0 : 1;
      const foot = sub(ends[far], scale(pl.f.normal, dot(sub(ends[far], pl.f.point), pl.f.normal)));
      return {
        title: ax.f.type === 'cylinder' ? (ax.f.inner ? 'Fläche bis Bohrungsende' : 'Fläche bis Zylinderende') : 'Fläche bis Kegelende',
        value: mm(d[far]),
        details: [`nahes Ende ${mm(d[1 - far])}`, `Länge ${mm(ax.f.length)}`, radiusNote(ax.f)],
        a: foot, b: ends[far],
      };
    }
    if (Math.abs(dot(ax.f.axis, pl.f.normal)) > PAR && ax.f.type === 'torus') {
      // Rundungsmitte zur Planfläche (z. B. Lage eines Radius)
      const d = dot(sub(ax.f.center, pl.f.point), pl.f.normal);
      return { title: 'Abstand Rundungsmitte–Fläche', value: mm(Math.abs(d)), details: [radiusNote(ax.f)], a: ax.f.center, b: sub(ax.f.center, scale(pl.f.normal, d)) };
    }
  }
  // Ecke/Punkt – Fläche
  const plane = fq?.type === 'plane' ? { f: fq, other: p } : fp?.type === 'plane' ? { f: fp, other: q } : null;
  if (plane && plane.f.type === 'plane') {
    const d = dot(sub(plane.other.point, plane.f.point), plane.f.normal);
    return {
      title: 'Abstand Punkt–Fläche', value: mm(Math.abs(d)), details: [direct],
      a: plane.other.point, b: sub(plane.other.point, scale(plane.f.normal, d)),
    };
  }
  return pointToPoint(p, q);
}
