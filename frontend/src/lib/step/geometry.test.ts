// Ausführen: npm test – Flächenerkennung und Messen am echten STEP (gelesen mit OpenCascade/occt-import-js)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  add, analyzeFace, bounds, edgeOfSegment, eigenSym3, featureEdges, fitCircle, massProps, measureDiameter, measurePair, scale,
  type EdgeInfo, type EdgeShape, type FaceInfo, type MeshData, type Pick, type Vec3,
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
  assert.equal(e.list.length, 52); // 48 Geraden (Außenkanten, Fasen, Tasche) + 4 Bohrungskanten
  assert.equal(e.list.filter((x) => x.type === 'line').length, 48);
  // jedes Segment gehört zu genau einer Kante
  assert.equal(e.list.reduce((n, x) => n + x.count, 0), e.positions.length / 6);
  assert.equal(edgeOfSegment(e.list, e.list[7].first + e.list[7].count - 1), 7);
  // Ecken: senkrechte Außen- und Taschenkanten sind gefast → je 8 Ecken oben und unten, außen und in der Tasche
  assert.equal(e.corners.length / 3, 32);
  const [m] = await load('kugel.step');
  const edges = featureEdges(m).positions;
  // Zylinder-Naht (Linie parallel zur Achse) darf nicht dabei sein
  for (let i = 0; i < edges.length; i += 6) {
    const dz = Math.abs(edges[i + 2] - edges[i + 5]);
    const dxy = Math.hypot(edges[i] - edges[i + 3], edges[i + 1] - edges[i + 4]);
    assert.ok(!(dz > 1 && dxy < 1e-6), 'Naht gefunden');
  }
});

const edgePick = (edge: EdgeShape, point?: Vec3): Pick => ({
  face: null, vertex: false, edge,
  point: point ?? (edge.type === 'line' ? edge.a : edge.type === 'circle' ? add(edge.center, scale(basisU(edge.axis), edge.radius)) : [0, 0, 0]),
});
const basisU = (a: Vec3): Vec3 => (Math.abs(a[0]) < 0.9 ? [0, -a[2], a[1]] : [a[2], 0, -a[0]]).map((v, _, arr) => v / Math.hypot(...arr)) as Vec3;

test('Kanten anklicken: Kreise der Flanschwelle', async () => {
  const [m] = await load('flanschwelle.step');
  const list = featureEdges(m).list;
  const circles = list.filter((x) => x.type === 'circle') as Extract<EdgeInfo, { type: 'circle' }>[];
  assert.equal(circles.length, 16);
  assert.ok(circles.every((c) => c.closed));
  const holesTop = circles.filter((c) => near(c.radius, 4.5) && near(c.center[2], 20));
  assert.equal(holesTop.length, 4);
  const d = measureDiameter(edgePick(holesTop[0]));
  assert.ok(typeof d !== 'string' && d.value === 'Ø 9,000 mm' && d.title === 'Durchmesser (Kante)');
  // Lochabstand über die Kanten: benachbart 42,426, gegenüber 60
  const spacing = holesTop.slice(1).map((h) => num(measurePair(edgePick(holesTop[0]), edgePick(h)).value)).sort((a, b) => a - b);
  assert.deepEqual(spacing.map((v) => v.toFixed(3)), ['42.426', '42.426', '60.000']);
  // Bohrung oben und unten: koaxial, 80 tief
  const bore = circles.filter((c) => near(c.radius, 10));
  const deep = measurePair(edgePick(bore[0]), edgePick(bore[1]));
  assert.equal(deep.title, 'Abstand Kreis–Kreis (koaxial)');
  assert.equal(deep.value, '80,000 mm');
  // Bohrungskante zur Unterseite
  const bottom = allFaces(m).find((f) => f.type === 'plane' && near(f.point[2], 0))!;
  const kf = measurePair(edgePick(holesTop[0]), pick(bottom));
  assert.equal(kf.title, 'Abstand Kreis–Fläche');
  assert.equal(kf.value, '20,000 mm');
  // Kreiskante zu Bohrungsfläche: wie Achsabstand
  const holeFace = allFaces(m).find((f) => f.type === 'cylinder' && near(f.radius, 4.5) && near(f.center[0], -holesTop[0].center[0]) && near(f.center[1], -holesTop[0].center[1]))!;
  assert.equal(measurePair(edgePick(holesTop[0]), pick(holeFace, holeFace.type === 'cylinder' ? holeFace.center : undefined)).value, '60,000 mm');
  // Fasenkante oben Ø37
  const chamfer = circles.find((c) => near(c.center[2], 80) && near(c.radius, 18.5))!;
  const cd = measureDiameter(edgePick(chamfer));
  assert.ok(typeof cd !== 'string' && cd.value === 'Ø 37,000 mm');
});

