// Ausführen: npm test  (Node >= 22, ohne Zusatzpakete)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { SEG_FEED, SEG_RAPID, type InterpretOptions } from './types.ts';

const lathe: InterpretOptions = {
  kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000,
  tools: [{ number: 1, name: 'Schruppen', kind: 'turning', diameter: 0, corner_radius: 0.8 }],
};
const mill: InterpretOptions = { ...lathe, kind: 'mill', diameterMode: false, tools: [] };

const end = (tp: ReturnType<typeof interpret>) => {
  const o = (tp.count - 1) * 6;
  return [tp.pts[o + 3], tp.pts[o + 4], tp.pts[o + 5]].map((v) => Math.round(v * 1000) / 1000);
};
const messages = (tp: ReturnType<typeof interpret>) => tp.diagnostics.map((d) => `${d.line + 1}:${d.severity}:${d.message}`);

test('Drehen: Durchmesser wird zu Radius, U/W inkremental', () => {
  const tp = interpret('T0101\nG97 S1000 M3\nG0 X40. Z2.\nG1 Z-20. F0.2\nU10. W-5.\nM30', lathe);
  assert.equal(tp.count, 3);
  assert.deepEqual(end(tp), [25, 0, -25]);
  assert.equal(tp.type[0], SEG_RAPID);
  assert.equal(tp.type[1], SEG_FEED);
  assert.equal(tp.lineFirst[3], 1);
  // 22 mm (Z2 -> Z-20) bei 0,2 mm/U und 1000 1/min = 200 mm/min -> 6,6 s
  assert.ok(Math.abs(tp.tEnd[1] - tp.tEnd[0] - 6.6) < 1e-6);
  assert.deepEqual(messages(tp), []);
  assert.equal(tp.tools[0].name, 'Schruppen');
});

test('Kreisbogen G3 mit R (konvexe Ecke) und Prüfung I/K', () => {
  const tp = interpret('G97 S800 M3\nG0 X20. Z0.\nG3 X30. Z-5. R5. F0.1\nG2 X40. Z-10. I0. K-4.\nM30', lathe);
  assert.deepEqual(end(tp), [20, 0, -10]);
  // Mittelpunkt bei r=10 z=-5: alle Punkte des ersten Bogens haben Abstand 5
  for (let k = 1; k < tp.count; k++) {
    if (tp.line[k] !== 2) continue;
    const r = Math.hypot(tp.pts[k * 6 + 3] - 10, tp.pts[k * 6 + 5] + 5);
    assert.ok(Math.abs(r - 5) < 1e-3, `Radius ${r}`);
  }
  assert.ok(messages(tp).some((m) => m.startsWith('4:error:Kreisbogen passt nicht')));
});

test('Hinweise: fehlender Dezimalpunkt, kein Vorschub, keine Spindel, G96 ohne Begrenzung', () => {
  const tp = interpret('G96 S200\nG0 X50 Z2.\nG1 Z-10.\nM30', lathe);
  const m = messages(tp);
  assert.ok(m.some((x) => x.includes('ohne Drehzahlbegrenzung')));
  assert.ok(m.some((x) => x.startsWith('2:warning:X50 ohne Dezimalpunkt')));
  assert.ok(m.some((x) => x.startsWith('3:error:Vorschubbewegung ohne Vorschub')));
  assert.ok(m.some((x) => x.includes('stehender Spindel')));
});

test('Unbekannte Codes und Werkzeuge, Programmende', () => {
  const tp = interpret('T0505\nG123 X1.\nCYCLE95("A")\nM30\nG0 X1.', lathe);
  const m = messages(tp);
  assert.ok(m.some((x) => x.startsWith('1:warning:T05 ist im Rüstplan nicht belegt')));
  assert.ok(m.some((x) => x.startsWith('2:warning:Unbekannter')));
  assert.ok(m.some((x) => x.startsWith('3:warning:„CYCLE95“')));
  assert.ok(m.some((x) => x.startsWith('5:info:Wird nach Programmende')));
});

test('G71 schruppt in Ebenen bis zur Kontur und fährt zurück zum Startpunkt', () => {
  const src = [
    'G97 S1000 M3',
    'G0 X42. Z2.',
    'G71 U2. R0.5',
    'G71 P10 Q20 U0. W0. F0.25',
    'N10 G0 X20.',
    'G1 Z-10.',
    'X30. Z-20.',
    'N20 X42.',
    'M30',
  ].join('\n');
  const tp = interpret(src, lathe);
  assert.deepEqual(messages(tp), []);
  assert.deepEqual(end(tp), [21, 0, 2]);
  // Schnittebenen bei Radius 19, 17, 15, 13, 11
  const levels = new Set<number>();
  for (let k = 0; k < tp.count; k++) {
    if (tp.type[k] === SEG_FEED && tp.pts[k * 6] === tp.pts[k * 6 + 3] && tp.pts[k * 6 + 2] === 2) levels.add(tp.pts[k * 6]);
  }
  assert.deepEqual([...levels].sort(), [10, 11, 13, 15, 17, 19]); // 10 = Schlichtbahn
  // Ebene r=17 (Ø34) endet auf der Schräge zwischen Ø30/Z-20 und … -> hier: bei Z-20 erreicht Kontur Ø30 < 34 -> Ende bei Ø42-Absatz
  // Ebene r=13 (Ø26) endet auf der Schräge X20 Z-10 -> X30 Z-20: Z = -16
  let found = false;
  for (let k = 0; k < tp.count; k++) {
    if (tp.type[k] === SEG_FEED && tp.pts[k * 6] === 13 && tp.pts[k * 6 + 3] === 13) {
      assert.ok(Math.abs(tp.pts[k * 6 + 5] + 16) < 1e-4);
      found = true;
    }
  }
  assert.ok(found);
});

