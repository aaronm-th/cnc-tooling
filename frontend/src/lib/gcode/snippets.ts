/**
 * NC-Bausteine mit Platzhaltern.
 *
 *   {Bezeichnung}            wird beim Einfügen abgefragt
 *   {Bezeichnung:Vorgabe}    … mit Vorgabewert; gleiche Bezeichnung = gleicher Wert
 *   {@wirkung}               M-/G-Code aus der Code-Tabelle der Maschine (z. B. {@live_tool_cw})
 *   {@wirkung:Ersatz}        … mit Ersatz, wenn die Maschine dafür keinen Code hat
 *
 *   {=Ausdruck}              berechneter Wert aus anderen Platzhaltern, z. B. {=Startwinkel C + i * 360 / Anzahl Bohrungen}
 *   {*Ausdruck}              Zeile so oft wiederholen, z. B. {*Anzahl Bohrungen - 1}; i zählt dabei 1, 2, 3 …
 *
 * Eine Zeile, die nur aus einem leeren {@…} besteht, fällt weg (z. B. „C-Achse ein“ bei Maschinen ohne eigenen Code).
 * Berechnete Werte werden auf 3 Nachkommastellen gerundet und bekommen bei ganzen Zahlen den Dezimalpunkt (90.).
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

const PLACEHOLDER = /\{([@=*]?)([^{}:]*)(?::([^{}]*))?\}/g;
/** Höchstzahl Wiederholungen einer Zeile – schützt vor Tippfehlern wie 400 statt 4 */
const MAX_REPEAT = 100;

export interface Placeholder {
  name: string;
  /** Vorgabe ('' = keine) */
  value: string;
}

/** Abzufragende Platzhalter in der Reihenfolge des ersten Auftretens (ohne {@…}) */
export function placeholders(code: string): Placeholder[] {
  const out: Placeholder[] = [];
  for (const m of code.matchAll(PLACEHOLDER)) {
    if (m[1]) continue; // Maschinencode, Rechnung, Wiederholung
    const name = m[2].trim();
    const known = out.find((p) => p.name === name);
    if (!known) out.push({ name, value: (m[3] ?? '').trim() });
    else if (!known.value && m[3]) known.value = m[3].trim();
  }
  return out;
}

/** Maschinen-Platzhalter {@wirkung:Ersatz} */
export function machinePlaceholders(code: string): { effect: string; fallback: string }[] {
  return [...code.matchAll(PLACEHOLDER)].filter((m) => m[1] === '@').map((m) => ({ effect: m[2].trim(), fallback: (m[3] ?? '').trim() }));
}

/** Fehlermeldung bei kaputten Platzhaltern, sonst null (wie im Backend) */
export function checkSnippetCode(code: string): string | null {
  const rest = code.replace(PLACEHOLDER, '');
  if (rest.includes('{') || rest.includes('}')) {
    return 'Geschweifte Klammer ohne Gegenstück – Platzhalter schreiben als {Bezeichnung} oder {Bezeichnung:Vorgabe}.';
  }
  for (const m of code.matchAll(PLACEHOLDER)) {
    if (!m[2].trim()) return m[1] === '=' || m[1] === '*' ? `Leere Rechnung: ${m[0]}` : `Platzhalter ohne Bezeichnung: ${m[0]}`;
    if (m[1] === '*' && code.split('\n').some((l) => (l.match(/\{\*/g) ?? []).length > 1)) return 'Pro Zeile nur eine Wiederholung {*…}.';
  }
  // Rechnungen mit den Vorgaben durchspielen
  return fillSnippetResult(code, {}).error;
}

/** Fehler in einer Rechnung {=…}/{*…} – die Meldung geht so an den Benutzer */
export class SnippetError extends Error {}

const toNumber = (v: string) => Number(v.trim().replace(',', '.'));

/**
 * Rechnung auswerten: Platzhalter-Bezeichnungen (die längste zuerst, damit „Anzahl“ nicht in „Anzahl Bohrungen“ greift)
 * werden durch ihre Werte ersetzt, i durch die Wiederholung. Erlaubt sind Zahlen, + − * / % und Klammern – kein eval.
 */
export function evaluate(expr: string, values: Map<string, string>, i?: number): number {
  let s = ` ${expr} `;
  for (const name of [...values.keys()].sort((a, b) => b.length - a.length)) {
    if (!name || !s.includes(name)) continue;
    const v = toNumber(values.get(name) ?? '');
    if (!Number.isFinite(v) || values.get(name)!.trim() === '') throw new SnippetError(`„${name}“ ist keine Zahl (${values.get(name) || 'leer'}).`);
    s = s.split(name).join(` (${v}) `);
  }
  if (/(^|[^\p{L}\d_])i(?![\p{L}\d_])/u.test(s)) {
    if (i === undefined) throw new SnippetError(`i gibt es nur in einer Zeile mit Wiederholung {*…}: {=${expr}}`);
    s = s.replace(/(^|[^\p{L}\d_])i(?![\p{L}\d_])/gu, `$1(${i})`);
  }
  const tokens = s.match(/\d+(?:[.,]\d*)?|[.,]\d+|[-+*/%()]|\S/g) ?? [];
  let pos = 0;
  const fail = (): never => {
    const bad = tokens.slice(pos).join('') || 'Ende';
    throw new SnippetError(`Rechnung nicht verständlich: {=${expr.trim()}} (bei „${bad}“). Bezeichnung vertippt?`);
  };
  const peek = () => tokens[pos];
  const sum = (): number => {
    let v = product();
    while (peek() === '+' || peek() === '-') v = tokens[pos++] === '+' ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = unary();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = tokens[pos++];
      const w = unary();
      if (op !== '*' && w === 0) throw new SnippetError(`Teilen durch 0 in {=${expr.trim()}}`);
      v = op === '*' ? v * w : op === '/' ? v / w : v % w;
    }
    return v;
  };
  const unary = (): number => {
    if (peek() === '-') { pos++; return -unary(); }
    if (peek() === '+') { pos++; return unary(); }
    if (peek() === '(') {
      pos++;
      const v = sum();
      if (tokens[pos++] !== ')') fail();
      return v;
    }
    const t = tokens[pos];
    if (t === undefined || !/^[\d.,]/.test(t)) return fail();
    pos++;
    return toNumber(t);
  };
  const v = sum();
  if (pos < tokens.length) fail();
  return v;
}

