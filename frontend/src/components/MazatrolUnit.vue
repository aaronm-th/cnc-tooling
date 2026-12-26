<script setup lang="ts">
// Eine Mazatrol-Einheit: Kopfzeile (Unit-Daten), Werkzeugsequenz (SNo.) und Formsequenz (FIG)
import { computed, nextTick, ref } from 'vue';
import { ArrowDown, ArrowUp, Copy, MessageSquare, Plus, Trash2, X } from 'lucide-vue-next';
import { columnsFor, emptyRow, shapeColumnsFor, unitDef, unitTitle, type MzColumn, type MzKind, type MzLang, type MzRow, type MzUnit } from '../lib/mazatrol';

const props = withDefaults(defineProps<{ unit: MzUnit; index: number; count: number; kind: MzKind; lang?: MzLang }>(), { lang: 'en' });
const emit = defineEmits<{
  (e: 'move', dir: -1 | 1): void;
  (e: 'duplicate'): void;
  (e: 'remove'): void;
  (e: 'add-after'): void;
}>();

const def = computed(() => unitDef(props.kind, props.unit.type));
const paramCols = computed(() => columnsFor(def.value.params, [props.unit.params], props.lang));
const toolCols = computed(() => columnsFor(def.value.tools, props.unit.tools, props.lang));
const shapeCols = computed(() => shapeColumnsFor(def.value, props.unit.shapes, props.lang));
const showNote = ref(!!props.unit.note);
const root = ref<HTMLElement | null>(null);
const uid = `u${Math.random().toString(36).slice(2, 8)}`;

function listId(section: string, col: MzColumn) {
  return col.options?.length ? `${uid}-${section}-${col.key}` : undefined;
}

// Breite in px: Eingabeschrift ist 13 px Monospace (~8 px je Zeichen) plus Innenabstand
function width(col: MzColumn) {
  return `${Math.max(col.w ?? 7, col.label.length) * 8 + 16}px`;
}

async function addRow(section: 'tools' | 'shapes', after?: number) {
  const cols = section === 'tools' ? toolCols.value : shapeCols.value;
  const rows = props.unit[section];
  const at = after === undefined ? rows.length : after + 1;
  rows.splice(at, 0, emptyRow(cols));
  await nextTick();
  root.value?.querySelector<HTMLInputElement>(`[data-cell="${section}-${at}-0"]`)?.focus();
}

function removeRow(section: 'tools' | 'shapes', i: number) {
  props.unit[section].splice(i, 1);
}

/** Enter in einer Zeile: nächste Zeile (bei Bedarf neu anlegen) */
function onEnter(section: 'tools' | 'shapes', i: number, e: KeyboardEvent) {
  e.preventDefault();
  const rows: MzRow[] = props.unit[section];
  if (i === rows.length - 1) addRow(section);
  else root.value?.querySelector<HTMLInputElement>(`[data-cell="${section}-${i + 1}-0"]`)?.focus();
}

const hasContent = computed(() => props.unit.tools.length + props.unit.shapes.length > 0);
</script>

