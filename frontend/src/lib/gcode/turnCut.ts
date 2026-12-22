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