test('Kanten anklicken: Geraden und Bögen', async () => {
  const [block] = await load('block.step');
  const list = featureEdges(block).list;
  const lines = list.filter((x) => x.type === 'line') as Extract<EdgeInfo, { type: 'line' }>[];
  const find = (f: (l: Extract<EdgeInfo, { type: 'line' }>) => boolean) => lines.find(f)!;
  // Außenkante vorne oben (y=0, z=30) und hinten oben (y=60, z=30)
  const front = find((l) => near(l.a[1], 0) && near(l.b[1], 0) && near(l.a[2], 30) && near(l.b[2], 30));
  const back = find((l) => near(l.a[1], 60) && near(l.b[1], 60) && near(l.a[2], 30) && near(l.b[2], 30));
  const len1 = measureDiameter(edgePick(front));
  assert.ok(typeof len1 !== 'string' && len1.title === 'Kantenlänge' && len1.value === '98,000 mm');
  const kk = measurePair(edgePick(front), edgePick(back));
  assert.equal(kk.title, 'Abstand Kante–Kante');
  assert.equal(kk.value, '60,000 mm');
  // Bohrungsmitte zur vorderen Kante: y=45
  const hole = list.find((x) => x.type === 'circle' && near(x.center[0], 15) && near(x.center[2], 30))!;
  const mk = measurePair(edgePick(front), edgePick(hole));
  assert.equal(mk.title, 'Abstand Kreismitte–Kante');
  assert.equal(mk.value, '45,000 mm');
  // Kante zur Unterseite: 30
  const bottom = allFaces(block).find((f) => f.type === 'plane' && near(f.normal[2] ** 2, 1) && near(f.point[2], 0))!;
  const kf = measurePair(edgePick(front), pick(bottom));
  assert.equal(kf.title, 'Abstand Kante–Fläche');
  assert.equal(kf.value, '30,000 mm');
  // senkrechte Kante gegen waagrechte: 90°
  const vertical = find((l) => near(Math.abs(l.dir[2]), 1) && near(l.length, 30));
  assert.equal(measurePair(edgePick(front), edgePick(vertical)).value, '90,00°');
  // Fasenkante gegen Außenkante: 45°
  const chamfer = find((l) => near(l.length, Math.SQRT2) && near(l.a[2], 30) && near(l.b[2], 30));
  assert.equal(measurePair(edgePick(chamfer), edgePick(front)).value, '45,00°');
  // Ecke auf Kante: Abstand Punkt–Kante
  const pk = measurePair({ point: [0, 59, 0], face: null, vertex: true }, edgePick(front));
  assert.equal(pk.title, 'Abstand Punkt–Kante');
  assert.equal(pk.value, mmStr(Math.hypot(59, 30)));

  // Eckplatte: Bögen R6 über 90°
  const [plate] = await load('eckplatte.step');
  const arcs = featureEdges(plate).list.filter((x) => x.type === 'circle') as Extract<EdgeInfo, { type: 'circle' }>[];
  assert.equal(arcs.length, 8);
  assert.ok(arcs.every((a) => !a.closed && near(a.span, 90, 0.01) && near(a.radius, 6)));
  const r = measureDiameter(edgePick(arcs[0]));
  assert.ok(typeof r !== 'string' && r.title === 'Radius (Kante)' && r.value === 'R 6,000 mm');
  assert.ok(typeof r !== 'string' && r.details.includes('Bogenlänge 9,425 mm'));
  // Mittelpunkte zweier Ecken auf derselben Seite: 80 - 2·6 = 68
  const top = arcs.filter((a) => near(a.center[2], 10) && near(a.center[1], 6));
  assert.equal(measurePair(edgePick(top[0]), edgePick(top[1])).value, '68,000 mm');
});

const mmStr = (v: number) => `${v.toFixed(3).replace('.', ',')} mm`;

test('Volumen und Oberfläche: Abweichung zum exakten CAD-Volumen unter 0,25 %', async () => {
  // Sollwerte: exakte Volumen aus OpenCascade (BRepGProp) für die Testteile
  const exact: Record<string, number> = { 'flanschwelle.step': 145355.898, 'block.step': 167247.611, 'kugel.step': 21205.750, 'eckplatte.step': 39690.973 };
  for (const [name, v] of Object.entries(exact)) {
    const [m] = await load(name);
    assert.equal(featureEdges(m).open, 0, `${name} geschlossen`);
    const { volume } = massProps(m, [50, 30, 15]);
    assert.ok(Math.abs(volume / v - 1) < 0.0025, `${name}: ${volume} statt ${v}`);
  }
  // Eckplatte 80×50×10 mit R6-Ecken: Oberfläche exakt 2·(4000 − 4·(36 − 9π)) + 10·(2·68 + 2·38 + 12π)
  const [plate] = await load('eckplatte.step');
  const area = 2 * (4000 - 4 * (36 - 9 * Math.PI)) + 10 * (2 * 68 + 2 * 38 + 12 * Math.PI);
  assert.ok(Math.abs(massProps(plate).area / area - 1) < 0.0025);
});
