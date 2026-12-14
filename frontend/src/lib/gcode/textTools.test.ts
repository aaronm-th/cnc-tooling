import assert from 'node:assert/strict';
import { test } from 'node:test';
import { removeNumbers, renumber, upperCase } from './textTools.ts';

test('Satznummern neu vergeben und entfernen', () => {
  const src = '%\nO1000 (TEST)\nN5 G0 X10.\n(KOMMENTAR)\nG1 Z-5.\n\nM30\n%';
  const out = renumber(src);
  assert.equal(out, '%\nO1000 (TEST)\nN10 G0 X10.\n(KOMMENTAR)\nN20 G1 Z-5.\n\nN30 M30\n%');
  assert.equal(removeNumbers(out), '%\nO1000 (TEST)\nG0 X10.\n(KOMMENTAR)\nG1 Z-5.\n\nM30\n%');
});

test('Von Zyklen referenzierte Nummern bleiben erhalten', () => {
  const src = 'N1 G71 P100 Q200 U0.2\nN100 G0 X20.\nN150 G1 Z-5.\nN200 X40.';
  assert.equal(removeNumbers(src), 'G71 P100 Q200 U0.2\nN100 G0 X20.\nG1 Z-5.\nN200 X40.');
});

test('Großschreibung lässt Kommentare in Ruhe', () => {
  assert.equal(upperCase('g0 x10. (Schruppen außen)'), 'G0 X10. (Schruppen außen)');
});
