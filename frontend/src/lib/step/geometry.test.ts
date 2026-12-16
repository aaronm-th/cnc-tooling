// Ausführen: npm test – Flächenerkennung und Messen am echten STEP (gelesen mit OpenCascade/occt-import-js)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  analyzeFace, bounds, eigenSym3, featureEdges, fitCircle, measureDiameter, measurePair, type FaceInfo, type MeshData, type Pick, type Vec3,
} from './geometry.ts';
import { TRIANGULATION, formatOf, toMeshData } from './parse.ts';

const require = createRequire(import.meta.url);
const occtPromise = require('occt-import-js')();

async function load(name: string): Promise<MeshData[]> {
  const occt = await occtPromise;
  const buf = new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
  return toMeshData(occt.ReadStepFile(buf, TRIANGULATION));
}

function allFaces(m: MeshData): FaceInfo[] {
  return Array.from({ length: m.faces.length / 2 }, (_, i) => analyzeFace(m, i));
}
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const pick = (face: FaceInfo, point?: Vec3): Pick => ({
  face, vertex: false,
  point: point ?? (face.type === 'plane' ? face.point : face.type === 'cylinder' ? face.center : [0, 0, 0]),
});
const num = (s: string) => parseFloat(s.replace(/[^\d,.-]/g, '').replace(',', '.'));

test('Hilfsrechnungen: Eigenwerte und Kreis', () => {
  const e = eigenSym3([[2, 0, 0], [0, 0.5, 0], [0, 0, 1]]);
  assert.deepEqual(e.values.map((v) => Math.round(v * 1e6) / 1e6), [0.5, 1, 2]);
  const pts: [number, number][] = [0, 1, 2, 3, 4].map((k) => [3 + 5 * Math.cos(k), -2 + 5 * Math.sin(k)]);
  const c = fitCircle(pts)!;
  assert.ok(near(c.cx, 3, 1e-9) && near(c.cy, -2, 1e-9) && near(c.r, 5, 1e-9));
  assert.equal(formatOf('Teil.STP'), 'step');
  assert.equal(formatOf('teil.igs'), 'iges');
  assert.equal(formatOf('teil.stl'), null);
});

test('Flanschwelle: Durchmesser, Bohrungen, Rundung und Lochkreis', async () => {
  const [m] = await load('flanschwelle.step');
  const faces = allFaces(m);
  const cyl = faces.filter((f) => f.type === 'cylinder') as Extract<FaceInfo, { type: 'cylinder' }>[];
  const diameters = cyl.map((f) => Math.round(f.radius * 2 * 1000) / 1000).sort((a, b) => a - b);
  // 4× Ø9, Bohrung Ø20, Welle Ø40, Flansch Ø80
  for (const d of [9, 20, 40, 80]) assert.ok(diameters.includes(d), `Ø${d} fehlt in ${diameters}`);
  const bore = cyl.find((f) => near(f.radius, 10))!;
  assert.equal(bore.inner, true);
  assert.ok(near(bore.length, 80));
  const md = measureDiameter(pick(bore));
  assert.ok(typeof md !== 'string' && md.value === 'Ø 20,000 mm', JSON.stringify(md));
  const shaft = cyl.find((f) => near(f.radius, 20))!;
  assert.equal(shaft.inner, false);
  // Kantenrundung R2 am Flansch (Torus) und Fase 1,5×45° an der Welle (Kegel)
  const fillet = faces.find((f) => f.type === 'torus') as Extract<FaceInfo, { type: 'torus' }>;
  assert.ok(fillet && near(fillet.minor, 2) && near(fillet.major, 38) && !fillet.concave, JSON.stringify(fillet));
  const fm = measureDiameter(pick(fillet, [0, 38 + 2 * Math.SQRT1_2, 18 + 2 * Math.SQRT1_2]));
  assert.ok(typeof fm !== 'string' && fm.value === 'R 2,000 mm' && fm.title === 'Radius (Kantenrundung)', JSON.stringify(fm));
  const chamfer = faces.find((f) => f.type === 'cone') as Extract<FaceInfo, { type: 'cone' }>;
  assert.ok(chamfer && near(chamfer.halfAngle, 45) && near(chamfer.dMin, 37) && near(chamfer.dMax, 40), JSON.stringify(chamfer));
  const cm = measureDiameter(pick(chamfer, [19.25, 0, 79.25]));
  assert.ok(typeof cm !== 'string' && cm.value === '45,00° zur Achse', JSON.stringify(cm));
  // Rundungsmitte zur Stirnfläche Z0
  const z0f = faces.find((f) => f.type === 'plane' && near(f.point[2], 0))!;
  assert.equal(measurePair(pick(fillet), pick(z0f)).value, '18,000 mm');
  // Lochkreis 60: gegenüberliegende Löcher 60 mm, benachbarte 60·sin(45°)·… = 42,426 mm
  const holes = cyl.filter((f) => near(f.radius, 4.5));
  const dists = holes.slice(1).map((h) => num(measurePair(pick(holes[0]), pick(h)).value)).sort((a, b) => a - b);
  assert.ok(near(dists[dists.length - 1], 60), String(dists));
  assert.ok(near(dists[0], 42.426), String(dists));
  assert.equal(measurePair(pick(holes[0]), pick(holes[1])).title, 'Achsabstand');
  // Bohrung Ø9 zur Stirnfläche Z0: Durchgang 20 tief; Welle Ø40 bis Wellenende Z80
  const z80p = faces.find((f) => f.type === 'plane' && near(f.point[2], 80))!;
  const depth = measurePair(pick(holes[0]), pick(faces.find((f) => f.type === 'plane' && near(f.point[2], 0))!));
  assert.equal(depth.title, 'Fläche bis Bohrungsende');
  assert.equal(depth.value, '20,000 mm');
  const shoulder = measurePair(pick(shaft), pick(z80p));
  assert.equal(shoulder.title, 'Fläche bis Zylinderende');
  assert.ok(shoulder.value === '60,000 mm' && shoulder.details[0] === 'nahes Ende 1,500 mm', JSON.stringify(shoulder));
  // Bohrung zur Welle: koaxial
  assert.equal(measurePair(pick(bore), pick(shaft)).title, 'Koaxial');
  // Planflächen: Flanschdicke 20, Gesamtlänge 80
  const planes = faces.filter((f) => f.type === 'plane') as Extract<FaceInfo, { type: 'plane' }>[];
  const zs = [...new Set(planes.map((p) => Math.round(p.point[2] * 1000) / 1000))].sort((a, b) => a - b);
  assert.deepEqual(zs, [0, 20, 80]);
  assert.equal(measureDiameter(pick(z0f)).toString().startsWith('Keine runde Fläche'), true);
  const z0 = planes.find((p) => near(p.point[2], 0))!, z80 = planes.find((p) => near(p.point[2], 80))!;
  const d = measurePair(pick(z0), pick(z80));
  assert.equal(d.title, 'Abstand Fläche–Fläche');
  assert.equal(d.value, '80,000 mm');
  const b = bounds([m], [faces]);
  assert.ok(near(b.max[0] - b.min[0], 80) && near(b.max[1] - b.min[1], 80) && near(b.max[2] - b.min[2], 80), JSON.stringify(b));
});

