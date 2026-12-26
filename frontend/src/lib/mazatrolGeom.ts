// Geometrie für die Vorschau eines Mazatrol-Fräsprogramms: Formsequenz (FIG) einer Einheit -> Kontur als Polylinie,
// dazu der Fräsermittelpunktweg (um den Fräserradius zur Werkzeugseite versetzt).
//
// Die eigentliche Bahn (Zustellungen, An-/Abfahren) berechnet die Steuerung selbst – die Vorschau zeigt Kontur,
// Werkzeugseite und den vom Fräser überstrichenen Streifen.

import type { MzUnit } from './mazatrol.ts';

export type Pt = [number, number];

export interface UnitContour {
  /** Kontur (fein unterteilt, Bögen und Eckenradien als Polylinie) */
  pts: Pt[];
  closed: boolean;
  /** Fräsermittelpunktweg; leer, wenn keine Seite/kein Durchmesser bekannt */
  center: Pt[];
  /** Fräserdurchmesser (größter der Werkzeugsequenz) */
  toolDia: number;
  /** +1 Werkzeug links der Kontur, -1 rechts, 0 Mitte, null unbekannt (Fläche) */
  side: 1 | -1 | 0 | null;
  depth: number | null;
  warnings: string[];
}

const num = (v: string | undefined): number | null => {
  const t = (v ?? '').trim().replace(',', '.');
  if (!t || t === '?' || t === '*') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

type Prim =
  | { kind: 'line'; a: Pt; b: Pt }
  | { kind: 'arc'; a: Pt; b: Pt; c: Pt; ccw: boolean };

/** Art des Formelements: Gerade, Bogen gegen (CCW) oder im Uhrzeigersinn (CW) – deutsch und englisch */
function elementKind(ptn: string): 'line' | 'ccw' | 'cw' | null {
  const p = ptn.trim().toUpperCase().split(/\s+/)[0] ?? '';
  if (p === 'LINE' || p === 'LINIE' || p === 'LIN') return 'line';
  if (p === 'CCW' || p === 'LINKS') return 'ccw';
  if (p === 'CW' || p === 'RECHTS') return 'cw';
  return null;
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (v: Pt) => Math.hypot(v[0], v[1]);
const norm = (v: Pt): Pt => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };

/** Mittelpunkt eines Bogens aus Radius: kleiner Bogen (Mazatrol wählt ohne Angabe den kürzeren) */
function centerFromRadius(a: Pt, b: Pt, r: number, ccw: boolean): Pt | null {
  const d = len(sub(b, a));
  if (d < 1e-9 || Math.abs(r) < d / 2 - 1e-6) return null;
  const h = Math.sqrt(Math.max(r * r - (d / 2) ** 2, 0));
  const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const u = norm(sub(b, a));
  const left: Pt = [-u[1], u[0]];
  // kleiner Bogen gegen den Uhrzeigersinn: Mittelpunkt links der Sehne
  const s = ccw ? 1 : -1;
  return [m[0] + left[0] * h * s, m[1] + left[1] * h * s];
}

function tessArc(p: Extract<Prim, { kind: 'arc' }>, out: Pt[]) {
  const r = len(sub(p.a, p.c));
  const a0 = Math.atan2(p.a[1] - p.c[1], p.a[0] - p.c[0]);
  let a1 = Math.atan2(p.b[1] - p.c[1], p.b[0] - p.c[0]);
  if (p.ccw) { while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI; } else { while (a1 >= a0 - 1e-9) a1 -= 2 * Math.PI; }
  if (len(sub(p.a, p.b)) < 1e-9) a1 = a0 + (p.ccw ? 2 : -2) * Math.PI;
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 36)));
  for (let i = 1; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    out.push(i === n ? [...p.b] as Pt : [p.c[0] + r * Math.cos(t), p.c[1] + r * Math.sin(t)]);
  }
}

