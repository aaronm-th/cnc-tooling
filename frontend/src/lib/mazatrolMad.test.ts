// Ausführen: npm test – Mazatrol-Maschinendatei (.MAD) lesen. Die Datei wird hier mit erfundenen Werten erzeugt,
// im Aufbau wie an der Steuerung (siehe 00_documentation/MAZATROL_MAD.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fmtMz, isMadText, parseMad } from './mazatrolMad.ts';
import { unitContour } from './mazatrolGeom.ts';

type Spec = { t: number; n?: number; bytes?: Record<number, number>; i32?: Record<number, number>; u16?: Record<number, number>; text?: [number, string] };
function rec(s: Spec): number[] {
  const r = Array(100).fill(0);
  r[0] = s.t;
  r[2] = (s.n ?? 1) & 0xff;
  for (const [k, v] of Object.entries(s.bytes ?? {})) r[+k] = v;
  for (const [k, v] of Object.entries(s.u16 ?? {})) { r[+k] = v & 0xff; r[+k + 1] = (v >> 8) & 0xff; }
  for (const [k, v] of Object.entries(s.i32 ?? {})) {
    const x = Math.round(v) | 0;
    for (let i = 0; i < 4; i++) r[+k + i] = (x >>> (8 * i)) & 0xff;
  }
  if (s.text) [...s.text[1]].forEach((ch, i) => (r[s.text![0] + i] = ch.charCodeAt(0)));
  return r;
}
const mm = (v: number) => v * 10000;
const hex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();

function madFile(number: number, name: string, recs: Spec[]): string {
  const bytes = recs.flatMap(rec);
  while (bytes.length % 60) bytes.push(0);
  const lines = [
    `3149000000010000${'0'.repeat(108)}:MSO`,
    `30000000${number.toString(16).toUpperCase().padStart(4, '0')}01${'0'.repeat(114)}`,
    `32${'0'.repeat(126)}`,
    // Name ab Spalte 50 (davor Nummer, bis Spalte 46 mit Leerzeichen aufgefüllt, und vier Ziffern)
    `110001${recs.length.toString(16).toUpperCase().padStart(4, '0')}${String(number).padStart(7, '0')}`.padEnd(46) + `0026${name}${'0'.repeat(20)}:MSO-P-1448`,
  ];
  for (let i = 0; i * 60 < bytes.length; i++) lines.push(`10${i.toString(16).toUpperCase().padStart(4, '0')}3C${hex(bytes.slice(i * 60, i * 60 + 60))}`);
  lines.push(`12${'0'.repeat(126)}`, `20${'0'.repeat(126)}`);
  return lines.join('\r\n') + '\r\n';
}

