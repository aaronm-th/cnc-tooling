// Mazatrol-Einrichteblatt: Einheiten (Units) mit Werkzeug- und Formsequenzen – so wie sie an der
// Steuerung eingegeben werden. Die App erzeugt KEINE Mazatrol-Datei (Binärformat von Mazak), sondern
// ein Blatt, das im Büro ausgefüllt und an der Maschine abgetippt wird.
//
// Die Spaltenbezeichnungen orientieren sich an den Mazatrol-Steuerungen (T-/M-Serie bis Matrix/Smooth).
// Je nach Generation heißen manche Felder etwas anders – alle Felder sind daher freie Eingaben.

export type MzKind = 'lathe' | 'mill';

export interface MzColumn {
  key: string;
  label: string;
  /** Erklärung als Tooltip */
  hint?: string;
  /** Vorschläge (Eingabe bleibt frei) */
  options?: string[];
  /** Breite in Zeichen */
  w?: number;
}

export interface MzUnitDef {
  type: string;
  label: string;
  desc: string;
  group: string;
  params: MzColumn[];
  tools: MzColumn[] | null;
  shapes: MzColumn[] | null;
}

export type MzRow = Record<string, string>;

export interface MzUnit {
  id: string;
  type: string;
  params: MzRow;
  tools: MzRow[];
  shapes: MzRow[];
  note: string;
}

export interface Sheet {
  units: MzUnit[];
}

// --- Spalten-Bausteine -------------------------------------------------------

const c = (key: string, hint?: string, w = 7, options?: string[]): MzColumn => ({ key, label: key, hint, w, options });

const PART_LATHE = ['OUT', 'IN', 'FACE', 'BACK'];
const LATHE_TOOLS = ['GENERAL', 'GROOVE', 'THREAD', 'DRILL', 'CENTER', 'TAP', 'REAMER', 'BORING', 'T.DRILL', 'END MILL'];
const MILL_TOOLS = ['FACE MILL', 'END MILL', 'BALL EM', 'CHAMFER', 'CTR-DR', 'DRILL', 'REAMER', 'TAP', 'BORING', 'BCK FACE', 'CHIP VAC', 'TOUCH SENSOR'];

const latheTools: MzColumn[] = [
  c('TOOL', 'Werkzeugart', 9, LATHE_TOOLS),
  c('NOM', 'Nennmaß / Schneidenkennung (z. B. A, B oder Ø)', 6),
  c('No.', 'Werkzeug-ID / Suffix', 5),
  c('PART', 'Bearbeitungsseite', 6, PART_LATHE),
  c('PAT.', 'Schnittaufteilung', 5),
  c('SX', 'Startpunkt X (Anfahren)', 7),
  c('SZ', 'Startpunkt Z (Anfahren)', 7),
  c('RGH', 'Schruppen/Schlichten (RGH/FIN) bzw. Rauheit', 5, ['RGH', 'FIN']),
  c('DEP-1', 'Zustellung / Schnitttiefe', 6),
  c('DEP-2', 'Zweite Zustellung', 6),
  c('C-SP', 'Schnittgeschwindigkeit m/min', 6),
  c('FR', 'Vorschub mm/U', 6),
  c('M', 'M-Codes (z. B. 8 = Kühlmittel)', 6),
];

const latheShapes: MzColumn[] = [
  c('PTN', 'Formelement: LIN (gerade), TPR (Kegel), CW/CCW (Kreisbogen)', 6, ['LIN', 'TPR', 'CW', 'CCW', 'THR']),
  c('S-CNR', 'Ecke am Startpunkt: C… Fase, R… Radius', 6),
  c('SPT-X', 'Startpunkt X (Ø)', 8),
  c('SPT-Z', 'Startpunkt Z', 8),
  c('FPT-X', 'Endpunkt X (Ø)', 8),
  c('FPT-Z', 'Endpunkt Z', 8),
  c('F-CNR', 'Ecke am Endpunkt: C… Fase, R… Radius', 6),
  c('R/th', 'Kreisradius bzw. Kegelwinkel', 7),
  c('I', 'Kreismittelpunkt X', 7),
  c('K', 'Kreismittelpunkt Z', 7),
  c('RGH', 'Oberflächengüte', 5),
];

