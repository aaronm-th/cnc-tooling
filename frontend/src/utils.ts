import type { AttachmentKind, OrderStatus, ProgramKind, ProgramStatus, Stock } from './types';

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '–';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? `heute ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const STATUS: Record<ProgramStatus, { label: string; cls: string }> = {
  draft: { label: 'Entwurf', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  review: { label: 'Zur Prüfung', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  released: { label: 'Freigegeben', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  archived: { label: 'Archiviert', cls: 'bg-stone-100 text-stone-500 border-stone-200' },
};

export const ORDER_STATUS: Record<OrderStatus, { label: string; cls: string }> = {
  open: { label: 'Offen', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  active: { label: 'In Arbeit', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  done: { label: 'Erledigt', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  archived: { label: 'Archiviert', cls: 'bg-stone-100 text-stone-500 border-stone-200' },
};

export const ATTACHMENT_KINDS: Record<AttachmentKind, string> = {
  drawing: 'Zeichnung',
  model: '3D-/CAD-Modell',
  photo: 'Foto',
  program: 'Programmdatei',
  other: 'Sonstiges',
};

export const PROGRAM_KINDS: Record<ProgramKind, string> = {
  nc: 'NC-Programm',
  mazatrol: 'Mazatrol-Einrichteblatt',
};

/** Route zum passenden Editor (G-Code-Editor oder Mazatrol-Blatt) */
export function programRoute(p: { id: number; kind: ProgramKind }) {
  return { name: p.kind === 'mazatrol' ? 'mazatrol' : 'editor', params: { id: p.id } };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

export function formatDay(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

/** Liefertermin überschritten bzw. in den nächsten 3 Tagen? */
export function dueState(iso: string | null, status: OrderStatus): '' | 'overdue' | 'soon' {
  if (!iso || status === 'done' || status === 'archived') return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${iso}T00:00:00`);
  const days = (due.getTime() - today.getTime()) / 86400000;
  return days < 0 ? 'overdue' : days <= 3 ? 'soon' : '';
}

/** Kann der Browser die Datei direkt anzeigen? */
export function previewType(a: { extension: string; content_type: string }): 'pdf' | 'image' | 'model' | null {
  if (a.extension === '.pdf' || a.content_type === 'application/pdf') return 'pdf';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'].includes(a.extension)) return 'image';
  if (['.step', '.stp', '.iges', '.igs', '.brep'].includes(a.extension.toLowerCase())) return 'model';
  return null;
}

// Dateien, die beim Ablegen als NC-Programm (Text) übernommen werden – alles andere wird Anhang
const NC_EXT = ['.nc', '.txt', '.cnc', '.tap', '.mpf', '.spf', '.iso', '.ngc', '.gcode', '.anc', '.min', '.prg', '.eia', '.ptp', '.mda'];

export function isNcFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot < 0) return file.size < 5 * 1024 * 1024 && /^o?\d+$/i.test(name); // z. B. „O1234“ ohne Endung
  return NC_EXT.includes(name.slice(dot));
}

export const TOOL_KINDS: Record<string, string> = {
  turning: 'Drehmeißel außen',
  boring: 'Bohrstange innen',
  grooving: 'Stechmeißel',
  threading: 'Gewindemeißel',
  drill: 'Bohrer',
  mill: 'Fräser',
  tap: 'Gewindebohrer',
  other: 'Sonstiges',
};

export function defaultStock(kind: 'lathe' | 'mill' | undefined): Stock {
  return kind === 'mill'
    ? { shape: 'box', d: 50, l: 80, w: 100, h: 60, t: 30, f: 0, x0: 0, y0: 0 }
    : { shape: 'cylinder', d: 50, l: 80, w: 100, h: 60, t: 30, f: 0, x0: 0, y0: 0 };
}

export function programLabel(p: { number: string; name: string; kind?: ProgramKind }): string {
  const nr = p.number ? (p.kind === 'mazatrol' ? `WNo. ${p.number}` : `O${p.number}`) : '';
  return nr ? `${nr} · ${p.name}` : p.name;
}

export function programNumber(p: { number: string; kind?: ProgramKind }): string {
  if (!p.number) return '–';
  return p.kind === 'mazatrol' ? p.number : `O${p.number}`;
}

