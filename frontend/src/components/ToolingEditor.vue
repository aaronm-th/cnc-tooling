<script setup lang="ts">
// Rüstplan eines Programms: welches Werkzeug sitzt auf welchem Platz
import { computed, onMounted, ref, watch } from 'vue';
import { Check, ClipboardCopy, Eraser, FileSearch, Library, Pencil, Plus, Trash2, Warehouse, X } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadCatalog, session } from '../stores/session';
import type { CatalogTool, Machine, ToolSlot, ToolingSource } from '../types';
import type { ToolUse } from '../lib/gcode/types';
import {
  applyTool, baseSlots, emptySlot, slotLabel, slotOffset, slotsFromProgram, suggestCatalog, toolCalls, unusedSlots,
} from '../lib/tooling';
import { TOOL_KINDS, formatDateTime, formatDuration, toolFieldHelp, toolFieldHints, toolKindSize } from '../utils';
import OptionalNumber from './OptionalNumber.vue';
import CatalogSelect from './CatalogSelect.vue';
import Modal from './Modal.vue';

const props = defineProps<{
  modelValue: ToolSlot[];
  code: string;
  lathe: boolean;
  machine: Machine | null;
  programId: number;
  uses: ToolUse[];
}>();
const emit = defineEmits<{ 'update:modelValue': [ToolSlot[]]; goto: [number] }>();

const message = ref('');
const error = ref('');
onMounted(() => loadCatalog().catch(() => {}));

const slots = computed(() => props.modelValue);
const useByNumber = computed(() => new Map(props.uses.map((u) => [u.number, u])));
/** Aufgerufene Werkzeuge ohne Platz im Rüstplan */
const missing = computed(() => props.uses.filter((u) => !slots.value.some((s) => s.number === u.number)));
const unused = computed(() => slots.value.filter((s) => !useByNumber.value.has(s.number)).map((s) => s.number));

function set(list: ToolSlot[]) {
  emit('update:modelValue', [...list].sort((a, b) => a.number - b.number));
}

function describe(s: ToolSlot) {
  return [toolKindSize(s), s.holder]
    .filter(Boolean).join(' · ');
}

// --- Aus Programm übernehmen
function fromProgram() {
  error.value = '';
  const calls = toolCalls(props.code, props.lathe);
  if (!calls.length) {
    message.value = 'Das Programm ruft kein Werkzeug (T…) auf.';
    return;
  }
  const r = slotsFromProgram(slots.value, calls, session.catalog, props.machine?.tools ?? []);
  set(r.slots);
  const parts = [];
  if (r.added.length) parts.push(`${r.added.length} Platz/Plätze ergänzt (${r.added.map(slotLabel).join(', ')})`);
  else parts.push('Alle aufgerufenen Werkzeuge sind schon im Rüstplan');
  if (r.fromCatalog.length) parts.push(`${r.fromCatalog.map(slotLabel).join(', ')} aus dem Bestand vorgeschlagen – bitte prüfen`);
  message.value = parts.join('. ') + '.';
}

function loadBase() {
  const m = props.machine;
  if (!m?.tools.length) return;
  const base = baseSlots(m.tools, props.lathe);
  const taken = new Set(slots.value.map((s) => s.number));
  const add = base.filter((s) => !taken.has(s.number));
  set([...slots.value, ...add]);
  message.value = add.length
    ? `${add.length} Werkzeug(e) aus der Grundbelegung von ${m.name} ergänzt. Belegte Plätze wurden nicht verändert.`
    : 'Alle Plätze der Grundbelegung sind schon belegt.';
}

function removeUnused() {
  if (!confirm(`Nicht aufgerufene Plätze entfernen: ${unused.value.map(slotLabel).join(', ')}?`)) return;
  const drop = new Set(unused.value);
  set(slots.value.filter((s) => !drop.has(s.number)));
  message.value = '';
}

// --- Bearbeiten
const edit = ref<{ index: number; slot: ToolSlot } | null>(null);

