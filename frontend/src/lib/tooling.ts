// Rüstplan: Werkzeugaufrufe aus dem NC-Code lesen, Werkzeuge aus dem Bestand vorschlagen

import type { CatalogTool, Tool, ToolSlot } from '../types';

export interface ToolCall {
  number: number;
  /** Korrekturnummer (Drehen T0105 → 5), sonst null */
  offset: number | null;
  /** Kommentar im selben Satz oder direkt davor, z. B. „BOHRER D5 ANGETRIEBEN“ */
  comment: string;
  /** Zeile des ersten Aufrufs (0-basiert) */
  line: number;
}

const COMMENT = /\(([^)]*)\)?|;(.*)$/g;
const T_WORD = /(?<![A-Z])T\s*(\d+)/gi;

function commentsOf(line: string): string {
  const out: string[] = [];
  for (const m of line.matchAll(COMMENT)) out.push((m[1] ?? m[2] ?? '').trim());
  return out.filter(Boolean).join(' ');
}

/** Alle Werkzeugaufrufe in der Reihenfolge ihres ersten Auftretens. */
export function toolCalls(code: string, lathe: boolean): ToolCall[] {
  const out: ToolCall[] = [];
  const seen = new Set<number>();
  const lines = code.split('\n');
  let lastComment = '';
  let lastCommentLine = -10;
  lines.forEach((line, i) => {
    const comment = commentsOf(line);
    const bare = line.replace(COMMENT, ' ');
    // reine Kommentarzeilen merken: „(BOHRER D5)“ steht oft über dem T-Satz
    if (!bare.trim() || /^\s*N\d+\s*$/i.test(bare)) {
      if (comment) { lastComment = comment; lastCommentLine = i; }
      return;
    }
    for (const m of bare.matchAll(T_WORD)) {
      const digits = m[1];
      const n = parseInt(digits, 10);
      let num = n;
      let offset: number | null = null;
      if (lathe && digits.length >= 3) { num = Math.floor(n / 100); offset = n % 100; }
      if (num === 0 || seen.has(num)) continue;
      seen.add(num);
      out.push({ number: num, offset, comment: comment || (i - lastCommentLine <= 2 ? lastComment : ''), line: i });
    }
  });
  return out;
}

// ---------------------------------------------------------------- Kommentar deuten

export interface CommentHint {
  kind: string | null;
  diameter: number | null;
  radius: number | null;
  live: boolean;
}

const KIND_WORDS: [RegExp, string][] = [
  [/GEWINDEBOHR|GEW\.?\s*BOHR|\bM\d+(X[\d.,]+)?\b.*BOHR|\bTAP/, 'tap'],
  [/GEWINDE|THREAD/, 'threading'],
  [/STECH|EINSTICH|ABSTECH|NUT(EN)?\b|GROOV/, 'grooving'],
  [/BOHRSTANGE|INNEN|AUSDREH|BORING/, 'boring'],
  [/BOHRER|ZENTRIER|ANBOHR|SPIRAL|BOHREN|DRILL|SENKER/, 'drill'],
  [/FR(AE|Ä)S|SCHAFT|MILL|ENDMILL|TORUS|KUGEL/, 'mill'],
  [/SCHRUPP|SCHLICHT|AUSSEN|DREH|ROUGH|FINISH|KOPIER/, 'turning'],
];

