<script setup lang="ts">
// NC-Editor auf Basis von CodeMirror 6 (leichtgewichtig, auch bei sehr langen Programmen flüssig)
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { EditorState, StateEffect, StateField, RangeSetBuilder, type Extension } from '@codemirror/state';
import {
  Decoration, EditorView, highlightActiveLine, highlightActiveLineGutter, hoverTooltip, keymap, lineNumbers,
  drawSelection, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { lintGutter, setDiagnostics, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { tags as t } from '@lezer/highlight';
import type { Diagnostic } from '../lib/gcode/types';
import { describeWord, type MachineDefs } from '../lib/gcode/reference';

const props = defineProps<{
  modelValue: string;
  diagnostics: Diagnostic[];
  /** Zeile (0-basiert), die gerade simuliert wird; -1 = keine */
  playLine: number;
  machineKind: 'lathe' | 'mill';
  machineDefs?: MachineDefs;
  readonly?: boolean;
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void;
  (e: 'cursorLine', line: number): void;
  (e: 'save'): void;
}>();

const host = ref<HTMLDivElement | null>(null);
let view: EditorView | null = null;
let lastEmitted = props.modelValue;

// --- Syntax: einfacher Stream-Tokenizer
const gcodeLang = StreamLanguage.define({
  name: 'gcode',
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^\([^)]*\)?/)) return 'comment';
    if (stream.match(/^;.*/)) return 'comment';
    if (stream.match(/^%/)) return 'meta';
    if (stream.match(/^[Nn]\d+/)) return 'lineComment';
    if (stream.match(/^[OoGg]\d+(\.\d+)?/)) {
      const c = stream.current()[0].toUpperCase();
      return c === 'O' ? 'heading' : 'keyword';
    }
    if (stream.match(/^[Mm]\d+/)) return 'controlKeyword';
    if (stream.match(/^[Tt]\d+/)) return 'typeName';
    if (stream.match(/^[FfSs]=?[+-]?(\d+\.?\d*|\.\d+)/)) return 'string';
    if (stream.match(/^[A-Za-z]=?[+-]?(\d+\.?\d*|\.\d+)/)) return 'variableName';
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) return 'invalid';
    stream.next();
    return null;
  },
});

const highlight = HighlightStyle.define([
  { tag: t.comment, color: '#16a34a', fontStyle: 'italic' },
  { tag: t.keyword, color: '#2563eb', fontWeight: '700' },
  { tag: t.controlKeyword, color: '#c026d3', fontWeight: '700' },
  { tag: t.typeName, color: '#ea580c', fontWeight: '700' },
  { tag: t.string, color: '#0d9488' },
  { tag: t.variableName, color: '#0f172a' },
  { tag: t.lineComment, color: '#94a3b8' },
  { tag: t.heading, color: '#7c3aed', fontWeight: '700' },
  { tag: t.meta, color: '#94a3b8' },
  { tag: t.invalid, color: '#b45309', textDecoration: 'underline dotted' },
]);

