import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convexHull, turnCutPolygons } from './turnCut.ts';

const BIG = 1000;

/** kleinster Z-Wert, den das Polygon auf Höhe r erreicht (linke Kante) */
function leftEdgeAt(poly: [number, number][], r: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [z1, r1] = poly[i];
    const [z2, r2] = poly[(i + 1) % poly.length];
    if ((r1 - r) * (r2 - r) > 0 || r1 === r2) continue;
    const t = (r - r1) / (r2 - r1);
    best = Math.min(best, z1 + (z2 - z1) * t);
  }
  return best;
}

test('Hülle eines Quadrats mit Innenpunkt', () => {
  const h = convexHull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]);
  assert.equal(h.length, 4);
});

test('Plandrehen über die Mitte ergibt eine senkrechte Stirnfläche', () => {
  // G00 X46. Z0. / G01 X-1.6  -> Radius 23 bis -0.8
  const polys = turnCutPolygons(0, 23, 0, -0.8, 1.6, false, BIG);
  assert.equal(polys.length, 2);
  for (const r of [0.1, 5, 12, 22.9]) {
    const z = Math.min(...polys.map((p) => leftEdgeAt(p, r)));
    assert.ok(Math.abs(z) < 1e-9, `Stirnfläche bei r=${r}: z=${z}`);
  }
});

test('Längsdrehen schneidet nicht vor den Bezugspunkt', () => {
  // Z-50 Absatz: G01 Z-50 auf R12.5, dann X38 (R19) plan hoch
  const [a] = turnCutPolygons(0, 12.5, -50, 12.5, 1.6, false, BIG);
  assert.ok(Math.abs(leftEdgeAt(a, 15) - -50) < 1e-9);
  const [b] = turnCutPolygons(-50, 12.5, -50, 19, 1.6, false, BIG);
  assert.ok(Math.abs(leftEdgeAt(b, 15) - -50) < 1e-9);
});

test('Innenbearbeitung reicht bis zur Achse', () => {
  const [p] = turnCutPolygons(0, 5, -10, 5, 0.8, true, BIG);
  const rs = p.map((q) => q[1]);
  assert.equal(Math.min(...rs), 0);
  assert.equal(Math.max(...rs), 5);
});

test('negative Breite: Stechschneide reicht vom Bezugspunkt nach -Z', () => {
  // Abstechen bei Z-70.5 mit 3 mm, Bezug teileseitig: Einstich -73.5 bis -70.5
  const [p] = turnCutPolygons(-70.5, 22, -70.5, 0, -3, false, BIG);
  const zs = p.map((q) => q[0]);
  assert.equal(Math.min(...zs), -73.5);
  assert.equal(Math.max(...zs), -70.5);
});
