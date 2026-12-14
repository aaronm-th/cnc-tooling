import type { ProgramStatus, Stock } from './types';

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

export function programLabel(p: { number: string; name: string }): string {
  return p.number ? `O${p.number} · ${p.name}` : p.name;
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
