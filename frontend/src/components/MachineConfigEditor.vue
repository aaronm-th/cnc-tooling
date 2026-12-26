<script setup lang="ts">
// Achsen, Ausstattung und G-/M-Code-Tabelle einer Maschine. Bearbeitet das übergebene Formular direkt.
import { computed, nextTick, ref } from 'vue';
import { ArrowDownUp, Plus, Search, Trash2 } from 'lucide-vue-next';
import type { MachineData } from '../types';
import {
  AXIS_PRESETS, AXIS_ROLES, CODE_ADDONS, CODE_PRESETS, EFFECTS, EFFECT_GROUPS, SIMULATED_EFFECTS,
  codeKey, emptyFeatures, mergeCodes, sortCodes, type AxisRole,
} from '../lib/gcode/machine';

const props = defineProps<{ form: MachineData; section: 'axes' | 'codes' }>();
const f = props.form;

/** Spindelwahl eines Codes: leer = wählt keine Spindel (Feld fällt weg, damit die Tabelle schlank bleibt) */
function setSpindle(c: MachineData['codes'][number], v: string) {
  if (v === 'main' || v === 'sub') c.spindle = v;
  else delete c.spindle;
}

// ---------------------------------------------------------------- Achsen
const axisPresets = computed(() => AXIS_PRESETS.filter((p) => p.kind === f.kind));

function applyAxisPreset(id: string) {
  const p = AXIS_PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (f.axes.length && !confirm(`Achsen durch „${p.label}“ ersetzen?`)) return;
  f.axes.splice(0, f.axes.length, ...p.axes.map((a) => ({ ...a })));
  f.features = { ...emptyFeatures(), channels: f.features.channels ?? 1, ...p.features };
}

function addAxis() {
  const used = new Set(f.axes.map((a) => a.letter));
  const letter = ['X', 'Z', 'Y', 'C', 'B', 'A', 'W', 'V', 'U'].find((l) => !used.has(l)) ?? '';
  const role: AxisRole = letter === 'X' ? 'x' : letter === 'Y' ? 'y' : letter === 'Z' ? 'z' : letter === 'C' ? 'c_main' : 'linear';
  f.axes.push({ letter, name: '', role, min: null, max: null });
}

const axisProblems = computed(() => {
  const out: Record<number, string> = {};
  const seen = new Map<string, number>();
  f.axes.forEach((a, i) => {
    const l = a.letter.toUpperCase();
    if (!/^[A-Z]$/.test(l)) out[i] = 'Ein Buchstabe';
    else if (['G', 'M', 'N', 'O', 'F', 'S', 'T'].includes(l)) out[i] = `${l} ist keine Achsadresse`;
    else if (seen.has(l)) out[i] = 'doppelt';
    else if (a.min !== null && a.max !== null && a.min > a.max) out[i] = 'Min > Max';
    seen.set(l, i);
  });
  return out;
});

/** Leeres Zahlenfeld = keine Grenze */
function setLimit(i: number, key: 'min' | 'max', v: string) {
  const n = v.trim() === '' ? null : Number(v.replace(',', '.'));
  f.axes[i][key] = n === null || Number.isNaN(n) ? null : n;
}

const FEATURES: { key: 'y_axis' | 'c_axis' | 'live_tools' | 'sub_spindle' | 'c_axis_sub' | 'b_axis'; label: string; lathe?: boolean }[] = [
  { key: 'y_axis', label: 'Y-Achse' },
  { key: 'c_axis', label: 'C-Achse (Hauptspindel als Rundachse)', lathe: true },
  { key: 'live_tools', label: 'Angetriebene Werkzeuge', lathe: true },
  { key: 'sub_spindle', label: 'Gegenspindel', lathe: true },
  { key: 'c_axis_sub', label: 'Gegenspindel als C-Achse', lathe: true },
  { key: 'b_axis', label: 'Schwenkkopf / 5-Achs-Bearbeitung' },
];

