// Materialabtrag für die 3D-Ansicht der Simulation als Dreiecksnetz (Weltkoordinaten, gerastert in lib/step/raster.ts).
//  - Drehen: Kontur des Achsschnitts (aus dem Abtragsbild der Drehansicht) um die Z-Achse rotiert
//  - Fräsen von oben bzw. von der Stirnseite (Fräser in Z): Höhenfeld – je Rasterzelle die oberste Materialhöhe
// Beides ist eine Sichtprüfung, kein Maßmodell: Auflösung ~0,1–0,3 mm, Fräser als Zylinder mit flacher Stirn.

export interface Mesh {
  /** je Dreieck x y z ×3 */
  tris: Float32Array;
  /** Normalen an den Ecken (wie tris) */
  normals: Float32Array;
  /** Kanten (Absätze beim Drehen) je x y z ×2 */
  edges: Float32Array;
  /** Helligkeitsfaktor je Ecke (Tiefe: tiefer = dunkler), fehlt = 1 */
  shade?: Float32Array;
}

class Builder {
  t: number[] = [];
  n: number[] = [];
  e: number[] = [];
  edge(xa: number, ya: number, za: number, xb: number, yb: number, zb: number) {
    this.e.push(xa, ya, za, xb, yb, zb);
  }
  /** Viereck a-b-c-d (Ecken umlaufend) mit je einer Normale pro Ecke */
  quad(p: number[], q: number[]) {
    // p: 12 Koordinaten (4 Ecken), q: 12 Normalen
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.t.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.n.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]);
    }
  }
  mesh(): Mesh {
    return { tris: new Float32Array(this.t), normals: new Float32Array(this.n), edges: new Float32Array(this.e) };
  }
}

// ---------------------------------------------------------------- Höhenfeld

/** Rasterfeld über X/Y: Material von bottom bis top je Zelle (NaN = kein Material, z. B. durchgefräst) */
export class Heightfield {
  readonly top: Float32Array;
  readonly bottom: Float32Array;
  readonly x0: number;
  readonly y0: number;
  readonly nx: number;
  readonly ny: number;
  readonly cell: number;
  /** Drehteil (disc): Außenradius – Wände dort bekommen die Normale des Zylinders */
  radius = 0;
  /** Drehteil: Höhen aus der Drehkontur vor dem Fräsen – unveränderte Absätze sind rotationssymmetrisch */
  initTop: Float32Array | null = null;
  /** Drehteil: Steigung der Drehkontur dTop/dr je Zelle (Fasen, Kegel) – für weiche Schattierung der Stufen */
  slope: Float32Array | null = null;
  constructor(x0: number, y0: number, nx: number, ny: number, cell: number) {
    this.x0 = x0; this.y0 = y0; this.nx = nx; this.ny = ny; this.cell = cell;
    this.top = new Float32Array(nx * ny).fill(NaN);
    this.bottom = new Float32Array(nx * ny).fill(NaN);
  }

  /** Quader-Rohteil (Fräsen) */
  static box(x0: number, y0: number, w: number, h: number, top: number, bottom: number, maxCells = 400): Heightfield {
    const cell = Math.max(Math.max(w, h) / maxCells, 0.1);
    const hf = new Heightfield(x0, y0, Math.max(1, Math.ceil(w / cell)), Math.max(1, Math.ceil(h / cell)), cell);
    hf.top.fill(top);
    hf.bottom.fill(bottom);
    return hf;
  }

