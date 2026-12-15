// Ausführen: npm test – Gegenspindel (Fanuc-Konvention, Codes aus dem Baustein „Gegenspindel“)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { AXIS_PRESETS, CODE_ADDONS, CODE_PRESETS, mergeCodes } from './machine.ts';
import { SEGF_SUB, SEG_DWELL, type InterpretOptions } from './types.ts';

const codes = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
mergeCodes(codes, CODE_ADDONS.find((a) => a.id === 'sub')!.codes);
const axes = AXIS_PRESETS.find((p) => p.id === 'lsub')!.axes; // X Z C, B = Gegenspindel längs, A = C-Achse Gegenspindel
const opt: InterpretOptions = {
  kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 12000, maxRpm: 4000, tools: [], codes, axes,
};
const msgs = (tp: ReturnType<typeof interpret>) => tp.diagnostics.map((d) => `${d.line + 1}:${d.severity}:${d.message}`);

const PROGRAM = `G97 S1000 M03
G00 X62. Z2.
G01 Z-55. F0.2
(UEBERGABE)
G00 X200. Z100.
G97 S800 M03
G00 X65. Z-53.
M111
G00 B-40.
G98 G01 B-48. F2000.
M110
G99 G01 X-1. F0.05
G00 X100.
G00 B150.
M902
M203 S1200
G00 X62. Z2.
G01 Z0. F0.1
X-1.6
G00 X100. Z100.
M205
M901
M30`;

test('Teileübergabe und Bearbeitung an der Gegenspindel', () => {
  const tp = interpret(PROGRAM, opt);
  assert.deepEqual(msgs(tp), []);
  assert.equal(tp.hasSub, true);
  assert.equal(tp.subPartLength, 53);
  // drei Fahrten der Gegenspindel: -40, -48, 150
  assert.equal(tp.subMoves.length, 12);
  assert.deepEqual([tp.subMoves[3], tp.subMoves[7], tp.subMoves[11]], [-40, -48, 150]);
  // Fahrten brauchen Zeit: 8 mm mit 2000 mm/min = 0,24 s
  assert.ok(Math.abs(tp.subMoves[5] - tp.subMoves[4] - 0.24) < 1e-9);
  // Plandrehen an der Gegenspindel: Segmente mit Flag, Z0-Stirnseite (gespiegelt = wie Hauptspindel)
  const subFeeds = [...tp.type.keys()].filter((k) => tp.flags[k] & SEGF_SUB && tp.type[k] !== SEG_DWELL);
  assert.ok(subFeeds.length >= 3);
  const face = subFeeds.find((k) => tp.pts[k * 6 + 3] < 0)!;
  assert.equal(tp.pts[face * 6 + 5], 0);
  // Abstechschnitt gehört zur Hauptspindel
  const mainCut = [...tp.type.keys()].find((k) => !(tp.flags[k] & SEGF_SUB) && tp.pts[k * 6 + 3] < 0);
  assert.equal(tp.pts[mainCut! * 6 + 5], -53);
});

test('Gegenspindel ohne Spiegelung: Z wird umgedreht ausgegeben', () => {
  const tp = interpret(PROGRAM.replace('G01 Z0. F0.1', 'G01 Z-1. F0.1'), { ...opt, subMirror: false });
  const k = [...tp.type.keys()].find((i) => tp.flags[i] & SEGF_SUB && tp.pts[i * 6 + 3] < 0)!;
  assert.equal(tp.pts[k * 6 + 5], 1);
});

test('C-Achse der Gegenspindel nutzt ihren eigenen Buchstaben', () => {
  const src = 'M902\nM13 S1000\nG98 G00 X40. Z2. A90.\nG01 Z-5. F100.\nM901\nG00 X40. Z2. C0.\nM30';
  const tp = interpret(src, { ...opt, codes: [...codes, { code: 'M13', text: '', effect: 'live_tool_cw' }] });
  const k = [...tp.type.keys()].find((i) => tp.flags[i] & SEGF_SUB && tp.pts[i * 6 + 5] === -5)!;
  assert.ok(Math.abs(tp.pts[k * 6 + 4] - 20) < 1e-4, `y=${tp.pts[k * 6 + 4]}`);
});
