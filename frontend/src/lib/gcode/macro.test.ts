// Ausführen: npm test – Makrovariablen, Spindelwahl über die Code-Tabelle, Maschinen-Datei
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { CODE_PRESETS, mergeCodes, parseConfigFile } from './machine.ts';
import { tokenizeLine, type MacroVars } from './tokenizer.ts';
import { SEGF_SUB, type InterpretOptions } from './types.ts';

test('Makrovariablen und Ausdrücke werden ausgerechnet', () => {
  const vars: MacroVars = new Map();
  assert.equal(tokenizeLine('#555=-2.5( AUSSPANNLAENGE )', vars).words.length, 0);
  tokenizeLine('#1 = [#555 * 2] + 1', vars);
  assert.equal(vars.get(1), -4);
  const t = tokenizeLine('G10L2P1X-800.Z[-410.+#555.0]C0', vars);
  assert.deepEqual(t.problems, []);
  assert.equal(t.words.find((w) => w.letter === 'Z')!.value, -412.5);
  assert.equal(tokenizeLine('G0X-#1Z#555', vars).words.find((w) => w.letter === 'X')!.value, 4);
  assert.equal(tokenizeLine('G0X[SQRT[16]+ROUND[1.6]]', vars).words.find((w) => w.letter === 'X')!.value, 6);
  const u = tokenizeLine('G0X#999', vars);
  assert.equal(u.unsupported, true);
  assert.match(u.problems[0].message, /#999 ist nicht gesetzt/);
});

const opt = (codes: InterpretOptions['codes']): InterpretOptions => ({
  kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [], codes,
  axes: [
    { letter: 'X', name: '', role: 'x', min: null, max: null }, { letter: 'Z', name: '', role: 'z', min: null, max: null },
    { letter: 'A', name: '', role: 'sub_travel', min: null, max: null },
  ],
});

test('Spindel aus der Code-Tabelle (G54 Haupt-, G55 Gegenspindel)', () => {
  const codes = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
  for (const c of codes) if (c.code === 'G54') c.spindle = 'main'; // G54 steht schon in der Fanuc-Tabelle
  mergeCodes(codes, [
    { code: 'G55', text: 'Gegenspindel', effect: 'builtin', spindle: 'sub' },
  ]);
  const tp = interpret(`#1=30.
G54
G97 S1000 M3
G0 X#1 Z2.
G1 Z-20. F0.2
G0 X100.
G55
G0 X20. Z-2.
G1 Z5. F0.2
G54
G0 X50.
M30`, opt(codes));
  assert.deepEqual(tp.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.message), []);
  assert.equal(tp.hasSub, true);
  const subLines = new Set<number>();
  for (let k = 0; k < tp.count; k++) if (tp.flags[k] & SEGF_SUB) subLines.add(tp.line[k] + 1);
  assert.deepEqual([...subLines].sort((a, b) => a - b), [8, 9]);
});

test('Maschinen-Datei Version 2: Grunddaten, Werkzeuge und Spindelwahl', () => {
  const f = parseConfigFile(JSON.stringify({
    format: 'cnc-werkstatt-maschine', version: 2, name: 'Test', kind: 'lathe', control: 'Fanuc',
    machine: { max_rpm: 6000, lathe_system: 'X', crlf: false, notes: 'n' },
    axes: [{ letter: 'a', role: 'sub_travel' }],
    codes: [{ code: 'g55', effect: 'builtin', spindle: 'sub' }, { code: 'M50', effect: 'c_axis_on', spindle: 'egal' }],
    tools: [{ number: 3, name: 'Schruppen', kind: 'turning', diameter: 0, corner_radius: 0.8 }, { number: 4 }],
  }));
  assert.equal(f.version, 2);
  assert.deepEqual(f.machine, { notes: 'n', crlf: false, max_rpm: 6000 });
  assert.deepEqual(f.axes.map((a) => a.letter + a.role), ['Asub_travel']);
  assert.deepEqual(f.codes, [{ code: 'G55', text: '', effect: 'builtin', spindle: 'sub' }, { code: 'M50', text: '', effect: 'c_axis_on' }]);
  assert.equal(f.tools!.length, 1);
  assert.equal(f.tools![0].corner_radius, 0.8);
});

test('Werkzeug aus CAM-Kommentaren erraten, Tsugami-T-Nummer (T29029 = Werkzeug 29)', async () => {
  const { guessTool } = await import('./toolGuess.ts');
  assert.deepEqual(guessTool(['HAUPTSPINDEL', 'CS#1 - ZX EBENE', 'WERKZEUG ID 29: 9. DIA. BOHREN', 'OPERATION 8: BOHREN']),
    { name: '9. DIA. BOHREN', kind: 'drill', diameter: 9, corner_radius: 0 });
  assert.equal(guessTool(['WERKZEUG ID 3: 0.8 RAD. 55-GRAD SCHNEIDPL'])!.corner_radius, 0.8);
  assert.equal(guessTool(['SCHWERT'])!.kind, 'grooving');
  assert.equal(guessTool(['GEGENSPINDEL']), null);
  const tp = interpret(`( OPERATION 8: BOHREN )
( WERKZEUG ID 29: 9. DIA. BOHREN )
N3G40G80
T29029
G97S3000M3
G0X0.Z2.
G1Z-48.F.15
G0Z2.
M30`, { kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [] });
  assert.deepEqual(tp.tools.map((t) => [t.number, t.kind, t.diameter, t.guessed]), [[29, 'drill', 9, true]]);
});

test('Werkzeug aus Werkstattkürzeln erraten', async () => {
  const { guessTool } = await import('./toolGuess.ts');
  const g = (s: string) => { const r = guessTool([s]); return r && [r.kind, r.diameter]; };
  assert.deepEqual(g('HSS SL16L'), ['mill', 16]);
  assert.deepEqual(g('HSS SR16'), ['mill', 16]);
  assert.deepEqual(g('VHM SL.10'), ['mill', 10]);
  assert.deepEqual(g('VHM BOH.6.8'), ['drill', 6.8]);
  assert.deepEqual(g('MESS.D20'), ['mill', 20]);
  assert.deepEqual(g('MESS.20'), ['mill', 20]);
  assert.deepEqual(g('GEW.M8'), ['tap', 8]);
  assert.deepEqual(g('FASEN 45'), ['mill', 0]);
});