  /** Drehteil von der Stirnseite gesehen: Ober-/Unterkante je Radius (aus der Drehkontur) */
  static disc(radius: number, at: (r: number) => [number, number] | null, maxCells = 360): Heightfield {
    const cell = Math.max((2 * radius) / maxCells, 0.12);
    const n = Math.max(1, Math.ceil((2 * radius) / cell));
    const hf = new Heightfield(-radius, -radius, n, n, cell);
    hf.radius = radius;
    const slope = (hf.slope = new Float32Array(n * n));
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = hf.x0 + (i + 0.5) * cell, y = hf.y0 + (j + 0.5) * cell;
        const r = Math.hypot(x, y);
        if (r > radius) continue;
        const tb = at(r);
        if (!tb) continue;
        hf.top[j * n + i] = tb[0];
        // Steigung: die kleinere der beiden einseitigen, damit Kanten an Absätzen nicht schräg wirken
        const d = cell * 1.5, a = at(r + d), c = at(Math.max(0, r - d));
        const sl = a ? (a[0] - tb[0]) / d : 0, sr = c && r > d ? (tb[0] - c[0]) / d : sl;
        slope[j * n + i] = Math.abs(sl) < Math.abs(sr) ? sl : sr;
        hf.bottom[j * n + i] = tb[1];
      }
    }
    hf.initTop = hf.top.slice();
    return hf;
  }

  /** Flacher Fräser (Radius R) von a nach b: alles unter der Stirn des Fräsers ab dessen Bahn entfernen */
  cut(xa: number, ya: number, za: number, xb: number, yb: number, zb: number, R: number) {
    const { nx, ny, cell, x0, y0, top, bottom } = this;
    const i0 = Math.max(0, Math.floor((Math.min(xa, xb) - R - x0) / cell)), i1 = Math.min(nx - 1, Math.floor((Math.max(xa, xb) + R - x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ya, yb) - R - y0) / cell)), j1 = Math.min(ny - 1, Math.floor((Math.max(ya, yb) + R - y0) / cell));
    if (i0 > i1 || j0 > j1) return;
    const dx = xb - xa, dy = yb - ya, dz = zb - za;
    const l2 = dx * dx + dy * dy, len = Math.sqrt(l2);
    const R2 = R * R;
    for (let j = j0; j <= j1; j++) {
      const py = y0 + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i;
        const t0 = top[k];
        if (!(t0 > -Infinity)) continue; // NaN: kein Material
        const px = x0 + (i + 0.5) * cell;
        let z: number;
        if (l2 < 1e-12) {
          if ((px - xa) ** 2 + (py - ya) ** 2 > R2) continue;
          z = Math.min(za, zb);
        } else {
          const t = ((px - xa) * dx + (py - ya) * dy) / l2;
          const tc = Math.max(0, Math.min(1, t));
          const ex = xa + dx * tc - px, ey = ya + dy * tc - py;
          const d2 = ex * ex + ey * ey;
          if (d2 > R2) continue;
          // Bereich der Bahn, in dem der Fräser die Zelle überdeckt: dort die tiefste Stelle (Rampe)
          const cross = (px - xa) * dy - (py - ya) * dx;
          const h = Math.sqrt(Math.max(0, R2 - (cross * cross) / l2)) / len;
          const lo = Math.max(0, t - h), hi = Math.min(1, t + h);
          if (lo > hi) continue;
          z = za + dz * (dz < 0 ? hi : lo);
        }
        if (z >= t0) continue;
        top[k] = z <= bottom[k] + 1e-3 ? NaN : z;
      }
    }
  }

  /** Netz: Deckflächen (zeilenweise zusammengefasst), Wände an Höhensprüngen, Unterseite */
  mesh(): Mesh {
    const { nx, ny, cell, x0, y0, top, bottom } = this;
    const b = new Builder();
    const q = (v: number) => Math.round(v * 200) / 200;
    const X = (i: number) => x0 + i * cell, Y = (j: number) => y0 + j * cell;
    const up = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    const init = this.initTop, slope = this.slope;
    const turned = (k: number) => !!init && (Number.isNaN(init[k]) || top[k] === init[k]);
    /** Normale einer flachen Schräge (Rampe, Fräsen) aus den Nachbarhöhen; an Stufen null */
    const rampNormal = (i: number, j: number): number[] | null => {
      const k = j * nx + i, t0 = top[k];
      const h = (a: number, c: number) => {
        if (a < 0 || c < 0 || a >= nx || c >= ny) return t0;
        const v = top[c * nx + a];
        return Number.isNaN(v) || Math.abs(v - t0) > cell * 1.5 ? t0 : v;
      };
      const gx = (h(i + 1, j) - h(i - 1, j)) / (2 * cell), gy = (h(i, j + 1) - h(i, j - 1)) / (2 * cell);
      if (Math.abs(gx) + Math.abs(gy) < 1e-4) return null;
      const l = Math.hypot(gx, gy, 1);
      const n = [-gx / l, -gy / l, 1 / l];
      return [...n, ...n, ...n, ...n];
    };
    /** Normalen eines Kegels mit Steigung s (dz/dr) an den Ecken p */
    const coneNormals = (p: number[], s: number) => {
      const out: number[] = [];
      for (let c = 0; c < p.length; c += 3) {
        const rr = Math.hypot(p[c], p[c + 1]) || 1, l = Math.hypot(s, 1);
        out.push((-s * p[c]) / rr / l, (-s * p[c + 1]) / rr / l, 1 / l);
      }
      return out;
    };
    // Deck- und Bodenflächen: Läufe gleicher Höhe je Zeile, gleiche Läufe in Folgezeilen zu Rechtecken verbunden
    for (const arr of [top, bottom]) {
      let open = new Map<string, { i: number; e: number; j: number; v: number }>();
      const flush = (r: { i: number; e: number; j: number; v: number }, j1: number) => {
        const p = [X(r.i), Y(r.j), r.v, X(r.e), Y(r.j), r.v, X(r.e), Y(j1), r.v, X(r.i), Y(j1), r.v];
        const k = r.j * nx + r.i;
        if (arr !== top) b.quad(p, up);
        else if (turned(k) && slope && slope[k]) b.quad(p, coneNormals(p, slope[k]));
        else b.quad(p, (!turned(k) && rampNormal(r.i, r.j)) || up);
      };
      for (let j = 0; j < ny; j++) {
        const next = new Map<string, { i: number; e: number; j: number; v: number }>();
        let i = 0;
        while (i < nx) {
          const v = arr[j * nx + i];
          if (Number.isNaN(top[j * nx + i])) { i++; continue; }
          const qv = q(v);
          let e = i + 1;
          while (e < nx && !Number.isNaN(top[j * nx + e]) && q(arr[j * nx + e]) === qv) e++;
          const key = `${i}|${e}|${qv}`;
          const prev = open.get(key);
          if (prev) { open.delete(key); next.set(key, prev); } else next.set(key, { i, e, j, v });
          i = e;
        }
        for (const r of open.values()) flush(r, j);
        open = next;
      }
      for (const r of open.values()) flush(r, ny);
    }
    // Geglättete Höhen für die Wandnormalen, damit schräge/runde Wände trotz Treppenstufen weich schattiert werden
    const lowest = (() => { let m = Infinity; for (const v of bottom) if (v < m) m = v; return Number.isFinite(m) ? m : 0; })();
    const hgt = new Float32Array(nx * ny);
    for (let k = 0; k < hgt.length; k++) hgt[k] = Number.isNaN(top[k]) ? lowest - cell * 4 : top[k];
    const sm = blur(blur(hgt, nx, ny, 2), nx, ny, 2);
    const wallNormal = (i: number, j: number, ax: number, ay: number) => {
      if (this.radius) {
        // Außenmantel und gedrehte Absätze (vom Fräsen unberührt): radial
        const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell, rr = Math.hypot(x, y) || 1;
        const ni = i + ax, nj = j + ay;
        const nIn = ni >= 0 && nj >= 0 && ni < nx && nj < ny;
        if (rr > this.radius - 2 * cell || (turned(j * nx + i) && (!nIn || turned(nj * nx + ni)))) return [x / rr, y / rr, 0];
      }
      // Gradient an der Grenze zwischen (i,j) und dem Nachbarn in Richtung (ax, ay)
      const ci = Math.min(nx - 1, Math.max(0, i)), cj = Math.min(ny - 1, Math.max(0, j));
      const at = (a: number, c: number) => sm[Math.min(ny - 1, Math.max(0, c)) * nx + Math.min(nx - 1, Math.max(0, a))];
      let gx = at(ci + 1, cj) - at(ci - 1, cj), gy = at(ci, cj + 1) - at(ci, cj - 1);
      const l = Math.hypot(gx, gy);
      // Normale zeigt vom hohen zum tiefen Nachbarn; fast ohne Gradient: senkrecht zur Zellkante
      if (l < 1e-6 || gx * ax + gy * ay > 0) { gx = -ax; gy = -ay; } else { gx /= l; gy /= l; }
      return [-gx, -gy, 0];
    };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const t = top[k];
        if (Number.isNaN(t)) continue;
        const bt = bottom[k];
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + ax, nj = j + ay;
          const inside = ni >= 0 && nj >= 0 && ni < nx && nj < ny;
          const nt = inside ? top[nj * nx + ni] : NaN;
          let lo: number;
          if (Number.isNaN(nt)) lo = bt;
          else if (nt < t - 1e-4) lo = Math.max(nt, bt);
          else continue;
          if (lo >= t) continue;
          // Kante der Zelle zur Seite (ax, ay)
          let xa: number, ya: number, xb: number, yb: number;
          if (ax) { xa = xb = X(ax > 0 ? i + 1 : i); ya = Y(j); yb = Y(j + 1); } else { ya = yb = Y(ay > 0 ? j + 1 : j); xa = X(i); xb = X(i + 1); }
          const p = [xa, ya, lo, xb, yb, lo, xb, yb, t, xa, ya, t];
          // Stufen einer Fase/eines Kegels (beide Seiten gedreht): wie der Kegel schattieren
          const nk = inside ? nj * nx + ni : -1;
          const cone = slope && slope[k] && turned(k) && (nk < 0 || turned(nk)) && t - lo <= cell * (3 * Math.abs(slope[k]) + 1) ? slope[k] : 0;
          let nn: number[];
          if (cone) nn = coneNormals(p, cone);
          else if (!turned(k) && t - lo < cell * 1.5 && rampNormal(i, j)) nn = rampNormal(i, j)!;
          else { const n = wallNormal(i, j, ax, ay); nn = [...n, ...n, ...n, ...n]; }
          b.quad(p, nn);
        }
      }
    }
    // Tiefe als Helligkeit (wie die Grauabstufung der 2D-Ansichten): Taschenböden dunkler als die Oberfläche
    let hi = -Infinity, lo = Infinity;
    for (const v of top) if (!Number.isNaN(v)) { if (v > hi) hi = v; if (v < lo) lo = v; }
    const m = b.mesh();
    if (hi > lo + 1e-3) {
      const span = hi - lo, sh = new Float32Array(m.tris.length / 3);
      for (let i = 0; i < sh.length; i++) sh[i] = 1 - 0.42 * Math.min(1, Math.max(0, (hi - m.tris[i * 3 + 2]) / span));
      m.shade = sh;
    }
    return m;
  }
}

