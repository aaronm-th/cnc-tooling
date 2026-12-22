/**
 * NC-Bausteine mit Platzhaltern.
 *
 *   {Bezeichnung}            wird beim Einfügen abgefragt
 *   {Bezeichnung:Vorgabe}    … mit Vorgabewert; gleiche Bezeichnung = gleicher Wert
 *   {@wirkung}               M-/G-Code aus der Code-Tabelle der Maschine (z. B. {@live_tool_cw})
 *   {@wirkung:Ersatz}        … mit Ersatz, wenn die Maschine dafür keinen Code hat
 *
 * Eine Zeile, die nur aus einem leeren {@…} besteht, fällt weg (z. B. „C-Achse ein“ bei Maschinen ohne eigenen Code).
 */
import type { Snippet, SnippetGroup, ToolSlot } from '../../types';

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

const PLACEHOLDER = /\{(@?)([^{}:]*)(?::([^{}]*))?\}/g;

export interface Placeholder {
  name: string;
  /** Vorgabe ('' = keine) */
  value: string;
}

/** Abzufragende Platzhalter in der Reihenfolge des ersten Auftretens (ohne {@…}) */
export function placeholders(code: string): Placeholder[] {
  const out: Placeholder[] = [];
  for (const m of code.matchAll(PLACEHOLDER)) {
    if (m[1]) continue;
    const name = m[2].trim();
    const known = out.find((p) => p.name === name);
    if (!known) out.push({ name, value: (m[3] ?? '').trim() });
    else if (!known.value && m[3]) known.value = m[3].trim();
  }
  return out;
}

/** Maschinen-Platzhalter {@wirkung:Ersatz} */
export function machinePlaceholders(code: string): { effect: string; fallback: string }[] {
  return [...code.matchAll(PLACEHOLDER)].filter((m) => m[1]).map((m) => ({ effect: m[2].trim(), fallback: (m[3] ?? '').trim() }));
}

/** Fehlermeldung bei kaputten Platzhaltern, sonst null (wie im Backend) */
export function checkSnippetCode(code: string): string | null {
  const rest = code.replace(PLACEHOLDER, '');
  if (rest.includes('{') || rest.includes('}')) {
    return 'Geschweifte Klammer ohne Gegenstück – Platzhalter schreiben als {Bezeichnung} oder {Bezeichnung:Vorgabe}.';
  }
  for (const m of code.matchAll(PLACEHOLDER)) if (!m[2].trim()) return `Platzhalter ohne Bezeichnung: ${m[0]}`;
  return null;
}

/**
 * Eingabe ans Format der Vorgabe anpassen: Hat die Vorgabe einen Dezimalpunkt („52.“, „0.15“),
 * bekommt eine ganze Zahl ihn auch („52“ → „52.“) – sonst liest Fanuc ohne Punkt µm statt mm.
 * Komma als Dezimaltrenner wird zum Punkt.
 */
export function formatValue(value: string, preset: string): string {
  let v = value.trim();
  if (/^[+-]?\d*,\d+$/.test(v) || /^[+-]?\d+,$/.test(v)) v = v.replace(',', '.');
  if (preset.includes('.') && /^[+-]?\d+$/.test(v)) v += '.';
  return v;
}

/** Baustein ausfüllen: Werte nach Platzhalter-Bezeichnung, Maschinencodes aus der Code-Tabelle */
export function fillSnippet(code: string, values: Record<string, string>, machineCodes: { code: string; effect: string }[] = []): string {
  const presets = new Map(placeholders(code).map((p) => [p.name, p.value]));
  return code
    .split('\n')
    .map((line) => {
      const filled = line.replace(PLACEHOLDER, (_, at: string, rawName: string, def: string | undefined) => {
        const name = rawName.trim();
        if (at) return machineCodes.find((c) => c.effect === name)?.code ?? (def ?? '').trim();
        const preset = presets.get(name) ?? '';
        const v = values[name];
        return v === undefined || v.trim() === '' ? preset : formatValue(v, preset);
      });
      // Zeile nur wegen eines leeren Maschinencodes leer -> weglassen
      return line.includes('{@') && !filled.trim() ? null : filled;
    })
    .filter((l): l is string => l !== null)
    .join('\n');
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

/** Vorschläge für einen Werkzeug-Platzhalter (Vorgabe wie „T0202“ oder „2“) aus dem Rüstplan */
export function toolSuggestions(preset: string, tooling: ToolSlot[], lathe: boolean): { value: string; label: string }[] {
  const p = preset.trim().toUpperCase();
  const withT = p.startsWith('T');
  if (!/^T?\d+$/.test(p) || !tooling.length) return [];
  const pad = (n: number) => String(n).padStart(2, '0');
  return tooling.map((t) => {
    const num = lathe ? `${pad(t.number)}${pad(t.offset ?? t.number)}` : String(t.number);
    return { value: (withT ? 'T' : '') + num, label: t.name || '' };
  });
}

/** Platzhalter, die nach Werkzeug aussehen: Vorgabe „T0202“, oder Bezeichnung mit „Werkzeug“ und Zahl als Vorgabe */
export function isToolPlaceholder(p: Placeholder): boolean {
  return /^T\d+$/i.test(p.value) || (/werkzeug/i.test(p.name) && /^\d+$/.test(p.value));
}
