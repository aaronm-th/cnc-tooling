import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readComment, slotsFromProgram, suggestCatalog, toolCalls, unusedSlots } from './tooling.ts';
import type { CatalogTool, Tool } from '../types';

const cat = (id: number, name: string, kind: string, diameter = 0, live = false, corner_radius = 0): CatalogTool => ({
  id, name, kind, diameter, corner_radius, holder: '', cutting_speed: 0, feed: 0, live, notes: '', usage_count: 0,
});
const CATALOG = [
  cat(1, 'Schruppmeißel DCLNR R0.8', 'turning', 0, false, 0.8),
  cat(2, 'Bohrer VHM D5', 'drill', 5, true),
  cat(3, 'Bohrer HSS D5', 'drill', 5, false),
  cat(4, 'Bohrer D8.5', 'drill', 8.5),
  cat(5, 'Schaftfräser D10', 'mill', 10, true),
];

test('T-Wörter Drehen: Platz, Korrektur, Kommentar im Satz oder davor', () => {
  const code = [
    'O1000 (TEST T99)',
    'T0101 (SCHRUPPEN R0.8)',
    'G0 X50',
    '(BOHRER D5 ANGETRIEBEN)',
    'N20 T0505',
    'T0101',
    '#1=1 GOTO10',
    'T1212',
  ].join('\n');
  const calls = toolCalls(code, true);
  assert.deepEqual(calls.map((c) => [c.number, c.offset, c.comment]), [
    [1, 1, 'SCHRUPPEN R0.8'], [5, 5, 'BOHRER D5 ANGETRIEBEN'], [12, 12, ''],
  ]);
});

test('T-Wörter Fräsen: T5 M6 ohne Korrektur', () => {
  const calls = toolCalls('T5 M6 (FRAESER D10)\nT12\nM6', false);
  assert.deepEqual(calls.map((c) => [c.number, c.offset]), [[5, null], [12, null]]);
});

test('Kommentar deuten', () => {
  assert.deepEqual(readComment('BOHRER D5 ANGETRIEBEN'), { kind: 'drill', diameter: 5, radius: null, live: true });
  assert.equal(readComment('GEWINDEBOHRER M6').kind, 'tap');
  assert.equal(readComment('STECHER 3MM').kind, 'grooving');
  assert.equal(readComment('Schlichten R0,4').radius, 0.4);
  assert.equal(readComment('FRAESER Ø12').diameter, 12);
});

test('Vorschlag aus dem Bestand', () => {
  assert.equal(suggestCatalog('BOHRER D5 ANGETRIEBEN', CATALOG)?.id, 2);
  assert.equal(suggestCatalog('BOHRER D5', CATALOG)?.id, 2); // gleich gut: erster Treffer
  assert.equal(suggestCatalog('BOHRER D8.5', CATALOG)?.id, 4);
  assert.equal(suggestCatalog('BOHRER D6', CATALOG), null); // falscher Ø: kein Vorschlag
  assert.equal(suggestCatalog('SCHRUPPEN R0.8', CATALOG)?.id, 1);
  assert.equal(suggestCatalog('', CATALOG), null);
  assert.equal(suggestCatalog('HALLO', CATALOG), null);
});

test('Rüstplan aus Programm ergänzen, vorhandene Einträge bleiben', () => {
  const base: Tool[] = [{ id: 9, machine_id: 1, number: 12, name: 'Abstecher', kind: 'grooving', diameter: 0, corner_radius: 0, holder: 'LF151', cutting_speed: 0, feed: 0, notes: '', live: false, catalog_id: null }];
  const calls = toolCalls('T0101 (SCHRUPPEN R0.8)\nT0505 (BOHRER D5 ANGETRIEBEN)\nT0707 (STECHER 3MM)\nT1212', true);
  const current = [{ number: 1, offset: null, catalog_id: null, name: 'Mein Meißel', kind: 'turning', diameter: 0, corner_radius: 0.4, holder: '', live: false, notes: 'kurz', }];
  const r = slotsFromProgram(current, calls, CATALOG, base);
  assert.deepEqual(r.added, [5, 7, 12]);
  assert.deepEqual(r.fromCatalog, [5]);
  assert.equal(r.slots[0].name, 'Mein Meißel');
  assert.equal(r.slots[0].offset, 1);
  assert.equal(r.slots[1].catalog_id, 2);
  assert.equal(r.slots[1].live, true);
  assert.equal(r.slots[2].name, 'STECHER 3MM');
  assert.equal(r.slots[2].kind, 'grooving');
  assert.equal(r.slots[3].holder, 'LF151');
  assert.deepEqual(unusedSlots([...r.slots, { ...r.slots[0], number: 20 }], calls), [20]);
});