/** Formsequenz -> Kontur */
export function unitContour(unit: MzUnit): UnitContour {
  const warnings: string[] = [];
  const rows = unit.shapes.filter((r) => Object.values(r).some((v) => String(v ?? '').trim()));
  const prims: Prim[] = [];
  const corners: (string | undefined)[] = []; // Ecke am Ende des Elements i
  let cur: Pt | null = null;
  rows.forEach((row, i) => {
    const kind = elementKind(row.PTN ?? '');
    const x = num(row.X), y = num(row.Y);
    if (!cur) {
      // erstes Element: Startpunkt der Kontur
      if (x === null || y === null) { warnings.push(`FIG ${i + 1}: Startpunkt ohne X/Y`); return; }
      cur = [x, y];
      return;
    }
    if (!kind) { warnings.push(`FIG ${i + 1}: Formelement „${row.PTN}“ wird in der Vorschau nicht dargestellt`); return; }
    if (x === null || y === null) warnings.push(`FIG ${i + 1}: Endpunkt unvollständig (X/Y) – fehlender Wert wie zuvor angenommen`);
    const b: Pt = [x ?? cur[0], y ?? cur[1]];
    if (kind === 'line') prims.push({ kind: 'line', a: cur, b });
    else {
      const ccw = kind === 'ccw';
      const I = num(row.I), J = num(row.J), R = num(row['R/th']);
      const c: Pt | null = I !== null && J !== null ? [I, J] : R !== null ? centerFromRadius(cur, b, R, ccw) : null;
      if (!c) { warnings.push(`FIG ${i + 1}: Bogen ohne Mittelpunkt/Radius – als Gerade gezeichnet`); prims.push({ kind: 'line', a: cur, b }); }
      else {
        // Mittelpunkt auf gleichen Abstand bringen (Rundungen in der Liste)
        const r = len(sub(cur, c));
        if (Math.abs(r - len(sub(b, c))) > 0.01) warnings.push(`FIG ${i + 1}: Bogen passt nicht (Radius Anfang ${r.toFixed(3)}, Ende ${len(sub(b, c)).toFixed(3)})`);
        prims.push({ kind: 'arc', a: cur, b, c, ccw });
      }
    }
    corners[prims.length - 1] = row.CNR?.trim() || undefined;
    cur = b;
  });

  // Eckenradien/Fasen zwischen zwei Geraden
  const out: Prim[] = [];
  for (let k = 0; k < prims.length; k++) {
    const p = prims[k];
    out.push(p);
    const cnr = corners[k];
    const q = prims[k + 1];
    if (!cnr || !q) continue;
    const m = cnr.toUpperCase().match(/^([RC])\s*(-?[\d.]+)/);
    const v = m ? Number(m[2]) : NaN;
    if (!m || !(v > 0)) continue;
    if (p.kind !== 'line' || q.kind !== 'line') { warnings.push(`Ecke ${cnr} zwischen Bogen und Element wird in der Vorschau spitz gezeichnet`); continue; }
    const V = p.b;
    const u1 = norm(sub(p.b, p.a)), u2 = norm(sub(q.b, q.a));
    const cross = u1[0] * u2[1] - u1[1] * u2[0];
    const dot = u1[0] * u2[0] + u1[1] * u2[1];
    const turn = Math.atan2(cross, dot);
    if (Math.abs(turn) < 1e-6) continue;
    const t = m[1] === 'R' ? v * Math.tan(Math.abs(turn) / 2) : v;
    if (t > len(sub(p.b, p.a)) + 1e-6 || t > len(sub(q.b, q.a)) + 1e-6) { warnings.push(`Ecke ${cnr} ist größer als die angrenzenden Elemente`); continue; }
    const T1: Pt = [V[0] - u1[0] * t, V[1] - u1[1] * t];
    const T2: Pt = [V[0] + u2[0] * t, V[1] + u2[1] * t];
    p.b = T1;
    q.a = T2;
    if (m[1] === 'R') {
      const n: Pt = turn > 0 ? [-u1[1], u1[0]] : [u1[1], -u1[0]];
      out.push({ kind: 'arc', a: T1, b: T2, c: [T1[0] + n[0] * v, T1[1] + n[1] * v], ccw: turn > 0 });
    } else out.push({ kind: 'line', a: T1, b: T2 });
  }

  const pts: Pt[] = out.length ? [[...out[0].a] as Pt] : cur ? [cur] : [];
  for (const p of out) {
    if (p.kind === 'line') pts.push([...p.b] as Pt);
    else tessArc(p, pts);
  }
  const closed = pts.length > 2 && len(sub(pts[0], pts[pts.length - 1])) < 1e-3;

  const toolDia = Math.max(0, ...unit.tools.map((t) => num(t['NOM-φ']) ?? 0));
  const depth = num(unit.params.DEPTH);
  let side: UnitContour['side'] = null;
  const type = unit.type;
  if (type === 'LINE LFT') side = 1;
  else if (type === 'LINE RGT') side = -1;
  else if (type === 'LINE CTR') side = 0;
  else if (type === 'LINE OUT' || type === 'LINE IN') {
    // geschlossene Kontur: gegen den Uhrzeigersinn liegt das Innere links
    const ccw = area(pts) > 0;
    side = (type === 'LINE OUT') === ccw ? -1 : 1;
  }
  const center = side !== null && toolDia > 0 ? offset(pts, (side * toolDia) / 2, closed) : [];
  return { pts, closed, center, toolDia, side, depth, warnings };
}

/** Fläche mit Vorzeichen (> 0: gegen den Uhrzeigersinn) */
export function area(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Polylinie um d versetzen (d > 0: nach links in Laufrichtung); Ecken als Schnittpunkt, spitze Ecken gekappt */
export function offset(pts: Pt[], d: number, closed: boolean): Pt[] {
  if (pts.length < 2 || d === 0) return pts.map((p) => [...p] as Pt);
  // doppelte Punkte entfernen
  const p: Pt[] = [];
  for (const q of pts) if (!p.length || len(sub(q, p[p.length - 1])) > 1e-9) p.push(q);
  const n = p.length;
  const seg = (i: number): Pt => { const u = norm(sub(p[(i + 1) % n], p[i])); return [-u[1], u[0]]; };
  const out: Pt[] = [];
  const last = closed ? n - 1 : n; // geschlossen: letzter Punkt = erster
  for (let i = 0; i < last; i++) {
    let a: Pt | null = i > 0 ? seg(i - 1) : closed ? seg(n - 2) : null;
    let b: Pt | null = i < n - 1 ? seg(i) : null;
    if (closed && i === 0) b = seg(0);
    if (!a) a = b;
    if (!b) b = a;
    const mx = a![0] + b![0], my = a![1] + b![1];
    const ml = Math.hypot(mx, my);
    let ox = a![0], oy = a![1];
    if (ml > 1e-6) { const k = Math.min(2 / ml, 3); ox = (mx / ml) * k; oy = (my / ml) * k; }
    out.push([p[i][0] + ox * d, p[i][1] + oy * d]);
  }
  if (closed) out.push([...out[0]] as Pt);
  return out;
}

/** Einheiten, die eine Kontur zum Zeichnen haben */
export const CONTOUR_UNITS = ['FACE MILL', 'LINE CTR', 'LINE RGT', 'LINE LFT', 'LINE OUT', 'LINE IN', 'CHMF OUT', 'POCKET', 'PCKT MT', 'STEP', 'SLOT'];
