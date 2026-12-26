// Mazatrol-Einrichteblatt: Einheiten (Units) mit Werkzeug- und Formsequenzen – so wie sie an der
// Steuerung eingegeben werden. Die App erzeugt KEINE Mazatrol-Datei (Binärformat von Mazak), sondern
// ein Blatt, das im Büro ausgefüllt und an der Maschine abgetippt wird.
//
// Die Spaltenbezeichnungen orientieren sich an den Mazatrol-Steuerungen (T-/M-Serie bis Matrix/Smooth).
// Je nach Generation heißen manche Felder etwas anders – alle Felder sind daher freie Eingaben.

export type MzKind = 'lathe' | 'mill';
/** Begriffe wie an der Steuerung: englisch (Standard) oder deutsch (z. B. Mazatrol Smooth mit deutscher Oberfläche) */
export type MzLang = 'en' | 'de';

export interface MzColumn {
  key: string;
  label: string;
  /** Erklärung als Tooltip */
  hint?: string;
  /** Vorschläge (Eingabe bleibt frei) */
  options?: string[];
  /** Breite in Zeichen */
  w?: number;
  /** Bezeichnung an einer deutschen Steuerung (nur wo aus einer echten Steuerungsdatei bekannt) */
  de?: string;
}

export interface MzUnitDef {
  type: string;
  label: string;
  /** Name der Einheit an einer deutschen Steuerung (nur wo bekannt) */
  de?: string;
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
  /** Anzeige der Begriffe; fehlt = englisch */
  lang?: MzLang;
}

// --- Spalten-Bausteine -------------------------------------------------------

const c = (key: string, hint?: string, w = 7, options?: string[], de?: string): MzColumn => ({ key, label: key, hint, w, options, ...(de ? { de } : {}) });
/** Spalte mit deutscher Bezeichnung */
const cd = (key: string, de: string, hint?: string, w = 7, options?: string[]): MzColumn => c(key, hint, w, options, de);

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
  cd('R/F', 'R/F', 'Schruppen (R) oder Schlichten (F)', 3, ['R', 'F']),
  cd('TOOL', 'WKZ', 'Werkzeugart (deutsch z. B. SFRA = Schaftfräser)', 10, MILL_TOOLS),
  cd('NOM-φ', 'NOM.D', 'Nenndurchmesser', 6),
  cd('No.', 'NR', 'Werkzeug-ID / Suffix', 5),
  c('HOLE-φ', 'Bohrungs-Ø (Bohrzyklen)', 6),
  c('HOLE-DEP', 'Bohrtiefe (Bohrzyklen)', 7),
  cd('APRCH-X', 'ANF-X', 'Anfahrpunkt X (oder ?)', 7),
  cd('APRCH-Y', 'ANF-Y', 'Anfahrpunkt Y (oder ?)', 7),
  cd('TYPE', 'BAAR', 'Bearbeitungsart / Muster', 6),
  cd('ZFD', 'ZVS', 'Z-Zustellung', 5),
  cd('DEP-Z', 'ST-Z', 'Zustelltiefe Z', 6),
  cd('WID-R', 'SB-R', 'Schnittbreite radial', 6),
  cd('C-SP', 'SCHN', 'Schnittgeschwindigkeit m/min', 6),
  cd('FR', 'VORSC', 'Vorschub mm/Zahn bzw. mm/U', 6),
  cd('M', 'M', 'M-Codes', 6),
];

export const millContour: MzColumn[] = [
  cd('PTN', 'PTN', 'Formelement: LINE, CW/CCW (Kreisbogen); deutsch LINIE, RECHTS (im Uhrzeigersinn), LINKS (gegen); Muster: SQR, CIRC …', 7, ['LINE', 'CW', 'CCW', 'SQR', 'CIRC', 'LINIE', 'RECHTS', 'LINKS']),
  cd('X', 'X', 'Endpunkt X', 8),
  cd('Y', 'Y', 'Endpunkt Y', 8),
  cd('R/th', 'R/DU', 'Radius bzw. Winkel', 7),
  cd('I', 'I', 'Kreismittelpunkt X', 7),
  cd('J', 'J', 'Kreismittelpunkt Y', 7),
  cd('P', 'P', 'Bogenrichtung / Lage', 5),
  cd('CNR', 'CNR', 'Ecke (C = Fase, R = Radius)', 6),
  cd('FR', 'VOR', 'Vorschub-Override für das Element', 5),
  cd('RGH', 'RT', 'Oberflächengüte', 5),
];