/** NC-Datei einlesen: Programmnummer und Name aus den ersten Zeilen raten */
export function guessProgramInfo(code: string, filename: string): { number: string; name: string } {
  const head = code.split(/\r?\n/).slice(0, 15).join('\n');
  const m = head.match(/^\s*[O:](\d{1,5})\s*(?:\(([^)]*)\))?/m);
  const base = filename.replace(/\.[^.]+$/, '');
  const number = m?.[1] ?? (base.match(/^O?(\d{1,5})$/i)?.[1] ?? '');
  let name = m?.[2]?.trim() || '';
  if (!name) name = head.match(/\(([^)]{3,})\)/)?.[1]?.trim() ?? '';
  return { number, name: name || base };
}

/** Text aus Datei lesen; alte Steuerungen speichern gern in Latin-1 */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('latin1').decode(buf);
  }
}

/** Maßangabe eines Werkzeugs: „Ø8 r0.4“, bei Stechwerkzeugen die Breite „b3 r0.2“ */
export function toolSize(t: { kind: string; diameter: number; corner_radius: number }): string {
  const d = t.diameter ? (t.kind === 'grooving' ? `b${t.diameter}` : `Ø${t.diameter}`) : '';
  return [d, t.corner_radius ? `r${t.corner_radius}` : ''].filter(Boolean).join(' ');
}

/** Art und Maße: „Stechmeißel b3 r0.2“ */
export interface ToolFieldHint { label: string; placeholder: string; title: string }

/** Beschriftung und Hinweise für die Maßfelder eines Werkzeugs je nach Art (was die Simulation davon nutzt) */
export function toolFieldHints(kind: string): { d: ToolFieldHint; r: ToolFieldHint } {
  const opt = 'optional';
  const unused = 'entfällt';
  switch (kind) {
    case 'drill':
    case 'tap':
      return {
        d: { label: 'Ø (mm)', placeholder: 'empfohlen', title: 'Bohrerdurchmesser – die Simulation zeichnet die Bohrung damit (leer: 4 mm)' },
        r: { label: 'r (mm)', placeholder: unused, title: 'Eckenradius – bei Bohrern ohne Bedeutung' },
      };
    case 'grooving':
      return {
        d: { label: 'Breite (mm)', placeholder: 'empfohlen', title: 'Plattenbreite – bestimmt die Einstichbreite in der Simulation' },
        r: { label: 'r (mm)', placeholder: opt, title: 'Eckenradius – nur zur Info' },
      };
    case 'turning':
    case 'boring':
      return {
        d: { label: 'Ø (mm)', placeholder: opt, title: kind === 'boring'
          ? 'Nur zur Info für den Einrichter, z. B. kleinster Bohrungs-Ø oder Schaft-Ø – die Simulation nutzt es nicht'
          : 'Nur zur Info – die Simulation nutzt es nicht' },
        r: { label: 'r (mm)', placeholder: opt, title: 'Eckenradius der Platte – Breite der Schneidenspur in der Simulation (leer: 0,4 mm)' },
      };
    case 'threading':
      return {
        d: { label: 'Ø (mm)', placeholder: unused, title: 'Bei Gewindemeißeln ohne Bedeutung' },
        r: { label: 'r (mm)', placeholder: unused, title: 'Bei Gewindemeißeln ohne Bedeutung' },
      };
    default:
      return {
        d: { label: 'Ø (mm)', placeholder: opt, title: 'Werkzeugdurchmesser – nur zur Info (Rüstblatt)' },
        r: { label: 'r (mm)', placeholder: opt, title: 'Eckenradius – nur zur Info' },
      };
  }
}

/** Einzeilige Erklärung der Maßfelder für die gewählte Art (auch auf dem Tablet sichtbar, wo es keine Tooltips gibt) */
export function toolFieldHelp(kind: string): string {
  const h = toolFieldHints(kind);
  return `${h.d.label.replace(' (mm)', '')}: ${h.d.title}. ${h.r.label.replace(' (mm)', '')}: ${h.r.title}.`;
}

export function toolKindSize(t: { kind: string; diameter: number; corner_radius: number }): string {
  return [TOOL_KINDS[t.kind] && t.kind !== 'other' ? TOOL_KINDS[t.kind] : '', toolSize(t)].filter(Boolean).join(' ');
}