/** Kastenfilter (Radius r) über ein Raster */
function blur(src: Float32Array, nx: number, ny: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let s = 0, c = 0;
      for (let d = -r; d <= r; d++) { const a = i + d; if (a >= 0 && a < nx) { s += src[j * nx + a]; c++; } }
      tmp[j * nx + i] = s / c;
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let s = 0, c = 0;
      for (let d = -r; d <= r; d++) { const a = j + d; if (a >= 0 && a < ny) { s += tmp[a * nx + i]; c++; } }
      out[j * nx + i] = s / c;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Drehkontur

/**
 * Achsschnitt als Raster: Wert 0..1 (Materialanteil, z. B. Alphakanal des Abtragsbilds) je Pixel.
 * Pixel (i, j) liegt bei z = z0 + (i + 0.5)·res, r = r0 − (j + 0.5)·res (Zeile 0 oben = größter Radius).
 */
export interface ProfileImage {
  w: number;
  h: number;
  /** Materialanteil je Pixel (0..1) */
  v: Float32Array;
  z0: number;
  r0: number;
  res: number;
}

/** Konturlinien (Iso 0,5) des Achsschnitts als Polylinien in (z, r) */
export function profileContours(img: ProfileImage): [number, number][][] {
  const { w, h, v, z0, r0, res } = img;
  const val = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : v[j * w + i]);
  // Gitterpunkte = Pixelmitten, Zellen dazwischen (mit Rand außen herum, damit alle Linien geschlossen sind)
  // Kantenpunkte: horizontale Kante (i,j)-(i+1,j) -> id 2·(j·W+i), vertikale (i,j)-(i,j+1) -> id 2·(j·W+i)+1
  const W = w + 2;
  const pid = (i: number, j: number, vert: boolean) => 2 * ((j + 1) * W + (i + 1)) + (vert ? 1 : 0);
  const pos = new Map<number, [number, number]>();
  const point = (i: number, j: number, vert: boolean): number => {
    const id = pid(i, j, vert);
    if (!pos.has(id)) {
      const a = val(i, j), b = vert ? val(i, j + 1) : val(i + 1, j);
      const t = Math.abs(b - a) > 1e-6 ? Math.min(1, Math.max(0, (0.5 - a) / (b - a))) : 0.5;
      const pi = i + (vert ? 0 : t), pj = j + (vert ? t : 0);
      pos.set(id, [z0 + (pi + 0.5) * res, r0 - (pj + 0.5) * res]);
    }
    return id;
  };
  const next = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (next.get(a) ?? next.set(a, []).get(a)!).push(b);
    (next.get(b) ?? next.set(b, []).get(b)!).push(a);
  };
  for (let j = -1; j < h; j++) {
    for (let i = -1; i < w; i++) {
      const a = val(i, j) >= 0.5 ? 1 : 0, b = val(i + 1, j) >= 0.5 ? 1 : 0;
      const c = val(i + 1, j + 1) >= 0.5 ? 1 : 0, d = val(i, j + 1) >= 0.5 ? 1 : 0;
      const code = a | (b << 1) | (c << 2) | (d << 3);
      if (code === 0 || code === 15) continue;
      const top = () => point(i, j, false), right = () => point(i + 1, j, true);
      const bottom = () => point(i, j + 1, false), left = () => point(i, j, true);
      switch (code) {
        case 1: case 14: link(left(), top()); break;
        case 2: case 13: link(top(), right()); break;
        case 3: case 12: link(left(), right()); break;
        case 4: case 11: link(right(), bottom()); break;
        case 6: case 9: link(top(), bottom()); break;
        case 7: case 8: link(left(), bottom()); break;
        case 5: link(left(), top()); link(right(), bottom()); break;
        case 10: link(top(), right()); link(left(), bottom()); break;
      }
    }
  }
  // Ketten ablaufen
  const used = new Set<number>();
  const lines: [number, number][][] = [];
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const ids = [start];
    used.add(start);
    let cur = start;
    for (;;) {
      const n = (next.get(cur) ?? []).find((x) => !used.has(x));
      if (n === undefined) break;
      used.add(n);
      ids.push(n);
      cur = n;
    }
    if (ids.length > 1) {
      const pts = ids.map((id) => pos.get(id)!);
      if ((next.get(cur) ?? []).includes(start)) pts.push(pts[0]);
      lines.push(simplify(pts, res * 0.35));
    }
  }
  return lines;
}