const millTools: MzColumn[] = [
  c('TOOL', 'Werkzeugart', 10, MILL_TOOLS),
  c('NOM-φ', 'Nenndurchmesser', 6),
  c('No.', 'Werkzeug-ID / Suffix', 5),
  c('HOLE-φ', 'Bohrungs-Ø (Bohrzyklen)', 6),
  c('HOLE-DEP', 'Bohrtiefe (Bohrzyklen)', 7),
  c('APRCH-X', 'Anfahrpunkt X (oder ?)', 7),
  c('APRCH-Y', 'Anfahrpunkt Y (oder ?)', 7),
  c('TYPE', 'Bearbeitungsart / Muster', 6),
  c('ZFD', 'Z-Zustellung', 5),
  c('DEP-Z', 'Zustelltiefe Z', 6),
  c('WID-R', 'Schnittbreite radial', 6),
  c('C-SP', 'Schnittgeschwindigkeit m/min', 6),
  c('FR', 'Vorschub mm/Zahn bzw. mm/U', 6),
  c('M', 'M-Codes', 6),
];

const millContour: MzColumn[] = [
  c('PTN', 'Formelement: LINE, CW/CCW (Kreisbogen); Muster: SQR, CIRC …', 6, ['LINE', 'CW', 'CCW', 'SQR', 'CIRC']),
  c('X', 'Endpunkt X', 8),
  c('Y', 'Endpunkt Y', 8),
  c('R/th', 'Radius bzw. Winkel', 7),
  c('I', 'Kreismittelpunkt X', 7),
  c('J', 'Kreismittelpunkt Y', 7),
  c('P', 'Bogenrichtung / Lage', 5),
  c('CNR', 'Ecke (C = Fase, R = Radius)', 6),
  c('RGH', 'Oberflächengüte', 5),
];

const millPoints: MzColumn[] = [
  c('PTN', 'Bohrbild', 6, ['PT', 'LINE', 'SQR', 'GRID', 'CIRC', 'ARC', 'CHORD']),
  c('Z', 'Z-Lage', 6),
  c('X', 'X', 8),
  c('Y', 'Y', 8),
  c('AN1', 'Winkel 1', 6),
  c('AN2', 'Winkel 2', 6),
  c('T1', 'Abstand 1 / Radius', 6),
  c('T2', 'Abstand 2', 6),
  c('F', 'Abstand / Anfang', 5),
  c('M', 'M-Code', 5),
  c('N', 'Anzahl', 5),
  c('P', 'P', 5),
  c('Q', 'Q', 5),
  c('R', 'R', 5),
];

const manualLines: MzColumn[] = [c('BLOCK', 'Satz in EIA/ISO (G-Code)', 40)];

// --- Einheiten-Katalog -------------------------------------------------------