export const millPoints: MzColumn[] = [
  cd('PTN', 'PTN', 'Bohrbild (deutsch PKT = Einzelpunkt)', 6, ['PT', 'LINE', 'SQR', 'GRID', 'CIRC', 'ARC', 'CHORD', 'PKT']),
  cd('Z', 'Z', 'Z-Lage', 6),
  cd('X', 'X', 'X', 8),
  cd('Y', 'Y', 'Y', 8),
  cd('AN1', 'AN1', 'Winkel 1', 6),
  cd('AN2', 'AN2', 'Winkel 2', 6),
  cd('T1', 'T1', 'Abstand 1 / Radius', 6),
  cd('T2', 'T2', 'Abstand 2', 6),
  cd('F', 'F', 'Abstand / Anfang', 5),
  cd('M', 'M', 'M-Code', 5),
  cd('N', 'N', 'Anzahl', 5),
  cd('P', 'P', 'P', 5),
  cd('Q', 'Q', 'Q', 5),
  cd('R', 'R', 'R', 5),
];

/** Formsequenz als Figur (Tasche, Fläche, Kreis): Rechteck über zwei Ecken oder Kreis über Mittelpunkt und Radius */
export const millFigure: MzColumn[] = [
  cd('PTN', 'PTN', 'Figur: SQR/VIE = Rechteck (Ecke P1 und Gegenecke P3), CIRC/KRS = Kreis (Mittelpunkt und Radius)', 6, ['SQR', 'CIRC', 'VIE', 'KRS']),
  cd('P1X/CX', 'P1X/CX', 'Rechteck: Ecke P1 X · Kreis: Mittelpunkt X', 8),
  cd('P1Y/CY', 'P1Y/CY', 'Rechteck: Ecke P1 Y · Kreis: Mittelpunkt Y', 8),
  cd('P3X/R', 'P3X/R', 'Rechteck: Gegenecke P3 X · Kreis: Radius', 8),
  cd('P3Y', 'P3Y', 'Rechteck: Gegenecke P3 Y', 8),
  cd('CN1', 'CN1', 'Ecke 1 (an P1): R = Radius, C = Fase', 6),
  cd('CN2', 'CN2', 'Ecke 2', 6),
  cd('CN3', 'CN3', 'Ecke 3 (an P3)', 6),
  cd('CN4', 'CN4', 'Ecke 4', 6),
];

