import { G_CODES, M_CODES } from './reference.ts';
import type { MachineKind } from './types.ts';

// Maschinenspezifische Einstellungen, die der Interpreter auswertet: Achsen und G-/M-Code-Tabelle.
// Die Bedeutung (Text) eines Codes ist frei, die Wirkung kommt aus einer festen Liste – nur diese
// Wirkungen kennt die Prüfung bzw. Simulation.

export type CodeEffect =
  | 'builtin' // fest eingebauter G-Code (Bewegung, Zyklus, Modus) – Wirkung nicht änderbar
  | 'info' // nur Beschreibung
  | 'ignore' // Code wird von Prüfung/Simulation übergangen
  | 'spindle_cw' | 'spindle_ccw' | 'spindle_stop'
  | 'coolant_on' | 'coolant_off'
  | 'tool_change' | 'program_end' | 'stop' | 'subprogram' | 'subprogram_end'
  | 'c_axis_on' | 'c_axis_off'
  | 'live_tool_cw' | 'live_tool_ccw' | 'live_tool_stop'
  | 'select_main' | 'select_sub'
  | 'clamp' | 'unclamp'
  | 'part_transfer' | 'sync'
  | 'polar_on' | 'polar_off' | 'cylinder_on' | 'cylinder_off'
  | 'tilt_on' | 'tilt_off' | 'tcp_on' | 'tcp_off';

export interface MachineCode {
  /** wie eingegeben, z. B. „M03“, „G12.1“ */
  code: string;
  text: string;
  effect: CodeEffect;
  /** Code wählt zusätzlich die Spindel, auf die sich die folgenden Sätze beziehen (Simulation) */
  spindle?: 'main' | 'sub' | null;
}

export type AxisRole =
  | 'x' | 'y' | 'z' // Linearachsen Werkzeug
  | 'c_main' // Hauptspindel als Rundachse
  | 'c_sub' // Gegenspindel als Rundachse
  | 'sub_travel' // Verfahrachse der Gegenspindel
  | 'b' // Schwenkachse (Fräskopf)
  | 'rotary' // sonstige Rundachse (z. B. 4. Achse beim Fräsen)
  | 'linear'; // sonstige Linearachse

export interface MachineAxis {
  letter: string;
  name: string;
  role: AxisRole;
  /** erlaubter Wertebereich im Programm (leer = keine Prüfung) */
  min: number | null;
  max: number | null;
}

export interface MachineFeatures {
  y_axis?: boolean;
  c_axis?: boolean;
  live_tools?: boolean;
  sub_spindle?: boolean;
  c_axis_sub?: boolean;
  b_axis?: boolean;
  /** Gegenspindel: Z wird gespiegelt programmiert (Z- zum Futter hin, wie auf der Hauptspindel) */
  sub_z_mirror?: boolean;
  /** Anzahl Kanäle/Revolver (Fanuc: Pfade) */
  channels?: number;
  /** Fräsen: T wechselt das Werkzeug direkt ein (ältere Steuerungen ohne M6) */
  tool_change_on_t?: boolean;
}

export const EFFECTS: Record<CodeEffect, string> = {
  builtin: 'Eingebaut (Simulation)',
  info: 'Nur Beschreibung',
  ignore: 'Ignorieren (nicht simulieren)',
  spindle_cw: 'Spindel Rechtslauf',
  spindle_ccw: 'Spindel Linkslauf',
  spindle_stop: 'Spindel Halt',
  coolant_on: 'Kühlmittel ein',
  coolant_off: 'Kühlmittel aus',
  tool_change: 'Werkzeugwechsel',
  program_end: 'Programmende',
  stop: 'Programmhalt',
  subprogram: 'Unterprogrammaufruf',
  subprogram_end: 'Unterprogrammende',
  c_axis_on: 'C-Achse ein (Spindel als Rundachse)',
  c_axis_off: 'C-Achse aus (Spindelbetrieb)',
  live_tool_cw: 'Angetr. Werkzeug Rechtslauf',
  live_tool_ccw: 'Angetr. Werkzeug Linkslauf',
  live_tool_stop: 'Angetr. Werkzeug Halt',
  select_main: 'Hauptspindel wählen',
  select_sub: 'Gegenspindel wählen',
  clamp: 'Klemmen / Spannen',
  unclamp: 'Lösen / Entspannen',
  part_transfer: 'Teileübergabe',
  sync: 'Warten / Synchronisation (Kanäle)',
  polar_on: 'Polarkoordinaten-Interpolation ein',
  polar_off: 'Polarkoordinaten-Interpolation aus',
  cylinder_on: 'Zylinderinterpolation ein',
  cylinder_off: 'Zylinderinterpolation aus',
  tilt_on: 'Geschwenkte Ebene ein',
  tilt_off: 'Geschwenkte Ebene aus',
  tcp_on: 'Werkzeugspitzenführung (TCP) ein',
  tcp_off: 'Werkzeugspitzenführung (TCP) aus',
};

