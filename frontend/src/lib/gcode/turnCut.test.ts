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

test('Innen/außen aus der Bahn: Schruppen, Kontur, Gewinde, Plandrehen', async () => {
  const { interpret } = await import('./interpreter.ts');
  const { innerToolUses } = await import('./turnCut.ts');
  const { SEG_DWELL, SEG_RAPID, SEGF_SUB } = await import('./types.ts');
  const run = (code: string) => {
    const tp = interpret(code, { kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [] });
    const inner = innerToolUses(tp, SEG_RAPID, SEG_DWELL, SEGF_SUB);
    const byTool = new Map<number, number>();
    for (let k = 0; k < tp.count; k++) byTool.set(tp.tool[k], inner[k]);
    return Object.fromEntries(byTool);
  };
  const res = run(`G97 S1000 M3
T0101
G0 X42. Z2.
G1 X0. F.2
G0 Z3. X38.
G1 Z-30.
X42.
G0 Z2.
X34.
G1 Z-20.
X42.
G0 X100. Z100.
T0202
G0 X10. Z2.
G1 Z-20. F.15
X9.
G0 Z2.
X11.
G1 X12.
Z-15.
X11.
G0 Z2.
X100. Z100.
T0303
G0 X14. Z2.
G1 X20. Z0. F.1
Z-5.
X16. Z-7.
Z-15.
X14.
G0 X100. Z100.
T0404
G0 X11.5 Z3.
G32 Z-12. F1.5
G0 X11.
Z3.
X11.8
G32 Z-12. F1.5
G0 X11.
Z3.
X12.
G32 Z-12. F1.5
G0 X11.
Z3.
X100. Z100.
M30`);
  // T1 Plandrehen + Außenschruppen, T2 Innenschruppen, T3 Innenkontur (enger mit der Tiefe), T4 Innengewinde
  assert.deepEqual(res, { 1: 0, 2: 1, 3: 1, 4: 1 });
});
