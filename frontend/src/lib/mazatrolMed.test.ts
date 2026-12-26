// Ausführen: npm test – Mazatrol-Textliste (.med) einlesen und Kontur für die Vorschau
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMedText, medNumber, parseMed } from './mazatrolMed.ts';
import { applyShift, area, offset, shiftOf, unitContour } from './mazatrolGeom.ts';
import { columnsFor, normalizeSheet, shapeColumnsFor, unitDef, unitTitle } from './mazatrol.ts';

/** Zeile wie an der Steuerung: Texte an festen Spalten, 80 Zeichen, dahinter das Kennzeichen */
const L = (cells: [number, string][], code = '000,000') => {
  const a = Array(80).fill(' ');
  for (const [col, t] of cells) for (let i = 0; i < t.length; i++) a[col + i] = t[i];
  return a.join('') + code;
};
const SEP = '-'.repeat(80) + '000,000';
// Kopfzeilen im Format einer Mazatrol Smooth mit deutscher Oberfläche
const H_MAT = 'ENR MAT      AUSG.PK.Z ACT-MODE    MEHR.-MODE  MEHR.-ART   ABST.-X     ABST.-Y  000,000';
const H_AGP = 'ENR EINH  -   ZUS-WKZ   X         Y         th        Z        C       A/B      000,000';
const H_LIN = 'ENR EINH      TIEFE     AUF-Z     AUF-R RT FIN-Z   FIN-R   ST  ED EINM-R FASE   000,000';
const H_SNR = 'SNR WKZ    NOM.D NR   ANF-X     ANF-Y    BAAR ZVS ST-Z SB-R  SCHN VORSC M M  M  000,000';
const H_FRM = 'FRM PTN       X        Y       R/DU      I        J       P     CNR   VOR   RT  000,000';
const H_MC = 'ENR EINH      NR   M1      M2      M3      M4      M5      M6      M7      M8   000,000';
const H_END = 'ENR EINH      KONT    NUMMER ATC       FESTE-POS TEIL-NR.                 AUSF. 000,000';

const MED = [
  `1234,,${' '.repeat(66)},001,MSO,TOP,080`,
  H_MAT,
  L([[0, '0'], [4, 'C45'], [13, '40.'], [23, '0'], [35, 'AUS']], '001,000'),
  SEP,
  H_AGP,
  L([[0, '1'], [4, 'AGP  1-'], [23, '-100.5'], [33, '-200.25'], [44, '0'], [53, '-300.125']], '002,000'),
  SEP,
  H_LIN,
  L([[0, '2'], [4, 'LINIE-L'], [14, '5.'], [24, '2.5'], [34, '4.'], [41, '3'], [43, '.1'], [51, '.2'], [59, 'OF'], [63, 'OF']], '036,000'),
  H_SNR,
  L([[0, '1 R'], [4, 'SFRA'], [11, '10.'], [17, 'A1'], [21, '-30.'], [32, '-10.'], [42, '*'], [46, 'G01'], [50, '2.5'], [56, '*'], [61, '90.'], [66, '.12'], [72, '8']], '553,000'),
  H_FRM,
  L([[0, '1'], [4, 'LINIE B'], [13, '-20.'], [23, '0']], '671,000'),
  L([[0, '2'], [4, 'LINIE'], [13, '-20.'], [23, '20.'], [64, 'R5.']], '671,000'),
  L([[0, '3'], [4, 'LINIE'], [14, '20.'], [23, '20.']], '671,000'),
  L([[0, '4'], [4, 'RECHTS'], [14, '20.'], [22, '-20.'], [32, '20.'], [41, '20.'], [50, '0']], '672,000'),
  L([[0, '5'], [4, 'LINKS'], [14, '40.'], [22, '-40.'], [32, '20.']], '673,000'),
  SEP,
  'ENR EINH      AAA       BBB                                                    000,000',
  L([[0, '3'], [4, 'NEU-X'], [14, '1.'], [24, '2.']], '099,000'),
  SEP,
  H_MC,
  L([[0, '4'], [4, 'M-CODE'], [19, '9']], '011,000'),
  SEP,
  H_END,
  L([[0, '5'], [4, 'END'], [14, '0'], [22, '1'], [29, '0'], [39, 'NULL.PKT']], '010,000'),
].join('\r\n');

