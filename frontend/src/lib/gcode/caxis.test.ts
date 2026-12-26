// Ausführen: npm test – C-Achse, Y-Achse, angetriebene Werkzeuge (Drehen)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { CODE_ADDONS, CODE_PRESETS, mergeCodes } from './machine.ts';
import { SEGF_AXIAL, SEGF_MILL, SEG_RAPID, type InterpretOptions } from './types.ts';

// Fanuc-Drehen mit Baustein „angetriebene Werkzeuge“ (M13 = Werkzeug rechts, M18 = C-Achse ein)
const codes = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
mergeCodes(codes, CODE_ADDONS.find((a) => a.id === 'live')!.codes);
const opt: InterpretOptions = {
  kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [], codes,
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const endOf = (tp: ReturnType<typeof interpret>, k = tp.count - 1) => [tp.pts[k * 6 + 3], tp.pts[k * 6 + 4], tp.pts[k * 6 + 5]].map(r3);
const msgs = (tp: ReturnType<typeof interpret>) => tp.diagnostics.map((d) => `${d.line + 1}:${d.severity}:${d.message}`);

test('Reines Drehprogramm bleibt unverändert und ohne Fräsflag', () => {
  const tp = interpret('G97 S1000 M3\nG0 X40. Z2.\nG1 Z-20. F0.2\nM30', opt);
  assert.equal(tp.hasMill, false);
  assert.ok(tp.flags.every((f) => f === 0));
  assert.deepEqual(endOf(tp), [20, 0, -20]);
});

test('C-Positionierung: Bohrung auf der Stirnseite bei C90', () => {
  const tp = interpret('M13 S2000\nM18\nG0 X40. Z2. C90.\nG1 Z-5. F100.\nM30', opt);
  assert.equal(tp.hasMill, true);
  // Werkzeug auf Radius 20 bei 90° -> y = 20
  assert.deepEqual(endOf(tp), [0, 20, -5]);
  assert.ok(tp.flags[tp.count - 1] & SEGF_MILL);
  assert.ok(!msgs(tp).some((m) => m.includes('stehender Spindel')), msgs(tp).join('\n'));
});

test('C-Drehung im Vorschub wird als Bogen gezeichnet, H inkremental', () => {
  const tp = interpret('M13 S2000\nM18\nG0 X20. Z0.\nG98 G1 C90. F500.\nH90.\nM30', opt);
  // Viertelkreis Radius 10 in Stücke geteilt
  const feed = [...tp.type].filter((t) => t !== SEG_RAPID).length;
  assert.ok(feed >= 60, `Stücke: ${feed}`);
  assert.deepEqual(endOf(tp), [-10, 0, 0]);
  // Laufzeit: Bogenlänge 2 * (π/2 * 10) = 31,4 mm bei 500 mm/min ≈ 3,77 s
  assert.ok(Math.abs(tp.stats.feedTime - (Math.PI * 10 / 500) * 60) < 0.05, String(tp.stats.feedTime));
});

test('Polarkoordinaten-Interpolation G12.1: Quadrat auf der Stirnseite', () => {
  const src = 'M13 S2000\nM18\nG0 X60. Z-2. C0.\nG98 G12.1\nG1 X20. C-10. F300.\nC10.\nX-20.\nC-10.\nX20.\nG13.1\nG0 X60.\nM30';
  const tp = interpret(src, opt);
  assert.deepEqual(msgs(tp), []);
  // Eckpunkte: X ist Durchmesser -> x = 10, C = virtuelle Achse in mm
  const ends = Array.from({ length: tp.count }, (_, k) => endOf(tp, k).join(' '));
  for (const p of ['10 -10 -2', '10 10 -2', '-10 10 -2', '-10 -10 -2']) assert.ok(ends.includes(p), `${p} fehlt: ${ends.join(' | ')}`);
  // Nach G13.1: Radius aus dem letzten Punkt (10/-10) wieder auf X60 – C bleibt gedreht (-45°)
  const last = endOf(tp);
  assert.equal(r3(Math.hypot(last[0], last[1])), 30);
  assert.equal(r3(Math.atan2(last[1], last[0]) * 180 / Math.PI), -45);
});

test('Zylinderinterpolation G7.1: Nut am Umfang', () => {
  // Radius 57.296 -> 1 Grad = 1 mm Bogen
  const tp = interpret('M13 S2000\nM18\nG0 X100. Z-10. C0.\nG7.1 C57.296\nG98 G1 X90. F200.\nC90.\nG7.1 C0\nG0 X120.\nM30', opt);
  assert.deepEqual(msgs(tp), []);
  // Nut auf Radius 45 bis 90° -> Endpunkt y = 45
  const k = tp.count - 2;
  assert.deepEqual(endOf(tp, k), [0, 45, -10]);
  assert.deepEqual(endOf(tp), [0, 60, -10]);
});

test('Radial bohren G87 mit C-Teilung', () => {
  const tp = interpret('M13 S1500\nM18\nG0 X60. Z-15. C0.\nG98 G87 Z-15. C0. X20. R-3. F80.\nC120.\nC240.\nG80\nM30', opt);
  assert.deepEqual(msgs(tp), []);
  const bottoms = Array.from({ length: tp.count }, (_, k) => k)
    .filter((k) => tp.type[k] !== SEG_RAPID)
    .map((k) => endOf(tp, k))
    .filter((p) => Math.abs(Math.hypot(p[0], p[1]) - 10) < 1e-3)
    .map((p) => Math.round(Math.atan2(p[1], p[0]) * 180 / Math.PI));
  assert.deepEqual(bottoms, [0, 120, -120]);
});

test('Stirnseitig bohren G83 (auch bei G18) zählt als axial, G87 als radial', () => {
  const feed = (tp: ReturnType<typeof interpret>) => Array.from({ length: tp.count }, (_, k) => k).filter((k) => tp.type[k] !== SEG_RAPID);
  const face = interpret('G18\nM13 S1500\nM18\nG0 X30. Z5. C0.\nG98 G83 X30. C0. Z-10. R-2. Q3000 F80.\nC180.\nG80\nM30', opt);
  assert.ok(feed(face).length > 0);
  assert.ok(feed(face).every((k) => (face.flags[k] & (SEGF_MILL | SEGF_AXIAL)) === (SEGF_MILL | SEGF_AXIAL)));
  const side = interpret('G17\nM13 S1500\nM18\nG0 X60. Z-15. C0.\nG98 G87 Z-15. C0. X20. R-3. F80.\nG80\nM30', opt);
  assert.ok(feed(side).every((k) => !(side.flags[k] & SEGF_AXIAL)));
});

test('Y-Achse: Fläche fräsen außermittig', () => {
  const tp = interpret('M13 S2000\nM18\nG0 X50. Y-15. Z-5. C0.\nG98 G1 X40. F200.\nY15.\nG0 X60. Y0.\nM30', opt);
  assert.deepEqual(endOf(tp, 2), [20, 15, -5]);
});

test('C-Achse ohne Einschalt-Code wird gemeldet', () => {
  const own = [
    { code: 'M30', text: '', effect: 'program_end' as const },
    { code: 'M13', text: '', effect: 'live_tool_cw' as const },
    { code: 'M45', text: '', effect: 'c_axis_on' as const },
    { code: 'G0', text: '', effect: 'builtin' as const },
  ];
  const tp = interpret('M13 S2000\nG0 X40. C90.\nM30', { ...opt, codes: own });
  assert.deepEqual(msgs(tp), ['2:warning:C-Achse wird bewegt, ist aber nicht eingeschaltet (M45 fehlt)']);
  const ok = interpret('M13 S2000\nM45\nG0 X40. C90.\nM30', { ...opt, codes: own });
  assert.deepEqual(msgs(ok), []);
});

test('Bausteine für angetriebene Werkzeuge laufen ohne Meldung', async () => {
  const { fillSnippet } = await import('./snippets.ts');
  const { readFileSync } = await import('node:fs');
  const std = JSON.parse(readFileSync(new URL('../../../../backend/programs/standard_snippets.json', import.meta.url), 'utf-8')) as { key: string; group: string; code: string }[];
  const live = std.filter((s) => s.group === 'live');
  const end = std.find((s) => s.key === 'lathe_end')!;
  for (const table of [codes, CODE_PRESETS.find((p) => p.id === 'mazak_eia')!.codes('A')]) {
    const src = ['G97 S500 M03', ...live.map((s) => fillSnippet(s.code, {}, table)), fillSnippet(end.code, {}, table)].join('\n');
    const tp = interpret(src, { ...opt, codes: table });
    assert.deepEqual(msgs(tp), []);
    assert.equal(tp.hasMill, true);
  }
});

test('Nach C-Achse aus bzw. Spindel ein wird wieder normal gedreht', () => {
  const src = 'M13 S2000\nM18\nG98 G00 X40. Z2. C90.\nM15\nM45\nG99 G97 S800 M03\nG00 X42. Z-10.\nG01 X-1. F0.05\nM30';
  const tp = interpret(src, opt);
  const k = tp.count - 1;
  assert.equal(tp.flags[k], 0);
  assert.deepEqual(endOf(tp), [-0.5, 0, -10]);
});

test('Rüstplan: nicht belegter Platz und nicht angetriebenes Werkzeug werden gemeldet', () => {
  const tools = [
    { number: 1, name: 'Schruppen', kind: 'turning', diameter: 0, corner_radius: 0.8 },
    { number: 5, name: 'Bohrer D5', kind: 'drill', diameter: 5, corner_radius: 0, live: false },
    { number: 6, name: 'Bohrer D6', kind: 'drill', diameter: 6, corner_radius: 0, live: true },
  ];
  const src = 'T0101\nG97 S1000 M3\nG0 X40. Z2.\nG1 Z-5. F0.2\nT0505\nM13 S2000\nM18\nG0 X20. Z2. C0.\nG98 G1 Z-5. F100.\nT0606\nG0 X20. Z2. C90.\nG1 Z-5.\nT0707\nG0 X100.\nM30';
  const m = msgs(interpret(src, { ...opt, tools }));
  assert.ok(m.some((x) => x.startsWith('9:warning:') && x.includes('T05 (Bohrer D5) steht im Rüstplan nicht als angetrieben')), m.join('\n'));
  assert.ok(!m.some((x) => x.includes('T06') && x.includes('angetrieben')), m.join('\n'));
  assert.ok(m.some((x) => x.startsWith('13:warning:T07 ist im Rüstplan nicht belegt')), m.join('\n'));
  // ohne Rüstplan keine Meldungen dazu
  assert.ok(!msgs(interpret(src, opt)).some((x) => x.includes('Rüstplan')));
});

test('Fräskopf-Lage: B0/B180 stirnseitig (axial), B90 radial, ohne B-Achse nach Ebene', () => {
  const axes = [
    { letter: 'X', name: '', role: 'x', min: null, max: null }, { letter: 'Y', name: '', role: 'y', min: null, max: null },
    { letter: 'Z', name: '', role: 'z', min: null, max: null }, { letter: 'B', name: '', role: 'b', min: null, max: null },
    { letter: 'C', name: '', role: 'c_main', min: null, max: null },
  ] as InterpretOptions['axes'];
  const lastAxial = (src: string, o: InterpretOptions) => {
    const tp = interpret(src, o);
    return (tp.flags[tp.count - 1] & SEGF_AXIAL) !== 0;
  };
  const prog = (b: string, plane: string) => `M13 S2000\nM18\n${plane}\n${b}G0 X40. Y5. Z2.\nG1 X20. Y-5. Z-5. F100.\nM30`;
  // X bleibt beim Fräsen in G17 Durchmesser: X20. -> 10 mm
  const tp = interpret(prog('G0 B0.\n', 'G17'), { ...opt, axes });
  assert.deepEqual(endOf(tp), [10, -5, -5]);
  assert.equal(lastAxial(prog('G0 B0.\n', 'G19'), { ...opt, axes }), true);
  assert.equal(lastAxial(prog('G0 B180.\n', 'G19'), { ...opt, axes }), true);
  assert.equal(lastAxial(prog('G0 B90.\n', 'G17'), { ...opt, axes }), false);
  assert.equal(lastAxial(prog('', 'G17'), opt), true);
  assert.equal(lastAxial(prog('', 'G19'), opt), false);
});

test('Drehzahlgrenze: angetriebene Werkzeuge gegen eigene Grenze, Spindel gegen die Spindelgrenze', () => {
  const o = { ...opt, maxRpm: 5000, maxLiveRpm: 10000 };
  const over = (src: string, oo = o) => interpret(src, oo).diagnostics.filter((d) => d.message.includes('liegt über'));
  assert.equal(over('G97 S8000 M13\nM30').length, 0); // angetriebenes Werkzeug, im selben Satz eingeschaltet
  assert.equal(over('M13 S2000\nS9000\nM30').length, 0); // läuft schon
  assert.match(over('G97 S12000 M13\nM30')[0].message, /angetriebenen Werkzeuge \(10000/);
  assert.match(over('G97 S6000 M3\nM30')[0].message, /Maschinengrenze \(5000/);
  assert.match(over('M13 S2000\nS6000 M3\nM30')[0].message, /Maschinengrenze/); // Spindel wird gestartet
  assert.equal(over('G97 S8000 M13\nM30', { ...o, maxLiveRpm: 0 }).length, 1); // ohne eigene Grenze: wie die Spindel
});
