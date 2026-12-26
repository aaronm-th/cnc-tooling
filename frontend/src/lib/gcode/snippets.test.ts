import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldCount, searchSnippets, snippetsFor, splitFields } from './snippets.ts';
import type { Snippet } from '../../types';

const mk = (id: number, extra: Partial<Snippet>): Snippet => ({
  id, name: `S${id}`, group: 'other', kind: '', machine_ids: [], needs_live: false, description: '', code: 'M30', position: id, updated_at: '', ...extra,
});

test('Auswahl nach Maschine', () => {
  const list = [mk(1, { kind: 'mill' }), mk(2, { kind: 'lathe', group: 'end' }), mk(3, { machine_ids: [6, 7], group: 'start' }), mk(6, { machine_ids: [8] }), mk(4, { needs_live: true }), mk(5, {})];
  assert.deepEqual(snippetsFor(list, { kind: 'lathe', machineId: 7, live: false }).map((s) => s.id), [3, 2, 5]);
  assert.deepEqual(snippetsFor(list, { kind: 'mill', machineId: null, live: true }).map((s) => s.id), [1, 4, 5]);
});

test('Suche und Eingabefelder', () => {
  const list = [mk(1, { name: 'Einstich', code: 'G01 X?? F0.05' }), mk(2, { name: 'Ende', description: 'Programmende' })];
  assert.deepEqual(searchSnippets(list, 'programm').map((s) => s.id), [2]);
  assert.deepEqual(searchSnippets(list, 'x?? einst').map((s) => s.id), [1]);
  assert.equal(fieldCount('G00 X?? Z??\nG01 X??'), 3);
  assert.equal(fieldCount('M30'), 0);
});

test('Notizen an Eingabefeldern: ??[Notiz] wird zu ??, Stelle merken', () => {
  const { text, notes } = splitFields('G00 X??[Ø vor dem Stich] Z??\nG01 X??[ Grund-Ø ] F0.05\nG04 X[#1]');
  assert.equal(text, 'G00 X?? Z??\nG01 X?? F0.05\nG04 X[#1]');
  assert.deepEqual(notes, [{ offset: 5, note: 'Ø vor dem Stich' }, { offset: 17, note: 'Grund-Ø' }]);
  assert.equal(text.slice(17, 19), '??');
  assert.equal(fieldCount('X??[a] Z?? Y??[]'), 3);
  assert.deepEqual(splitFields('X??[]').notes, []);
});