function startEdit(index: number) {
  error.value = '';
  edit.value = { index, slot: { ...slots.value[index] } };
}

function addSlot(number?: number, offset: number | null = null) {
  error.value = '';
  const taken = new Set(slots.value.map((s) => s.number));
  let n = number ?? 1;
  while (number === undefined && taken.has(n)) n++;
  edit.value = { index: -1, slot: emptySlot(n, offset ?? (props.lathe ? n : null)) };
}

function pickCatalog(t: CatalogTool) {
  if (edit.value) edit.value.slot = applyTool(edit.value.slot, t);
}

function onNameInput() {
  // Freitext: Verknüpfung zum Bestand lösen, sobald der Name nicht mehr passt
  const s = edit.value?.slot;
  if (!s || s.catalog_id === null) return;
  const c = session.catalog.find((t) => t.id === s.catalog_id);
  if (!c || c.name !== s.name) s.catalog_id = null;
}

const suggestion = computed(() => {
  const s = edit.value?.slot;
  if (!s || s.catalog_id !== null || !s.name.trim()) return null;
  return suggestCatalog(s.name, session.catalog);
});

function applyEdit() {
  const e = edit.value!;
  const s = e.slot;
  if (!(s.number >= 0)) { error.value = 'Bitte einen Platz (T-Nummer) angeben.'; return; }
  if (slots.value.some((x, i) => x.number === s.number && i !== e.index)) {
    error.value = `${slotLabel(s.number)} ist im Rüstplan schon belegt.`;
    return;
  }
  s.name = s.name.trim();
  // leere Zahlenfelder (v-model.number liefert dann "") als 0 bzw. ohne Korrektur speichern
  s.diameter = Number(s.diameter) || 0;
  s.corner_radius = Number(s.corner_radius) || 0;
  if ((s.offset as unknown) === '') s.offset = null;
  const list = [...slots.value];
  if (e.index < 0) list.push(s);
  else list[e.index] = s;
  set(list);
  edit.value = null;
  error.value = '';
}

function removeSlot(index: number) {
  const list = [...slots.value];
  list.splice(index, 1);
  set(list);
  if (edit.value?.index === index) edit.value = null;
}

async function addToCatalog() {
  const s = edit.value?.slot;
  if (!s || !s.name.trim()) return;
  try {
    const t = await apiService.createCatalogTool({
      name: s.name.trim(), kind: s.kind, diameter: s.diameter, corner_radius: s.corner_radius, holder: s.holder,
      cutting_speed: 0, feed: 0, live: s.live, notes: '',
    });
    await loadCatalog(true);
    s.catalog_id = t.id;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// --- Von anderem Programm kopieren
const copyOpen = ref(false);
const copyQuery = ref('');
const copySameMachine = ref(true);
const sources = ref<ToolingSource[]>([]);
const sourcesLoading = ref(false);
const copyMode = ref<'replace' | 'merge'>('replace');
let searchTimer: ReturnType<typeof setTimeout> | undefined;

async function searchSources() {
  sourcesLoading.value = true;
  try {
    sources.value = await apiService.toolingSources({
      q: copyQuery.value.trim(), machine_id: copySameMachine.value ? props.machine?.id : null, exclude: props.programId,
    });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    sourcesLoading.value = false;
  }
}
watch([copyQuery, copySameMachine], () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchSources, 250);
});

function openCopy() {
  copyOpen.value = true;
  copySameMachine.value = !!props.machine;
  searchSources();
}