// ---------------------------------------------------------------- Codes
const codePresets = computed(() => CODE_PRESETS.filter((p) => p.kind === f.kind));
const addons = computed(() => CODE_ADDONS.filter((a) => !a.kind || a.kind === f.kind));
const filter = ref('');
const info = ref('');

function flash(text: string) {
  info.value = text;
  setTimeout(() => (info.value = ''), 3000);
}

function applyCodePreset(id: string) {
  const p = CODE_PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (f.codes.length && !confirm(`Code-Tabelle durch „${p.label}“ ersetzen? Eigene Einträge gehen verloren.`)) return;
  f.codes.splice(0, f.codes.length, ...p.codes(f.lathe_system));
  sortCodes(f.codes);
  flash(`${f.codes.length} Codes übernommen`);
}

function addAddon(id: string) {
  const a = CODE_ADDONS.find((x) => x.id === id);
  if (!a) return;
  const n = mergeCodes(f.codes, a.codes);
  flash(n ? `${n} Codes ergänzt – Nummern bitte mit dem Maschinenhandbuch abgleichen` : 'Alle Codes waren schon vorhanden');
}

const tableEl = ref<HTMLElement | null>(null);
async function addCode() {
  filter.value = '';
  f.codes.push({ code: '', text: '', effect: 'info' });
  await nextTick();
  const inputs = tableEl.value?.querySelectorAll<HTMLInputElement>('input[data-code]');
  inputs?.[inputs.length - 1]?.focus();
}

function removeCode(i: number) {
  f.codes.splice(i, 1);
}

const rows = computed(() => {
  const q = filter.value.trim().toLowerCase();
  const list = f.codes.map((c, i) => ({ c, i }));
  if (!q) return list;
  return list.filter(({ c }) => c.code.toLowerCase().includes(q) || codeKey(c.code).toLowerCase().includes(q)
    || c.text.toLowerCase().includes(q) || EFFECTS[c.effect].toLowerCase().includes(q));
});

const codeProblems = computed(() => {
  const out: Record<number, string> = {};
  const seen = new Set<string>();
  f.codes.forEach((c, i) => {
    const k = codeKey(c.code);
    if (!/^[GM]\d{1,4}(\.\d{1,2})?$/.test(k)) out[i] = 'z. B. M13 oder G12.1';
    else if (seen.has(k)) out[i] = 'doppelt';
    seen.add(k);
  });
  return out;
});
</script>