export const LATHE_UNITS: MzUnitDef[] = [
  {
    type: 'MATERIAL', label: 'MATERIAL', group: 'Allgemein', desc: 'Kopfeinheit: Werkstoff, Rohteil, Drehzahlgrenze',
    params: [
      c('MAT.', 'Werkstoff', 10), c('OD-MAX', 'Rohteil-Außen-Ø', 7), c('ID-MIN', 'Rohteil-Innen-Ø (Bohrung)', 7),
      c('LENGTH', 'Rohteillänge', 7), c('WORK FACE', 'Planzugabe an der Stirnseite', 7), c('RPM', 'Max. Drehzahl', 6),
    ],
    tools: null, shapes: null,
  },
  {
    type: 'BAR', label: 'BAR', group: 'Drehen', desc: 'Stangen-/Schruppbearbeitung längs (OUT/IN) oder plan (FACE)',
    params: [c('PART', 'Bearbeitungsseite', 6, PART_LATHE), c('CPT-X', 'Rohteilkontur X (Ø)', 7), c('CPT-Z', 'Rohteilkontur Z', 7), c('FIN-X', 'Schlichtaufmaß X', 6), c('FIN-Z', 'Schlichtaufmaß Z', 6)],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'CPY', label: 'CPY', group: 'Drehen', desc: 'Konturparallel (Schmiede-/Gussteile, Kopierdrehen)',
    params: [c('PART', 'Bearbeitungsseite', 6, PART_LATHE), c('FIN-X', 'Schlichtaufmaß X', 6), c('FIN-Z', 'Schlichtaufmaß Z', 6)],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'CORNER', label: 'CORNER', group: 'Drehen', desc: 'Fasen und Radien an Ecken',
    params: [c('PART', 'Bearbeitungsseite', 6, PART_LATHE)],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'FACING', label: 'FACING / EDG', group: 'Drehen', desc: 'Plandrehen der Stirnseite',
    params: [c('PART', 'Bearbeitungsseite', 6, ['FACE', 'BACK']), c('CPT-X', 'Rohteil X (Ø)', 7), c('CPT-Z', 'Rohteil Z', 7), c('FIN-Z', 'Schlichtaufmaß Z', 6)],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'THREAD', label: 'THREAD', group: 'Drehen', desc: 'Gewinde drehen',
    params: [
      c('PART', 'Bearbeitungsseite', 6, ['OUT', 'IN', 'FACE']), c('CHAMF', 'Gewindeauslauf', 6), c('LEAD', 'Steigung', 6),
      c('ANGLE', 'Flankenwinkel', 6), c('MULTI', 'Gängigkeit', 5), c('HGT', 'Gewindetiefe', 6), c('NUMBER', 'Anzahl Schnitte', 6),
    ],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'T.GROOVE', label: 'T.GROOVE', group: 'Drehen', desc: 'Einstich (Kontur)',
    params: [c('PART', 'Bearbeitungsseite', 6, ['OUT', 'IN', 'FACE']), c('FIN-X', 'Schlichtaufmaß X', 6), c('FIN-Z', 'Schlichtaufmaß Z', 6)],
    tools: latheTools, shapes: latheShapes,
  },
  {
    type: 'DRILL', label: 'DRILL', group: 'Bohren', desc: 'Bohren auf Drehmitte',
    params: [c('HOLE-φ', 'Bohrungs-Ø', 6), c('HOLE-DEP', 'Bohrtiefe', 7), c('PRE-DIA', 'Vorbohr-Ø', 6), c('CHMF', 'Fase', 5)],
    tools: latheTools, shapes: null,
  },
  {
    type: 'TAP', label: 'TAP', group: 'Bohren', desc: 'Gewindebohren auf Drehmitte',
    params: [c('NOM-φ', 'Gewinde (z. B. M10)', 6), c('MAJOR-φ', 'Nenn-Ø', 6), c('PITCH', 'Steigung', 6), c('TAP-DEP', 'Gewindetiefe', 7), c('CHMF', 'Fase', 5)],
    tools: latheTools, shapes: null,
  },
  {
    type: 'M-CODE', label: 'M-CODE', group: 'Sonstiges', desc: 'Zusatzfunktionen (z. B. Lünette, Reitstock, Teilefänger)',
    params: [c('M1', 'M-Code', 5), c('M2', 'M-Code', 5), c('M3', 'M-Code', 5), c('M4', 'M-Code', 5), c('M5', 'M-Code', 5), c('M6', 'M-Code', 5)],
    tools: null, shapes: null,
  },
  {
    type: 'MANUAL', label: 'MANUAL PRO', group: 'Sonstiges', desc: 'Handprogrammierte Sätze (EIA/ISO) innerhalb des Mazatrol-Programms',
    params: [], tools: null, shapes: manualLines,
  },
  {
    type: 'END', label: 'END', group: 'Allgemein', desc: 'Programmende, Teilezähler, Wiederholung',
    params: [c('CONTI.', 'Fortsetzen (0/1)', 6), c('WORK No.', 'Folgeprogramm', 8), c('SHIFT', 'Verschiebung', 6), c('NUMBER', 'Teilezähler', 6)],
    tools: null, shapes: null,
  },
];

const millDepth = [c('DEPTH', 'Tiefe', 6), c('SRV-Z', 'Abtrag Z', 6), c('SRV-R', 'Abtrag radial', 6), c('RGH', 'Rauheit', 5), c('FIN-Z', 'Schlichtaufmaß Z', 6), c('FIN-R', 'Schlichtaufmaß radial', 6)];
const millPocket = [c('DEPTH', 'Tiefe', 6), c('SRV-Z', 'Abtrag Z', 6), c('BTM', 'Boden-Rauheit', 5), c('WAL', 'Wand-Rauheit', 5), c('FIN-Z', 'Schlichtaufmaß Z', 6), c('FIN-R', 'Schlichtaufmaß radial', 6), c('INTER-R', 'Eckenradius innen', 6)];
const millHole = [c('HOLE-φ', 'Bohrungs-Ø', 6), c('HOLE-DEP', 'Bohrtiefe', 7), c('PRE-DIA', 'Vorbohr-Ø', 6), c('PRE-DEP', 'Vorbohrtiefe', 6), c('RGH', 'Rauheit / Art', 5), c('CHMF', 'Fase', 5)];