export const AXIS_ROLES: Record<AxisRole, string> = {
  x: 'X – Querachse',
  y: 'Y – Querachse Werkzeug',
  z: 'Z – Längsachse',
  c_main: 'Rundachse Hauptspindel (C)',
  c_sub: 'Rundachse Gegenspindel',
  sub_travel: 'Verfahrachse Gegenspindel',
  b: 'Schwenkachse Fräskopf (B)',
  rotary: 'Sonstige Rundachse',
  linear: 'Sonstige Linearachse',
};

/** „m03“ -> „M3“, „G12.10“ -> „G12.1“ (für den Vergleich) */
export function codeKey(code: string): string {
  const s = code.trim().toUpperCase();
  const m = s.match(/^([GM])\s*(\d+(?:\.\d+)?)$/);
  if (!m) return s;
  return `${m[1]}${Math.round(parseFloat(m[2]) * 10) / 10}`;
}

/** Wirkungen der M-Codes, wenn die Maschine keine eigene Tabelle hat (Fanuc/ISO-Standard) */
export const DEFAULT_M_EFFECTS: Record<number, CodeEffect> = {
  0: 'stop', 1: 'stop', 2: 'program_end', 3: 'spindle_cw', 4: 'spindle_ccw', 5: 'spindle_stop', 6: 'tool_change',
  8: 'coolant_on', 9: 'coolant_off', 30: 'program_end', 98: 'subprogram', 99: 'subprogram_end',
};

/** Wirkungen, die der Interpreter heute schon auswertet (der Rest wird nur geprüft und erklärt) */
export const SIMULATED_EFFECTS = new Set<CodeEffect>([
  'builtin', 'ignore', 'spindle_cw', 'spindle_ccw', 'spindle_stop', 'tool_change', 'program_end', 'stop',
  'subprogram', 'live_tool_cw', 'live_tool_ccw', 'live_tool_stop', 'c_axis_on', 'c_axis_off',
  'polar_on', 'polar_off', 'cylinder_on', 'cylinder_off',
]);

/** Gruppierung der Wirkungen für die Auswahlliste */
export const EFFECT_GROUPS: { label: string; effects: CodeEffect[] }[] = [
  { label: 'Allgemein', effects: ['info', 'builtin', 'ignore'] },
  { label: 'Programm', effects: ['program_end', 'stop', 'subprogram', 'subprogram_end', 'tool_change', 'sync'] },
  { label: 'Spindel & Kühlung', effects: ['spindle_cw', 'spindle_ccw', 'spindle_stop', 'coolant_on', 'coolant_off', 'clamp', 'unclamp'] },
  { label: 'C-Achse & angetriebene Werkzeuge', effects: ['c_axis_on', 'c_axis_off', 'live_tool_cw', 'live_tool_ccw', 'live_tool_stop', 'polar_on', 'polar_off', 'cylinder_on', 'cylinder_off'] },
  { label: 'Gegenspindel', effects: ['select_main', 'select_sub', 'part_transfer'] },
  { label: 'Schwenkkopf / 5 Achsen', effects: ['tilt_on', 'tilt_off', 'tcp_on', 'tcp_off'] },
];

// ---------------------------------------------------------------- Vorbelegungen

const c = (code: string, text: string, effect: CodeEffect = 'info'): MachineCode => ({ code, text, effect });