test('Textliste wird erkannt, Einheiten und Spalten den Feldern des Einrichteblatts zugeordnet', () => {
  assert.equal(isMedText(MED), true);
  assert.equal(isMedText('O1234\nG0 X0\nM30'), false);
  const r = parseMed(MED);
  assert.equal(r.number, '1234');
  assert.equal(r.sheet.lang, 'de');
  assert.deepEqual(r.sheet.units.map((u) => u.type), ['COMMON', 'WPC', 'LINE LFT', 'FREE', 'M-CODE', 'END']);
  const [common, wpc, line, free, mcode, end] = r.sheet.units;
  assert.equal(common.params['MAT.'], 'C45');
  assert.equal(common.params['INITIAL-Z'], '40.');
  assert.equal(common.params['MULTI MODE'], 'AUS');
  // negative Zahlen stehen eine Stelle vor der Spalte
  assert.deepEqual([wpc.params.WPC, wpc.params.X, wpc.params.Y, wpc.params.th, wpc.params.Z], ['1', '-100.5', '-200.25', '0', '-300.125']);
  assert.deepEqual([line.params.DEPTH, line.params['SRV-Z'], line.params['SRV-R'], line.params.RGH, line.params['FIN-Z'], line.params['FIN-R'], line.params.ST], ['5.', '2.5', '4.', '3', '.1', '.2', 'OF']);
  const t = line.tools[0];
  assert.deepEqual([t['R/F'], t.TOOL, t['NOM-φ'], t['No.'], t['APRCH-X'], t['APRCH-Y'], t.ZFD, t['DEP-Z'], t['C-SP'], t.FR, t.M], ['R', 'SFRA', '10.', 'A1', '-30.', '-10.', 'G01', '2.5', '90.', '.12', '8']);
  assert.equal(line.shapes.length, 5);
  assert.deepEqual([line.shapes[0].PTN, line.shapes[0].X, line.shapes[0].Y], ['LINIE B', '-20.', '0']);
  assert.equal(line.shapes[1].CNR, 'R5.');
  assert.deepEqual([line.shapes[3].PTN, line.shapes[3].I, line.shapes[3].J, line.shapes[3]['R/th']], ['RECHTS', '20.', '0', '20.']);
  // unbekannte Einheit: verlustfrei als freie Einheit, mit Hinweis
  assert.equal(free.params.UNIT, 'NEU-X');
  assert.deepEqual([free.params.AAA, free.params.BBB], ['1.', '2.']);
  assert.ok(r.warnings.some((w) => w.includes('NEU-X')));
  assert.equal(mcode.params.M1, '9');
  assert.deepEqual([end.params['CONTI.'], end.params.NUMBER, end.params.ATC, end.params['FIX POS']], ['0', '1', '0', 'NULL.PKT']);
});

test('Deutsche Begriffe: Spalten und Einheiten wie an der Steuerung, im Blatt gespeichert', () => {
  const r = parseMed(MED);
  const line = r.sheet.units[2];
  assert.equal(unitTitle('mill', line, 'de'), 'LINIE-L');
  assert.equal(unitTitle('mill', line), 'LINE LFT');
  const cols = columnsFor(unitDef('mill', 'LINE LFT').tools, line.tools, 'de').map((c) => c.label);
  assert.deepEqual(cols.slice(0, 4), ['R/F', 'WKZ', 'NOM.D', 'NR']);
  assert.equal(normalizeSheet(JSON.parse(JSON.stringify(r.sheet))).lang, 'de');
  assert.equal(normalizeSheet({ units: [] }).lang, undefined);
});

test('Kontur: Gerade, Eckenradius, Bogen über Mittelpunkt und über Radius; Fräsermittelpunkt links versetzt', () => {
  const line = parseMed(MED).sheet.units[2];
  const c = unitContour(line);
  assert.deepEqual(c.warnings, []);
  assert.equal(c.toolDia, 10);
  assert.equal(c.side, 1);
  assert.equal(c.depth, 5);
  const near = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  assert.ok(near(c.pts[0], [-20, 0]));
  assert.ok(near(c.pts.at(-1)!, [40, -40]));
  // Eckenradius R5 bei (-20, 20): Ecke selbst wird nicht angefahren, Übergänge bei (-20, 15) und (-15, 20)
  assert.ok(!c.pts.some((p) => near(p, [-20, 20])));
  assert.ok(c.pts.some((p) => near(p, [-20, 15])) && c.pts.some((p) => near(p, [-15, 20])));
  // Bogen (20,20) -> (20,-20) im Uhrzeigersinn um (20,0): geht über x = 40
  const arc = c.pts.filter((p) => p[1] < 20 && p[1] > -20 && p[0] > 20);
  assert.ok(arc.length > 5 && arc.every((p) => Math.abs(Math.hypot(p[0] - 20, p[1]) - 20) < 1e-6));
  assert.ok(Math.max(...arc.map((p) => p[0])) > 39.9);
  // Mittelpunktweg: an der ersten Geraden (nach +Y) links = -X, also x = -25
  assert.ok(Math.abs(c.center[0][0] + 25) < 1e-6 && Math.abs(c.center[0][1]) < 1e-6);
});

