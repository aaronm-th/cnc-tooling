import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSnippetCode, fillSnippet, formatValue, placeholders, snippetsFor, toolSuggestions } from './snippets.ts';
import { interpret } from './interpreter.ts';
import type { Snippet } from '../../types';

const STANDARD = JSON.parse(readFileSync(new URL('../../../../backend/programs/standard_snippets.json', import.meta.url), 'utf-8')) as Snippet[];

test('Platzhalter: Reihenfolge, Vorgaben, doppelte Namen einmal', () => {
  const ph = placeholders('G00 X{Ø:52.} Z{Z}\nG01 X{Ø} F{Vorschub:0.15}\n{@live_tool_cw:M13}');
  assert.deepEqual(ph, [{ name: 'Ø', value: '52.' }, { name: 'Z', value: '' }, { name: 'Vorschub', value: '0.15' }]);
});

test('Ausfüllen: Werte, Vorgaben, Dezimalpunkt, Maschinencodes, leere Zeilen', () => {
  const code = 'G00 X{Ø:52.} Z{Z:2.}\n{@c_axis_on}\n{@live_tool_cw:M13} S{S:1500}\nT{T:0202}';
  const out = fillSnippet(code, { 'Ø': '40', Z: '', S: '2000', T: '0303' }, [{ code: 'M45', effect: 'live_tool_cw' }]);
  assert.equal(out, 'G00 X40. Z2.\nM45 S2000\nT0303');
  assert.equal(fillSnippet('{@live_tool_cw:M13}\n{@c_axis_on:M18}', {}), 'M13\nM18');
});

test('Format der Vorgabe', () => {
  assert.equal(formatValue('52', '52.'), '52.');
  assert.equal(formatValue('-1,6', '-1.6'), '-1.6');
  assert.equal(formatValue('1500', '1500'), '1500');
  assert.equal(formatValue('0.2', '0.15'), '0.2');
});

test('Prüfung der Platzhalter', () => {
  assert.equal(checkSnippetCode('G00 X{X:1.}'), null);
  assert.match(checkSnippetCode('G00 X{X:1.')!, /Klammer/);
  assert.match(checkSnippetCode('G00 X{:1.}')!, /ohne Bezeichnung/);
  for (const s of STANDARD) assert.equal(checkSnippetCode(s.code), null, s.key);
});

test('Auswahl nach Maschine', () => {
  const mk = (id: number, extra: Partial<Snippet>): Snippet => ({
    id, key: '', builtin: false, name: `S${id}`, group: 'other', kind: '', machine_ids: [], needs_live: false, description: '', code: 'M30', position: id, updated_at: '', ...extra,
  });
  const list = [mk(1, { kind: 'mill' }), mk(2, { kind: 'lathe', group: 'end' }), mk(3, { machine_ids: [6, 7], group: 'start' }), mk(6, { machine_ids: [8] }), mk(4, { needs_live: true }), mk(5, {})];
  assert.deepEqual(snippetsFor(list, { kind: 'lathe', machineId: 7, live: false }).map((s) => s.id), [3, 2, 5]);
  assert.deepEqual(snippetsFor(list, { kind: 'mill', machineId: null, live: true }).map((s) => s.id), [1, 4, 5]);
});

test('Werkzeugvorschläge aus dem Rüstplan', () => {
  const slot = { number: 1, offset: 11, catalog_id: null, name: 'Außen', kind: 'turning', diameter: 0, corner_radius: 0.8, holder: '', live: false, notes: '' };
  assert.deepEqual(toolSuggestions('T0202', [slot], true), [{ value: 'T0111', label: 'Außen' }]);
  assert.deepEqual(toolSuggestions('2', [slot], false), [{ value: '1', label: 'Außen' }]);
  assert.deepEqual(toolSuggestions('abc', [slot], true), []);
});

test('Standardbausteine laufen mit Vorgaben ohne Fehler durch die Simulation', () => {
  const lathe = { kind: 'lathe' as const, diameterMode: true, latheSystem: 'A' as const, decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [], axes: [], codes: [], subMirror: true };
  for (const s of STANDARD) {
    const opts = s.kind === 'mill' ? { ...lathe, kind: 'mill' as const, diameterMode: false } : lathe;
    const start = s.kind === 'mill' ? 'T1 M06\nS1000 M03\n' : s.group === 'live' ? 'M13 S1000\nM18\nG98\n' : 'G97 S500 M03\n';
    const tp = interpret(`${start}${fillSnippet(s.code, {})}\nM30`, opts);
    const errors = tp.diagnostics.filter((d) => d.severity === 'error');
    assert.deepEqual(errors.map((d) => d.message), [], s.key);
  }
});