<template>
  <div ref="root" class="card overflow-hidden scroll-mt-16" :id="`unit-${unit.id}`">
    <!-- Kopf -->
    <div class="flex items-center gap-2 px-3 py-1.5 bg-slate-800 text-white">
      <span class="font-mono text-xs text-slate-400">UNo.</span>
      <span class="font-mono font-bold w-6">{{ index + 1 }}</span>
      <span class="font-mono font-bold tracking-wide">{{ unitTitle(kind, unit, lang) }}</span>
      <span class="text-xs text-slate-400 truncate hidden sm:inline">{{ def.desc }}</span>
      <div class="ml-auto flex items-center gap-0.5">
        <button class="unit-btn" :class="{ 'text-amber-300': unit.note }" title="Hinweis für den Werker" @click="showNote = !showNote"><MessageSquare class="h-3.5 w-3.5" /></button>
        <button class="unit-btn" title="Einheit danach einfügen" @click="emit('add-after')"><Plus class="h-3.5 w-3.5" /></button>
        <button class="unit-btn" :disabled="index === 0" title="Nach oben" @click="emit('move', -1)"><ArrowUp class="h-3.5 w-3.5" /></button>
        <button class="unit-btn" :disabled="index === count - 1" title="Nach unten" @click="emit('move', 1)"><ArrowDown class="h-3.5 w-3.5" /></button>
        <button class="unit-btn" title="Einheit duplizieren" @click="emit('duplicate')"><Copy class="h-3.5 w-3.5" /></button>
        <button class="unit-btn hover:!text-rose-300" title="Einheit löschen" @click="emit('remove')"><Trash2 class="h-3.5 w-3.5" /></button>
      </div>
    </div>

    <div class="overflow-x-auto">
      <!-- Einheiten-Daten -->
      <table v-if="paramCols.length" class="mz-table">
        <thead>
          <tr><th v-for="col in paramCols" :key="col.key" :title="col.hint" :style="{ width: width(col) }">{{ col.label }}</th></tr>
        </thead>
        <tbody>
          <tr>
            <td v-for="col in paramCols" :key="col.key">
              <input v-model="unit.params[col.key]" class="mz-cell" :list="listId('p', col)" :title="col.hint" spellcheck="false" />
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Werkzeugsequenz -->
      <template v-if="def.tools || unit.tools.length">
        <table class="mz-table border-t-2 border-slate-200">
          <thead>
            <tr>
              <th class="!w-11 text-sky-800">SNo.</th>
              <th v-for="col in toolCols" :key="col.key" :title="col.hint" :style="{ width: width(col) }">{{ col.label }}</th>
              <th class="!w-7"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in unit.tools" :key="i" class="group">
              <td class="text-center font-mono text-xs text-sky-800 font-bold bg-sky-50/60">{{ i + 1 }}</td>
              <td v-for="(col, k) in toolCols" :key="col.key">
                <input
                  v-model="row[col.key]" class="mz-cell" :list="listId('t', col)" :title="col.hint" spellcheck="false"
                  :data-cell="`tools-${i}-${k}`" @keydown.enter="onEnter('tools', i, $event)"
                />
              </td>
              <td class="text-center">
                <button class="row-btn" title="Zeile löschen" @click="removeRow('tools', i)"><X class="h-3.5 w-3.5" /></button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="add-row" @click="addRow('tools')"><Plus class="h-3 w-3" /> Werkzeug (SNo.)</button>
      </template>

      <!-- Formsequenz -->
      <template v-if="def.shapes || unit.shapes.length">
        <table class="mz-table border-t-2 border-slate-200">
          <thead>
            <tr>
              <th class="!w-11 text-emerald-800">{{ unit.type === 'MANUAL' ? 'Satz' : 'FIG' }}</th>
              <th v-for="col in shapeCols" :key="col.key" :title="col.hint" :style="{ width: width(col) }" :class="col.key === 'BLOCK' ? 'text-left' : ''">{{ col.label }}</th>
              <th class="!w-7"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in unit.shapes" :key="i" class="group">
              <td class="text-center font-mono text-xs text-emerald-800 font-bold bg-emerald-50/60">{{ i + 1 }}</td>
              <td v-for="(col, k) in shapeCols" :key="col.key">
                <input
                  v-model="row[col.key]" class="mz-cell" :class="col.key === 'BLOCK' ? '!text-left' : ''" :list="listId('s', col)" :title="col.hint" spellcheck="false"
                  :data-cell="`shapes-${i}-${k}`" @keydown.enter="onEnter('shapes', i, $event)"
                />
              </td>
              <td class="text-center">
                <button class="row-btn" title="Zeile löschen" @click="removeRow('shapes', i)"><X class="h-3.5 w-3.5" /></button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="add-row" @click="addRow('shapes')"><Plus class="h-3 w-3" /> {{ unit.type === 'MANUAL' ? 'Satz' : 'Formelement (FIG)' }}</button>
      </template>
      <p v-if="!paramCols.length && !hasContent && !def.tools && !def.shapes" class="px-3 py-2 text-xs text-slate-400">Keine Eingaben in dieser Einheit.</p>
    </div>

    <div v-if="showNote" class="px-3 pb-2 pt-1 border-t border-slate-100">
      <textarea v-model="unit.note" rows="2" class="input !text-xs" placeholder="Hinweis für den Werker, z. B. „Spannlänge 45 mm“, „Werkzeug vorher vermessen“"></textarea>
    </div>

    <!-- Vorschläge für Eingabefelder -->
    <template v-for="[section, cols] in ([['p', paramCols], ['t', toolCols], ['s', shapeCols]] as const)" :key="section">
      <datalist v-for="col in cols.filter((x) => x.options?.length)" :id="listId(section, col)" :key="col.key">
        <option v-for="o in col.options" :key="o" :value="o" />
      </datalist>
    </template>
  </div>
</template>

<style scoped>
@reference "../index.css";
.mz-table {
  @apply text-xs border-collapse;
  table-layout: fixed;
}
.mz-table th {
  @apply bg-slate-100 text-slate-600 font-mono font-semibold text-[11px] px-1 py-1 border border-slate-200 text-center whitespace-nowrap;
}
.mz-table td {
  @apply border border-slate-200 p-0;
}
.mz-cell {
  @apply w-full font-mono text-[13px] text-slate-900 px-1.5 py-1 text-center bg-transparent outline-none
         focus:bg-amber-50 focus:ring-2 focus:ring-inset focus:ring-sky-500;
}
.mz-cell::-webkit-calendar-picker-indicator {
  display: none !important;
}
.unit-btn {
  @apply p-1 rounded text-slate-300 hover:text-white hover:bg-slate-700 cursor-pointer disabled:opacity-30 disabled:pointer-events-none;
}
.row-btn {
  @apply p-0.5 rounded text-slate-300 hover:text-rose-600 cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100;
}
.add-row {
  @apply flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-sky-700 px-2 py-1 cursor-pointer;
}
</style>