export const MILL_UNITS: MzUnitDef[] = [
  {
    type: 'COMMON', label: 'COMMON', group: 'Allgemein', desc: 'Kopfeinheit: Werkstoff, Startebene, Mehrfachspannung',
    params: [c('MAT.', 'Werkstoff', 10), c('INITIAL-Z', 'Startebene Z', 7), c('ATC MODE', 'Werkzeugwechsel-Modus', 6), c('MULTI MODE', 'Mehrfachaufspannung', 8), c('MULTI FLAG', 'Mehrfach-Flags', 8)],
    tools: null, shapes: null,
  },
  {
    type: 'WPC', label: 'WPC', group: 'Allgemein', desc: 'Werkstück-Nullpunkt (Basiskoordinaten)',
    params: [c('WPC', 'Nullpunkt (z. B. G54)', 6, ['G54', 'G55', 'G56', 'G57', 'G58', 'G59']), c('X', 'X', 8), c('Y', 'Y', 8), c('th', 'Drehung', 6), c('Z', 'Z', 8), c('4', '4. Achse', 6)],
    tools: null, shapes: null,
  },
  { type: 'FACE MILL', label: 'FACE MILL', group: 'Fräsen', desc: 'Planfräsen', params: [c('DEPTH', 'Tiefe', 6), c('SRV-Z', 'Abtrag Z', 6), c('BTM', 'Rauheit', 5), c('FIN-Z', 'Schlichtaufmaß Z', 6)], tools: millTools, shapes: millContour },
  { type: 'LINE CTR', label: 'LINE CTR', group: 'Fräsen', desc: 'Fräsen auf Konturmitte', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE RGT', label: 'LINE RGT', group: 'Fräsen', desc: 'Kontur, Werkzeug rechts', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE LFT', label: 'LINE LFT', group: 'Fräsen', desc: 'Kontur, Werkzeug links', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE OUT', label: 'LINE OUT', group: 'Fräsen', desc: 'Geschlossene Kontur außen', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE IN', label: 'LINE IN', group: 'Fräsen', desc: 'Geschlossene Kontur innen', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'CHMF OUT', label: 'CHMF OUT/IN', group: 'Fräsen', desc: 'Kanten anfasen', params: [c('PART', 'Seite', 6, ['RGT', 'LFT', 'OUT', 'IN']), c('CHMF', 'Fasenbreite', 6), c('INTER-R', 'Eckenradius', 6)], tools: millTools, shapes: millContour },
  { type: 'POCKET', label: 'POCKET', group: 'Fräsen', desc: 'Tasche', params: millPocket, tools: millTools, shapes: millContour },
  { type: 'PCKT MT', label: 'PCKT MT', group: 'Fräsen', desc: 'Tasche mit Insel', params: millPocket, tools: millTools, shapes: millContour },
  { type: 'STEP', label: 'STEP', group: 'Fräsen', desc: 'Absatz / offene Tasche', params: millPocket, tools: millTools, shapes: millContour },
  { type: 'SLOT', label: 'SLOT', group: 'Fräsen', desc: 'Nut', params: [c('SLOT-WID', 'Nutbreite', 6), ...millPocket.slice(0, 6)], tools: millTools, shapes: millContour },
  { type: 'DRILLING', label: 'DRILLING', group: 'Bohren', desc: 'Bohren (mit Zentrieren)', params: millHole, tools: millTools, shapes: millPoints },
  { type: 'RGH CBOR', label: 'RGH CBOR', group: 'Bohren', desc: 'Senken / Stufenbohrung', params: millHole, tools: millTools, shapes: millPoints },
  { type: 'REAMING', label: 'REAMING', group: 'Bohren', desc: 'Reiben', params: millHole, tools: millTools, shapes: millPoints },
  {
    type: 'TAPPING', label: 'TAPPING', group: 'Bohren', desc: 'Gewindebohren',
    params: [c('NOM-φ', 'Gewinde (z. B. M8)', 6), c('MAJOR-φ', 'Nenn-Ø', 6), c('PITCH', 'Steigung', 6), c('TAP-DEP', 'Gewindetiefe', 7), c('PRE-DIA', 'Kernloch-Ø', 6), c('PRE-DEP', 'Kernlochtiefe', 6), c('CHMF', 'Fase', 5)],
    tools: millTools, shapes: millPoints,
  },
  { type: 'BORING', label: 'BORING', group: 'Bohren', desc: 'Ausdrehen', params: millHole, tools: millTools, shapes: millPoints },
  { type: 'CIRC MIL', label: 'CIRC MIL', group: 'Bohren', desc: 'Zirkularfräsen', params: millHole, tools: millTools, shapes: millPoints },
  {
    type: 'M-CODE', label: 'M-CODE', group: 'Sonstiges', desc: 'Zusatzfunktionen',
    params: [c('M1', 'M-Code', 5), c('M2', 'M-Code', 5), c('M3', 'M-Code', 5), c('M4', 'M-Code', 5), c('M5', 'M-Code', 5), c('M6', 'M-Code', 5)],
    tools: null, shapes: null,
  },
  { type: 'MANUAL', label: 'MANUAL PRO', group: 'Sonstiges', desc: 'Handprogrammierte Sätze (EIA/ISO)', params: [], tools: null, shapes: manualLines },
  {
    type: 'END', label: 'END', group: 'Allgemein', desc: 'Programmende, Teilezähler, Paletten',
    params: [c('CONTI.', 'Fortsetzen (0/1)', 6), c('NUMBER', 'Teilezähler', 6), c('ATC', 'Werkzeugwechsel am Ende', 5), c('X', 'Endposition X', 6), c('Y', 'Endposition Y', 6), c('th', 'Drehung', 5), c('SHIFT', 'Verschiebung', 6)],
    tools: null, shapes: null,
  },
];

