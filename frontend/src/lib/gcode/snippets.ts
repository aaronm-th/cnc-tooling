/**
 * NC-Bausteine: Code zum Einfügen im Editor.
 *
 * Der Code wird so übernommen, wie er gespeichert ist. „??“ markiert Eingabefelder: Nach dem Einfügen ist das erste
 * markiert, Tab springt zum nächsten (siehe CodeEditor). Nicht ausgefüllte Felder meldet die Prüfung als Fehler.
 * „??[Notiz]“ gibt dem Feld eine Notiz mit; ins Programm kommt nur „??“, die Notiz zeigt der Editor beim Feld an.
 */
import type { Snippet, SnippetGroup } from '../../types';

export const SNIPPET_GROUPS: { id: SnippetGroup; label: string }[] = [
  { id: 'start', label: 'Werkzeugwechsel & Programmanfang' },
  { id: 'turning', label: 'Drehen' },
  { id: 'grooving', label: 'Stechen & Abstechen' },
  { id: 'drilling', label: 'Bohren' },
  { id: 'thread', label: 'Gewinde' },
  { id: 'milling', label: 'Fräsen' },
  { id: 'live', label: 'Angetriebene Werkzeuge & C-Achse' },
  { id: 'end', label: 'Programmende' },
  { id: 'other', label: 'Sonstiges' },
];

export const SNIPPET_KINDS: { id: '' | 'lathe' | 'mill'; label: string }[] = [
  { id: '', label: 'Drehen und Fräsen' },
  { id: 'lathe', label: 'Drehen' },
  { id: 'mill', label: 'Fräsen' },
];

/** Eingabefeld „??“, optional mit Notiz „??[Notiz]“ */
export const FIELD_RE = /\?\?(?:\[([^\]\n]*)\])?/g;

/** Anzahl der Eingabefelder „??“ im Code */
export function fieldCount(code: string): number {
  return [...code.matchAll(FIELD_RE)].length;
}

export interface FieldNote {
  /** Stelle des „??“ im bereinigten Text */
  offset: number;
  note: string;
}
/** Notizen aus dem Code nehmen: „??[Notiz]“ → „??“, dazu die Stellen mit Notiz */
export function splitFields(code: string): { text: string; notes: FieldNote[] } {
  const notes: FieldNote[] = [];
  let text = '';
  let last = 0;
  for (const m of code.matchAll(FIELD_RE)) {
    text += code.slice(last, m.index);
    const note = (m[1] ?? '').trim();
    if (note) notes.push({ offset: text.length, note });
    text += '??';
    last = m.index! + m[0].length;
  }
  return { text: text + code.slice(last), notes };
}

export interface SnippetContext {
  kind: 'lathe' | 'mill';
  machineId: number | null;
  /** Maschine hat angetriebene Werkzeuge / C-Achse */
  live: boolean;
}

/** Bausteine, die zur Maschine passen – nach Gruppe und Reihenfolge sortiert */
export function snippetsFor(list: Snippet[], ctx: SnippetContext): Snippet[] {
  const order = new Map(SNIPPET_GROUPS.map((g, i) => [g.id, i]));
  return list
    .filter((s) => (!s.kind || s.kind === ctx.kind) && (!s.machine_ids.length || (ctx.machineId !== null && s.machine_ids.includes(ctx.machineId))) && (!s.needs_live || ctx.live))
    .sort((a, b) => (order.get(a.group) ?? 99) - (order.get(b.group) ?? 99) || a.position - b.position || a.name.localeCompare(b.name, 'de'));
}

/** Suche über Name, Beschreibung und Code */
export function searchSnippets(list: Snippet[], q: string): Snippet[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  return list.filter((s) => {
    const text = `${s.name} ${s.description} ${s.code}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  });
}
