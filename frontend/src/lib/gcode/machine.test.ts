// Ausführen: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { AXIS_PRESETS, CODE_PRESETS, codeKey, mergeCodes, parseConfigFile, type MachineCode } from './machine.ts';
import type { InterpretOptions } from './types.ts';

const base: InterpretOptions = {
  kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [],
};
const fanuc = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
const axesC = AXIS_PRESETS.find((p) => p.id === 'lc')!.axes.map((a) => ({ ...a }));
const messages = (tp: ReturnType<typeof interpret>) => tp.diagnostics.map((d) => `${d.line + 1}:${d.severity}:${d.message}`);

test('codeKey normalisiert', () => {
  assert.equal(codeKey('m03'), 'M3');
  assert.equal(codeKey(' G12.10 '), 'G12.1');
  assert.equal(codeKey('G0'), 'G0');
});

test('Ohne Maschinendefinition: Verhalten wie bisher', () => {
  const tp = interpret('G97 S500 M3\nG0 X20. Z2. B10.\nG1 Z-5. F0.1\nM30', base);
  assert.deepEqual(messages(tp), []);
});

test('Achsen und Codes der Maschine werden geprüft', () => {
  axesC[0].max = 300;
  const opt = { ...base, axes: axesC, codes: fanuc };
  const tp = interpret('G97 S500 M3\nG0 X320. Z2. C0.\nU-10. W-1. Y5.\nG1 Z-5. F0.1 M13\nM30', opt);
  assert.deepEqual(messages(tp), [
    '2:warning:X320 liegt außerhalb des Bereichs der Achse X (Querachse (Durchmesser)): … bis 300',
    '3:warning:Achse Y gibt es an dieser Maschine nicht',
    '4:warning:M13 ist in der Code-Tabelle dieser Maschine nicht hinterlegt',
  ]);
});

test('Eigene M-Codes steuern Spindel und Programmende', () => {
  const codes: MachineCode[] = [
    ...fanuc,
    { code: 'M203', text: 'Frässpindel rechts', effect: 'live_tool_cw' },
    { code: 'M99', text: 'Ende', effect: 'program_end' },
    { code: 'G12.1', text: 'Polar', effect: 'polar_on' },
    { code: 'M50', text: 'Späneförderer', effect: 'ignore' },
  ];
  const opt = { ...base, axes: axesC, codes };
  // Fräsen mit angetriebenem Werkzeug: keine Warnung „stehende Spindel“
  const tp = interpret('M203 S1000 M50\nG0 X20. Z2.\nG1 Z-5. F100.\nM99\nG0 X50.', opt);
  const msg = messages(tp);
  assert.ok(!msg.some((m) => m.includes('stehender Spindel')), msg.join('\n'));
  assert.ok(msg.some((m) => m.includes('nach Programmende')), msg.join('\n'));
  const tp2 = interpret('G12.1\nM30', opt);
  assert.deepEqual(messages(tp2), []);
});

test('Bausteine zusammenführen und Datei importieren', () => {
  const list: MachineCode[] = [{ code: 'M3', text: 'x', effect: 'spindle_cw' }];
  const n = mergeCodes(list, [{ code: 'M03', text: 'y', effect: 'info' }, { code: 'G0', text: 'Eilgang', effect: 'builtin' }]);
  assert.equal(n, 1);
  assert.deepEqual(list.map((c) => c.code), ['G0', 'M3']);
  const f = parseConfigFile(JSON.stringify({ format: 'cnc-werkstatt-maschine', version: 1, kind: 'lathe',
    axes: [{ letter: 'c', role: 'c_main' }, { letter: 'XX' }], codes: [{ code: 'm13', effect: 'nope' }] }));
  assert.equal(f.axes.length, 1);
  assert.equal(f.axes[0].letter, 'C');
  assert.deepEqual(f.codes, [{ code: 'M13', text: '', effect: 'info' }]);
  assert.throws(() => parseConfigFile('{"a":1}'));
});

test('Vorbelegungen haben keine doppelten Codes', () => {
  for (const p of CODE_PRESETS) {
    for (const sys of ['A', 'B'] as const) {
      const keys = p.codes(sys).map((c) => codeKey(c.code));
      assert.equal(new Set(keys).size, keys.length, `${p.id} ${sys}: ${keys.filter((k, i) => keys.indexOf(k) !== i)}`);
    }
  }
});