test('Versatz einer geschlossenen Kontur und Umlaufsinn', () => {
  const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  assert.equal(area(sq), 100); // gegen den Uhrzeigersinn
  const out = offset(sq, -2, true); // rechts = außen
  assert.deepEqual(out[0].map((v) => Math.round(v * 1e6) / 1e6), [-2, -2]);
  assert.deepEqual(out[2].map((v) => Math.round(v * 1e6) / 1e6), [12, 12]);
  assert.deepEqual(out.at(-1), out[0]);
});

// Bohren, Tasche (Figur), Verschiebung mit Drehung, Endposition – Kopfzeilen wie an der Steuerung, Werte erfunden
const H_BOH = 'ENR EINH           Du        TIEFE     FASE                                     000,000';
const H_DRT = 'SNR WKZ     NOM D NR  BOH.D  BOTIE   VORGE.D VORGTIE RT TIEFE SCH. VOR.  M M  M 000,000';
const H_PKT = 'FRM PTN Z       X         Y       AN1    AN2    T1        T2       F M  N  P Q R000,000';
const H_TAS = 'ENR EINH      TIEFE     AUF-Z             GRT W FIN-Z  FIN-RAD  EIN-R   FASE    000,000';
const H_FIG = 'FRM PTN  P1X/CX    P1Y/CY    P3X/R     P3Y         CN1     CN2     CN3     CN4  000,000';
const H_KOR = 'ENR EINH           U(X)      V(Y)      D(0)      W(Z)                           000,000';
const H_FAS = 'ENR EINH      TIEFE     INTER-AX  EINMIS-R       FASE                           000,000';
const H_DAT = 'SNR DATA 1  DATA 2  DATA 3  DATA 4  DATA 5  DATA 6  DATA 7  DATA 8  DATA 9      000,000';
const MED2 = [
  `00000001,TEIL,${' '.repeat(62)},001,MSO,TOP,080`,
  H_MAT, L([[0, '0'], [4, 'C45'], [13, '30.']], '001,000'), SEP,
  H_AGP, L([[0, '1'], [4, 'AGP  2-'], [23, '-10.'], [33, '-20.'], [43, '0'], [52, '-30.']], '002,000'), SEP,
  H_KOR, L([[0, '2'], [4, 'KORREKT'], [19, '10.'], [29, '0'], [39, '90.'], [49, '0']], '003,000'), SEP,
  H_BOH, L([[0, '3'], [4, 'BOHREN'], [19, '6.'], [29, '12.'], [39, '0']], '020,000'),
  H_DRT, L([[0, '1'], [4, 'BOHRER'], [12, '6.'], [18, 'H2'], [22, '6.'], [29, '12.'], [37, '0'], [45, '100'], [52, 'SPA1.5'], [62, '70.'], [67, '.12'], [73, '8']], '532,000'),
  H_PKT, L([[0, '1'], [4, 'PKT'], [8, '0'], [16, '20.'], [26, '0'], [34, '*']], '651,000'), SEP,
  H_TAS, L([[0, '4'], [4, 'TASCHEN'], [14, '5.'], [24, '5.'], [44, '9'], [46, '9'], [48, '.1'], [56, '.1'], [64, '99.'], [72, '0']], '047,000'),
  H_SNR, L([[0, '1 F'], [4, 'SFRA'], [11, '6.'], [17, 'B1'], [21, '?'], [31, '?'], [42, 'LIN'], [46, 'G01'], [56, '3.'], [62, '150.'], [67, '.1'], [72, '8']], '574,000'),
  H_FIG, L([[0, '1'], [4, 'VIE'], [9, '0'], [19, '0'], [29, '40.'], [39, '20.'], [51, 'R5.'], [59, 'R5.'], [67, 'R5.'], [74, 'R5.']], '661,000'), SEP,
  H_FAS, L([[0, '5'], [4, 'FASEN-A'], [14, '0'], [24, '99.'], [34, '99.'], [49, '.5']], '042,000'),
  H_FIG, L([[0, '1'], [4, 'KRS'], [9, '0'], [19, '0'], [29, '10.']], '662,000'), SEP,
  H_END, L([[0, '6'], [4, 'END'], [14, '0'], [22, '1'], [29, '0'], [39, 'BELI.PKT']], '004,000'),
  H_DAT, L([[12, 'X-300.'], [20, 'Y0'], [28, 'Z0']], '058,000'), '*', '',
].join('\r\n');

