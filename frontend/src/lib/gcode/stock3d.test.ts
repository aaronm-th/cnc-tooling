// Ausführen: npm test – Materialabtrag für die 3D-Ansicht
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heightfield, profileContours, profileExtents, revolve, type ProfileImage } from './stock3d.ts';

test('Höhenfeld: Nut mit flachem Fräser, Rampe nimmt die tiefste Stelle', () => {
  const hf = Heightfield.box(0, 0, 40, 20, 0, -10, 80);
  hf.cut(5, 10, -2, 35, 10, -2, 3);
  const at = (x: number, y: number) => hf.top[Math.floor(y / hf.cell) * hf.nx + Math.floor(x / hf.cell)];
  assert.equal(at(20, 10), -2);
  assert.equal(at(20, 12.5), -2);
  assert.equal(at(20, 14), 0);
  assert.equal(at(38.5, 10), 0);
  // Rampe von -2 auf -6: an jeder Stelle die tiefste Stelle unter dem Fräser
  hf.cut(5, 4, -2, 35, 4, -6, 1);
  assert.ok(Math.abs(at(20, 4) - (-2 - 4 * (21 - 5) / 30)) < 0.2);
  // durchgefräst -> kein Material
  hf.cut(10, 17, -11, 10, 17, -11, 1);
  assert.ok(Number.isNaN(at(10, 17)));
  const m = hf.mesh();
  assert.equal(m.tris.length % 9, 0);
  assert.equal(m.tris.length, m.normals.length);
  assert.ok(m.tris.length / 9 < 20000);
});

test('Drehkontur: abgesetzte Welle wird zu Ringflächen rotiert', () => {
  // Achsschnitt: Z -40..0, r 0..10; vorn (z > -15) nur bis r 6
  const res = 0.25, w = 160, h = 48, z0 = -40, r0 = 12;
  const v = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const z = z0 + (i + 0.5) * res, r = r0 - (j + 0.5) * res;
    v[j * w + i] = r >= -1 && r <= (z > -15 ? 6 : 10) ? 1 : 0;
  }
  const img: ProfileImage = { w, h, v, z0, r0, res };
  const lines = profileContours(img);
  assert.equal(lines.length, 1);
  // Treppe: wenige Punkte nach dem Vereinfachen
  assert.ok(lines[0].length < 16, `${lines[0].length} Punkte`);
  const m = revolve(lines, 32);
  assert.ok(m.tris.length > 0);
  const ext = profileExtents(img);
  assert.deepEqual(ext(8)!.map((x) => Math.round(x)), [-15, -40]);
  assert.deepEqual(ext(3)!.map((x) => Math.round(x)), [0, -40]);
  assert.equal(ext(11), null);
});
