// Ausführen: npm test – 3D-Modell in der Simulation ausrichten (Drehachse, Nullpunkt, Achsschnitt)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { analyzeAll, bounds, featureEdges, type Vec3 } from './geometry.ts';
import { TRIANGULATION, toMeshData } from './parse.ts';
import { alignToZ, defaultPartSetup, findTurnAxis, partGeometry, placement, type ModelInput, type PartSetup } from './placement.ts';

const require = createRequire(import.meta.url);
const occtPromise = require('occt-import-js')();

async function load(name: string): Promise<ModelInput> {
  const occt = await occtPromise;
  const meshes = toMeshData(occt.ReadStepFile(new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url))), TRIANGULATION));
  const faces = analyzeAll(meshes);
  return { meshes, faces, edges: meshes.map(featureEdges), box: bounds(meshes, faces) };
}
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const boxOf = (m: ModelInput, setup: Partial<PartSetup>, kind: 'lathe' | 'mill') =>
  partGeometry(m, placement(m, { ...defaultPartSetup(), ...setup }, kind), kind).box;
const assertBox = (b: { min: Vec3; max: Vec3 }, min: Vec3, max: Vec3, eps = 0.05) => {
  for (let k = 0; k < 3; k++) {
    assert.ok(near(b.min[k], min[k], eps), `min[${k}] ${b.min[k]} ≠ ${min[k]}`);
    assert.ok(near(b.max[k], max[k], eps), `max[${k}] ${b.max[k]} ≠ ${max[k]}`);
  }
};

test('Drehung auf Z', () => {
  for (const d of [[1, 0, 0], [0, -1, 0], [0, 0, -1], [0.6, 0, 0.8], [0, 0, 1]] as Vec3[]) {
    const r = alignToZ(d);
    const z = [r[6] * d[0] + r[7] * d[1] + r[8] * d[2], r[0] * d[0] + r[1] * d[1] + r[2] * d[2]];
    assert.ok(near(z[0], 1, 1e-9) && near(z[1], 0, 1e-9), String(d));
    // Determinante 1 (keine Spiegelung)
    const det = r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);
    assert.ok(near(det, 1, 1e-9));
  }
});

test('Drehteil: Achse erkannt, Z0 an der Planfläche, Achsschnitt', async () => {
  const m = await load('flanschwelle.step');
  const axis = findTurnAxis(m.faces)!;
  assert.deepEqual(axis.dir, [0, 0, 1]);
  assertBox(boxOf(m, {}, 'lathe'), [-40, -40, -80], [40, 40, 0]);
  // umgedreht und verschoben: gleiche Abmessungen, Z0 wieder rechts
  assertBox(boxOf(m, { flip: true, dz: -2 }, 'lathe'), [-40, -40, -82], [40, 40, -2]);
  const g = partGeometry(m, placement(m, defaultPartSetup(), 'lathe'), 'lathe');
  const s = g.section!;
  assert.ok(s.length > 0 && s.length % 4 === 0);
  let rmax = 0, zmin = 0;
  for (let i = 0; i < s.length; i += 2) { rmax = Math.max(rmax, Math.abs(s[i + 1])); zmin = Math.min(zmin, s[i]); }
  assert.ok(near(rmax, 40, 0.01) && near(zmin, -80, 0.01));
  assert.equal(g.edges.length % 6, 0);
});

test('Drehteil liegt quer im CAD: Achse wird auf Z gelegt', async () => {
  const m = await load('flanschwelle.step');
  // Modell um 90° um Y drehen (Achse zeigt dann in X) und verschieben
  const turned: ModelInput = {
    meshes: m.meshes.map((x) => {
      const p = new Float32Array(x.positions.length), n = new Float32Array(x.normals.length);
      for (let i = 0; i < p.length; i += 3) {
        p[i] = x.positions[i + 2] + 5; p[i + 1] = x.positions[i + 1] - 7; p[i + 2] = -x.positions[i];
        n[i] = x.normals[i + 2]; n[i + 1] = x.normals[i + 1]; n[i + 2] = -x.normals[i];
      }
      return { ...x, positions: p, normals: n };
    }),
    faces: [], edges: [],
  };
  turned.faces = analyzeAll(turned.meshes);
  const axis = findTurnAxis(turned.faces)!;
  assert.ok(near(Math.abs(axis.dir[0]), 1, 1e-6));
  assertBox(boxOf(turned, {}, 'lathe'), [-40, -40, -80], [40, 40, 0]);
});

test('Fräsen: Nullpunkt und Lage', async () => {
  const m = await load('block.step'); // 100 × 60 × 30
  assertBox(boxOf(m, {}, 'mill'), [0, 0, -30], [100, 60, 0], 1e-6);
  assertBox(boxOf(m, { ref_x: 'center', ref_y: 'center' }, 'mill'), [-50, -30, -30], [50, 30, 0], 1e-6);
  assertBox(boxOf(m, { turn: 90 }, 'mill'), [0, 0, -30], [60, 100, 0], 1e-6);
  assertBox(boxOf(m, { up: '+y', ref_z: 'min' }, 'mill'), [0, 0, 0], [100, 30, 60], 1e-6);
  assertBox(boxOf(m, { up: '-x', dx: 10, dz: -1 }, 'mill'), [10, 0, -101], [70, 30, -1], 1e-6);
});