const MAD = madFile(4711, 'TESTTEIL', [
  { t: 0x01, bytes: { 4: 0xc3, 9: 1 }, i32: { 40: mm(25) }, text: [84, 'C45'] },
  { t: 0x02, bytes: { 4: 0x0f, 8: 1 }, i32: { 36: mm(-100.5), 40: mm(-200.25), 48: mm(-300) } },
  { t: 0x07, bytes: { 4: 0x01 }, i32: { 36: 0 } }, // M0
  { t: 0x03, bytes: { 4: 0x0f }, i32: { 36: mm(10), 40: mm(-5), 44: mm(90) } },
  // LINIE-L mit Schaftfräser A3 Ø10, Schruppen, G00, Kontur: Start, Gerade mit Ecke R5, Bogen gegen den Uhrzeigersinn
  { t: 0x42, n: 5, bytes: { 4: 0x77, 5: 0x03, 17: 3 }, i32: { 36: mm(6), 40: mm(3), 44: mm(5), 52: mm(0.1), 56: mm(0.2) } },
  { t: 0xb1, bytes: { 4: 0x7f, 5: 0x0d, 8: 0, 9: 0x0f, 11: 1, 14: 0x80, 15: 0x11 }, u16: { 22: 3, 24: 8, 26: 51 }, i32: { 36: mm(10), 40: mm(-15), 44: mm(-5), 48: mm(3), 52: mm(0.7), 60: 75000, 64: mm(0.12) } },
  { t: 0xc2, n: 1, bytes: { 4: 0x06, 8: 0x20, 12: 1 }, i32: { 40: mm(-10), 44: mm(0) } },
  { t: 0xc2, n: 2, bytes: { 4: 0x46, 8: 0x20 }, i32: { 40: mm(-10), 44: mm(20), 60: mm(5) } },
  { t: 0xc2, n: 3, bytes: { 4: 0x06, 8: 0x20 }, i32: { 40: mm(10), 44: mm(20) } },
  { t: 0xc2, n: 4, bytes: { 4: 0x3e, 8: 0x22 }, i32: { 40: mm(20), 44: mm(10), 48: mm(10), 52: mm(10), 56: mm(10) } },
  // BOHREN Ø6 mit Bohrer J2 und zwei Punkten
  { t: 0x20, n: 6, bytes: { 4: 0x07 }, i32: { 36: mm(6), 40: mm(12), 44: mm(0.5) } },
  { t: 0xb0, bytes: { 4: 0xff, 9: 0x02, 11: 9, 15: 2 }, u16: { 22: 2, 24: 51 }, i32: { 36: mm(6), 40: mm(6), 44: mm(12), 48: 0, 52: 100, 56: mm(1.5), 60: 70000, 64: mm(0.1) } },
  { t: 0xc0, n: 1, bytes: { 4: 0x06, 5: 0x1e, 8: 1 }, i32: { 36: 0, 40: mm(20), 44: mm(-5) } },
  { t: 0xc0, n: 2, bytes: { 4: 0x06, 5: 0x1e, 8: 1 }, i32: { 36: mm(-0.5), 40: mm(40), 44: mm(-5) } },
  // TASCHEN als Rechteck mit R2-Ecken, Schlichtfräser S17
  { t: 0x63, n: 7, bytes: { 9: 9, 10: 6 }, i32: { 36: mm(8), 40: mm(4), 44: mm(99), 52: mm(0.05), 56: mm(0.1) } },
  { t: 0xb2, bytes: { 4: 0xf7, 5: 0x0d, 8: 2, 9: 0x0f, 11: 17, 13: 3, 15: 0x10 }, u16: { 22: 17, 24: 8 }, i32: { 36: mm(6), 40: mm(5), 44: mm(5), 52: mm(3), 60: 150000, 64: mm(0.08) } },
  { t: 0xc1, n: 1, bytes: { 4: 0xfe, 5: 0x01, 8: 0x10 }, i32: { 36: mm(0), 40: mm(0), 44: mm(40), 48: mm(-20), 52: mm(2), 56: mm(2), 60: mm(2), 64: mm(2) } },
  { t: 0x99, n: 8, i32: { 40: mm(1.5) } }, // unbekannt
  { t: 0x04, n: 9, bytes: { 4: 0x1e, 10: 1, 12: 3 } },
  { t: 0xa6, bytes: { 10: 0x58, 12: 0x59, 14: 0x5a }, i32: { 40: mm(-300) } },
  { t: 0x42, n: 10, i32: { 36: mm(1) } }, // hinter END
]);

test('Maschinendatei wird erkannt, Rahmen und Kopf gelesen', () => {
  assert.equal(isMadText(MAD), true);
  assert.equal(isMadText('O1234\nG0 X0\nM30'), false);
  const r = parseMad(MAD);
  assert.equal(r.number, '4711');
  assert.equal(r.name, 'TESTTEIL');
  assert.equal(r.sheet.lang, 'de');
  assert.deepEqual(r.sheet.units.map((u) => u.type), ['COMMON', 'WPC', 'M-CODE', 'OFFSET', 'LINE LFT', 'DRILLING', 'POCKET', 'FREE', 'END']);
  assert.equal(r.warnings.length, 2);
  assert.ok(r.warnings.some((w) => w.includes('0x99')));
  assert.ok(r.warnings.some((w) => w.includes('hinter der Endeinheit')));
});