test('Fräsen: Bohrzyklus G81 mit G98/G99 und Werkzeugwechsel', () => {
  const src = 'T3 M6\nS2000 M3\nG0 G90 X0. Y0. Z50.\nG99 G81 X10. Y10. Z-5. R2. F100.\nX20.\nG98 X30.\nG80\nM30';
  const tp = interpret(src, mill);
  assert.deepEqual(messages(tp), []);
  assert.deepEqual(end(tp), [30, 10, 50]);
  const feeds = [...tp.type].filter((t) => t === SEG_FEED).length;
  assert.equal(feeds, 3);
  assert.equal(tp.tools[0].number, 3);
});

test('Fräsen: Vollkreis mit I/J', () => {
  const tp = interpret('T1 M6\nS1000 M3\nG0 X10. Y0. Z1.\nG1 Z-1. F200.\nG2 X10. Y0. I-10. J0.\nM30', mill);
  assert.deepEqual(messages(tp), []);
  let minY = 0;
  for (let k = 0; k < tp.count; k++) minY = Math.min(minY, tp.pts[k * 6 + 4]);
  assert.ok(Math.abs(minY + 10) < 0.01);
  const circle = tp.stats.feedLength - 2;
  assert.ok(Math.abs(circle - 2 * Math.PI * 10) < 0.05, `Umfang ${circle}`);
});

test('Längsdrehzyklus G90 (System A) wiederholt modal', () => {
  const tp = interpret('G97 S1000 M3\nG0 X50. Z2.\nG90 X45. Z-30. F0.2\nX40.\nG0 X100.\nM30', lathe);
  assert.deepEqual(messages(tp), []);
  // je Zyklus: Eilgang rein, Vorschub Z, Vorschub raus, Eilgang zurück
  const lines = [...tp.line];
  assert.equal(lines.filter((l) => l === 2).length, 4);
  assert.equal(lines.filter((l) => l === 3).length, 4);
});

test('Fräsen: Werkzeugwechsel mit T allein (ältere Fanuc ohne M6)', () => {
  const prog = 'T1(HSS SL16L)\nG0 X0. Y0. Z5. S1000 M3\nG1 Z-1. F100.\nT2(VHM BOH.6.8)\nG0 Z5.\nM30';
  // Programm ohne M6: T wechselt direkt ein
  const tp = interpret(prog, mill);
  assert.deepEqual(tp.tools.map((t) => [t.number, t.name, t.diameter]), [[1, 'HSS SL16L', 16], [2, 'VHM BOH.6.8', 6.8]]);
  assert.equal(tp.tool[tp.lineLast[2]], 1);
  assert.equal(tp.tool[tp.lineLast[4]], 2);
  // mit M6 im Programm bleibt T eine Vorwahl
  const pre = interpret('T1\nM6\nT2\nG0 X0. Y0. Z5. S1000 M3\nM30', mill);
  assert.equal(pre.tool[pre.lineLast[3]], 1);
  // Maschineneinstellung „direkt mit T“ gilt auch, wenn irgendwo M6 steht
  const forced = interpret('T1\nM6\nT2\nG0 X0. Y0. Z5. S1000 M3\nM30', { ...mill, toolChangeOnT: true });
  assert.equal(forced.tool[forced.lineLast[3]], 2);
});

test('Fräsen: Koordinatendrehung G68/G69', () => {
  // Code-Tabelle mit G54, aber ohne G57: G55–G59 gelten als mit G54 hinterlegt
  const codes = [...['G0', 'G1', 'G2', 'G54', 'G68', 'G69'].map((code) => ({ code, text: '', effect: 'builtin' as const })),
    { code: 'M3', text: '', effect: 'spindle_cw' as const }, { code: 'M6', text: '', effect: 'tool_change' as const }, { code: 'M30', text: '', effect: 'program_end' as const }];
  const tp = interpret('T1\nM6\nG0 X0. Y0. Z5. S1000 M3\nG57\nG68 X0. Y0. R90.\nG1 X10. Y0. F100.\nG2 X0. Y-10. R10.\nG69\nG1 X20. Y0.\nM30', { ...mill, codes });
  const at = (line: number) => { const o = tp.lineLast[line - 1] * 6; return [tp.pts[o + 3], tp.pts[o + 4]].map((v) => Math.round(v * 1000) / 1000 + 0); };
  // G68 selbst fährt nicht
  assert.equal(tp.lineLast[4], -1);
  // X10 wird um 90° gedreht zu Y10, der Bogen endet bei X10 Y0
  assert.deepEqual(at(6), [0, 10]);
  assert.deepEqual(at(7), [10, 0]);
  // nach G69 wieder ungedreht
  assert.deepEqual(at(9), [20, 0]);
  assert.deepEqual(messages(tp).filter((m) => /G5|G6/.test(m)), []);
});

test('Eingabefelder „??“ aus Bausteinen werden als nicht ausgefüllt gemeldet', () => {
  const tp = interpret('T1\nM6\nG0 X?? Y-?? Z5. S1000 M3\nM30', mill);
  const m = messages(tp).filter((x) => x.includes('??'));
  assert.equal(m.length, 2);
  assert.ok(m.every((x) => x.startsWith('3:error:Eingabefeld „??“ nach')));
  assert.ok(!messages(tp).some((x) => x.includes('Unerwartetes Zeichen')));
});