function copyFrom(src: ToolingSource) {
  const incoming = src.tooling.map((s) => ({ ...s }));
  if (copyMode.value === 'replace' || !slots.value.length) {
    set(incoming);
  } else {
    const taken = new Set(slots.value.map((s) => s.number));
    set([...slots.value, ...incoming.filter((s) => !taken.has(s.number))]);
  }
  message.value = `Rüstplan von O${src.number} ${src.name} (Auftrag ${src.order_number}) übernommen.`;
  copyOpen.value = false;
}
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center gap-1.5 mb-2">
      <button class="btn-secondary !py-1 !text-xs" title="Plätze aus den T-Wörtern im Code anlegen, Namen aus den Kommentaren" @click="fromProgram">
        <FileSearch class="h-3.5 w-3.5" /> Aus Programm übernehmen
      </button>
      <button v-if="machine?.tools.length" class="btn-secondary !py-1 !text-xs" :title="`Grundbelegung von ${machine.name} ergänzen`" @click="loadBase">
        <Warehouse class="h-3.5 w-3.5" /> Grundbelegung
      </button>
      <button class="btn-secondary !py-1 !text-xs" title="Rüstplan eines anderen Programms übernehmen, z. B. von einem ähnlichen Teil" @click="openCopy">
        <ClipboardCopy class="h-3.5 w-3.5" /> Kopieren von …
      </button>
      <button v-if="unused.length && uses.length" class="btn-ghost !py-1 !text-xs" title="Plätze entfernen, die das Programm nicht aufruft" @click="removeUnused">
        <Eraser class="h-3.5 w-3.5" /> Nicht aufgerufene entfernen
      </button>
      <button class="btn-ghost !py-1 !text-xs ml-auto" @click="addSlot()"><Plus class="h-3.5 w-3.5" /> Platz</button>
    </div>
    <p v-if="message" class="text-xs text-sky-800 bg-sky-50 border border-sky-100 rounded px-2 py-1 mb-2 flex items-start gap-2">
      <span class="flex-1">{{ message }}</span>
      <button class="text-sky-600 hover:text-sky-900" title="Ausblenden" @click="message = ''"><X class="h-3.5 w-3.5" /></button>
    </p>

    <table class="w-full text-sm">
      <thead class="text-[11px] text-slate-500 uppercase">
        <tr>
          <th class="text-left py-1 w-12">T</th>
          <th class="text-left w-12" :title="lathe ? 'Korrekturnummer (T0105 → 05)' : 'Längenkorrektur H / Radiuskorrektur D'">Korr.</th>
          <th class="text-left">Werkzeug</th>
          <th class="text-left hidden sm:table-cell">Notiz</th>
          <th class="text-right w-20">Schnitt</th>
          <th class="w-14"></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(s, i) in slots" :key="s.number">
          <tr class="border-t border-slate-100 hover:bg-slate-50 group" :class="{ 'bg-sky-50': edit?.index === i, 'text-slate-400': uses.length && !useByNumber.has(s.number) }">
            <td class="py-1 font-mono font-bold">
              <button class="hover:text-sky-700" :disabled="!useByNumber.has(s.number)" title="Zum ersten Aufruf springen" @click="emit('goto', useByNumber.get(s.number)!.firstLine)">{{ slotLabel(s.number) }}</button>
            </td>
            <td class="font-mono text-xs">{{ String(slotOffset(s)).padStart(2, '0') }}</td>
            <td class="py-1 cursor-pointer" @click="startEdit(i)">
              <span :class="s.name ? '' : 'italic text-slate-400'">{{ s.name || 'ohne Bezeichnung' }}</span>
              <span v-if="s.live && lathe" class="chip ml-1 !text-[10px] bg-violet-50 border-violet-200 text-violet-700">angetrieben</span>
              <span v-if="s.catalog_id" class="ml-1 text-slate-400" title="Aus dem Werkzeugbestand"><Library class="inline h-3 w-3" /></span>
              <div v-if="describe(s)" class="text-[11px] text-slate-500">{{ describe(s) }}</div>
              <div v-if="s.notes" class="text-[11px] text-slate-600 sm:hidden">{{ s.notes }}</div>
            </td>
            <td class="hidden sm:table-cell text-xs text-slate-600">{{ s.notes }}</td>
            <td class="text-right tabular-nums text-xs">
              <template v-if="useByNumber.has(s.number)">{{ formatDuration(useByNumber.get(s.number)!.cutTime) }}</template>
              <span v-else-if="uses.length" class="text-[11px]" title="Das Programm ruft diesen Platz nicht auf">–</span>
            </td>
            <td class="text-right whitespace-nowrap">
              <button class="btn-ghost !p-1" title="Bearbeiten" @click="startEdit(i)"><Pencil class="h-3.5 w-3.5" /></button>
              <button class="btn-ghost !p-1 hover:!text-rose-600" title="Platz entfernen" @click="removeSlot(i)"><Trash2 class="h-3.5 w-3.5" /></button>
            </td>
          </tr>
        </template>
        <tr v-for="u in missing" :key="'m' + u.number" class="border-t border-amber-100 bg-amber-50/60">
          <td class="py-1 font-mono font-bold text-amber-800">
            <button class="hover:underline" title="Zum Aufruf springen" @click="emit('goto', u.firstLine)">{{ slotLabel(u.number) }}</button>
          </td>
          <td></td>
          <td colspan="2" class="text-amber-800 text-xs">Im Programm aufgerufen (Zeile {{ u.firstLine + 1 }}), aber nicht im Rüstplan belegt</td>
          <td class="text-right tabular-nums text-xs">{{ formatDuration(u.cutTime) }}</td>
          <td class="text-right"><button class="btn-ghost !py-0.5 !text-xs" @click="addSlot(u.number)">belegen</button></td>
        </tr>
        <tr v-if="!slots.length && !missing.length && !edit">
          <td colspan="6" class="py-3 text-center text-slate-500 text-sm">
            Noch kein Rüstplan. „Aus Programm übernehmen“ legt die Plätze aus dem Code an.
          </td>
        </tr>
      </tbody>
    </table>

    <!-- Bearbeiten / Neu -->
    <form v-if="edit" class="mt-2 border border-sky-200 bg-sky-50/50 rounded-lg p-2.5 grid grid-cols-4 sm:grid-cols-8 gap-2" @submit.prevent="applyEdit">
      <label><span class="label">Platz T *</span><input v-model.number="edit.slot.number" type="number" min="0" max="9999" class="input font-mono" required /></label>
      <label>
        <span class="label">Korr.</span>
        <input
          :value="edit.slot.offset ?? ''" type="number" min="0" max="9999" class="input font-mono" :placeholder="String(edit.slot.number)" title="Korrekturnummer – leer: wie der Platz"
          @input="edit.slot.offset = ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value)"
        />
      </label>
      <label class="col-span-4 sm:col-span-4">
        <span class="label">Werkzeug <span v-if="edit.slot.catalog_id" class="normal-case text-sky-700">(aus dem Bestand)</span></span>
        <CatalogSelect v-model="edit.slot.name" :catalog="session.catalog" autofocus @pick="pickCatalog" @update:model-value="onNameInput" />
      </label>
      <label class="col-span-2">
        <span class="label">Art</span>
        <select v-model="edit.slot.kind" class="input"><option v-for="(l, k) in TOOL_KINDS" :key="k" :value="k">{{ l }}</option></select>
      </label>
      <label><span class="label">{{ toolFieldHints(edit.slot.kind).d.label }}</span><OptionalNumber v-model="edit.slot.diameter" v-bind="toolFieldHints(edit.slot.kind).d" /></label>
      <label><span class="label">{{ toolFieldHints(edit.slot.kind).r.label }}</span><OptionalNumber v-model="edit.slot.corner_radius" v-bind="toolFieldHints(edit.slot.kind).r" /></label>
      <label class="col-span-2"><span class="label">Halter / Platte</span><input v-model="edit.slot.holder" class="input" maxlength="150" /></label>
      <label v-if="lathe" class="col-span-2 flex items-center gap-2 text-sm pt-4">
        <input v-model="edit.slot.live" type="checkbox" class="h-4 w-4" /> angetriebener Halter
      </label>
      <p class="col-span-4 sm:col-span-8 -mt-1 text-xs text-slate-500">{{ toolFieldHelp(edit.slot.kind) }} * = Pflichtfeld</p>
      <label class="col-span-4 sm:col-span-8">
        <span class="label">Notiz (z. B. Ausspannlänge, Halterposition)</span>
        <input v-model="edit.slot.notes" class="input" maxlength="255" />
      </label>
      <div class="col-span-4 sm:col-span-8 flex flex-wrap items-center justify-end gap-2">
        <span v-if="error" class="text-sm text-rose-700 mr-auto">{{ error }}</span>
        <button v-else-if="suggestion" type="button" class="btn-ghost !py-1 !text-xs mr-auto text-sky-700" @click="pickCatalog(suggestion)">
          <Library class="h-3.5 w-3.5" /> Vorschlag aus dem Bestand: {{ suggestion.name }}
        </button>
        <button
          v-else-if="!edit.slot.catalog_id && edit.slot.name.trim()" type="button" class="btn-ghost !py-1 !text-xs mr-auto"
          title="Dieses Werkzeug in den Werkzeugbestand aufnehmen, damit es in anderen Rüstplänen auswählbar ist" @click="addToCatalog"
        >
          <Library class="h-3.5 w-3.5" /> In den Bestand aufnehmen
        </button>
        <button type="button" class="btn-secondary !py-1" @click="edit = null; error = ''"><X class="h-4 w-4" /> Abbrechen</button>
        <button type="submit" class="btn-primary !py-1"><Check class="h-4 w-4" /> Übernehmen</button>
      </div>
    </form>
    <p class="text-[11px] text-slate-400 mt-2">
      Der Rüstplan gehört zum Programm und wird mit „Speichern“ übernommen. Die Prüfung warnt bei nicht belegten Plätzen{{ lathe ? ' und bei angetriebenen Werkzeugen ohne angetriebenen Halter' : '' }}; Art und Ø steuern die Abtragsdarstellung.
    </p>

    <Modal v-if="copyOpen" title="Rüstplan kopieren von …" width="max-w-2xl" @close="copyOpen = false">
      <div class="flex flex-wrap gap-2 mb-3">
        <input v-model="copyQuery" class="input flex-1 min-w-48" placeholder="Programm, Auftrag, Teil oder Zeichnungsnr." autofocus />
        <label v-if="machine" class="flex items-center gap-1.5 text-sm text-slate-600">
          <input v-model="copySameMachine" type="checkbox" class="h-4 w-4" /> nur {{ machine.name }}
        </label>
      </div>
      <div v-if="slots.length" class="flex gap-3 text-sm text-slate-600 mb-2">
        <label class="flex items-center gap-1.5"><input v-model="copyMode" type="radio" value="replace" /> Rüstplan ersetzen</label>
        <label class="flex items-center gap-1.5"><input v-model="copyMode" type="radio" value="merge" /> nur freie Plätze ergänzen</label>
      </div>
      <div class="max-h-[50vh] overflow-auto -mx-1">
        <p v-if="sourcesLoading && !sources.length" class="text-sm text-slate-400 p-2">Suche …</p>
        <p v-else-if="!sources.length" class="text-sm text-slate-500 p-2">Kein Programm mit Rüstplan gefunden.</p>
        <button
          v-for="src in sources" :key="src.id" class="w-full text-left px-2 py-1.5 rounded hover:bg-sky-50 border-b border-slate-100"
          @click="copyFrom(src)"
        >
          <div class="text-sm">
            <span class="font-mono font-semibold">O{{ src.number }}</span> {{ src.name }}
            <span class="text-slate-500">· Auftrag {{ src.order_number }} {{ src.order_title }}</span>
          </div>
          <div class="text-[11px] text-slate-500">
            {{ src.machine?.name ?? 'keine Maschine' }}{{ src.part_number ? ` · Zeichnung ${src.part_number}` : '' }} · {{ formatDateTime(src.updated_at) }}
          </div>
          <div class="text-[11px] text-slate-600 truncate">
            {{ src.tooling.map((s) => `${slotLabel(s.number)} ${s.name}`).join(' · ') }}
          </div>
        </button>
      </div>
    </Modal>
  </div>
</template>