test('Einheiten, Werkzeuge und Formzeilen', () => {
  const [common, wpc, mcode, off, line, drill, pocket, free, end] = parseMad(MAD).sheet.units;
  assert.deepEqual([common.params['MAT.'], common.params['INITIAL-Z'], common.params['MULTI MODE']], ['C45', '25.', 'AUS']);
  assert.deepEqual([wpc.params.WPC, wpc.params.X, wpc.params.Y, wpc.params.Z], ['1', '-100.5', '-200.25', '-300.']);
  assert.equal(mcode.params.M1, '0');
  assert.deepEqual([off.params.U, off.params.V, off.params.th], ['10.', '-5.', '90.']);
  assert.deepEqual([line.params.DEPTH, line.params['SRV-Z'], line.params['SRV-R'], line.params.RGH, line.params['FIN-Z'], line.params['FIN-R']], ['6.', '3.', '5.', '3', '.1', '.2']);
  const t = line.tools[0];
  assert.deepEqual([t['R/F'], t.TOOL, t['NOM-φ'], t['No.'], t['APRCH-X'], t['APRCH-Y'], t.TYPE, t.ZFD, t['DEP-Z'], t['C-SP'], t.FR, t.M], ['R', 'SFRA', '10.', 'A3', '-15.', '-5.', 'LIN', 'G00', '3.', '75.', '.12', '8 51']);
  assert.equal(t['WID-R'], ''); // bei Konturen von der Steuerung berechnet
  assert.deepEqual(line.shapes.map((s) => s.PTN), ['LINIE B', 'LINIE', 'LINIE', 'LINKS']);
  assert.deepEqual([line.shapes[1].X, line.shapes[1].Y, line.shapes[1].CNR], ['-10.', '20.', 'R5.']);
  assert.deepEqual([line.shapes[3]['R/th'], line.shapes[3].I, line.shapes[3].J], ['10.', '10.', '10.']);
  const d = drill.tools[0];
  assert.deepEqual([d.TOOL, d['No.'], d['HOLE-φ'], d['HOLE-DEP'], d['PRE-DEP'], d.RGH, d.DEPTH, d['C-SP'], d.FR, d.M], ['BOHRER', 'J2', '6.', '12.', '100', 'SPA', '1.5', '70.', '.1', '51']);
  assert.deepEqual(drill.shapes.map((s) => [s.PTN, s.Z, s.X, s.Y]), [['PKT', '0', '20.', '-5.'], ['PKT', '-.5', '40.', '-5.']]);
  assert.deepEqual([pocket.params.DEPTH, pocket.params.BTM, pocket.params.WAL, pocket.params['INTER-R']], ['8.', '9', '6', '99.']);
  assert.deepEqual([pocket.tools[0]['R/F'], pocket.tools[0]['No.'], pocket.tools[0].TYPE, pocket.tools[0]['WID-R'], pocket.tools[0]['APRCH-X']], ['F', 'S17', 'REC', '3.', '?']);
  assert.deepEqual([pocket.shapes[0].PTN, pocket.shapes[0]['P3X/R'], pocket.shapes[0].P3Y, pocket.shapes[0].CN1], ['VIE', '40.', '-20.', 'R2.']);
  assert.equal(free.params.UNIT, 'MAD-Typ 99');
  assert.equal(free.params['@40'], '1.5');
  assert.deepEqual([end.params.NUMBER, end.params['FIX POS'], end.params.X, end.params.Y, end.params.Z], ['1', 'BELI.PKT', '-300.', '0', '0']);
});

test('Vorschau aus der Maschinendatei: Kontur mit Eckenradius und Bogen, Bohrungen, Tasche', () => {
  const [, , , , line, drill, pocket] = parseMad(MAD).sheet.units;
  const c = unitContour(line);
  assert.deepEqual(c.warnings, []);
  assert.equal(c.side, 1);
  assert.ok(Math.max(...c.pts.map((p) => p[0])) > 19.99); // Bogen um (10, 10) mit R10 erreicht x = 20
  assert.equal(unitContour(drill).holes.length, 2);
  assert.equal(unitContour(pocket).mode, 'area');
});

test('Zahlen wie an der Steuerung', () => {
  assert.deepEqual([0, 50, 0.02, -0.02, -176.0266, 1e-5].map(fmtMz), ['0', '50.', '.02', '-.02', '-176.0266', '0']);
});