/** Douglas-Peucker */
function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, e] = stack.pop()!;
    const [ax, ay] = pts[a], [bx, by] = pts[e];
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    let best = -1, bd = tol;
    for (let k = a + 1; k < e; k++) {
      const d = l > 1e-9 ? Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / l : Math.hypot(pts[k][0] - ax, pts[k][1] - ay);
      if (d > bd) { bd = d; best = k; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, e]); }
  }
  return pts.filter((_, k) => keep[k]);
}

/** Konturlinien um die Z-Achse rotieren (nur der Teil oberhalb der Achse, r ≥ 0) */
export function revolve(lines: [number, number][][], segments = 64): Mesh {
  const b = new Builder();
  const cos = Array.from({ length: segments + 1 }, (_, s) => Math.cos((s / segments) * Math.PI * 2));
  const sin = Array.from({ length: segments + 1 }, (_, s) => Math.sin((s / segments) * Math.PI * 2));
  for (const pts of lines) {
    // Normale je Abschnitt in (z, r); an flachen Knicken (< 30°) an den Ecken gemittelt
    const segN: [number, number][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const dz = pts[k + 1][0] - pts[k][0], dr = pts[k + 1][1] - pts[k][1];
      const l = Math.hypot(dz, dr) || 1;
      segN.push([-dr / l, dz / l]);
    }
    const closed = pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    const cornerN = (k: number, seg: number): [number, number] => {
      const other = seg === k ? k - 1 : k; // Nachbarabschnitt am Punkt k
      const o = other < 0 ? (closed ? segN.length - 1 : -1) : other >= segN.length ? (closed ? 0 : -1) : other;
      const s = segN[seg];
      if (o < 0) return s;
      const n = segN[o];
      if (s[0] * n[0] + s[1] * n[1] < 0.866) return s;
      const l = Math.hypot(s[0] + n[0], s[1] + n[1]) || 1;
      return [(s[0] + n[0]) / l, (s[1] + n[1]) / l];
    };
    for (let k = 0; k + 1 < pts.length; k++) {
      let [za, ra] = pts[k], [zb, rb] = pts[k + 1];
      if (ra < 0 && rb < 0) continue;
      if (ra < 0 || rb < 0) {
        // auf die Achse kürzen
        const t = ra / (ra - rb);
        if (ra < 0) { za += (zb - za) * t; ra = 0; } else { zb = za + (zb - za) * t; rb = 0; }
      }
      if (ra < 1e-4 && rb < 1e-4) continue;
      const na = cornerN(k, k), nb = cornerN(k + 1, k);
      // scharfe Ecke am Anfang des Abschnitts (Absatz, Fase) -> Kreis als Kante
      if (ra > 1e-3 && k > 0 && segN[k][0] * segN[k - 1][0] + segN[k][1] * segN[k - 1][1] < 0.866) {
        for (let s = 0; s < segments; s++) b.edge(ra * cos[s], ra * sin[s], za, ra * cos[s + 1], ra * sin[s + 1], za);
      }
      for (let s = 0; s < segments; s++) {
        const c0 = cos[s], s0 = sin[s], c1 = cos[s + 1], s1 = sin[s + 1];
        b.quad(
          [ra * c0, ra * s0, za, rb * c0, rb * s0, zb, rb * c1, rb * s1, zb, ra * c1, ra * s1, za],
          [na[1] * c0, na[1] * s0, na[0], nb[1] * c0, nb[1] * s0, nb[0], nb[1] * c1, nb[1] * s1, nb[0], na[1] * c1, na[1] * s1, na[0]],
        );
      }
    }
  }
  return b.mesh();
}