const M_EFFECT_BY_CODE = DEFAULT_M_EFFECTS;
const G_PRESET_EFFECTS: Record<string, CodeEffect> = { 'G7.1': 'cylinder_on', 'G12.1': 'polar_on', 'G13.1': 'polar_off' };

function builtinCodes(kind: MachineKind, system: 'A' | 'B'): MachineCode[] {
  const g = G_CODES
    .filter((x) => !x.only || x.only === kind)
    .filter((x) => kind === 'mill' || !x.system || x.system === system)
    .map((x) => c(x.code, gText(x.code, x.text, kind, system), G_PRESET_EFFECTS[x.code] ?? 'builtin'));
  const m = M_CODES
    .filter((x) => !x.only || x.only === kind)
    .map((x) => c(x.code, x.text, M_EFFECT_BY_CODE[parseInt(x.code.slice(1), 10)] ?? 'info'));
  return [...g, ...m];
}

/** Kurztexte der Kurzreferenz, die je nach System etwas anderes bedeuten, eindeutig machen */
function gText(code: string, text: string, kind: MachineKind, system: 'A' | 'B'): string {
  const latheA = kind === 'lathe' && system === 'A';
  switch (code) {
    case 'G74': return kind === 'lathe' ? 'Tieflochbohren / Stirnseitig einstechen in Z' : 'Linksgewinde bohren';
    case 'G76': return kind === 'lathe' ? 'Gewindezyklus (2 Sätze)' : 'Feinbohren';
    case 'G83': return kind === 'lathe' ? 'Stirnseitig bohren (angetriebenes Werkzeug, Bohrachse Z, Position X/C)' : text;
    case 'G84': return kind === 'lathe' ? 'Stirnseitig gewindebohren (angetriebenes Werkzeug)' : text;
    case 'G85': return kind === 'lathe' ? 'Stirnseitig ausdrehen (angetriebenes Werkzeug)' : text;
    case 'G90': return latheA ? 'Längsdrehzyklus' : 'Absolutmaß';
    case 'G92': return latheA ? 'Gewindezyklus' : kind === 'lathe' ? 'Drehzahlbegrenzung (S…) / Koordinatensystem' : 'Koordinatensystem setzen';
    case 'G94': return latheA ? 'Plandrehzyklus' : 'Vorschub mm/min';
    case 'G98': return latheA ? 'Vorschub mm/min' : kind === 'mill' ? 'Bohrzyklus: Rückzug auf Ausgangsebene' : 'Vorschub mm/min';
    case 'G99': return latheA ? 'Vorschub mm/U' : kind === 'mill' ? 'Bohrzyklus: Rückzug auf R-Ebene' : 'Vorschub mm/U';
    default: return text;
  }
}

export interface CodePreset {
  id: string;
  label: string;
  kind: MachineKind;
  codes: (system: 'A' | 'B') => MachineCode[];
}

export const CODE_PRESETS: CodePreset[] = [
  {
    id: 'fanuc_lathe', label: 'Fanuc Drehen', kind: 'lathe',
    codes: (sys) => [
      ...builtinCodes('lathe', sys),
    ],
  },
  {
    id: 'fanuc_mill', label: 'Fanuc Fräsen', kind: 'mill',
    codes: () => [
      ...builtinCodes('mill', 'B'),
      c('M19', 'Spindelorientierung'),
    ],
  },
  {
    id: 'mazak_eia', label: 'Mazak EIA/ISO (Drehen)', kind: 'lathe',
    codes: (sys) => [
      ...builtinCodes('lathe', sys),
      c('M200', 'Fräsmodus ein (Spindel als C-Achse)', 'c_axis_on'),
      c('M202', 'Drehmodus (C-Achse aus)', 'c_axis_off'),
      c('M203', 'Frässpindel Rechtslauf', 'live_tool_cw'),
      c('M204', 'Frässpindel Linkslauf', 'live_tool_ccw'),
      c('M205', 'Frässpindel Halt', 'live_tool_stop'),
    ],
  },
];

/** Bausteine, die zu einer bestehenden Tabelle hinzugefügt werden können. Nummern sind
 *  herstellerabhängig – das sind Beispiele, die an das Maschinenhandbuch angepasst werden. */
