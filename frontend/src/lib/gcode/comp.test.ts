// Ausführen: npm test – Fräserradiuskorrektur G41/G42
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpret } from './interpreter.ts';
import { CODE_ADDONS, CODE_PRESETS, mergeCodes } from './machine.ts';
import { SEG_RAPID, type InterpretOptions } from './types.ts';

const mill: InterpretOptions = {
  kind: 'mill', diameterMode: false, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 10000,
  tools: [{ number: 1, name: 'Fräser Ø10', kind: 'mill', diameter: 10, corner_radius: 0 }],
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** XY-Punkte der Vorschubbahn (Start des ersten, dann jedes Ende) */
const feedXY = (tp: ReturnType<typeof interpret>) => {
  const out: number[][] = [];
  for (let k = 0; k < tp.count; k++) {
    if (tp.type[k] === SEG_RAPID) continue;
    if (!out.length) out.push([r3(tp.pts[k * 6]), r3(tp.pts[k * 6 + 1])]);
    out.push([r3(tp.pts[k * 6 + 3]), r3(tp.pts[k * 6 + 4])]);
  }
  return out;
};
const msgs = (tp: ReturnType<typeof interpret>) => tp.diagnostics.map((d) => `${d.line + 1}:${d.severity}:${d.message}`);

// Quadrat 0..40 im Gegenuhrzeigersinn, Fräser links (G41) = außen
const square = (g: string) => [
  'T1 M6', 'G90 G17 G0 X-20. Y-20. Z2.', 'G1 Z-5. F500.', `${g} G1 X0. Y-10.`, 'Y40.', 'X40.', 'Y0.', 'X-10.', 'G40 G1 X-20. Y-20.', 'M30',
].join('\n');

test('G41: Außenkontur um den Fräserradius versetzt, Anfahren und Abwählen vom/zum unkorrigierten Punkt', () => {
  const tp = interpret(square('G41'), mill);
  assert.deepEqual(feedXY(tp), [
    [-20, -20], [-20, -20], // Z-Zustellung
    [-5, -10], // Anfahren: senkrecht zum nächsten Element (Y+), links = -X
    [-5, 45], [45, 45], [45, -5], [-10, -5], // Ecken als Schnittpunkte der versetzten Geraden
    [-20, -20], // Abwahl: zurück auf den programmierten Punkt
  ]);
  assert.ok(msgs(tp).some((m) => m.includes('Radiuskorrektur G41 verrechnet') && m.includes('r 5 mm')));
});

test('G42 versetzt zur anderen Seite (hier innen)', () => {
  const tp = interpret(square('G42'), mill);
  const p = feedXY(tp);
  assert.deepEqual(p[2], [5, -10]);
  assert.deepEqual(p[3], [5, 35]);
  assert.deepEqual(p[4], [35, 35]);
});

test('Kreisbogen G3: G42 außen (R + r), G41 innen (R - r)', () => {
  for (const [g, want] of [['G42', 35], ['G41', 25]] as const) {
    const tp = interpret(['T1 M6', 'G90 G17 G0 X30. Y-10. Z-2.', `${g} G1 X30. Y0. F500.`, 'G3 X-30. Y0. R30.', 'G40 G1 X-30. Y-10.', 'M30'].join('\n'), mill);
    let rmin = Infinity, rmax = 0;
    for (let k = 0; k < tp.count; k++) {
      if (tp.line[k] !== 3) continue;
      const r = Math.hypot(tp.pts[k * 6 + 3], tp.pts[k * 6 + 4]);
      rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
    }
    assert.ok(rmin > want - 0.01 && rmax < want + 0.01, `${g}: ${rmin}..${rmax}`);
  }
});

test('G41 in eigenem Satz und G40 ohne Bewegung: an- und abgewählt mit dem nächsten Verfahrsatz', () => {
  const tp = interpret(['T1 M6', 'G90 G17 G0 X-20. Y-10. Z-2.', 'G41', 'G1 X0. Y-10. F500.', 'Y40.', 'G40', 'G1 X-20.', 'M30'].join('\n'), mill);
  const p = feedXY(tp);
  assert.deepEqual(p[1], [0, -10].map((v, i) => (i === 0 ? v - 5 : v)));
  assert.deepEqual(p[2], [-5, 40]);
  assert.deepEqual(p[3], [-20, 40]);
});

test('Ohne Durchmesser im Rüstplan: Warnung, programmierte Bahn bleibt', () => {
  const tp = interpret(square('G41'), { ...mill, tools: [{ number: 1, name: 'Fräser', kind: 'mill', diameter: 0, corner_radius: 0 }] });
  assert.deepEqual(feedXY(tp)[2], [0, -10]);
  assert.ok(msgs(tp).some((m) => m.includes('warning') && m.includes('keinen Durchmesser')));
});

test('Innenradius kleiner als Fräserradius wird gemeldet', () => {
  // Tasche mit Innenecke R2 bei Fräser Ø10, Fräser innen (G41 im Uhrzeigersinn)
  const src = ['T1 M6', 'G90 G17 G0 X20. Y20. Z-2.', 'G41 G1 X0. Y20. F500.', 'Y2.', 'G3 X2. Y0. R2.', 'G1 X40.', 'G40 G1 X20. Y20.', 'M30'].join('\n');
  const tp = interpret(src, mill);
  assert.ok(msgs(tp).some((m) => m.includes('enger als der Fräserradius')), msgs(tp).join('\n'));
});

test('Drehen in G18: Schneidenradiuskorrektur nur als Hinweis, Bahn unverändert', () => {
  const codes = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
  const tp = interpret('G97 S1000 M3\nG0 X40. Z2.\nG42 G1 Z-20. F0.2\nG40 X50.\nM30', {
    kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, tools: [], codes,
  });
  assert.equal(r3(tp.pts[(tp.count - 2) * 6 + 3]), 20);
  assert.ok(msgs(tp).some((m) => m.includes('beim Drehen') && m.includes('nicht verrechnet')));
});

test('Drehmaschine, Stirnseite fräsen (G17, angetriebenes Werkzeug): X im Durchmesser, Versatz um den Radius', () => {
  const codes = CODE_PRESETS.find((p) => p.id === 'fanuc_lathe')!.codes('A');
  mergeCodes(codes, CODE_ADDONS.find((a) => a.id === 'live')!.codes);
  const tp = interpret(['T0101', 'M13 S2000', 'M18', 'G17', 'G0 X80. Y-20. Z-2.', 'G41 G1 X40. Y-10. F200.', 'Y10.', 'G40 G1 X80. Y20.', 'M30'].join('\n'), {
    kind: 'lathe', diameterMode: true, latheSystem: 'A', decimalPointCheck: true, rapidRate: 10000, maxRpm: 4000, codes,
    tools: [{ number: 1, name: 'Fräser Ø12', kind: 'mill', diameter: 12, corner_radius: 0, live: true }],
  });
  // Kante bei Radius 20 (X40 im Durchmesser), Fahrt in +Y, links = -X -> Mittelpunkt bei Radius 14
  const p = feedXY(tp);
  assert.deepEqual(p[1], [14, -10]);
  assert.deepEqual(p[2], [14, 10]);
});
