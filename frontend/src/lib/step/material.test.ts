// Ausführen: npm test – Werkstoff aus dem Freitext des Auftrags erkennen
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATERIALS, guessMaterial } from './material.ts';

test('Werkstoff erraten', () => {
  const cases: [string, string][] = [
    ['', 'stahl'], ['C45', 'stahl'], ['42CrMo4', 'stahl'], ['S235JR', 'stahl'], ['1.0503', 'stahl'], ['16MnCr5', 'stahl'], ['11SMnPb30', 'stahl'],
    ['1.4301', 'edelstahl'], ['Edelstahl V2A', 'edelstahl'], ['X5CrNi18-10', 'edelstahl'], ['1.4571', 'edelstahl'],
    ['AlMgSi1', 'alu'], ['EN AW-6082', 'alu'], ['Alu 7075', 'alu'], ['3.3547', 'alu'],
    ['CuZn39Pb3', 'messing'], ['Messing', 'messing'], ['2.0401', 'messing'],
    ['CuSn8', 'bronze'], ['E-Cu', 'kupfer'], ['Ti6Al4V', 'titan'], ['3.7165', 'titan'],
    ['EN-GJL-250', 'gjl'], ['GJS-400', 'gjs'], ['POM-C schwarz', 'pom'], ['PA6', 'pa'], ['PEEK', 'peek'], ['PTFE', 'ptfe'],
    ['irgendwas', 'stahl'],
  ];
  for (const [text, id] of cases) assert.equal(guessMaterial(text), id, text);
  assert.ok(MATERIALS.every((m) => m.density > 0));
});
