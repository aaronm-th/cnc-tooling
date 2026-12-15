import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnsFor, defaultSheet, newUnit, normalizeSheet, sheetStats, sheetToText, unitDef } from './mazatrol.ts';

test('Standardblatt Drehen übernimmt Rohteil und Werkstoff', () => {
  const sheet = defaultSheet('lathe', { material: 'C45', stock: { shape: 'cylinder', d: 50, l: 80.5, f: 1, t: 0 }, maxRpm: 3500 });
  assert.deepEqual(sheet.units.map((u) => u.type), ['MATERIAL', 'END']);
  const p = sheet.units[0].params;
  assert.equal(p['MAT.'], 'C45');
  assert.equal(p['OD-MAX'], '50');
  assert.equal(p.LENGTH, '80.5');
  assert.equal(p['WORK FACE'], '1');
  assert.equal(p.RPM, '3500');
});

test('Standardblatt Fräsen', () => {
  const sheet = defaultSheet('mill', { material: 'AlMgSi' });
  assert.deepEqual(sheet.units.map((u) => u.type), ['COMMON', 'WPC', 'END']);
  assert.equal(sheet.units[1].params.WPC, 'G54');
});

test('Neue Einheit hat leere Werkzeug- und Formzeile', () => {
  const u = newUnit('lathe', 'BAR', { PART: 'OUT' });
  assert.equal(u.tools.length, 1);
  assert.equal(u.shapes.length, 1);
  assert.equal(u.params.PART, 'OUT');
  assert.equal(newUnit('lathe', 'DRILL').shapes.length, 0);
  assert.equal(unitDef('lathe', 'GIBTSNICHT').type, 'FREE');
});

test('Textform für den Versionsvergleich lässt Leeres weg', () => {
  const u = newUnit('lathe', 'BAR', { PART: 'OUT', 'CPT-X': '50' });
  u.tools[0] = { ...u.tools[0], TOOL: 'GENERAL', NOM: 'A', 'C-SP': '200' };
  u.shapes.push({ ...u.shapes[0], PTN: 'LIN', 'FPT-X': '40', 'FPT-Z': '-30' });
  const text = sheetToText('lathe', { units: [u] });
  assert.equal(text, [
    'UNo.1  BAR OUT  |  PART=OUT  CPT-X=50',
    '    SNo.1  TOOL=GENERAL  NOM=A  C-SP=200',
    '    FIG 1  PTN=LIN  FPT-X=40  FPT-Z=-30',
  ].join('\n'));
  assert.deepEqual(sheetStats({ units: [u] }), { units: 1, tools: 1, shapes: 1 });
});

test('Alte/fremde Daten werden repariert und zusätzliche Spalten bleiben sichtbar', () => {
  const sheet = normalizeSheet({ units: [{ type: 'BAR', params: { PART: 'IN' }, tools: [{ TOOL: 'GENERAL', EXTRA: '1' }] }] });
  assert.equal(sheet.units[0].shapes.length, 0);
  assert.ok(sheet.units[0].id);
  const cols = columnsFor(unitDef('lathe', 'BAR').tools, sheet.units[0].tools);
  assert.equal(cols.at(-1)?.key, 'EXTRA');
  assert.deepEqual(normalizeSheet(null), { units: [] });
});
