// Gemeinsame Typen für Interpreter, Worker und Anzeige

import type { MachineAxis, MachineCode } from './machine.ts';

export type MachineKind = 'lathe' | 'mill';
export type Severity = 'error' | 'warning' | 'info';

export interface ToolInfo {
  number: number;
  name: string;
  kind: string;
  diameter: number;
  corner_radius: number;
  /** Drehen: Werkzeug sitzt in einem angetriebenen Halter */
  live?: boolean;
}

export interface InterpretOptions {
  kind: MachineKind;
  /** Drehen: X wird als Durchmesser programmiert */
  diameterMode: boolean;
  /** Fanuc-Drehen: System A (G90 = Längsdrehzyklus) oder B (G90/G91 = absolut/inkremental) */
  latheSystem: 'A' | 'B';
  decimalPointCheck: boolean;
  /** Eilgang in mm/min, für die Laufzeitabschätzung */
  rapidRate: number;
  maxRpm: number;
  /** Drehen: Grenze für angetriebene Werkzeuge (0/fehlt = wie maxRpm) */
  maxLiveRpm?: number;
  /** Rüstplan des Programms (leer = keine Prüfung der Werkzeugplätze) */
  tools: ToolInfo[];
  /** Achsen der Maschine (leer/fehlend = keine Prüfung der Achsbuchstaben) */
  axes?: MachineAxis[];
  /** G-/M-Code-Tabelle der Maschine (leer/fehlend = eingebaute Fanuc/ISO-Standards) */
  codes?: MachineCode[];
  /** Gegenspindel: Z gespiegelt programmiert (Standard) */
  subMirror?: boolean;
  /** Fräsen: T wechselt direkt ein (ohne M6). Ohne Angabe: so, wenn das Programm kein M6 enthält */
  toolChangeOnT?: boolean;
}

export interface Diagnostic {
  /** Zeile, 0-basiert */
  line: number;
  severity: Severity;
  message: string;
  /** Spaltenbereich innerhalb der Zeile (optional) */
  from?: number;
  to?: number;
}

export interface ToolUse {
  number: number;
  firstLine: number;
  name: string;
  kind: string;
  diameter: number;
  known: boolean;
  /** nicht im Rüstplan: Art/Ø aus Kommentaren geraten */
  guessed?: boolean;
  corner_radius?: number;
  /** geschätzte Schnittzeit in Sekunden */
  cutTime: number;
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export const SEG_RAPID = 0;
export const SEG_FEED = 1;
export const SEG_DWELL = 2;
/** Segment-Flag: Bearbeitung mit angetriebenem Werkzeug / C-Achse (kein Drehabtrag) */
export const SEGF_MILL = 1;
/** Segment-Flag: Bearbeitung an der Gegenspindel (Koordinaten des Werkstücks in der Gegenspindel) */
export const SEGF_SUB = 2;
/** Segment-Flag (mit SEGF_MILL): Fräser steht in Z, bearbeitet die Stirnseite (B ≈ 0°/180° bzw. Ebene G17) */
export const SEGF_AXIAL = 4;

export interface Toolpath {
  kind: MachineKind;
  diameterMode: boolean;
  /** Anzahl Segmente */
  count: number;
  /** 6 Werte je Segment: x0 y0 z0 x1 y1 z1 (Drehen: x = Radius, y = 0) */
  pts: Float32Array;
  /** SEG_RAPID | SEG_FEED | SEG_DWELL */
  type: Uint8Array;
  /** Zeile (0-basiert), aus der das Segment stammt */
  line: Uint32Array;
  /** aktive Werkzeugnummer */
  tool: Uint16Array;
  /** SEGF_MILL … */
  flags: Uint8Array;
  /** kumulierte Zeit (s) am Segmentende */
  tEnd: Float64Array;
  lineCount: number;
  /** erstes/letztes Segment je Zeile (-1 = keins) */
  lineFirst: Int32Array;
  lineLast: Int32Array;
  bounds: Bounds | null;
  feedBounds: Bounds | null;
  start: [number, number, number];
  stats: {
    totalTime: number;
    rapidTime: number;
    feedTime: number;
    dwellTime: number;
    rapidLength: number;
    feedLength: number;
    toolChanges: number;
    maxRpm: number;
  };
  tools: ToolUse[];
  diagnostics: Diagnostic[];
  hasEnd: boolean;
  /** Drehen: Bahnen mit C-/Y-Achse oder angetriebenem Werkzeug vorhanden -> weitere Ansichten */
  hasMill: boolean;
  /** Drehen: Programm nutzt die Gegenspindel */
  hasSub: boolean;
  /** Fahrten der Gegenspindel: je 4 Werte t0, t1, z0, z1 (z = Lage der Futterstirnseite, Koordinaten Hauptspindel) */
  subMoves: Float64Array;
  /** Länge des übergebenen Teils (aus dem letzten Abstechschnitt), sonst null */
  subPartLength: number | null;
}
