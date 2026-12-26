// Mazatrol-Maschinendatei (.MAD) einlesen – Mazak Smooth (VCN 430A), deutsche Oberfläche.
//
// Das Format ist nicht offengelegt; der Aufbau ist durch Vergleich mit den Textlisten (.med) derselben Programme
// ermittelt (siehe 00_documentation/MAZATROL_MAD.md). Gelesen werden die Felder, deren Lage dort belegt ist –
// alles andere bleibt leer. Die Steuerung bleibt maßgeblich: das Ergebnis ist ein Einrichteblatt, kein Ersatz für
// den Grafik-Check an der Maschine.
//
// Rahmen: Textzeilen mit Hex-Ziffern. „10 AAAA 3C <120 Hex>“ sind Datenblöcke (60 Byte), aneinandergehängt ergeben sie
// Datensätze zu je 100 Byte: Byte 0 Typ, 2–3 laufende Nummer, 4–15 Kennbytes, ab 16 Werte (int32 LE, 1/10000 mm).

import { emptyRow, millContour, millFigure, millPoints, newId, unitDef, type MzRow, type MzUnit } from './mazatrol.ts';
import type { MedImport } from './mazatrolMed.ts';

/** Erkennt eine Mazatrol-Maschinendatei am Inhalt */
export function isMadText(text: string): boolean {
  const head = text.slice(0, 400);
  return /^3149[0-9A-F]+:MSO/m.test(head) && /^10[0-9A-F]{6}/m.test(text.slice(0, 2000));
}

type Rec = Uint8Array;
const i32 = (r: Rec, k: number) => (r[k] | (r[k + 1] << 8) | (r[k + 2] << 16) | (r[k + 3] << 24));
const u16 = (r: Rec, k: number) => r[k] | (r[k + 1] << 8);
const mask = (r: Rec) => (r[4] | (r[5] << 8) | (r[6] << 16) | (r[7] << 24)) >>> 0;
/** Feld belegt? Bit i der Maske gehört zum Wert ab Byte 36 + 4·i (Werkzeug- und Elementzeilen) */
const has = (r: Rec, k: number) => ((mask(r) >>> ((k - 36) / 4)) & 1) === 1;

/** Zahl wie an der Steuerung: „50.“, „.02“, „-.5“, „0“ */
export function fmtMz(v: number): string {
  const x = Math.round(v * 10000) / 10000;
  if (x === 0) return '0';
  const sign = x < 0 ? '-' : '';
  const a = Math.abs(x);
  if (Number.isInteger(a)) return `${sign}${a}.`;
  return sign + String(a).replace(/^0\./, '.');
}
/** Wert in 1/10000 mm */
const mm = (r: Rec, k: number) => fmtMz(i32(r, k) / 10000);
const text0 = (r: Rec, k: number, n: number) => {
  let s = '';
  for (let i = k; i < k + n && r[i]; i++) s += String.fromCharCode(r[i]);
  return s.trim();
};

/** Buchstabe der Werkzeug-ID: 1 = A … 8 = H, 9 = J … 17 = S – „I“ und „O“ werden übersprungen (Verwechslung mit 1/0) */
const ID_LETTERS = ' ABCDEFGHJKLMNPQRSTUVWXYZ';
const TOOL_KINDS: Record<number, string> = { 0x01: 'ZE.BOH', 0x02: 'BOHRER', 0x04: 'GEW.M', 0x0d: 'KRS.FR', 0x0e: 'PLFRA', 0x0f: 'SFRA' };
const APPROACH: Record<number, string> = { 0x00: '*', 0x10: 'REC', 0x11: 'LIN' };
const DRILL_CYCLE: Record<number, string> = { 1: 'BOH', 2: 'SPA' };
const ELEMENTS: Record<number, string> = { 0x20: 'LINIE', 0x21: 'RECHTS', 0x22: 'LINKS' };
const FIX_POS: Record<number, string> = { 1: 'NULL.PKT', 3: 'BELI.PKT' };

