/**
 * Abtragsfläche eines Drehsatzes im Halbschnitt (Z waagrecht, Radius senkrecht).
 *
 * Die Schneide wird als Rechteck der Breite `width` angenommen, das vom Bezugspunkt
 * (programmierter Punkt) aus nach +Z reicht (negative Breite: nach -Z). Außenwerkzeuge nehmen alles
 * ab Radius r nach außen weg, Innenwerkzeuge alles zwischen Achse und r.
 * Die überstrichene Fläche entlang einer Geraden ist die konvexe Hülle dieses
 * Rechtecks an Anfangs- und Endpunkt.
 */

export type Pt = [number, number];

/** Konvexe Hülle (Andrew's monotone chain), gegen den Uhrzeigersinn */
export function convexHull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Polygone (obere Hälfte, Radius >= 0) für den Satz (za, xa) -> (zb, xb).
 * x ist der Radius mit Vorzeichen: Fährt das Werkzeug über die Mitte (z. B. Plandrehen
 * bis X-1.6), wird an der Achse geteilt, damit nichts schräg abgeschnitten wird.
 */
export function turnCutPolygons(za: number, xa: number, zb: number, xb: number, width: number, inner: boolean, outer: number): Pt[][] {
  const parts: [number, number, number, number][] = [];
  if (xa * xb < 0) {
    const t = xa / (xa - xb);
    const zm = za + (zb - za) * t;
    parts.push([za, Math.abs(xa), zm, 0], [zm, 0, zb, Math.abs(xb)]);
  } else {
    parts.push([za, Math.abs(xa), zb, Math.abs(xb)]);
  }
  const w = width;
  return parts.map(([z0, r0, z1, r1]) => {
    const pts: Pt[] = [];
    for (const [z, r] of [[z0, r0], [z1, r1]]) {
      const lo = inner ? 0 : r;
      const hi = inner ? r : outer;
      pts.push([z, lo], [z + w, lo], [z, hi], [z + w, hi]);
    }
    return convexHull(pts);
  });
}

/** Mindestangaben aus der Bahn für innerToolUses() */
export interface TurnPath {
  count: number;
  type: Uint8Array | number[];
  pts: Float32Array | Float64Array | number[];
  tool: Int32Array | Uint16Array | number[];
  flags: Uint8Array | number[];
}

/**
 * Drehen ohne Rüstplan-Angabe innen/außen: je Werkzeugeinsatz (gleiches Werkzeug, gleiche Spindel, ohne Wechsel dazwischen)
 * aus der Bahn schätzen, ob innen gearbeitet wird. Ins Teil geht es immer Richtung -Z. Stimmen nach Weglänge gewichtet:
 * - schräger Schnitt/Bogen: Radius fällt mit der Tiefe (Bohrung wird enger) = innen, wächst = außen
 * - X-Bewegung direkt nach einem Schnitt ins Teil ist ein Absatz: nach innen = innen (Stufenbohrung), nach außen = außen
 * - sonst ist sie eine Zustellung bzw. ein Rückwärtsabsatz: nach außen = innen, nach innen = außen
 * - Durchgänge (Schruppen, Gewinde) werden von Mal zu Mal größer = innen, kleiner = außen
 * Liefert je Segment 1 = innen.
 */
export function innerToolUses(tp: TurnPath, rapid: number, dwell: number, subFlag: number): Uint8Array {
  const out = new Uint8Array(tp.count);
  let start = 0;
  const finish = (end: number) => {
    if (end <= start) return;
    // Eilgang-Bewegungen in X zählen nur im Arbeitsbereich (nicht die Fahrt zum/vom Wechselpunkt)
    let maxR = 0;
    for (let k = start; k < end; k++) {
      if (tp.type[k] === rapid || tp.type[k] === dwell) continue;
      const o = k * 6;
      maxR = Math.max(maxR, Math.hypot(tp.pts[o], tp.pts[o + 1]), Math.hypot(tp.pts[o + 3], tp.pts[o + 4]));
    }
    let score = 0;
    let prevIntoPart = false; // letzte Bewegung war ein Vorschub ins Teil
    // Durchgänge (Längsschnitt nach Eilgang-Rückzug in Z, z. B. Schruppen, Gewinde): werden sie größer = innen, kleiner = außen
    let sinceRapid = false;
    let passR = -1, passLen = 0;
    for (let k = start; k < end; k++) {
      if (tp.type[k] === dwell) continue;
      const o = k * 6;
      const xa = tp.pts[o], xb = tp.pts[o + 3];
      const ra = Math.hypot(xa, tp.pts[o + 1]), rb = Math.hypot(xb, tp.pts[o + 4]);
      const dr = rb - ra, dz = tp.pts[o + 5] - tp.pts[o + 2];
      const isRapid = tp.type[k] === rapid;
      const onAxis = ra < 0.05 || rb < 0.05;
      if (Math.abs(dr) > 1e-3 && !onAxis && (!isRapid || Math.max(ra, rb) <= maxR + 1)) {
        const w = isRapid ? Math.min(Math.abs(dr), 1) : Math.abs(dr);
        if (Math.abs(dz) < 1e-3) {
          // Plandrehen bis zur/über die Mitte ist Außenbearbeitung
          if (!isRapid && (xa * xb < 0 || Math.min(ra, rb) < 0.5)) score -= w;
          else score += (prevIntoPart ? dr < 0 : dr > 0) ? w : -w;
        } else if (!isRapid) {
          score += dr * dz > 0 ? Math.hypot(dr, dz) : -Math.hypot(dr, dz);
        }
      }
      if (isRapid && Math.abs(dz) > 1e-3) sinceRapid = true;
      else if (!isRapid && !onAxis && Math.abs(dr) < 1e-3 && Math.abs(dz) > 0.2 && sinceRapid) {
        const len = Math.abs(dz);
        if (passR >= 0 && Math.abs(ra - passR) > 1e-3) score += (ra > passR ? 1 : -1) * Math.min(len, passLen);
        passR = ra;
        passLen = len;
        sinceRapid = false;
      }
      prevIntoPart = !isRapid && !onAxis && dz < -1e-3;
    }
    if (score > 0) out.fill(1, start, end);
  };
  for (let k = 1; k <= tp.count; k++) {
    if (k === tp.count || tp.tool[k] !== tp.tool[k - 1] || (tp.flags[k] & subFlag) !== (tp.flags[k - 1] & subFlag)) {
      finish(k);
      start = k;
    }
  }
  return out;
}