export const CODE_ADDONS: { id: string; label: string; kind?: MachineKind; codes: MachineCode[] }[] = [
  {
    id: 'live', label: 'C-Achse & angetriebene Werkzeuge', kind: 'lathe',
    codes: [
      c('M13', 'Angetriebenes Werkzeug Rechtslauf', 'live_tool_cw'),
      c('M14', 'Angetriebenes Werkzeug Linkslauf', 'live_tool_ccw'),
      c('M15', 'Angetriebenes Werkzeug Halt', 'live_tool_stop'),
      c('M18', 'C-Achse ein (Spindel als Rundachse)', 'c_axis_on'),
      c('M19', 'Spindelorientierung'),
      c('M45', 'C-Achse aus (Spindelbetrieb)', 'c_axis_off'),
      c('M68', 'Hauptspindel klemmen', 'clamp'),
      c('M69', 'Hauptspindel lösen', 'unclamp'),
      c('G12.1', 'Polarkoordinaten-Interpolation ein', 'polar_on'),
      c('G13.1', 'Polarkoordinaten-Interpolation aus', 'polar_off'),
      c('G7.1', 'Zylinderinterpolation (G7.1 C… ein, G7.1 C0 aus)', 'cylinder_on'),
    ],
  },
  {
    id: 'sub', label: 'Gegenspindel', kind: 'lathe',
    codes: [
      c('M10', 'Futter Hauptspindel spannen', 'clamp'),
      c('M11', 'Futter Hauptspindel lösen', 'unclamp'),
      c('M110', 'Futter Gegenspindel spannen', 'clamp'),
      c('M111', 'Futter Gegenspindel lösen', 'unclamp'),
      c('M901', 'Hauptspindel wählen', 'select_main'),
      c('M902', 'Gegenspindel wählen', 'select_sub'),
      c('M203', 'Gegenspindel Rechtslauf', 'spindle_cw'),
      c('M204', 'Gegenspindel Linkslauf', 'spindle_ccw'),
      c('M205', 'Gegenspindel Halt', 'spindle_stop'),
      c('M98', 'Unterprogrammaufruf (z. B. Teileübergabe)', 'subprogram'),
      c('M100', 'Warten auf anderen Kanal (Synchronisation)', 'sync'),
    ],
  },
  {
    id: 'swivel', label: 'Schwenkkopf / 5 Achsen',
    codes: [
      c('G68.2', 'Geschwenkte Bearbeitungsebene definieren', 'tilt_on'),
      c('G53.1', 'Werkzeugachse auf geschwenkte Ebene ausrichten', 'info'),
      c('G69', 'Geschwenkte Ebene / Koordinatendrehung aus', 'tilt_off'),
      c('G43.4', 'Werkzeugspitzenführung (TCP) ein', 'tcp_on'),
      c('G49', 'Längenkorrektur / TCP aus', 'tcp_off'),
    ],
  },
];

export interface AxisPreset {
  id: string;
  label: string;
  kind: MachineKind;
  axes: MachineAxis[];
  features: MachineFeatures;
}

const ax = (letter: string, name: string, role: AxisRole, min: number | null = null, max: number | null = null): MachineAxis => ({ letter, name, role, min, max });