/** Einheiten: Typbyte -> Einheit im Blatt und Lage der Werte */
interface UnitSpec { type: string; part?: string; fields: [string, number][]; bytes?: [string, number][] }
const LINE_FIELDS: [string, number][] = [['DEPTH', 36], ['SRV-Z', 40], ['SRV-R', 44], ['FIN-Z', 52], ['FIN-R', 56]];
const CHMF_FIELDS: [string, number][] = [['DEPTH', 36], ['INTER-AX', 40], ['INTER-R', 44], ['CHMF', 48]];
const UNITS: Record<number, UnitSpec> = {
  0x03: { type: 'OFFSET', fields: [['U', 36], ['V', 40], ['th', 44], ['W', 48]] },
  0x20: { type: 'DRILLING', fields: [['HOLE-φ', 36], ['HOLE-DEP', 40], ['CHMF', 44]] },
  0x24: { type: 'TAPPING', fields: [['MAJOR-φ', 40], ['PITCH', 44], ['TAP-DEP', 48], ['CHMF', 52]] },
  0x26: { type: 'CIRC MIL', fields: [['HOLE-φ', 36], ['HOLE-DEP', 40], ['CHMF', 44]], bytes: [['RGH', 9]] },
  0x40: { type: 'LINE CTR', fields: LINE_FIELDS.slice(0, 4), bytes: [['RGH', 17]] },
  0x42: { type: 'LINE LFT', fields: LINE_FIELDS, bytes: [['RGH', 17]] },
  0x43: { type: 'LINE OUT', fields: LINE_FIELDS, bytes: [['RGH', 17]] },
  0x44: { type: 'LINE IN', fields: LINE_FIELDS, bytes: [['RGH', 17]] },
  0x51: { type: 'CHMF OUT', part: 'LFT', fields: CHMF_FIELDS },
  0x52: { type: 'CHMF OUT', part: 'OUT', fields: CHMF_FIELDS },
  0x53: { type: 'CHMF OUT', part: 'IN', fields: CHMF_FIELDS },
  0x60: { type: 'FACE MILL', fields: [['DEPTH', 36], ['SRV-Z', 40]], bytes: [['BTM', 9]] },
  0x63: { type: 'POCKET', fields: [['DEPTH', 36], ['SRV-Z', 40], ['INTER-R', 44], ['FIN-Z', 52], ['FIN-R', 56]], bytes: [['BTM', 9], ['WAL', 10]] },
  0x66: { type: 'SLOT', fields: [['DEPTH', 36], ['SRV-Z', 40], ['FIN-Z', 52], ['FIN-R', 56], ['SLOT-WID', 60]], bytes: [['BTM', 9], ['WAL', 10]] },
};

function toolRow(r: Rec, drill: boolean): MzRow {
  const row: MzRow = {};
  const kind = r[9];
  row.TOOL = TOOL_KINDS[kind] ?? '';
  const n = u16(r, 22);
  const letter = ID_LETTERS[r[11]] ?? `?${r[11]}`;
  row['No.'] = n || r[11] ? `${letter.trim()}${n || ''}` : '';
  // Gewindebohrer: Nenngröße als Zehntel in Byte 38 („3“ = M3)
  row['NOM-φ'] = kind === 0x04 ? fmtMz(u16(r, 38) / 10).replace(/\.$/, '') : has(r, 36) ? mm(r, 36) : '';
  const ms = [u16(r, 24), u16(r, 26), u16(r, 28)].filter((m) => m > 0 && m < 1000);
  row.M = ms.join(' ');
  // Schnittgeschwindigkeit und Vorschub: die Belegungsmaske ist hier nicht verlässlich, daher „gesetzt = nicht 0“
  if (i32(r, 60)) row['C-SP'] = fmtMz(i32(r, 60) / 1000);
  if (i32(r, 64)) row.FR = mm(r, 64);
  if (drill) {
    if (has(r, 40)) row['HOLE-φ'] = mm(r, 40);
    if (has(r, 44)) row['HOLE-DEP'] = mm(r, 44);
    if (has(r, 48)) row['PRE-DIA'] = mm(r, 48);
    if (has(r, 52)) row['PRE-DEP'] = String(i32(r, 52));
    if (has(r, 56)) row.DEPTH = mm(r, 56);
    row.RGH = DRILL_CYCLE[r[15]] ?? '';
  } else {
    row['R/F'] = r[8] === 2 ? 'F' : r[8] === 0 ? 'R' : '';
    // Anfahrpunkt: Byte 13 Bit 0/1 = X/Y von der Steuerung berechnet – an der Steuerung als „?“ angezeigt
    if (has(r, 40)) row['APRCH-X'] = r[13] & 1 ? '?' : mm(r, 40);
    if (has(r, 44)) row['APRCH-Y'] = r[13] & 2 ? '?' : mm(r, 44);
    row.TYPE = APPROACH[r[15]] ?? '';
    row.ZFD = r[14] & 0x80 ? 'G00' : 'G01';
    if (has(r, 48)) row['DEP-Z'] = mm(r, 48);
    // Schnittbreite nur bei Tasche/Nut: bei Konturen steht dort ein von der Steuerung berechneter Wert („*“)
    if (r[0] === 0xb2 && has(r, 52)) row['WID-R'] = mm(r, 52);
  }
  return row;
}