test('Bohren, Tasche als Figur, Verschiebung, Fase und Endposition', () => {
  const r = parseMed(MED2);
  assert.deepEqual(r.warnings, []);
  assert.equal(medNumber(r, '00000909.MED'), '909');
  assert.equal(medNumber(r, 'liste.med'), '1');
  assert.deepEqual(r.sheet.units.map((u) => u.type), ['COMMON', 'WPC', 'OFFSET', 'DRILLING', 'POCKET', 'CHMF OUT', 'END']);
  const [, wpc, off, drill, pocket, chmf, end] = r.sheet.units;
  assert.equal(wpc.params.WPC, '2');
  assert.deepEqual([off.params.U, off.params.V, off.params.th], ['10.', '0', '90.']);
  assert.deepEqual([drill.params['HOLE-φ'], drill.params['HOLE-DEP']], ['6.', '12.']);
  const t = drill.tools[0];
  // „NOM D“ ist eine Spalte; „SPA1.5“ = Zyklus SPA, Zustellung 1.5; keine R/F-Spalte bei Bohrwerkzeugen
  assert.deepEqual([t.TOOL, t['NOM-φ'], t['No.'], t['HOLE-φ'], t['PRE-DEP'], t.RGH, t.DEPTH, t['C-SP'], t.FR], ['BOHRER', '6.', 'H2', '6.', '100', 'SPA', '1.5', '70.', '.12']);
  assert.equal('R/F' in t, false);
  assert.deepEqual([drill.shapes[0].PTN, drill.shapes[0].X, drill.shapes[0].Y], ['PKT', '20.', '0']);
  assert.deepEqual([pocket.params.BTM, pocket.params.WAL, pocket.params['FIN-R'], pocket.params['INTER-R']], ['9', '9', '.1', '99.']);
  assert.deepEqual([pocket.shapes[0].PTN, pocket.shapes[0]['P3X/R'], pocket.shapes[0].CN3], ['VIE', '40.', 'R5.']);
  assert.equal(unitTitle('mill', chmf, 'de'), 'FASEN-A');
  assert.equal(unitTitle('mill', chmf), 'CHMF OUT');
  assert.deepEqual([end.params['FIX POS'], end.params.X, end.params.Y, end.params.Z], ['BELI.PKT', '-300.', '0', '0']);
  // Figur-Spalten im Blatt
  assert.deepEqual(shapeColumnsFor(unitDef('mill', 'POCKET'), pocket.shapes, 'de').map((c) => c.key).slice(0, 3), ['PTN', 'P1X/CX', 'P1Y/CY']);
});

test('Vorschau: Rechteck mit Eckenradien, Kreis außen, Bohrung mit Verschiebung', () => {
  const [, , off, drill, pocket, chmf] = parseMed(MED2).sheet.units;
  const p = unitContour(pocket);
  assert.equal(p.mode, 'area');
  assert.ok(p.closed && area(p.pts) > 0);
  // Fläche des Rechtecks 40 x 20 mit vier R5-Ecken: 800 - 4·(25 - π·25/4)
  assert.ok(Math.abs(area(p.pts) - (800 - 4 * (25 - (Math.PI * 25) / 4))) < 0.2);
  const c = unitContour(chmf);
  assert.equal(c.mode, 'chamfer');
  assert.equal(c.side, -1); // außen an einem Kreis gegen den Uhrzeigersinn = rechts
  const d = applyShift(unitContour(drill), shiftOf(off));
  assert.equal(d.mode, 'holes');
  assert.equal(d.holes[0].d, 6);
  // (20, 0) um 90° gedreht -> (0, 20), dann um U = 10 verschoben
  assert.ok(Math.abs(d.holes[0].c[0] - 10) < 1e-9 && Math.abs(d.holes[0].c[1] - 20) < 1e-9);
});