export const AXIS_PRESETS: AxisPreset[] = [
  { id: 'l2', label: 'Drehen, 2 Achsen (X/Z)', kind: 'lathe', axes: [ax('X', 'Querachse (Durchmesser)', 'x'), ax('Z', 'Längsachse', 'z')], features: {} },
  {
    id: 'lc', label: 'Drehen mit C-Achse und angetriebenen Werkzeugen', kind: 'lathe',
    axes: [ax('X', 'Querachse (Durchmesser)', 'x'), ax('Z', 'Längsachse', 'z'), ax('C', 'Hauptspindel als Rundachse', 'c_main')],
    features: { c_axis: true, live_tools: true },
  },
  {
    id: 'lyc', label: 'Drehen mit Y- und C-Achse', kind: 'lathe',
    axes: [ax('X', 'Querachse (Durchmesser)', 'x'), ax('Y', 'Y-Achse', 'y'), ax('Z', 'Längsachse', 'z'), ax('C', 'Hauptspindel als Rundachse', 'c_main')],
    features: { y_axis: true, c_axis: true, live_tools: true },
  },
  {
    id: 'lsub', label: 'Drehen mit Gegenspindel', kind: 'lathe',
    axes: [
      ax('X', 'Querachse (Durchmesser)', 'x'), ax('Z', 'Längsachse', 'z'), ax('C', 'Hauptspindel als Rundachse', 'c_main'),
      ax('B', 'Gegenspindel längs', 'sub_travel'), ax('A', 'Gegenspindel als Rundachse', 'c_sub'),
    ],
    features: { c_axis: true, live_tools: true, sub_spindle: true, c_axis_sub: true },
  },
  {
    id: 'l5', label: 'Dreh-Fräszentrum 5 Achsen (Schwenkkopf B, Gegenspindel)', kind: 'lathe',
    axes: [
      ax('X', 'Querachse (Durchmesser)', 'x'), ax('Y', 'Y-Achse', 'y'), ax('Z', 'Längsachse', 'z'),
      ax('B', 'Schwenkachse Fräskopf', 'b', -30, 210), ax('C', 'Haupt-/Gegenspindel als Rundachse', 'c_main'),
      ax('W', 'Gegenspindel längs', 'sub_travel'),
    ],
    features: { y_axis: true, c_axis: true, live_tools: true, sub_spindle: true, c_axis_sub: true, b_axis: true },
  },
  { id: 'm3', label: 'Fräsen, 3 Achsen', kind: 'mill', axes: [ax('X', 'X-Achse', 'x'), ax('Y', 'Y-Achse', 'y'), ax('Z', 'Z-Achse', 'z')], features: {} },
  {
    id: 'm4', label: 'Fräsen, 4. Achse (A)', kind: 'mill',
    axes: [ax('X', 'X-Achse', 'x'), ax('Y', 'Y-Achse', 'y'), ax('Z', 'Z-Achse', 'z'), ax('A', 'Rundachse', 'rotary')], features: {},
  },
  {
    id: 'm5', label: 'Fräsen, 5 Achsen (Schwenktisch A/C)', kind: 'mill',
    axes: [ax('X', 'X-Achse', 'x'), ax('Y', 'Y-Achse', 'y'), ax('Z', 'Z-Achse', 'z'), ax('A', 'Schwenkachse', 'rotary', -120, 120), ax('C', 'Rundtisch', 'rotary')],
    features: { b_axis: true },
  },
];

export function emptyFeatures(): Required<MachineFeatures> {
  return { y_axis: false, c_axis: false, live_tools: false, sub_spindle: false, c_axis_sub: false, b_axis: false, sub_z_mirror: true, channels: 1, tool_change_on_t: false };
}

/** Fügt Codes hinzu, ohne vorhandene Einträge zu überschreiben. Rückgabe: Anzahl neu */
export function mergeCodes(target: MachineCode[], add: MachineCode[]): number {
  const have = new Set(target.map((x) => codeKey(x.code)));
  let n = 0;
  for (const x of add) {
    if (have.has(codeKey(x.code))) continue;
    target.push({ ...x });
    have.add(codeKey(x.code));
    n++;
  }
  sortCodes(target);
  return n;
}

export function sortCodes(list: MachineCode[]) {
  const val = (s: string) => {
    const k = codeKey(s);
    return (k[0] === 'G' ? 0 : 100000) + (parseFloat(k.slice(1)) || 0);
  };
  list.sort((a, b) => val(a.code) - val(b.code));
}

/** Austauschformat für Export/Import */
/** Grunddaten einer Maschine in der Datei (Version 2) – alles optional, fehlende Werte bleiben beim Import Standard */
export interface MachineFileBase {
  location?: string;
  diameter_mode?: boolean;
  lathe_system?: 'A' | 'B';
  decimal_point_check?: boolean;
  rapid_rate?: number;
  max_rpm?: number;
  max_live_rpm?: number;
  file_extension?: string;
  crlf?: boolean;
  template?: string;
  notes?: string;
  color?: string;
}

/** Werkzeug der Maschine in der Datei (ohne Bezug zum Werkzeugbestand – der ist je Installation verschieden) */
export interface MachineFileTool {
  number: number;
  name: string;
  kind: string;
  diameter: number;
  corner_radius: number;
  holder: string;
  cutting_speed: number;
  feed: number;
  notes: string;
  live: boolean;
}

