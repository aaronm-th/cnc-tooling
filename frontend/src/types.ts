import type { Sheet } from './lib/mazatrol';
import type { MachineAxis, MachineCode, MachineFeatures } from './lib/gcode/machine';
import type { PartSetup } from './lib/step/placement';

export type { PartSetup };

export interface Profile {
  id: number;
  name: string;
  short: string;
  color: string;
}

export type MachineKind = 'lathe' | 'mill';

export interface Tool {
  id: number;
  machine_id: number;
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
  catalog_id: number | null;
}

export type ToolData = Omit<Tool, 'id' | 'machine_id'>;

/** Werkzeug aus dem Werkzeugbestand (maschinenunabhängig) */
export interface CatalogTool {
  id: number;
  name: string;
  kind: string;
  diameter: number;
  corner_radius: number;
  holder: string;
  cutting_speed: number;
  feed: number;
  live: boolean;
  notes: string;
  usage_count: number;
}

export type CatalogToolData = Omit<CatalogTool, 'id' | 'usage_count'>;

/** Eintrag im Rüstplan eines Programms */
export interface ToolSlot {
  number: number;
  /** Korrekturnummer (Drehen: T0105 → 5); null = wie Platz */
  offset: number | null;
  catalog_id: number | null;
  name: string;
  kind: string;
  diameter: number;
  corner_radius: number;
  holder: string;
  live: boolean;
  notes: string;
}

export interface ToolingSource {
  id: number;
  number: string;
  name: string;
  order_id: number;
  order_number: string;
  order_title: string;
  part_number: string;
  machine: MachineRef | null;
  updated_at: string;
  tooling: ToolSlot[];
}

export interface Machine {
  id: number;
  name: string;
  kind: MachineKind;
  control: string;
  location: string;
  diameter_mode: boolean;
  lathe_system: 'A' | 'B';
  decimal_point_check: boolean;
  rapid_rate: number;
  max_rpm: number;
  /** angetriebene Werkzeuge; 0 = wie die Spindel */
  max_live_rpm: number;
  file_extension: string;
  crlf: boolean;
  template: string;
  notes: string;
  color: string;
  axes: MachineAxis[];
  codes: MachineCode[];
  features: MachineFeatures;
  tools: Tool[];
  program_count: number;
  /** FTP zur Steuerung eingerichtet und eingeschaltet */
  ftp_enabled: boolean;
  updated_at: string;
}

export type MachineData = Omit<Machine, 'id' | 'tools' | 'program_count' | 'updated_at' | 'ftp_enabled'>;

/** FTP-Zugang zur Steuerung; das Kennwort kommt nie zurück (nur has_password) */
export interface FtpSettings {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  has_password: boolean;
  directory: string;
  passive: boolean;
  timeout: number;
}
/** zum Speichern/Testen: password undefined/null = gespeichertes behalten */
export type FtpSettingsData = Omit<FtpSettings, 'has_password'> & { password?: string | null };

export interface FtpEntry {
  name: string;
  is_dir: boolean;
  size: number;
  modified: string | null;
}
export interface FtpListing {
  path: string;
  entries: FtpEntry[];
}

/** Datei an der Maschine, die zum Programm gehören könnte: gleicher Name ohne Endung/Nullen oder gleiche O-Nummer im Kopf */
export interface SimilarFile {
  name: string;
  path: string;
  size: number;
  modified: string | null;
  reason: 'name' | 'number';
  identical: boolean;
  version_match: number | null;
}

export interface SendCheck {
  path: string;
  similar: SimilarFile[];
  scan_complete: boolean;
  exists: boolean;
  size: number;
  modified: string | null;
  identical: boolean;
  version_match: number | null;
  machine_code: string | null;
}

export interface Transfer {
  id: number;
  direction: 'send' | 'fetch';
  machine_id: number | null;
  machine_name: string;
  path: string;
  version: number | null;
  size: number;
  by: Profile | null;
  at: string;
}

export interface Stock {
  shape: 'cylinder' | 'box';
  d: number;
  l: number;
  w: number;
  h: number;
  t: number;
  f: number;
  x0: number;
  y0: number;
}

export type ProgramStatus = 'draft' | 'review' | 'released' | 'archived';
export type ProgramKind = 'nc' | 'mazatrol';
export type OrderStatus = 'open' | 'active' | 'done' | 'archived';
export type AttachmentKind = 'drawing' | 'model' | 'photo' | 'program' | 'other';

export interface MachineRef {
  id: number;
  name: string;
  kind: MachineKind;
  color: string;
}

export interface Attachment {
  id: number;
  order_id: number;
  name: string;
  kind: AttachmentKind;
  description: string;
  size: number;
  content_type: string;
  extension: string;
  uploaded_by: Profile | null;
  created_at: string;
  /** 3D-Modell: Volumen in mm³ (null = noch nicht berechnet, 0 = kein geschlossener Körper) */
  volume: number | null;
}

export type MaterialGroup = 'steel' | 'tool_steel' | 'stainless' | 'cast' | 'aluminium' | 'copper' | 'titanium' | 'plastic' | 'other';

/** Werkstoff aus der Werkstoffliste (Dichte in g/cm³ fürs Gewicht aus dem 3D-Modell) */
export interface MaterialRef {
  id: number;
  group: MaterialGroup;
  number: string;
  name: string;
  /** „1.4301 X5CrNi18-10“ */
  label: string;
  density: number;
}

export interface Material extends MaterialRef {
  aliases: string;
  builtin: boolean;
  order_count: number;
}

