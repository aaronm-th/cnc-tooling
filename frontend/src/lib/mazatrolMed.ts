// Mazatrol-Textliste (.med) einlesen – so wie eine Mazak Smooth (z. B. VCN 430A, deutsche Oberfläche) sie ausgibt.
//
// Aufbau: Zeilen mit 80 Zeichen Inhalt und einem Kennzeichen „nnn,nnn“ dahinter. Abschnitte (Einheiten) sind durch
// Strichlinien getrennt; jeder Tabelle geht eine Kopfzeile voraus (ENR … = Einheit, SNR … = Werkzeugsequenz,
// FRM … = Formsequenz). Die Werte stehen ungefähr unter den Spaltenköpfen (negative Zahlen eine Stelle früher),
// daher wird jedes Wort der Spalte zugeordnet, deren Anfang am nächsten liegt.
//
// Die Maschinendatei (.MAD) ist ein anderes, nicht offengelegtes Format und wird hier nicht gelesen.

import { emptyRow, newId, unitDef, type MzRow, type MzUnit, type Sheet } from './mazatrol.ts';

export interface MedImport {
  /** Werkstücknummer (WNo.) aus der ersten Zeile */
  number: string;
  /** Programmname/Kommentar, falls vorhanden */
  name: string;
  sheet: Sheet;
  /** Hinweise zu Einheiten, die nicht zugeordnet werden konnten */
  warnings: string[];
}

/** Erkennt eine Mazatrol-Textliste am Inhalt (Kopfzeilen mit „ENR “ und Kennzeichen am Zeilenende) */
export function isMedText(text: string): boolean {
  const lines = text.split(/\r?\n/).slice(0, 12);
  return lines.some((l) => /^ENR\s/.test(l)) && lines.filter((l) => /\d{3},\d{3}\s*$/.test(l)).length >= 3;
}

interface Header { label: string; start: number }

/** Wörter einer Zeile mit Position */
function words(body: string): { text: string; start: number }[] {
  return [...body.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index! }));
}

/** Kopfzeile -> Spalten; doppelte Namen (z. B. drei „M“) werden durchnummeriert */
function parseHeader(body: string): Header[] {
  const seen = new Map<string, number>();
  return words(body).map((w) => {
    const n = (seen.get(w.text) ?? 0) + 1;
    seen.set(w.text, n);
    return { label: n > 1 ? `${w.text}#${n}` : w.text, start: w.start };
  });
}

/** Datenzeile den Spalten zuordnen (Wörter in einer Spalte werden mit Leerzeichen verbunden) */
function cells(body: string, header: Header[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const w of words(body)) {
    const pos = w.start + (w.text.startsWith('-') ? 1 : 0);
    let best = header[0];
    for (const h of header) if (Math.abs(h.start - pos) < Math.abs(best.start - pos) || (Math.abs(h.start - pos) === Math.abs(best.start - pos) && h.start <= pos)) best = h;
    out[best.label] = out[best.label] ? `${out[best.label]} ${w.text}` : w.text;
  }
  return out;
}

/** Spaltenname an der Steuerung -> Schlüssel im Einrichteblatt, je Tabelle */
const UNIT_KEYS: Record<string, Record<string, string>> = {
  COMMON: { MAT: 'MAT.', 'AUSG.PK.Z': 'INITIAL-Z', 'ACT-MODE': 'ATC MODE', 'MEHR.-MODE': 'MULTI MODE', 'MEHR.-ART': 'MULTI FLAG', 'ABST.-X': 'PITCH-X', 'ABST.-Y': 'PITCH-Y' },
  WPC: { 'ZUS-WKZ': 'ADD WPC', X: 'X', Y: 'Y', th: 'th', Z: 'Z', C: '4', 'A/B': '5' },
  LINE: { TIEFE: 'DEPTH', 'AUF-Z': 'SRV-Z', 'AUF-R': 'SRV-R', RT: 'RGH', 'FIN-Z': 'FIN-Z', 'FIN-R': 'FIN-R', ST: 'ST', ED: 'ED', 'EINM-R': 'EINM-R', FASE: 'CHMF' },
  'M-CODE': { NR: 'NR', M1: 'M1', M2: 'M2', M3: 'M3', M4: 'M4', M5: 'M5', M6: 'M6', M7: 'M7', M8: 'M8' },
  END: { KONT: 'CONTI.', NUMMER: 'NUMBER', ATC: 'ATC', 'FESTE-POS': 'FIX POS', 'TEIL-NR.': 'WORK No.', 'AUSF.': 'EXEC' },
};
const TOOL_KEYS: Record<string, string> = {
  WKZ: 'TOOL', 'NOM.D': 'NOM-φ', NR: 'No.', 'ANF-X': 'APRCH-X', 'ANF-Y': 'APRCH-Y', BAAR: 'TYPE', ZVS: 'ZFD',
  'ST-Z': 'DEP-Z', 'SB-R': 'WID-R', SCHN: 'C-SP', VORSC: 'FR', M: 'M', 'M#2': 'M', 'M#3': 'M',
};
const SHAPE_KEYS: Record<string, string> = { PTN: 'PTN', X: 'X', Y: 'Y', 'R/DU': 'R/th', I: 'I', J: 'J', P: 'P', CNR: 'CNR', VOR: 'FR', RT: 'RGH' };

/** Einheitenname an der (deutschen) Steuerung -> Einheit im Einrichteblatt. Nur aus Beispieldateien belegte Namen. */
const UNIT_TYPES: Record<string, { type: string; keys: string }> = {
  'LINIE-L': { type: 'LINE LFT', keys: 'LINE' },
  'M-CODE': { type: 'M-CODE', keys: 'M-CODE' },
  END: { type: 'END', keys: 'END' },
};