<template>
  <!-- Achsen & Ausstattung -->
  <div v-if="section === 'axes'" class="space-y-4">
    <div class="flex flex-wrap items-end gap-2">
      <p class="text-xs text-slate-500 mr-auto max-w-xl">
        Ist die Tabelle gefüllt, meldet der Editor Achsbuchstaben, die es an der Maschine nicht gibt, und Werte außerhalb des Bereichs.
        Bereiche gelten für die Werte im Programm (Drehen: X im Durchmesser). Leer = keine Prüfung.
      </p>
      <select class="input !w-auto !py-1.5 text-sm" value="" @change="applyAxisPreset(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
        <option value="" disabled>Vorlage übernehmen …</option>
        <option v-for="p in axisPresets" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
    </div>

    <div class="overflow-x-auto">
      <table class="cfg w-full text-sm min-w-[36rem]">
        <thead class="text-[11px] text-slate-500 uppercase tracking-wide text-left">
          <tr><th class="w-20">Adresse</th><th>Bezeichnung</th><th class="w-64">Art</th><th class="w-24">min</th><th class="w-24">max</th><th class="w-10"></th></tr>
        </thead>
        <tbody>
          <tr v-for="(a, i) in f.axes" :key="i" class="border-t border-slate-100 align-top">
            <td>
              <input v-model="a.letter" class="input !py-1 font-mono font-bold uppercase text-center" maxlength="1" :class="axisProblems[i] ? '!border-rose-400' : ''" @input="a.letter = a.letter.toUpperCase()" />
              <div v-if="axisProblems[i]" class="text-[11px] text-rose-600">{{ axisProblems[i] }}</div>
            </td>
            <td><input v-model="a.name" class="input !py-1" maxlength="100" placeholder="z. B. Gegenspindel längs" /></td>
            <td>
              <select v-model="a.role" class="input !py-1">
                <option v-for="(l, k) in AXIS_ROLES" :key="k" :value="k">{{ l }}</option>
              </select>
            </td>
            <td><input :value="a.min ?? ''" class="input !py-1 tabular-nums" inputmode="decimal" placeholder="–" @change="setLimit(i, 'min', ($event.target as HTMLInputElement).value)" /></td>
            <td><input :value="a.max ?? ''" class="input !py-1 tabular-nums" inputmode="decimal" placeholder="–" @change="setLimit(i, 'max', ($event.target as HTMLInputElement).value)" /></td>
            <td class="text-right"><button type="button" class="btn-ghost !p-1 hover:!text-rose-600" title="Achse entfernen" @click="f.axes.splice(i, 1)"><Trash2 class="h-4 w-4" /></button></td>
          </tr>
          <tr v-if="!f.axes.length"><td colspan="6" class="py-3 text-center text-slate-500">Keine Achsen hinterlegt – Achsbuchstaben werden nicht geprüft.</td></tr>
        </tbody>
      </table>
    </div>
    <button type="button" class="btn-secondary !py-1 !text-xs" @click="addAxis"><Plus class="h-3.5 w-3.5" /> Achse</button>

    <div class="border-t border-slate-100 pt-3">
      <div class="label">Ausstattung</div>
      <div class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <template v-for="x in FEATURES" :key="x.key">
          <label v-if="!x.lathe || f.kind === 'lathe'" class="flex items-center gap-2 cursor-pointer">
            <input v-model="f.features[x.key]" type="checkbox" class="h-4 w-4 accent-sky-600" /> {{ x.label }}
          </label>
        </template>
        <label
          v-if="f.kind === 'lathe' && f.features.sub_spindle" class="flex items-center gap-2 cursor-pointer"
          title="An: Rückseite wird wie an der Hauptspindel programmiert (Z0 an der Stirnseite, Z- zum Futter). Aus: Z+ zeigt zum Gegenspindelfutter."
        >
          <input v-model="f.features.sub_z_mirror" type="checkbox" class="h-4 w-4 accent-sky-600" /> Gegenspindel: Z gespiegelt programmiert
        </label>
        <label
          v-if="f.kind === 'mill'" class="flex items-center gap-2 cursor-pointer"
          title="Ältere Steuerungen wechseln schon mit T1 ein, ohne M6. Ohne Haken erkennt die Simulation das an Programmen ganz ohne M6 selbst."
        >
          <input v-model="f.features.tool_change_on_t" type="checkbox" class="h-4 w-4 accent-sky-600" /> Werkzeugwechsel direkt mit T (ohne M6)
        </label>
        <label class="flex items-center gap-2">
          Kanäle / Revolver
          <select v-model.number="f.features.channels" class="input !w-16 !py-0.5"><option v-for="n in 4" :key="n" :value="n">{{ n }}</option></select>
        </label>
      </div>
      <p class="text-[11px] text-slate-500 mt-1.5">
        Welche Achse C-Achse bzw. Gegenspindel ist, ergibt sich aus der Art der Achse oben; die Umschaltung auf die Gegenspindel aus der
        Spalte „Spindel“ der Code-Tabelle (z. B. G55 = Gegenspindel) oder einem M-Code mit der Wirkung „Gegenspindel wählen“.
      </p>
    </div>
  </div>

  <!-- G-/M-Codes -->
  <div v-else class="space-y-3">
    <p class="text-xs text-slate-500 max-w-3xl">
      Was jeder Code an dieser Maschine bedeutet. Die Beschreibung erscheint im Editor beim Überfahren, die Wirkung nutzt die Prüfung
      (z. B. Spindel ein, Programmende). Codes, die hier fehlen, meldet der Editor als Warnung. Leere Tabelle = eingebaute Fanuc/ISO-Kurzreferenz.
      Zyklen wie G71 oder G76 bleiben fest eingebaut.
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <select class="input !w-auto !py-1.5 text-sm" value="" @change="applyCodePreset(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
        <option value="" disabled>Vorbelegen mit …</option>
        <option v-for="p in codePresets" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
      <select class="input !w-auto !py-1.5 text-sm" value="" @change="addAddon(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
        <option value="" disabled>Beispiel-Codes ergänzen …</option>
        <option v-for="a in addons" :key="a.id" :value="a.id">{{ a.label }}</option>
      </select>
      <div class="relative">
        <Search class="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
        <input v-model="filter" class="input !py-1.5 !pl-7 !w-44 text-sm" placeholder="Suchen" />
      </div>
      <span class="text-xs text-slate-500">{{ f.codes.length }} Codes</span>
      <span v-if="info" class="text-xs text-emerald-700">{{ info }}</span>
      <button type="button" class="btn-ghost !py-1 !text-xs ml-auto" title="Nach Code sortieren" @click="sortCodes(f.codes)"><ArrowDownUp class="h-3.5 w-3.5" /> Sortieren</button>
    </div>

    <div ref="tableEl" class="overflow-auto max-h-[32rem] border border-slate-100 rounded-lg">
      <table class="cfg w-full text-sm min-w-[40rem]">
        <thead class="text-[11px] text-slate-500 uppercase tracking-wide text-left sticky top-0 bg-white z-10">
          <tr>
            <th class="w-24">Code</th><th>Beschreibung</th><th class="w-72">Wirkung</th>
            <th v-if="f.kind === 'lathe'" class="w-28" title="Code wählt die Spindel, auf die sich die folgenden Sätze beziehen – z. B. G54 = Hauptspindel, G55 = Gegenspindel">Spindel</th>
            <th class="w-10"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ c, i } in rows" :key="i" class="border-t border-slate-100 align-top">
            <td>
              <input
                v-model="c.code" data-code class="input !py-1 font-mono font-bold uppercase" maxlength="8"
                :class="codeProblems[i] ? '!border-rose-400' : ''" placeholder="M13"
              />
              <div v-if="codeProblems[i]" class="text-[11px] text-rose-600">{{ codeProblems[i] }}</div>
            </td>
            <td><input v-model="c.text" class="input !py-1" maxlength="300" placeholder="Was macht der Code an dieser Maschine?" /></td>
            <td>
              <select v-model="c.effect" class="input !py-1" :class="SIMULATED_EFFECTS.has(c.effect) ? '' : 'text-slate-600'">
                <optgroup v-for="g in EFFECT_GROUPS" :key="g.label" :label="g.label">
                  <option v-for="e in g.effects" :key="e" :value="e">{{ EFFECTS[e] }}</option>
                </optgroup>
              </select>
            </td>
            <td v-if="f.kind === 'lathe'">
              <select
                class="input !py-1" :class="c.spindle ? '' : 'text-slate-400'" :value="c.spindle ?? ''"
                @change="setSpindle(c, ($event.target as HTMLSelectElement).value)"
              >
                <option value="">–</option>
                <option value="main">Hauptspindel</option>
                <option value="sub">Gegenspindel</option>
              </select>
            </td>
            <td class="text-right"><button type="button" class="btn-ghost !p-1 hover:!text-rose-600" title="Code entfernen" @click="removeCode(i)"><Trash2 class="h-4 w-4" /></button></td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="5" class="py-4 text-center text-slate-500">
              {{ f.codes.length ? 'Kein Treffer.' : 'Noch keine Tabelle – oben eine Steuerung zum Vorbelegen wählen.' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button type="button" class="btn-secondary !py-1 !text-xs" @click="addCode"><Plus class="h-3.5 w-3.5" /> Code</button>
  </div>
</template>

<style scoped>
.cfg th, .cfg td { padding: 0.25rem 0.3rem; }
</style>