export type MaterialData = Pick<Material, 'group' | 'number' | 'name' | 'aliases' | 'density'>;

/** Aus der Datei gelesene Angaben (DeMeet: aus dem Manifest) – Programminhalt selbst ist verschlüsselt */
export interface MeasureInfo {
  format?: string;
  software?: string;
  /** ISO-Zeitstempel */
  created?: string;
  modified?: string;
  save_path?: string;
  release?: string;
  modules?: number;
  encrypted?: boolean;
  files?: number;
}

export interface MeasureRevision {
  id: number;
  version: number;
  filename: string;
  size: number;
  comment: string;
  info: MeasureInfo;
  uploaded_by: Profile | null;
  created_at: string;
}

/** Unterlage zu einem Messprogramm (Foto, Prüfplan, Messprotokoll …), optional zu einer Version */
export interface MeasureDocument {
  id: number;
  revision_id: number | null;
  filename: string;
  size: number;
  content_type: string;
  comment: string;
  uploaded_by: Profile | null;
  created_at: string;
}

/** Programm für die Messmaschine (z. B. DeMeet *.amp) mit Versionen, neueste zuerst */
export interface MeasureProgram {
  id: number;
  name: string;
  description: string;
  revisions: MeasureRevision[];
  /** neueste zuerst */
  documents: MeasureDocument[];
  created_at: string;
  updated_at: string;
}

export type SnippetGroup = 'start' | 'turning' | 'grooving' | 'drilling' | 'thread' | 'milling' | 'live' | 'end' | 'other';

/** NC-Baustein; Platzhalter {Bezeichnung:Vorgabe} werden beim Einfügen abgefragt, {@wirkung} kommt aus der Code-Tabelle */
export interface Snippet {
  id: number;
  /** Schlüssel des Standardbausteins, leer bei eigenen */
  key: string;
  builtin: boolean;
  name: string;
  group: SnippetGroup;
  /** '' = Drehen und Fräsen */
  kind: '' | MachineKind;
  /** leer = alle Maschinen der passenden Art */
  machine_ids: number[];
  needs_live: boolean;
  description: string;
  code: string;
  position: number;
  updated_at: string;
}

export type SnippetData = Pick<Snippet, 'name' | 'group' | 'kind' | 'machine_ids' | 'needs_live' | 'description' | 'code'> & { position?: number };

export interface OrderRef {
  id: number;
  number: string;
  title: string;
  customer: string;
  customer_order: string;
  part_number: string;
  drawing_index: string;
  material: string;
  material_ref: MaterialRef | null;
  quantity: number | null;
  due_date: string | null;
  status: OrderStatus;
  attachments: Attachment[];
}

export interface ProgramSummary {
  id: number;
  order_id: number;
  position: number;
  kind: ProgramKind;
  number: string;
  name: string;
  machine: MachineRef | null;
  status: ProgramStatus;
  version: number;
  line_count: number;
  unit_count: number;
  tooling: ToolSlot[];
  updated_by: Profile | null;
  updated_at: string;
  created_at: string;
}

export interface Program extends ProgramSummary {
  stock: Stock;
  /** Lage des 3D-Modells aus dem Auftrag in der Simulation */
  part: PartSetup;
  code: string;
  sheet: Sheet;
  notes: string;
  created_by: Profile | null;
  order: OrderRef;
}

export interface ProgramMeta {
  number: string;
  name: string;
  machine_id: number | null;
  status: ProgramStatus;
  stock: Stock;
  /** fehlt = nicht ändern */
  part?: PartSetup;
  notes: string;
  /** fehlt = Rüstplan nicht ändern */
  tooling?: ToolSlot[];
}

export interface OrderData {
  number: string;
  title: string;
  customer: string;
  customer_order: string;
  part_number: string;
  drawing_index: string;
  /** Werkstoff als Text (Vorlagen, Rüstblatt) … */
  material: string;
  /** … und der gewählte Eintrag der Werkstoffliste (null = Server ordnet über den Text zu) */
  material_id?: number | null;
  quantity: number | null;
  /** true: Gewicht aus dem 3D-Modell; false: von Hand eingetragen (weight, kg je Stück) */
  weight_from_model: boolean;
  weight: number | null;
  due_date: string | null;
  status: OrderStatus;
  notes: string;
}

export interface OrderSummary {
  id: number;
  number: string;
  title: string;
  customer: string;
  part_number: string;
  drawing_index: string;
  material: string;
  material_ref: MaterialRef | null;
  quantity: number | null;
  weight_from_model: boolean;
  weight: number | null;
  due_date: string | null;
  status: OrderStatus;
  attachment_count: number;
  drawing_count: number;
  programs: { id: number; kind: ProgramKind; number: string; name: string; status: ProgramStatus; machine: MachineRef | null }[];
  /** 3D-Modelle mit berechnetem Volumen */
  models: { id: number; name: string; volume: number }[];
  updated_by: Profile | null;
  updated_at: string;
  created_at: string;
}

export interface Order extends OrderData {
  id: number;
  material_ref: MaterialRef | null;
  programs: ProgramSummary[];
  measure_programs: MeasureProgram[];
  attachments: Attachment[];
  created_by: Profile | null;
  updated_by: Profile | null;
  updated_at: string;
  created_at: string;
}

export interface RevisionSummary {
  id: number;
  version: number;
  comment: string;
  author: Profile | null;
  created_at: string;
  line_count: number;
}

export interface Revision extends RevisionSummary {
  code: string;
  sheet: Sheet | null;
}