// --- Hervorhebung der Simulationszeile
const setPlayLine = StateEffect.define<number>();
const playLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setPlayLine)) continue;
      const builder = new RangeSetBuilder<Decoration>();
      const line = e.value;
      if (line >= 0 && line < tr.state.doc.lines) {
        const l = tr.state.doc.line(line + 1);
        builder.add(l.from, l.from, Decoration.line({ class: 'cm-play-line' }));
      }
      deco = builder.finish();
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// --- Eingabefelder „??“ aus Bausteinen: hervorheben, Tab springt zum nächsten
const FIELD = /\?\?/g;
// Notizen zu Feldern (aus „??[Notiz]“ im Baustein): Position des „??“ → Text; wandert mit Änderungen mit
const addNotes = StateEffect.define<{ pos: number; note: string }[]>();
const notesField = StateField.define<{ pos: number; note: string }[]>({
  create: () => [],
  update(notes, tr) {
    if (tr.docChanged) {
      notes = notes
        .map((n) => ({ ...n, pos: tr.changes.mapPos(n.pos, 1) }))
        // ausgefüllt (kein „??“ mehr an der Stelle) -> Notiz weg
        .filter((n) => tr.state.doc.sliceString(n.pos, n.pos + 2) === '??');
    }
    for (const e of tr.effects) if (e.is(addNotes)) notes = [...notes, ...e.value];
    return notes;
  },
});
const noteAt = (state: EditorState, pos: number) => state.field(notesField, false)?.find((n) => n.pos === pos)?.note ?? '';
function fieldRanges(state: EditorState): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const text = state.doc.toString();
  for (const m of text.matchAll(FIELD)) out.push({ from: m.index!, to: m.index! + 2 });
  return out;
}
/** Gerade beim Ausfüllen von Eingabefeldern: das Tab nach dem letzten Feld rückt nicht ein */
let filling = false;
/** Nächstes/voriges Eingabefeld markieren; false = keins da (Tab rückt dann wie gewohnt ein) */
function jumpField(v: EditorView, dir: 1 | -1, from?: number): boolean {
  const fields = fieldRanges(v.state);
  if (!fields.length) {
    if (!filling) return false;
    filling = false;
    return true;
  }
  filling = true;
  const sel = v.state.selection.main;
  const at = from ?? (dir > 0 ? sel.to : sel.from);
  const f = dir > 0
    ? fields.find((r) => r.from >= at && !(r.from === sel.from && r.to === sel.to)) ?? fields[0]
    : [...fields].reverse().find((r) => r.to <= at && !(r.from === sel.from && r.to === sel.to)) ?? fields[fields.length - 1];
  v.dispatch({ selection: { anchor: f.from, head: f.to }, scrollIntoView: true });
  return true;
}
class FieldHint extends WidgetType {
  constructor(private readonly left: number, private readonly note: string) { super(); }
  eq(o: FieldHint) { return o.left === this.left && o.note === this.note; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-field-hint';
    const next = this.left > 1 ? `Tab → nächstes (${this.left - 1})` : '';
    el.textContent = [this.note, next].filter(Boolean).join(' · ');
    return el;
  }
  ignoreEvent() { return true; }
}
function fieldDecorations(v: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const sel = v.state.selection.main;
  const fields = fieldRanges(v.state);
  for (const r of fields) {
    const active = sel.from === r.from && sel.to === r.to;
    const note = noteAt(v.state, r.from);
    b.add(r.from, r.to, Decoration.mark({ class: active ? 'cm-field cm-field-active' : note ? 'cm-field cm-field-note' : 'cm-field' }));
    if (active && (note || fields.length > 1)) b.add(r.to, r.to, Decoration.widget({ widget: new FieldHint(fields.length, note), side: 1 }));
  }
  return b.finish();
}
const fieldPlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(v: EditorView) { this.decorations = fieldDecorations(v); }
  update(u: ViewUpdate) { if (u.docChanged || u.selectionSet) this.decorations = fieldDecorations(u.view); }
}, { decorations: (p) => p.decorations });

// --- Erklärung beim Überfahren
const codeHover = hoverTooltip((v, pos) => {
  const line = v.state.doc.lineAt(pos);
  const text = line.text;
  // Über einem Eingabefeld: dessen Notiz zeigen
  const field = fieldRanges(v.state).find((r) => pos >= r.from && pos <= r.to);
  if (field) {
    const note = noteAt(v.state, field.from);
    return {
      pos: field.from,
      end: field.to,
      above: true,
      create() {
        const dom = document.createElement('div');
        dom.className = 'cm-code-tip';
        const b = document.createElement('b');
        b.textContent = note || 'Eingabefeld';
        dom.append(b, document.createTextNode(' · Tab → nächstes Feld'));
        return { dom };
      },
    };
  }
  let s = pos - line.from, e = s;
  while (s > 0 && /[A-Za-z0-9.\-+]/.test(text[s - 1])) s--;
  while (e < text.length && /[A-Za-z0-9.\-+]/.test(text[e])) e++;
  const m = text.slice(s, e).match(/^[A-Za-z][+-]?\d*\.?\d*/);
  if (!m || m[0].length < 2) return null;
  const desc = describeWord(m[0], props.machineKind, props.machineDefs);
  if (!desc) return null;
  return {
    pos: line.from + s,
    end: line.from + s + m[0].length,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-code-tip';
      dom.textContent = desc;
      return { dom };
    },
  };
}, { hoverTime: 350 });

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13.5px', backgroundColor: '#ffffff' },
  '.cm-scroller': { fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: '#f8fafc', borderRight: '1px solid #e2e8f0', color: '#94a3b8' },
  '.cm-activeLine': { backgroundColor: '#f1f5f9' },
  '.cm-activeLineGutter': { backgroundColor: '#e2e8f0', color: '#334155' },
  '.cm-play-line': { backgroundColor: '#fef9c3 !important', boxShadow: 'inset 3px 0 0 #eab308' },
  '.cm-code-tip': { padding: '4px 8px', fontSize: '12px', maxWidth: '360px' },
  '.cm-tooltip': { borderRadius: '8px', border: '1px solid #cbd5e1' },
  '.cm-field': { backgroundColor: '#fef3c7', outline: '1px solid #f59e0b', borderRadius: '2px' },
  '.cm-field-active': { backgroundColor: '#fcd34d', outline: '2px solid #d97706', color: '#78350f' },
  '.cm-field-note': { textDecoration: 'underline dotted #b45309' },
  '.cm-field-hint': {
    marginLeft: '8px', padding: '0 6px', borderRadius: '4px', backgroundColor: '#f59e0b', color: '#fff',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif', fontSize: '11px', fontWeight: '600', verticalAlign: '1px',
  },
  '&.cm-focused': { outline: 'none' },
});