/** Ergebnis fürs NC-Programm: 3 Nachkommastellen, ganze Zahlen mit Dezimalpunkt (90.) */
export function formatNumber(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  if (Object.is(r, -0) || r === 0) return '0.';
  return Number.isInteger(r) ? `${r}.` : String(r);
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
  return fillSnippetResult(code, values, machineCodes).code;
}

/** Wie fillSnippet, meldet aber eine fehlgeschlagene Rechnung (die Stelle bleibt dann als {=…} im Code stehen) */
export function fillSnippetResult(
  code: string, values: Record<string, string>, machineCodes: { code: string; effect: string }[] = [],
): { code: string; error: string | null } {
  const presets = new Map(placeholders(code).map((p) => [p.name, p.value]));
  // eingesetzte Werte je Bezeichnung (Eingabe oder Vorgabe) – auch für die Rechnungen
  const resolved = new Map([...presets].map(([name, preset]) => {
    const v = values[name];
    return [name, v === undefined || v.trim() === '' ? preset : formatValue(v, preset)];
  }));
  let error: string | null = null;
  const calc = (expr: string, i: number | undefined, raw: string): string => {
    try {
      return formatNumber(evaluate(expr, resolved, i));
    } catch (e) {
      if (!(e instanceof SnippetError)) throw e;
      error ??= e.message;
      return raw;
    }
  };
  const fillLine = (line: string, i?: number) => line.replace(PLACEHOLDER, (raw, kind: string, rawName: string, def: string | undefined) => {
    const name = rawName.trim();
    if (kind === '@') return machineCodes.find((c) => c.effect === name)?.code ?? (def ?? '').trim();
    if (kind === '=') return calc(rawName, i, raw);
    if (kind === '*') return '';
    return resolved.get(name) ?? '';
  });
  const out: string[] = [];
  for (const line of code.split('\n')) {
    const rep = line.match(/\{\*([^{}:]*)\}/);
    if (rep) {
      let n = NaN;
      try {
        n = evaluate(rep[1], resolved);
      } catch (e) {
        if (!(e instanceof SnippetError)) throw e;
        error ??= e.message;
      }
      if (Number.isNaN(n)) {
        out.push(line);
        continue;
      }
      const count = Math.round(n);
      if (Math.abs(n - count) > 1e-9 || count < 0 || count > MAX_REPEAT) {
        error ??= `Wiederholung {*${rep[1].trim()}} ergibt ${formatNumber(n).replace(/\.$/, '')} – erlaubt sind ganze Zahlen von 0 bis ${MAX_REPEAT}.`;
        out.push(line);
        continue;
      }
      for (let i = 1; i <= count; i++) out.push(fillLine(line, i));
      continue;
    }
    const filled = fillLine(line);
    // Zeile nur wegen eines leeren Maschinencodes leer -> weglassen
    if (line.includes('{@') && !filled.trim()) continue;
    out.push(filled);
  }
  return { code: out.join('\n'), error };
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