const FREE: MzUnitDef = {
  type: 'FREE', label: 'Freie Einheit', group: 'Sonstiges', desc: 'Für Einheiten, die hier nicht aufgeführt sind',
  params: [c('UNIT', 'Name der Einheit an der Steuerung', 10), c('P1', '', 7), c('P2', '', 7), c('P3', '', 7), c('P4', '', 7), c('P5', '', 7)],
  tools: [c('TOOL', 'Werkzeug', 10), c('NOM', 'Nennmaß', 6), c('No.', 'Suffix', 5), c('C-SP', 'Schnittgeschwindigkeit', 6), c('FR', 'Vorschub', 6), c('M', 'M-Codes', 6), c('Bemerkung', '', 16)],
  shapes: [c('PTN', 'Formelement', 6), c('X', 'X', 8), c('Y/Z', 'Y bzw. Z', 8), c('X2', 'X', 8), c('Y2/Z2', 'Y bzw. Z', 8), c('R', 'Radius', 6), c('Bemerkung', '', 16)],
};

export function unitCatalog(kind: MzKind): MzUnitDef[] {
  return [...(kind === 'mill' ? MILL_UNITS : LATHE_UNITS), FREE];
}

export function unitDef(kind: MzKind, type: string): MzUnitDef {
  return unitCatalog(kind).find((d) => d.type === type) ?? (kind === 'mill' ? LATHE_UNITS : MILL_UNITS).find((d) => d.type === type) ?? FREE;
}

// --- Blatt bearbeiten --------------------------------------------------------

