// Ausführen: npm test – Werkstoffsuche und Gewicht
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatWeight, searchMaterials, weightGrams } from './material.ts';

const LIST = [
  { number: '1.0503', name: 'C45', aliases: '' },
  { number: '1.1191', name: 'C45E', aliases: 'Ck45' },
  { number: '1.4301', name: 'X5CrNi18-10', aliases: 'V2A, AISI 304' },
  { number: '1.4571', name: 'X6CrNiMoTi17-12-2', aliases: 'V4A, AISI 316Ti' },
  { number: '3.2315', name: 'EN AW-6082', aliases: 'AlSi1MgMn, AlMgSi1' },
  { number: '', name: 'POM-C', aliases: 'POM, Copolymer' },
];

test('Werkstoff suchen', () => {
  const names = (q: string) => searchMaterials(LIST, q).map((m) => m.name);
  assert.equal(names('').length, LIST.length);
  assert.deepEqual(names('C45'), ['C45', 'C45E']);
  assert.deepEqual(names('v2a'), ['X5CrNi18-10']);
  assert.deepEqual(names('1.43'), ['X5CrNi18-10']);
  assert.deepEqual(names('aisi'), ['X5CrNi18-10', 'X6CrNiMoTi17-12-2']);
  assert.deepEqual(names('6082'), ['EN AW-6082']);
  assert.deepEqual(names('almgsi1'), ['EN AW-6082']);
  assert.deepEqual(names('pom'), ['POM-C']);
  assert.deepEqual(names('holz'), []);
});

test('Gewicht', () => {
  assert.equal(formatWeight(weightGrams(145355.9, 7.9)), '1,148 kg');
  assert.equal(formatWeight(weightGrams(21205.75, 1.41)), '29,9 g');
  assert.equal(formatWeight(weightGrams(1273268.8, 7.85)), '9,995 kg');
  assert.equal(formatWeight(250000), '250,0 kg');
});