/**
 * Für das Höhenfeld an der Drehmaschine: je Radius die vorderste und hinterste Materialstelle des Achsschnitts
 * (Einstiche/Hinterschnitte dazwischen sind von vorn nicht zu sehen und werden übergangen).
 */
export function profileExtents(img: ProfileImage): (r: number) => [number, number] | null {
  const { w, h, v, z0, r0, res } = img;
  const front = new Float32Array(h).fill(NaN), back = new Float32Array(h).fill(NaN);
  // Übergang auf Bruchteile eines Pixels genau (Kantenglättung des Abtragsbilds), damit Fasen glatt werden
  const cross = (a: number, b: number) => (Math.abs(b - a) > 1e-6 ? Math.min(1, Math.max(0, (0.5 - a) / (b - a))) : 0.5);
  for (let j = 0; j < h; j++) {
    const row = j * w;
    for (let i = w - 1; i >= 0; i--) {
      if (v[row + i] >= 0.5) { front[j] = z0 + (i + 0.5 + (i + 1 < w ? cross(v[row + i], v[row + i + 1]) : 0.5)) * res; break; }
    }
    for (let i = 0; i < w; i++) {
      if (v[row + i] >= 0.5) { back[j] = z0 + (i + 0.5 - (i > 0 ? cross(v[row + i], v[row + i - 1]) : 0.5)) * res; break; }
    }
  }
  return (r: number) => {
    // zwischen den Pixelzeilen linear (Zeile j liegt bei r0 − (j + 0.5)·res)
    const fj = (r0 - r) / res - 0.5;
    const j = Math.floor(fj), t = fj - j;
    const a = j >= 0 && j < h && !Number.isNaN(front[j]) ? j : -1, b = j + 1 < h && j + 1 >= 0 && !Number.isNaN(front[j + 1]) ? j + 1 : -1;
    const near = t < 0.5 ? (a >= 0 ? a : -1) : (b >= 0 ? b : -1);
    if (near < 0) return null;
    if (a < 0 || b < 0) return [front[near], back[near]];
    // nur weich überblenden, wenn kein Absatz dazwischen liegt
    if (Math.abs(front[a] - front[b]) > 3 * res) return [front[near], back[near]];
    return [front[a] + (front[b] - front[a]) * t, back[a] + (back[b] - back[a]) * t];
  };
}