/** Werkzeugsequenz der Bohreinheiten */
const drillTools: MzColumn[] = [
  cd('TOOL', 'WKZ', 'Werkzeugart (deutsch z. B. ZE.BOH = Zentrierbohrer, BOHRER, GEW.M = Gewindebohrer)', 8, ['CTR-DR', 'DRILL', 'TAP', 'REAMER', 'END MILL', 'ZE.BOH', 'BOHRER', 'GEW.M', 'SFRA']),
  cd('NOM-φ', 'NOM.D', 'Nenndurchmesser', 6),
  cd('No.', 'NR', 'Werkzeug-ID / Suffix', 5),
  cd('HOLE-φ', 'BOH.D', 'Bohrungs-Ø', 6),
  cd('HOLE-DEP', 'BOTIE', 'Bohrtiefe', 6),
  cd('PRE-DIA', 'VORGE.D', 'Vorgabe-Ø', 6),
  cd('PRE-DEP', 'VORGTIE', 'Vorgabetiefe', 6),
  cd('RGH', 'RT', 'Zyklus/Art (deutsch z. B. BOH, SPA, FES)', 5),
  cd('DEPTH', 'TIEFE', 'Zustellung bzw. Steigung', 6),
  cd('C-SP', 'SCH.', 'Schnittgeschwindigkeit m/min', 6),
  cd('FR', 'VOR.', 'Vorschub mm/U', 6),
  cd('M', 'M', 'M-Codes', 6),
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

const millDepth = [
  cd('DEPTH', 'TIEFE', 'Tiefe', 6), cd('SRV-Z', 'AUF-Z', 'Abtrag Z', 6), cd('SRV-R', 'AUF-R', 'Abtrag radial', 6), cd('RGH', 'RT', 'Rauheit', 5),
  cd('FIN-Z', 'FIN-Z', 'Schlichtaufmaß Z', 6), cd('FIN-R', 'FIN-R', 'Schlichtaufmaß radial', 6),
  cd('ST', 'ST', 'Anfang (deutsche Steuerung: ST, z. B. OF)', 4), cd('ED', 'ED', 'Ende (deutsche Steuerung: ED, z. B. OF)', 4),
  cd('EINM-R', 'EINM-R', 'Einmündungsradius (deutsche Steuerung: EINM-R)', 6), cd('CHMF', 'FASE', 'Fase', 5),
];
const millPocket = [
  cd('DEPTH', 'TIEFE', 'Tiefe', 6), cd('SRV-Z', 'AUF-Z', 'Abtrag Z', 6), cd('BTM', 'GRT', 'Boden-Rauheit', 5), cd('WAL', 'W', 'Wand-Rauheit', 5),
  cd('FIN-Z', 'FIN-Z', 'Schlichtaufmaß Z', 6), cd('FIN-R', 'FIN-RAD', 'Schlichtaufmaß radial', 6), cd('INTER-R', 'EIN-R', 'Eckenradius innen', 6), cd('CHMF', 'FASE', 'Fase', 5),
];
const millHole = [
  cd('HOLE-φ', 'Du', 'Bohrungs-Ø', 6), cd('HOLE-DEP', 'TIEFE', 'Bohrtiefe', 7), c('PRE-DIA', 'Vorbohr-Ø', 6), c('PRE-DEP', 'Vorbohrtiefe', 6),
  c('RGH', 'Rauheit / Art', 5), cd('CHMF', 'FASE', 'Fase', 5),
];

export const MILL_UNITS: MzUnitDef[] = [
  {
    type: 'COMMON', label: 'COMMON', de: 'MAT', group: 'Allgemein', desc: 'Kopfeinheit: Werkstoff, Startebene, Mehrfachspannung',
    params: [
      cd('MAT.', 'MAT', 'Werkstoff', 10), cd('INITIAL-Z', 'AUSG.PK.Z', 'Startebene Z', 7), cd('ATC MODE', 'ACT-MODE', 'Werkzeugwechsel-Modus', 6),
      cd('MULTI MODE', 'MEHR.-MODE', 'Mehrfachaufspannung', 8), cd('MULTI FLAG', 'MEHR.-ART', 'Mehrfach-Flags', 8),
      cd('PITCH-X', 'ABST.-X', 'Mehrfachspannung: Abstand X', 7), cd('PITCH-Y', 'ABST.-Y', 'Mehrfachspannung: Abstand Y', 7),
    ],
    tools: null, shapes: null,
  },
  {
    type: 'WPC', label: 'WPC', de: 'AGP', group: 'Allgemein', desc: 'Werkstück-Nullpunkt (Basiskoordinaten)',
    params: [
      cd('WPC', 'AGP', 'Nullpunkt (z. B. G54 bzw. Nummer)', 6, ['G54', 'G55', 'G56', 'G57', 'G58', 'G59']), cd('ADD WPC', 'ZUS-WKZ', 'Zusätzlicher Nullpunkt', 6),
      cd('X', 'X', 'X', 9), cd('Y', 'Y', 'Y', 9), cd('th', 'th', 'Drehung', 6), cd('Z', 'Z', 'Z', 9), cd('4', 'C', '4. Achse (C)', 6), cd('5', 'A/B', '5. Achse (A/B)', 6),
    ],
    tools: null, shapes: null,
  },
  {
    type: 'FACE MILL', label: 'FACE MILL', de: 'FLACH', group: 'Fräsen', desc: 'Planfräsen',
    params: [cd('DEPTH', 'TIEFE', 'Tiefe', 6), cd('SRV-Z', 'AUF-Z', 'Abtrag Z', 6), cd('BTM', 'GRT', 'Rauheit', 5), cd('FIN-Z', 'FIN-Z', 'Schlichtaufmaß Z', 6)],
    tools: millTools, shapes: millContour,
  },
  { type: 'LINE CTR', label: 'LINE CTR', de: 'LINIE-MT', group: 'Fräsen', desc: 'Fräsen auf Konturmitte', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE RGT', label: 'LINE RGT', de: 'LINIE-R', group: 'Fräsen', desc: 'Kontur, Werkzeug rechts', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE LFT', label: 'LINE LFT', de: 'LINIE-L', group: 'Fräsen', desc: 'Kontur, Werkzeug links', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE OUT', label: 'LINE OUT', de: 'LINIE-A', group: 'Fräsen', desc: 'Geschlossene Kontur außen', params: millDepth, tools: millTools, shapes: millContour },
  { type: 'LINE IN', label: 'LINE IN', de: 'LINIE-IN', group: 'Fräsen', desc: 'Geschlossene Kontur innen', params: millDepth, tools: millTools, shapes: millContour },
  {
    type: 'CHMF OUT', label: 'CHMF OUT/IN', group: 'Fräsen', desc: 'Kanten anfasen (deutsch FASEN-L/-R/-A/-IN)',
    params: [
      c('PART', 'Seite: LFT/RGT = Werkzeug links/rechts, OUT/IN = geschlossene Kontur außen/innen', 6, ['RGT', 'LFT', 'OUT', 'IN']),
      cd('DEPTH', 'TIEFE', 'Tiefe', 6), cd('INTER-AX', 'INTER-AX', 'an der Steuerung INTER-AX', 6), cd('INTER-R', 'EINMIS-R', 'an der Steuerung EINMIS-R', 6),
      cd('CHMF', 'FASE', 'Fasenbreite', 6), cd('ST', 'ST', 'Anfang', 4), cd('ED', 'ED', 'Ende', 4),
    ],
    tools: millTools, shapes: millContour,
  },
  { type: 'POCKET', label: 'POCKET', de: 'TASCHEN', group: 'Fräsen', desc: 'Tasche', params: millPocket, tools: millTools, shapes: millContour },
  { type: 'PCKT MT', label: 'PCKT MT', group: 'Fräsen', desc: 'Tasche mit Insel', params: millPocket, tools: millTools, shapes: millContour },
  { type: 'STEP', label: 'STEP', group: 'Fräsen', desc: 'Absatz / offene Tasche', params: millPocket, tools: millTools, shapes: millContour },
  {
    type: 'SLOT', label: 'SLOT', de: 'NUTEN', group: 'Fräsen', desc: 'Nut (Fräser auf Konturmitte, Nutbreite)',
    params: [
      cd('DEPTH', 'TIEFE', 'Tiefe', 6), cd('SRV-Z', 'AUF-Z', 'Abtrag Z', 6), cd('SLOT-WID', 'NUTBREI', 'Nutbreite', 6), cd('BTM', 'GRT', 'Boden-Rauheit', 5),
      cd('WAL', 'WA', 'Wand-Rauheit', 5), cd('FIN-Z', 'FIN-Z', 'Schlichtaufmaß Z', 6), cd('FIN-R', 'FIN-RAD', 'Schlichtaufmaß radial', 6),
    ],
    tools: millTools, shapes: millContour,
  },
  { type: 'DRILLING', label: 'DRILLING', de: 'BOHREN', group: 'Bohren', desc: 'Bohren (mit Zentrieren)', params: millHole, tools: drillTools, shapes: millPoints },
  { type: 'RGH CBOR', label: 'RGH CBOR', group: 'Bohren', desc: 'Senken / Stufenbohrung', params: millHole, tools: drillTools, shapes: millPoints },
  { type: 'REAMING', label: 'REAMING', group: 'Bohren', desc: 'Reiben', params: millHole, tools: drillTools, shapes: millPoints },
  {
    type: 'TAPPING', label: 'TAPPING', de: 'GEW.-', group: 'Bohren', desc: 'Gewindebohren',
    params: [
      cd('THREAD', '-', 'Gewindeart (M = metrisch)', 4), cd('NOM-φ', 'NOM.', 'Gewinde (z. B. 8 bzw. M8)', 6), cd('MAJOR-φ', 'DURCHM.', 'Nenn-Ø', 6),
      cd('PITCH', 'ABST.', 'Steigung', 6), cd('TAP-DEP', 'GEW-TIE', 'Gewindetiefe', 7), cd('CHMF', 'FASE', 'Fase', 5), cd('SPS', 'SPS', 'an der Steuerung SPS', 4),
      c('PRE-DIA', 'Kernloch-Ø', 6), c('PRE-DEP', 'Kernlochtiefe', 6),
    ],
    tools: drillTools, shapes: millPoints,
  },
  { type: 'BORING', label: 'BORING', group: 'Bohren', desc: 'Ausdrehen', params: millHole, tools: drillTools, shapes: millPoints },
  {
    type: 'CIRC MIL', label: 'CIRC MIL', de: 'KRS.FRAS', group: 'Bohren', desc: 'Zirkularfräsen (Kreisfräsen einer Bohrung)',
    params: [
      cd('TORNADO', 'TORNADO', 'an der Steuerung TORNADO', 5), cd('HOLE-φ', 'ø', 'Bohrungs-Ø', 6), cd('HOLE-DEP', 'TIEFE', 'Tiefe', 7), cd('CHMF', 'FASE', 'Fase', 5),
      cd('RGH', 'GRT', 'Rauheit', 5), cd('PRE-DIA', 'VORGEø', 'Vorbohr-Ø', 6), cd('CHMF2', 'FASE', 'zweite Fase', 5), cd('AB1', 'AB1', 'an der Steuerung AB1', 6), cd('AB2', 'AB2', 'an der Steuerung AB2', 6),
      c('PRE-DEP', 'Vorbohrtiefe', 6),
    ],
    tools: drillTools, shapes: millPoints,
  },
  {
    type: 'OFFSET', label: 'OFFSET', de: 'KORREKT', group: 'Allgemein', desc: 'Verschiebung und Drehung der folgenden Einheiten (z. B. mehrere Teile in einer Aufspannung)',
    params: [cd('U', 'U(X)', 'Verschiebung X', 8), cd('V', 'V(Y)', 'Verschiebung Y', 8), cd('th', 'D(θ)', 'Drehung in Grad', 6), cd('W', 'W(Z)', 'Verschiebung Z', 8)],
    tools: null, shapes: null,
  },
  {
    type: 'M-CODE', label: 'M-CODE', de: 'M-CODE', group: 'Sonstiges', desc: 'Zusatzfunktionen',
    params: [cd('NR', 'NR', 'Nummer', 4), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => cd(`M${n}`, `M${n}`, 'M-Code', 5))],
    tools: null, shapes: null,
  },
  { type: 'MANUAL', label: 'MANUAL PRO', group: 'Sonstiges', desc: 'Handprogrammierte Sätze (EIA/ISO)', params: [], tools: null, shapes: manualLines },
  {
    type: 'END', label: 'END', de: 'END', group: 'Allgemein', desc: 'Programmende, Teilezähler, Paletten',
    params: [
      cd('CONTI.', 'KONT', 'Fortsetzen (0/1)', 6), cd('NUMBER', 'NUMMER', 'Teilezähler', 6), cd('ATC', 'ATC', 'Werkzeugwechsel am Ende', 5),
      cd('FIX POS', 'FESTE-POS', 'Endposition (NULL.PKT = Nullpunkt, BELI.PKT = beliebiger Punkt X/Y/Z)', 9), cd('X', 'X', 'Endposition X', 6), cd('Y', 'Y', 'Endposition Y', 6), cd('Z', 'Z', 'Endposition Z', 6), c('th', 'Drehung', 5), c('SHIFT', 'Verschiebung', 6),
      cd('WORK No.', 'TEIL-NR.', 'Folgeprogramm', 8), cd('EXEC', 'AUSF.', 'Ausführung', 5),
    ],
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
  const lang = (raw as Sheet)?.lang === 'de' ? 'de' : undefined;
  return {
    ...(lang ? { lang } : {}),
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
export function columnsFor(defCols: MzColumn[] | null, rows: MzRow[], lang: MzLang = 'en'): MzColumn[] {
  const cols = (defCols ?? []).map((col) => (lang === 'de' && col.de ? { ...col, label: col.de } : col));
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

/** Spalten der Formsequenz: Figur (Rechteck/Kreis), wenn die Zeilen so angelegt sind, sonst die der Einheit */
export function shapeColumnsFor(def: MzUnitDef, rows: MzRow[], lang: MzLang = 'en'): MzColumn[] {
  const figure = rows.some((r) => 'P1X/CX' in r) && !rows.some((r) => 'X' in r);
  return columnsFor(figure ? millFigure : def.shapes, rows, lang);
}

/** Name einer Einheit in der gewählten Sprache (deutsch nur, wo der Name bekannt ist) */
export function unitLabel(def: MzUnitDef, lang: MzLang = 'en'): string {
  return lang === 'de' && def.de ? def.de : def.label;
}

export function unitTitle(kind: MzKind, unit: MzUnit, lang: MzLang = 'en'): string {
  const def = unitDef(kind, unit.type);
  if (def.type === 'FREE') return unit.params.UNIT?.trim() || 'Freie Einheit';
  if (def.type === 'CHMF OUT' && unit.params.PART) {
    const part = unit.params.PART.trim();
    if (lang === 'de') return `FASEN-${({ LFT: 'L', RGT: 'R', OUT: 'A', IN: 'IN' } as Record<string, string>)[part] ?? part}`;
    return `CHMF ${part}`;
  }
  if (lang === 'de' && def.de) return def.de;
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
