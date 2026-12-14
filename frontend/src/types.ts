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
}

export type ToolData = Omit<Tool, 'id' | 'machine_id'>;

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
  file_extension: string;
  crlf: boolean;
  template: string;
  notes: string;
  color: string;
  tools: Tool[];
  program_count: number;
  updated_at: string;
}

export type MachineData = Omit<Machine, 'id' | 'tools' | 'program_count' | 'updated_at'>;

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

export interface ProgramSummary {
  id: number;
  number: string;
  name: string;
  part_number: string;
  customer: string;
  material: string;
  machine: { id: number; name: string; kind: MachineKind; color: string } | null;
  status: ProgramStatus;
  version: number;
  line_count: number;
  updated_by: Profile | null;
  updated_at: string;
  created_at: string;
}

export interface Program extends ProgramSummary {
  stock: Stock;
  code: string;
  notes: string;
  created_by: Profile | null;
}

export interface ProgramMeta {
  number: string;
  name: string;
  part_number: string;
  customer: string;
  material: string;
  machine_id: number | null;
  status: ProgramStatus;
  stock: Stock;
  notes: string;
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
}