function extensions(): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    drawSelection(),
    history(),
    search({ top: true }),
    highlightSelectionMatches(),
    gcodeLang,
    syntaxHighlighting(highlight),
    lintGutter(),
    playLineField,
    notesField,
    fieldPlugin,
    codeHover,
    theme,
    EditorState.readOnly.of(!!props.readonly),
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => { emit('save'); return true; } },
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      // Tab/Umschalt+Tab: zwischen den Eingabefeldern „??“ springen, sonst einrücken
      { key: 'Tab', run: (v) => jumpField(v, 1) },
      { key: 'Shift-Tab', run: (v) => jumpField(v, -1) },
      indentWithTab,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) {
        lastEmitted = u.state.doc.toString();
        emit('update:modelValue', lastEmitted);
      }
      if (u.selectionSet || u.docChanged) {
        emit('cursorLine', u.state.doc.lineAt(u.state.selection.main.head).number - 1);
      }
    }),
  ];
}

function pushDiagnostics() {
  if (!view) return;
  const doc = view.state.doc;
  const list: CmDiagnostic[] = [];
  for (const d of props.diagnostics) {
    if (d.line >= doc.lines) continue;
    const line = doc.line(d.line + 1);
    const from = d.from !== undefined ? Math.min(line.from + d.from, line.to) : line.from;
    const to = d.to !== undefined ? Math.min(line.from + d.to, line.to) : line.to;
    list.push({ from, to: Math.max(to, from), severity: d.severity, message: d.message });
  }
  view.dispatch(setDiagnostics(view.state, list));
}

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    state: EditorState.create({ doc: props.modelValue, extensions: extensions() }),
  });
  pushDiagnostics();
});
onBeforeUnmount(() => view?.destroy());

watch(() => props.modelValue, (v) => {
  // Nur Änderungen von außen übernehmen (z. B. Revision laden)
  if (!view || v === lastEmitted) return;
  lastEmitted = v;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
});
watch(() => props.diagnostics, pushDiagnostics);
watch(() => props.playLine, (line) => {
  if (!view) return;
  const effects: StateEffect<unknown>[] = [setPlayLine.of(line)];
  if (line >= 0 && line < view.state.doc.lines) {
    effects.push(EditorView.scrollIntoView(view.state.doc.line(line + 1).from, { y: 'center' }));
  }
  view.dispatch({ effects });
});

// --- Von außen aufrufbar
function gotoLine(line: number) {
  if (!view || line < 0 || line >= view.state.doc.lines) return;
  const l = view.state.doc.line(line + 1);
  view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  view.focus();
}

/** Text als ganze Zeilen nach der Cursorzeile einfügen; notes = Notizen zu „??“-Feldern (Stelle im Text) */
function insertAtCursor(text: string, notes: { offset: number; note: string }[] = []) {
  if (!view) return;
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.head);
  // Bausteine immer als ganze Zeilen nach der aktuellen Zeile einfügen
  const prefix = line.length ? '\n' : '';
  const insert = prefix + text.replace(/\n$/, '');
  const at = line.length ? line.to : line.from;
  const base = at + prefix.length;
  view.dispatch({
    changes: { from: at, insert },
    selection: { anchor: at + insert.length },
    effects: notes.length ? addNotes.of(notes.map((n) => ({ pos: base + n.offset, note: n.note }))) : [],
    scrollIntoView: true,
  });
  // Eingabefelder im eingefügten Baustein: das erste gleich markieren
  if (insert.includes('??')) jumpField(view, 1, at);
  view.focus();
}

/** Ganzen Text ersetzen, aber rückgängig machbar (z. B. Satznummern) */
function replaceAll(text: string) {
  if (!view) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  view.focus();
}

function focus() {
  view?.focus();
}

/** Markierter Text, auf ganze Zeilen erweitert ('' ohne Markierung) */
function selectedLines(): string {
  if (!view) return '';
  const sel = view.state.selection.main;
  if (sel.empty) return '';
  const doc = view.state.doc;
  const from = doc.lineAt(sel.from).from;
  const toLine = doc.lineAt(sel.to);
  const to = sel.to === toLine.from && sel.to > sel.from ? toLine.from - 1 : toLine.to;
  return doc.sliceString(from, Math.max(from, to));
}

defineExpose({ gotoLine, insertAtCursor, replaceAll, focus, selectedLines });
</script>

<template>
  <div ref="host" class="h-full w-full overflow-hidden"></div>
</template>