function shapeRow(r: Rec, warnings: string[]): { kind: 'points' | 'figure' | 'contour'; row: MzRow } {
  const t = r[0];
  if (t === 0xc0) {
    if (r[8] !== 1) warnings.push(`Bohrbild-Art 0x${r[8].toString(16)} unbekannt – nur Koordinaten übernommen`);
    return { kind: 'points', row: { PTN: r[8] === 1 ? 'PKT' : '?', Z: mm(r, 36), X: mm(r, 40), Y: mm(r, 44) } };
  }
  if (t === 0xc1) {
    if (r[8] === 0x11) return { kind: 'figure', row: { PTN: 'KRS', 'P1X/CX': mm(r, 36), 'P1Y/CY': mm(r, 40), 'P3X/R': mm(r, 44) } };
    const row: MzRow = { PTN: r[8] === 0x10 ? 'VIE' : '?', 'P1X/CX': mm(r, 36), 'P1Y/CY': mm(r, 40), 'P3X/R': mm(r, 44), P3Y: mm(r, 48) };
    if (r[8] !== 0x10) warnings.push(`Figur-Art 0x${r[8].toString(16)} unbekannt`);
    // Ecken: in den Beispielen nur Radien – Fasen (C) sind noch nicht belegt
    ['CN1', 'CN2', 'CN3', 'CN4'].forEach((k, i) => { const v = i32(r, 52 + 4 * i); if (v) row[k] = `R${fmtMz(v / 10000)}`; });
    return { kind: 'figure', row };
  }
  // Formelement
  const el = ELEMENTS[r[8]];
  if (!el) warnings.push(`Formelement-Art 0x${r[8].toString(16)} unbekannt`);
  const row: MzRow = { PTN: (el ?? '?') + (r[12] === 1 ? ' B' : '') };
  if (has(r, 40)) row.X = mm(r, 40);
  if (has(r, 44)) row.Y = mm(r, 44);
  if (has(r, 48)) row['R/th'] = mm(r, 48);
  if (has(r, 52)) row.I = mm(r, 52);
  if (has(r, 56)) row.J = mm(r, 56);
  if (has(r, 60)) row.CNR = `R${mm(r, 60)}`;
  if (i32(r, 76)) row.FR = mm(r, 76);
  if (r[13]) row.P = r[13] === 3 ? 'LINKS' : `?${r[13]}`;
  return { kind: 'contour', row };
}