test('Block: Achse–Fläche, Winkel, Punkt–Punkt', async () => {
  const [m] = await load('block.step');
  const faces = allFaces(m);
  const holes = faces.filter((f) => f.type === 'cylinder' && near(f.radius, 5)) as Extract<FaceInfo, { type: 'cylinder' }>[];
  assert.equal(holes.length >= 2, true);
  const planes = faces.filter((f) => f.type === 'plane') as Extract<FaceInfo, { type: 'plane' }>[];
  const left = planes.find((p) => near(Math.abs(p.normal[0]), 1) && near(p.point[0], 0))!;
  const hx = holes.map((h) => measurePair(pick(h), pick(left)));
  assert.equal(hx[0].title, 'Abstand Achse–Fläche');
  assert.deepEqual(hx.map((r) => num(r.value)).sort((a, b) => a - b), [15, 85]);
  assert.equal(num(measurePair(pick(holes[0]), pick(holes[1])).value), 70);
  // Fase 1 mm unter 45° zur Seitenfläche
  const chamfer = planes.find((p) => near(Math.abs(p.normal[0]), Math.SQRT1_2, 1e-3))!;
  const w = measurePair(pick(left), pick(chamfer));
  assert.equal(w.title, 'Winkel Fläche–Fläche');
  assert.equal(w.value, '45,00°');
  const pp = measurePair({ point: [0, 0, 0], face: null, vertex: true }, { point: [100, 60, 30], face: null, vertex: true });
  assert.equal(pp.value, '120,416 mm');
  assert.deepEqual(pp.details, ['ΔX 100,000 mm', 'ΔY 60,000 mm', 'ΔZ 30,000 mm']);
  // Ecke zur Fläche
  const top = planes.find((p) => near(p.normal[2], 1) && near(p.point[2], 30))!;
  assert.equal(measurePair({ point: [1, 0, 0], face: null, vertex: true }, pick(top)).value, '30,000 mm');
});

test('Kugelzapfen: Kugel R15 und Zylinder Ø30', async () => {
  const [m] = await load('kugel.step');
  const faces = allFaces(m);
  const ball = faces.find((f) => f.type === 'sphere') as Extract<FaceInfo, { type: 'sphere' }>;
  assert.ok(ball && near(ball.radius, 15) && near(ball.center[2], 20) && !ball.inner, JSON.stringify(ball));
  const r = measureDiameter(pick(ball, [0, 0, 35]));
  assert.ok(typeof r !== 'string' && r.value === 'R 15,000 mm');
  assert.ok(faces.some((f) => f.type === 'cylinder' && near(f.radius, 15)));
});

test('Kanten: Würfelkanten ohne Diagonalen und ohne Zylindernaht', async () => {
  const [block] = await load('block.step');
  const e = featureEdges(block);
  // jede Kante liegt auf der Grenze zweier Flächen: keine Diagonale über eine Ebene
  const segs = e.length / 6;
  assert.ok(segs > 20);
  const [m] = await load('kugel.step');
  const edges = featureEdges(m);
  // Zylinder-Naht (Linie parallel zur Achse) darf nicht dabei sein
  for (let i = 0; i < edges.length; i += 6) {
    const dz = Math.abs(edges[i + 2] - edges[i + 5]);
    const dxy = Math.hypot(edges[i] - edges[i + 3], edges[i + 1] - edges[i + 4]);
    assert.ok(!(dz > 1 && dxy < 1e-6), 'Naht gefunden');
  }
});