function mapRow(raw: Record<string, string>, keys: Record<string, string>, skip: string[]): MzRow {
  const row: MzRow = {};
  for (const [label, value] of Object.entries(raw)) {
    if (skip.includes(label)) continue;
    const key = keys[label] ?? label.replace(/#\d+$/, '');
    row[key] = row[key] ? `${row[key]} ${value}` : value;
  }
  return row;
}

export function parseMed(text: string): MedImport {
  const lines = text.replace(/\r/g, '').split('\n');
  const warnings: string[] = [];
  const first = lines[0] ?? '';
  const head = first.split(',');
  const number = (head[0] ?? '').trim();
  const name = (head[1] ?? '').trim() || (head[2] ?? '').trim();

  const units: MzUnit[] = [];
  let header: Header[] | null = null;
  let table: 'unit' | 'tool' | 'shape' | 'multi' = 'unit';
  let unit: MzUnit | null = null;
  let keys: Record<string, string> = {};

  const finish = () => {
    if (unit) units.push(unit);
    unit = null;
  };

  for (const line of lines.slice(1)) {
    const body = line.replace(/\s*\d{3},\d{3}\s*$/, '').padEnd(80).slice(0, 80);
    if (!body.trim()) continue;
    if (/^-{10,}/.test(body)) { finish(); header = null; continue; }
    if (/^(ENR|SNR|FRM)\s/.test(body)) {
      header = parseHeader(body);
      table = body.startsWith('FRM') ? 'shape' : body.startsWith('SNR') ? (unit?.type === 'COMMON' ? 'multi' : 'tool') : 'unit';
      continue;
    }
    if (!header) continue;

    if (table === 'unit') {
      finish();
      const raw = cells(body, header);
      const labels = header.map((h) => h.label);
      if (labels[1] === 'MAT') {
        unit = { id: newId(), type: 'COMMON', params: { ...emptyRow(unitDef('mill', 'COMMON').params), ...mapRow(raw, UNIT_KEYS.COMMON, ['ENR']) }, tools: [], shapes: [], note: '' };
        continue;
      }
      const uname = (raw.EINH ?? '').trim();
      // „AGP  2-“: Nummer des Nullpunkts steht direkt hinter dem Namen (läuft in die Spalte „-“)
      const wpc = uname.startsWith('AGP') ? body.slice(4).match(/^AGP\s*(\d*)/) : null;
      if (wpc) {
        const params = mapRow(raw, UNIT_KEYS.WPC, ['ENR', 'EINH', '-']);
        unit = { id: newId(), type: 'WPC', params: { ...emptyRow(unitDef('mill', 'WPC').params), ...params, WPC: wpc[1] || '0' }, tools: [], shapes: [], note: '' };
        continue;
      }
      const known = UNIT_TYPES[uname];
      if (known) {
        const def = unitDef('mill', known.type);
        unit = { id: newId(), type: known.type, params: { ...emptyRow(def.params), ...mapRow(raw, UNIT_KEYS[known.keys], ['ENR', 'EINH']) }, tools: [], shapes: [], note: '' };
      } else {
        // unbekannte Einheit: verlustfrei als freie Einheit mit den Spaltennamen der Steuerung
        warnings.push(`Einheit ${raw.ENR ?? units.length + 1} „${uname || '?'}“ ist noch nicht bekannt – als freie Einheit übernommen`);
        unit = { id: newId(), type: 'FREE', params: { UNIT: uname, ...mapRow(raw, {}, ['ENR', 'EINH']) }, tools: [], shapes: [], note: '' };
      }
      continue;
    }
    if (!unit) continue;
    const u: MzUnit = unit;
    if (table === 'multi') {
      // Mehrfachspannung: Versatz je Werkstück (hinter der Kopfeinheit)
      u.shapes.push(mapRow(cells(body, header), {}, ['SNR']));
      continue;
    }
    if (table === 'tool') {
      // „1 R SFRA“: Kennbuchstabe R (Schruppen) / F (Schlichten) zwischen Nummer und Werkzeug
      let b = body;
      let rf = '';
      const m = b.match(/^(\s*\d+\s+)([RF])(\s)/);
      if (m) { rf = m[2]; b = m[1] + ' ' + m[3] + b.slice(m[0].length); }
      const row = mapRow(cells(b, header), unit.type === 'FREE' ? {} : TOOL_KEYS, ['SNR']);
      u.tools.push(unit.type === 'FREE' ? { ...(rf ? { 'R/F': rf } : {}), ...row } : { ...emptyRow(unitDef('mill', u.type).tools), ...row, 'R/F': rf });
      continue;
    }
    // Formsequenz: Zusatzkennung hinter dem Formelement (z. B. „LINIE B“) bleibt im Feld PTN
    let b = body;
    const ptnStart = header.find((h) => h.label === 'PTN')?.start ?? 4;
    const nextStart = header.find((h) => h.start > ptnStart)?.start ?? 80;
    const ptn = b.slice(ptnStart, nextStart - 1).trim();
    b = b.slice(0, ptnStart) + ' '.repeat(nextStart - 1 - ptnStart) + b.slice(nextStart - 1);
    const row = mapRow(cells(b, header), unit.type === 'FREE' ? {} : SHAPE_KEYS, ['FRM']);
    u.shapes.push(unit.type === 'FREE' ? { PTN: ptn, ...row } : { ...emptyRow(unitDef('mill', u.type).shapes), ...row, PTN: ptn });
  }
  finish();
  return { number, name, sheet: { units, lang: 'de' }, warnings };
}