export function parseMad(text: string): MedImport {
  const warnings: string[] = [];
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const numLine = lines.find((l) => l.startsWith('30'));
  const nameLine = lines.find((l) => l.startsWith('11')) ?? '';
  const number = numLine ? String(parseInt(numLine.slice(8, 12), 16)) : '';
  const name = nameLine.slice(50).replace(/:MSO.*$/, '').replace(/0{6,}.*$/, '').trim();

  // Datenblöcke zusammensetzen
  const bytes: number[] = [];
  let expect = -1;
  for (const l of lines) {
    if (!l.startsWith('10') || l.length < 8) continue;
    const no = parseInt(l.slice(2, 6), 16);
    const n = parseInt(l.slice(6, 8), 16);
    if (expect >= 0 && no !== expect) warnings.push(`Datenblock ${no} folgt auf ${expect - 1} – Datei unvollständig?`);
    expect = no + 1;
    for (let i = 0; i < n; i++) bytes.push(parseInt(l.slice(8 + 2 * i, 10 + 2 * i), 16) || 0);
  }
  const recs: Rec[] = [];
  for (let o = 0; o + 100 <= bytes.length; o += 100) {
    const r = Uint8Array.from(bytes.slice(o, o + 100));
    if (r.some((b) => b)) recs.push(r);
  }

  const units: MzUnit[] = [];
  let unit: MzUnit | null = null;
  const start = (type: string, params: MzRow): MzUnit => {
    const def = unitDef('mill', type);
    const u: MzUnit = { id: newId(), type, params: { ...emptyRow(def.params), ...params }, tools: [], shapes: [], note: '' };
    units.push(u);
    return u;
  };
  let ended = false;
  let after = 0;
  for (const r of recs) {
    const t = r[0];
    if (ended && t !== 0xa6) { after++; continue; }
    if (t === 0x01) {
      unit = start('COMMON', { 'MAT.': text0(r, 84, 16), 'INITIAL-Z': mm(r, 40), ...(r[9] === 1 ? { 'MULTI MODE': 'AUS' } : {}) });
    } else if (t === 0xa0) {
      // Mehrfachspannung: Versatz je Werkstück
      units.find((u) => u.type === 'COMMON')?.shapes.push({ X: mm(r, 36), Y: mm(r, 40), th: mm(r, 44), Z: mm(r, 48) });
    } else if (t === 0x02) {
      unit = start('WPC', { WPC: String(r[8]), X: mm(r, 36), Y: mm(r, 40), th: mm(r, 44), Z: mm(r, 48) });
    } else if (t === 0x07) {
      const p: MzRow = {};
      if (u16(r, 22)) p.NR = String(u16(r, 22));
      // Belegung je M-Feld in der Maske (Bit i = M(i+1)), damit auch „M0“ erhalten bleibt
      for (let i = 0; i < 8; i++) { const m = i32(r, 36 + 4 * i); if (m || ((mask(r) >>> i) & 1)) p[`M${i + 1}`] = String(m); }
      unit = start('M-CODE', p);
    } else if (t === 0x04) {
      unit = start('END', { NUMBER: String(u16(r, 10)), 'FIX POS': FIX_POS[r[12]] ?? '' });
      ended = true;
    } else if (t === 0xa6) {
      // Endposition: Adressbuchstabe (Byte 8 + 2k) und Wert (Byte 36 + 4k)
      for (let k = 0; k < 9 && unit; k++) {
        const a = r[8 + 2 * k];
        if (a >= 0x41 && a <= 0x5a) unit.params[String.fromCharCode(a)] = mm(r, 36 + 4 * k);
      }
    } else if (t === 0xb0 || t === 0xb1 || t === 0xb2) {
      if (!unit) continue;
      const row = toolRow(r, t === 0xb0);
      unit.tools.push(unit.type === 'FREE' ? row : { ...emptyRow(unitDef('mill', unit.type).tools), ...row });
    } else if (t === 0xc0 || t === 0xc1 || t === 0xc2) {
      if (!unit) continue;
      const { kind, row } = shapeRow(r, warnings);
      const cols = kind === 'figure' ? millFigure : kind === 'points' ? millPoints : millContour;
      unit.shapes.push(unit.type === 'FREE' ? row : { ...emptyRow(cols), ...row });
    } else if (UNITS[t]) {
      const s = UNITS[t];
      const p: MzRow = {};
      for (const [k, off] of s.fields) p[k] = mm(r, off);
      for (const [k, off] of s.bytes ?? []) if (r[off]) p[k] = String(r[off]);
      if (s.type === 'TAPPING') p['NOM-φ'] = fmtMz(u16(r, 38) / 10).replace(/\.$/, '');
      if (s.part) p.PART = s.part;
      unit = start(s.type, p);
    } else if (t < 0xa0) {
      // unbekannte Einheit: Rohwerte als freie Einheit, damit nichts verloren geht
      const p: MzRow = { UNIT: `MAD-Typ ${t.toString(16).padStart(2, '0')}` };
      for (let k = 36; k < 100; k += 4) { const v = i32(r, k); if (v) p[`@${k}`] = fmtMz(v / 10000); }
      unit = { id: newId(), type: 'FREE', params: p, tools: [], shapes: [], note: 'Aus der .MAD übernommen, Bedeutung der Werte unbekannt (@Byte = Wert in mm).' };
      units.push(unit);
      warnings.push(`Einheit ${u16(r, 2)}: Typ 0x${t.toString(16)} ist noch nicht bekannt – Rohwerte als freie Einheit übernommen`);
    } else if (unit) {
      const row: MzRow = { TYP: t.toString(16) };
      for (let k = 36; k < 100; k += 4) { const v = i32(r, k); if (v) row[`@${k}`] = fmtMz(v / 10000); }
      if (unit.type === 'FREE') unit.shapes.push(row);
      else warnings.push(`Zeile vom Typ 0x${t.toString(16)} in Einheit ${units.length} nicht zugeordnet`);
    }
  }
  if (after) warnings.push(`${after} Datensätze hinter der Endeinheit wurden nicht übernommen (an der Steuerung nicht Teil des Programms)`);
  if (!units.length) warnings.push('Keine Einheiten gefunden');
  // Anderer innerer Aufbau (z. B. manche .Z01-Stände): viele unbekannte Formzeilen -> Inhalt nicht verlässlich
  const shapes = recs.filter((r) => r[0] >= 0xc0 && r[0] <= 0xc2).length;
  const unknown = warnings.filter((w) => /^(Formelement|Figur|Bohrbild)-Art/.test(w)).length;
  const out = [...new Set(warnings)].map((w) => { const n = warnings.filter((x) => x === w).length; return n > 1 ? `${w} (${n}×)` : w; });
  if (shapes && unknown / shapes > 0.2) {
    out.unshift('Achtung: Die Datei ist offenbar anders aufgebaut als die bisher bekannten (ältere Fassung?) – Werte sind nicht verlässlich, bitte die aktuelle .MAD oder die Textliste (.med) verwenden.');
  }
  return { number, name: /^[0-9A-F]{8,}$/.test(name) ? '' : name, sheet: { units, lang: 'de' }, warnings: out };
}