/** Maschinen-Datei: Version 1 = Achsen & Codes, Version 2 = zusätzlich Grunddaten, Programmvorlage und Werkzeuge */
export interface MachineConfigFile {
  format: 'cnc-werkstatt-maschine';
  version: 1 | 2;
  name: string;
  kind: MachineKind;
  control: string;
  axes: MachineAxis[];
  codes: MachineCode[];
  features: MachineFeatures;
  machine?: MachineFileBase;
  tools?: MachineFileTool[];
}

export function parseConfigFile(text: string): MachineConfigFile {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (data?.format !== 'cnc-werkstatt-maschine') throw new Error('Das ist keine Maschinen-Datei der CNC-Werkstatt.');
  const roles = Object.keys(AXIS_ROLES);
  const effects = Object.keys(EFFECTS);
  const axes: MachineAxis[] = (Array.isArray(data.axes) ? data.axes : [])
    .filter((a: any) => typeof a?.letter === 'string' && /^[A-Za-z]$/.test(a.letter))
    .map((a: any) => ({
      letter: a.letter.toUpperCase(), name: String(a.name ?? ''), role: roles.includes(a.role) ? a.role : 'linear',
      min: typeof a.min === 'number' ? a.min : null, max: typeof a.max === 'number' ? a.max : null,
    }));
  const codes: MachineCode[] = (Array.isArray(data.codes) ? data.codes : [])
    .filter((x: any) => typeof x?.code === 'string' && /^[GM]\d{1,4}(\.\d{1,2})?$/.test(codeKey(x.code)))
    .map((x: any) => ({
      code: codeKey(x.code), text: String(x.text ?? ''), effect: effects.includes(x.effect) ? x.effect : 'info',
      ...(x.spindle === 'main' || x.spindle === 'sub' ? { spindle: x.spindle } : {}),
    }));
  const m = data.machine && typeof data.machine === 'object' ? data.machine : null;
  let machine: MachineFileBase | undefined;
  if (m) {
    machine = {};
    const str = (k: 'location' | 'file_extension' | 'template' | 'notes' | 'color') => { if (typeof m[k] === 'string') machine![k] = m[k]; };
    const bool = (k: 'diameter_mode' | 'decimal_point_check' | 'crlf') => { if (typeof m[k] === 'boolean') machine![k] = m[k]; };
    const int = (k: 'rapid_rate' | 'max_rpm') => { if (typeof m[k] === 'number' && m[k] >= 1) machine![k] = Math.round(m[k]); };
    str('location'); str('file_extension'); str('template'); str('notes'); str('color');
    bool('diameter_mode'); bool('decimal_point_check'); bool('crlf');
    int('rapid_rate'); int('max_rpm');
    if (typeof m.max_live_rpm === 'number' && m.max_live_rpm >= 0) machine.max_live_rpm = Math.round(m.max_live_rpm);
    if (m.lathe_system === 'A' || m.lathe_system === 'B') machine.lathe_system = m.lathe_system;
  }
  const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const tools: MachineFileTool[] | undefined = Array.isArray(data.tools)
    ? data.tools.filter((t: any) => typeof t?.number === 'number' && typeof t?.name === 'string' && t.name.trim()).map((t: any) => ({
      number: Math.round(t.number), name: t.name.trim(), kind: String(t.kind ?? 'other'), diameter: num(t.diameter),
      corner_radius: num(t.corner_radius), holder: String(t.holder ?? ''), cutting_speed: num(t.cutting_speed), feed: num(t.feed),
      notes: String(t.notes ?? ''), live: t.live === true,
    }))
    : undefined;
  return {
    format: 'cnc-werkstatt-maschine', version: data.version === 2 ? 2 : 1, name: String(data.name ?? ''), kind: data.kind === 'mill' ? 'mill' : 'lathe',
    control: String(data.control ?? ''), axes, codes, features: { ...emptyFeatures(), ...(data.features ?? {}) },
    ...(machine ? { machine } : {}), ...(tools ? { tools } : {}),
  };
}