export function readComment(text: string): CommentHint {
  const t = text.toUpperCase();
  const kind = KIND_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
  const d = /(?:Ø|\bD|DM|DIA)\s*=?\s*(\d+(?:[.,]\d+)?)/.exec(t);
  const r = /\bR\s*=?\s*(\d*[.,]\d+|\d+)/.exec(t);
  return {
    kind,
    diameter: d ? parseFloat(d[1].replace(',', '.')) : null,
    radius: r ? parseFloat(r[1].replace(',', '.')) : null,
    live: /ANGETR|\bLIVE\b|\bAGW\b/.test(t),
  };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Passendstes Werkzeug aus dem Bestand zum Kommentar – oder null, wenn nichts eindeutig passt. */
export function suggestCatalog(comment: string, catalog: CatalogTool[]): CatalogTool | null {
  const text = comment.trim().toUpperCase();
  if (!text) return null;
  const hint = readComment(text);
  const words = text.split(/[^A-Z0-9ÄÖÜ.,]+/).filter((w) => w.length > 2);
  let best: CatalogTool | null = null;
  let bestScore = 0;
  for (const c of catalog) {
    const name = c.name.toUpperCase();
    if (name === text) return c;
    let score = 0;
    if (hint.kind) score += hint.kind === c.kind ? 3 : -3;
    if (hint.diameter !== null) {
      if (!near(hint.diameter, c.diameter)) continue; // anderer Durchmesser: sicher falsch
      score += 4;
    }
    if (hint.radius !== null && near(hint.radius, c.corner_radius)) score += 2;
    if (hint.live) score += c.live ? 1 : -1;
    for (const w of words) if (name.includes(w)) score += 1;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return bestScore >= 4 ? best : null;
}

// ---------------------------------------------------------------- Plätze anlegen

export function emptySlot(number: number, offset: number | null = null): ToolSlot {
  return { number, offset, catalog_id: null, name: '', kind: 'other', diameter: 0, corner_radius: 0, holder: '', live: false, notes: '' };
}

/** Werkzeugdaten aus Bestand oder Grundbelegung in einen Platz übernehmen (Platz, Korrektur und Notiz bleiben). */
export function applyTool(slot: ToolSlot, t: CatalogTool | Tool): ToolSlot {
  return {
    ...slot,
    catalog_id: 'machine_id' in t ? t.catalog_id : t.id,
    name: t.name, kind: t.kind, diameter: t.diameter, corner_radius: t.corner_radius, holder: t.holder, live: t.live,
  };
}

/** Platz nur aus dem Kommentar füllen, wenn nichts im Bestand passt. */
export function slotFromComment(number: number, offset: number | null, comment: string): ToolSlot {
  const h = readComment(comment);
  return {
    ...emptySlot(number, offset),
    name: comment.slice(0, 150), kind: h.kind ?? 'other', diameter: h.diameter ?? 0, corner_radius: h.radius ?? 0, live: h.live,
  };
}

export function baseSlots(tools: Tool[], lathe: boolean): ToolSlot[] {
  return tools.map((t) => ({ ...applyTool(emptySlot(t.number, lathe ? t.number : null), t), notes: t.notes }));
}

export interface FromProgramResult {
  slots: ToolSlot[];
  added: number[];
  fromCatalog: number[];
}

/**
 * Fehlende Plätze aus den Werkzeugaufrufen ergänzen. Vorhandene Einträge bleiben unverändert
 * (nur eine leere Korrekturnummer wird aus dem Code übernommen).
 */
export function slotsFromProgram(current: ToolSlot[], calls: ToolCall[], catalog: CatalogTool[], base: Tool[] = []): FromProgramResult {
  const slots = current.map((s) => ({ ...s }));
  const added: number[] = [];
  const fromCatalog: number[] = [];
  for (const call of calls) {
    const have = slots.find((s) => s.number === call.number);
    if (have) {
      if (have.offset === null && call.offset !== null) have.offset = call.offset;
      continue;
    }
    // 1. Bestand nach Kommentar  2. Grundbelegung der Maschine mit gleichem Platz  3. Kommentar als Freitext
    const cat = suggestCatalog(call.comment, catalog);
    const machineTool = base.find((t) => t.number === call.number);
    let slot: ToolSlot;
    if (cat) {
      slot = applyTool(emptySlot(call.number, call.offset), cat);
      fromCatalog.push(call.number);
    } else if (machineTool && (!call.comment || suggestCatalog(call.comment, [{ ...machineTool, id: -1, usage_count: 0 }]))) {
      // Grundbelegung nur, wenn der Kommentar nicht offensichtlich ein anderes Werkzeug meint
      slot = applyTool(emptySlot(call.number, call.offset), machineTool);
    } else {
      slot = slotFromComment(call.number, call.offset, call.comment);
    }
    slots.push(slot);
    added.push(call.number);
  }
  slots.sort((a, b) => a.number - b.number);
  return { slots, added, fromCatalog };
}

/** Plätze im Rüstplan, die das Programm nicht aufruft */
export function unusedSlots(slots: ToolSlot[], calls: ToolCall[]): number[] {
  const used = new Set(calls.map((c) => c.number));
  return slots.filter((s) => !used.has(s.number)).map((s) => s.number);
}

export function slotLabel(n: number): string {
  return `T${String(n).padStart(2, '0')}`;
}

/** Korrekturnummer zur Anzeige: ohne Angabe wie der Platz */
export function slotOffset(s: ToolSlot): number {
  return s.offset ?? s.number;
}