let seq = 0;
export function newId(): string {
  seq = (seq + 1) % 1e6;
  return `${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyRow(cols: MzColumn[] | null): MzRow {
  const row: MzRow = {};
  for (const col of cols ?? []) row[col.key] = '';
  return row;
}

export function newUnit(kind: MzKind, type: string, params: MzRow = {}): MzUnit {
  const def = unitDef(kind, type);
  return {
    id: newId(),
    type: def.type,
    params: { ...emptyRow(def.params), ...params },
    tools: def.tools ? [emptyRow(def.tools)] : [],
    shapes: def.shapes ? [emptyRow(def.shapes)] : [],
    note: '',
  };
}

/** Zahl ohne überflüssige Nachkommastellen, wie sie an der Steuerung eingegeben wird */
function num(v: number | null | undefined): string {
  if (v === null || v === undefined || !isFinite(v)) return '';
  return String(Math.round(v * 1000) / 1000);
}

export function defaultSheet(
  kind: MzKind,
  info: { material?: string; stock?: { shape: string; d: number; l: number; f: number; t: number }; maxRpm?: number },
): Sheet {
  const s = info.stock;
  if (kind === 'mill') {
    return {
      units: [
        newUnit(kind, 'COMMON', { 'MAT.': info.material ?? '', 'INITIAL-Z': s ? num(50) : '' }),
        newUnit(kind, 'WPC', { WPC: 'G54' }),
        newUnit(kind, 'END'),
      ],
    };
  }
  return {
    units: [
      newUnit(kind, 'MATERIAL', {
        'MAT.': info.material ?? '',
        'OD-MAX': s && s.shape === 'cylinder' ? num(s.d) : '',
        'ID-MIN': '0',
        LENGTH: s && s.shape === 'cylinder' ? num(s.l) : '',
        'WORK FACE': s ? num(s.f) : '',
        RPM: info.maxRpm ? num(info.maxRpm) : '',
      }),
      newUnit(kind, 'END'),
    ],
  };
}

/** Repariert/ergänzt geladene Daten (fehlende Felder, alte Stände) */
export function normalizeSheet(raw: unknown): Sheet {
  const units = Array.isArray((raw as Sheet)?.units) ? (raw as Sheet).units : [];
  return {
    units: units.map((u) => ({
      id: typeof u.id === 'string' && u.id ? u.id : newId(),
      type: String(u.type ?? 'FREE'),
      params: { ...(u.params ?? {}) },
      tools: Array.isArray(u.tools) ? u.tools.map((r) => ({ ...r })) : [],
      shapes: Array.isArray(u.shapes) ? u.shapes.map((r) => ({ ...r })) : [],
      note: String(u.note ?? ''),
    })),
  };
}

/** Spalten einer Tabelle: Katalog + evtl. zusätzliche Schlüssel aus älteren Daten */
export function columnsFor(defCols: MzColumn[] | null, rows: MzRow[]): MzColumn[] {
  const cols = [...(defCols ?? [])];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!cols.some((col) => col.key === key)) cols.push(c(key));
    }
  }
  return cols;
}

export function rowIsEmpty(row: MzRow): boolean {
  return Object.values(row).every((v) => !String(v ?? '').trim());
}

export function unitTitle(kind: MzKind, unit: MzUnit): string {
  const def = unitDef(kind, unit.type);
  if (def.type === 'FREE') return unit.params.UNIT?.trim() || 'Freie Einheit';
  if (def.type === 'CHMF OUT' && unit.params.PART) return `CHMF ${unit.params.PART}`;
  const part = unit.params.PART?.trim();
  return part && ['BAR', 'CPY', 'CORNER', 'FACING', 'THREAD', 'T.GROOVE'].includes(def.type) ? `${def.label} ${part}` : def.label;
}

/**
 * Lesbare Textform – für den Versionsvergleich. Leere Felder und Zeilen werden weggelassen,
 * damit der Vergleich nur echte Änderungen zeigt.
 */
export function sheetToText(kind: MzKind, sheet: Sheet | null | undefined): string {
  if (!sheet) return '';
  const lines: string[] = [];
  const fmt = (row: MzRow) =>
    Object.entries(row)
      .filter(([, v]) => String(v ?? '').trim())
      .map(([k, v]) => `${k}=${String(v).trim()}`)
      .join('  ');
  sheet.units.forEach((u, i) => {
    const p = fmt(u.params);
    lines.push(`UNo.${i + 1}  ${unitTitle(kind, u)}${p ? '  |  ' + p : ''}`);
    let n = 0;
    for (const row of u.tools) if (!rowIsEmpty(row)) lines.push(`    SNo.${++n}  ${fmt(row)}`);
    n = 0;
    for (const row of u.shapes) if (!rowIsEmpty(row)) lines.push(`    FIG ${++n}  ${fmt(row)}`);
    if (u.note.trim()) lines.push(`    Hinweis: ${u.note.trim().replace(/\s*\n\s*/g, ' / ')}`);
  });
  return lines.join('\n');
}

/** Gesamtzahl Werkzeug-/Formzeilen mit Inhalt (für Statusanzeigen) */
export function sheetStats(sheet: Sheet): { units: number; tools: number; shapes: number } {
  let tools = 0;
  let shapes = 0;
  for (const u of sheet.units) {
    tools += u.tools.filter((r) => !rowIsEmpty(r)).length;
    shapes += u.shapes.filter((r) => !rowIsEmpty(r)).length;
  }
  return { units: sheet.units.length, tools, shapes };
}
