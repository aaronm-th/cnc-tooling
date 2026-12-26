<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { Check, Copy, Download, Eye, EyeOff, Pencil, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-vue-next';
import MachineConfigEditor from '../components/MachineConfigEditor.vue';
import CatalogSelect from '../components/CatalogSelect.vue';
import {
  AXIS_PRESETS, CODE_PRESETS, codeKey, emptyFeatures, parseConfigFile, sortCodes, type MachineConfigFile,
} from '../lib/gcode/machine';
import { apiService, errorMessage } from '../services/api';
import { loadCatalog, loadMachines, session } from '../stores/session';
import type { CatalogTool, Machine, MachineData, Tool, ToolData } from '../types';
import { TOOL_KINDS, SIZE_REQUIRED_KINDS, toolSizeLabel } from '../utils';
import OptionalNumber from '../components/OptionalNumber.vue';
import MachineFtpSettings from '../components/ftp/MachineFtpSettings.vue';

const COLORS = ['#0ea5e9', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#14b8a6', '#64748b'];

const selectedId = ref<number | null>(null);
const form = reactive<MachineData>(emptyMachine());
const isNew = ref(false);
const error = ref('');
const saved = ref(false);
const selected = computed(() => session.machines.find((m) => m.id === selectedId.value) ?? null);

function emptyMachine(kind: 'lathe' | 'mill' = 'lathe'): MachineData {
  return {
    name: '', kind, control: '', location: '', diameter_mode: kind === 'lathe', lathe_system: 'A',
    decimal_point_check: true, rapid_rate: kind === 'lathe' ? 15000 : 20000, max_rpm: kind === 'lathe' ? 4000 : 10000, max_live_rpm: 0,
    file_extension: '.nc', crlf: true, template: '', notes: '', color: COLORS[session.machines.length % COLORS.length],
    ...defaultConfig(kind, 'A'),
  };
}

/** Neue Maschinen starten mit der einfachsten Achsvorlage und der Fanuc-Code-Tabelle */
function defaultConfig(kind: 'lathe' | 'mill', system: 'A' | 'B') {
  const axes = AXIS_PRESETS.find((p) => p.id === (kind === 'lathe' ? 'l2' : 'm3'))!;
  const codes = CODE_PRESETS.find((p) => p.id === (kind === 'lathe' ? 'fanuc_lathe' : 'fanuc_mill'))!.codes(system);
  sortCodes(codes);
  return { axes: axes.axes.map((a) => ({ ...a })), codes, features: { ...emptyFeatures(), ...axes.features } };
}

/** Tiefe Kopie, damit Änderungen im Formular nicht die geladene Maschinenliste verändern */
function cloneConfig(m: Pick<MachineData, 'axes' | 'codes' | 'features'>) {
  return {
    axes: (m.axes ?? []).map((a) => ({ ...a })),
    codes: (m.codes ?? []).map((c) => ({ ...c })),
    features: { ...emptyFeatures(), ...(m.features ?? {}) },
  };
}

type Section = 'base' | 'axes' | 'codes' | 'template' | 'tools' | 'ftp';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'base', label: 'Grunddaten' },
  { id: 'axes', label: 'Achsen & Ausstattung' },
  { id: 'codes', label: 'G-/M-Codes' },
  { id: 'template', label: 'Programmvorlage' },
  { id: 'tools', label: 'Werkzeuge' },
  { id: 'ftp', label: 'FTP' },
];
/** Werkzeuge und FTP hängen an einer gespeicherten Maschine und speichern selbst */
const OWN_SAVE: Section[] = ['tools', 'ftp'];
const visibleSections = computed(() => SECTIONS.filter((x) => selected.value || !OWN_SAVE.includes(x.id)));
const section = ref<Section>('base');
const sectionCount = computed<Record<Section, string>>(() => ({
  base: '', axes: form.axes.length ? String(form.axes.length) : '', codes: form.codes.length ? String(form.codes.length) : '', template: '',
  tools: selected.value?.tools.length ? String(selected.value.tools.length) : '', ftp: '',
}));

function select(m: Machine) {
  selectedId.value = m.id;
  isNew.value = false;
  error.value = '';
  saved.value = false;
  const { id, tools, program_count, updated_at, ...data } = m;
  void id; void tools; void program_count; void updated_at;
  Object.assign(form, data, cloneConfig(data));
  cancelTool();
}

function startNew(kind: 'lathe' | 'mill') {
  selectedId.value = null;
  isNew.value = true;
  error.value = '';
  Object.assign(form, emptyMachine(kind));
  section.value = 'base';
}

watch(() => form.kind, (k, old) => {
  if (isNew.value && old && k !== old) {
    form.diameter_mode = k === 'lathe';
    Object.assign(form, defaultConfig(k, form.lathe_system));
  }
});

// --- Konfiguration kopieren, exportieren, importieren
const others = computed(() => session.machines.filter((m) => m.id !== selectedId.value));
const importEl = ref<HTMLInputElement | null>(null);

function applyConfig(src: Pick<MachineData, 'axes' | 'codes' | 'features'>, from: string) {
  if ((form.axes.length || form.codes.length) && !confirm(`Achsen, Ausstattung und Code-Tabelle durch die von „${from}“ ersetzen?`)) return false;
  Object.assign(form, cloneConfig(src));
  return true;
}

function copyFrom(id: string) {
  const m = session.machines.find((x) => x.id === Number(id));
  if (!m) return;
  if (m.kind !== form.kind && !confirm(`„${m.name}“ ist eine ${m.kind === 'lathe' ? 'Dreh' : 'Fräs'}maschine. Trotzdem übernehmen?`)) return;
  if (applyConfig(m, m.name)) section.value = m.codes.length ? 'codes' : 'axes';
}

/** Ganze Maschine als Datei: Grunddaten, Achsen, Codes, Programmvorlage und Werkzeuge */
function exportConfig() {
  const tools = (selected.value?.tools ?? []).map((t) => ({
    number: t.number, name: t.name, kind: t.kind, diameter: t.diameter, corner_radius: t.corner_radius, holder: t.holder,
    cutting_speed: t.cutting_speed, feed: t.feed, notes: t.notes, live: t.live,
  }));
  const data: MachineConfigFile = {
    format: 'cnc-werkstatt-maschine', version: 2, name: form.name, kind: form.kind, control: form.control,
    machine: {
      location: form.location, diameter_mode: form.diameter_mode, lathe_system: form.lathe_system, decimal_point_check: form.decimal_point_check,
      rapid_rate: form.rapid_rate, max_rpm: form.max_rpm, max_live_rpm: form.max_live_rpm, file_extension: form.file_extension, crlf: form.crlf,
      template: form.template, notes: form.notes, color: form.color,
    },
    axes: form.axes,
    codes: form.codes.map(({ spindle, ...c }) => (spindle ? { ...c, spindle } : c)), // „spindle: null“ weglassen
    features: form.features, tools,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(form.name || 'maschine').replace(/[^\w\-äöüÄÖÜß ]+/g, '').trim() || 'maschine'}.maschine.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importConfig(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  error.value = '';
  try {
    const data = parseConfigFile(await file.text());
    if (data.kind !== form.kind && !confirm(`Die Datei ist für eine ${data.kind === 'lathe' ? 'Dreh' : 'Fräs'}maschine. Trotzdem übernehmen?`)) return;
    if (applyConfig(data, data.name || file.name)) {
      if (!form.control && data.control) form.control = data.control;
      section.value = 'codes';
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

// --- Ganze Maschine aus einer Datei anlegen
const machineImportEl = ref<HTMLInputElement | null>(null);
const importing = ref(false);

async function importMachine(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  error.value = '';
  importing.value = true;
  try {
    const d = parseConfigFile(await file.text());
    const base = emptyMachine(d.kind);
    let name = d.name.trim() || file.name.replace(/(\.maschine)?\.json$/i, '');
    if (session.machines.some((m) => m.name === name)) name += ' (Import)';
    const tools = d.tools ?? [];
    if (!confirm(`Maschine „${name}“ anlegen?\n\n${d.axes.length} Achsen · ${d.codes.length} Codes · ${tools.length} Werkzeuge`)) return;
    const m = await apiService.createMachine({
      ...base, ...(d.machine ?? {}), name, kind: d.kind, control: d.control, ...cloneConfig(d),
    });
    const failed: string[] = [];
    for (const t of tools) {
      try {
        await apiService.createTool(m.id, { ...t, catalog_id: null });
      } catch (err) {
        failed.push(`T${t.number} ${t.name}: ${errorMessage(err)}`);
      }
    }
    await loadMachines(true);
    const fresh = session.machines.find((x) => x.id === m.id);
    if (fresh) select(fresh);
    if (failed.length) error.value = `Maschine angelegt, aber nicht alle Werkzeuge übernommen:\n${failed.join('\n')}`;
  } catch (err) {
    error.value = err instanceof Error && !('response' in err) ? err.message : errorMessage(err);
  } finally {
    importing.value = false;
  }
}

/** Formularfehler vor dem Senden, damit der Nutzer im richtigen Abschnitt landet */
function checkConfig(): string {
  const letters = new Set<string>();
  for (const a of form.axes) {
    if (!/^[A-Z]$/.test(a.letter)) { section.value = 'axes'; return 'Jede Achse braucht einen Adressbuchstaben.'; }
    if (letters.has(a.letter)) { section.value = 'axes'; return `Achse ${a.letter} ist doppelt angelegt.`; }
    if (a.min !== null && a.max !== null && a.min > a.max) { section.value = 'axes'; return `Achse ${a.letter}: Minimum ist größer als Maximum.`; }
    letters.add(a.letter);
  }
  form.codes = form.codes.filter((c) => c.code.trim() || c.text.trim());
  const codes = new Set<string>();
  for (const c of form.codes) {
    const k = codeKey(c.code);
    if (!/^[GM]\d{1,4}(\.\d{1,2})?$/.test(k)) { section.value = 'codes'; return `„${c.code || c.text}“ ist kein gültiger G- oder M-Code.`; }
    if (codes.has(k)) { section.value = 'codes'; return `${k} steht doppelt in der Code-Tabelle.`; }
    codes.add(k);
  }
  sortCodes(form.codes);
  return '';
}

onMounted(async () => {
  await loadMachines(true);
  if (session.machines.length) select(session.machines[0]);
  else startNew('lathe');
});

async function saveMachine() {
  error.value = checkConfig();
  if (error.value) return;
  try {
    const m = isNew.value ? await apiService.createMachine({ ...form }) : await apiService.updateMachine(selectedId.value!, { ...form });
    await loadMachines(true);
    select(session.machines.find((x) => x.id === m.id)!);
    saved.value = true;
    setTimeout(() => (saved.value = false), 2000);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function deleteMachine() {
  const m = selected.value;
  if (!m) return;
  const msg = m.program_count
    ? `Maschine „${m.name}“ löschen? Ihre ${m.program_count} Programme bleiben erhalten, verlieren aber die Zuordnung. Die Werkzeugliste wird gelöscht.`
    : `Maschine „${m.name}“ mit Werkzeugliste löschen?`;
  if (!confirm(msg)) return;
  await apiService.deleteMachine(m.id);
  await loadMachines(true);
  if (session.machines.length) select(session.machines[0]);
  else startNew('lathe');
}

async function resetTemplate() {
  if (!selected.value) return;
  if (form.template.trim() && !confirm('Vorlage durch die Standardvorlage ersetzen?')) return;
  form.template = await apiService.defaultTemplate(selected.value.id);
}

// --- Werkzeuge
const toolEdit = ref<(ToolData & { id?: number }) | null>(null);
const toolError = ref('');
const addToCatalog = ref(true);

function newTool() {
  const used = new Set((selected.value?.tools ?? []).map((t) => t.number));
  let n = 1;
  while (used.has(n)) n++;
  toolError.value = '';
  toolEdit.value = {
    number: n, name: '', kind: form.kind === 'lathe' ? 'turning' : 'mill', diameter: 0, corner_radius: form.kind === 'lathe' ? 0.8 : 0,
    holder: '', cutting_speed: 0, feed: 0, notes: '', live: false, catalog_id: null,
  };
  loadCatalog().catch(() => {});
}

function pickTool(c: CatalogTool) {
  if (!toolEdit.value) return;
  Object.assign(toolEdit.value, {
    name: c.name, kind: c.kind, diameter: c.diameter, corner_radius: c.corner_radius, holder: c.holder,
    cutting_speed: c.cutting_speed, feed: c.feed, live: c.live, catalog_id: c.id,
  });
}

function onToolName() {
  const t = toolEdit.value;
  if (!t || t.catalog_id === null) return;
  if (session.catalog.find((c) => c.id === t.catalog_id)?.name !== t.name) t.catalog_id = null;
}

function editTool(t: Tool) {
  toolError.value = '';
  const { machine_id, ...data } = t;
  void machine_id;
  toolEdit.value = { ...data };
  loadCatalog().catch(() => {});
}

function cancelTool() {
  toolEdit.value = null;
  toolError.value = '';
}

async function saveTool() {
  const t = toolEdit.value!;
  toolError.value = '';
  try {
    const { id, ...data } = t;
    // Neue Werkzeuge landen auch im Werkzeugbestand, damit Rüstpläne sie finden
    if (data.catalog_id === null && addToCatalog.value) {
      const { number, ...rest } = data;
      void number;
      data.catalog_id = (await apiService.createCatalogTool({ ...rest, name: rest.name.trim() })).id;
      await loadCatalog(true);
    }
    if (id) await apiService.updateTool(id, data);
    else await apiService.createTool(selectedId.value!, data);
    await loadMachines(true);
    toolEdit.value = null;
  } catch (e) {
    toolError.value = errorMessage(e);
  }
}

async function deleteTool(t: Tool) {
  if (!confirm(`T${t.number} ${t.name} löschen?`)) return;
  await apiService.deleteTool(t.id);
  await loadMachines(true);
}

// Platzhalter der Programmvorlage – werden beim Anlegen eines Programms vom Server ersetzt (programs/service.py)
const PLACEHOLDERS: { key: string; text: string; example: string }[] = [
  { key: 'nummer', text: 'Programmnummer', example: '1001' },
  { key: 'name', text: 'Bezeichnung des Programms (Großbuchstaben)', example: 'OP10 DREHEN SEITE 1' },
  { key: 'auftrag', text: 'Auftragsnummer', example: '2026-014' },
  { key: 'teil', text: 'Teil aus dem Auftrag (Großbuchstaben)', example: 'WELLE GETRIEBE' },
  { key: 'teilenummer', text: 'Zeichnungsnummer aus dem Auftrag', example: 'Z-4711' },
  { key: 'kunde', text: 'Kunde aus dem Auftrag', example: 'Müller GmbH' },
  { key: 'material', text: 'Werkstoff aus dem Auftrag', example: 'C45' },
  { key: 'datum', text: 'Datum beim Anlegen', example: new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) },
  { key: 'bearbeiter', text: 'Name des angemeldeten Profils', example: 'Max Muster' },
  { key: 'kuerzel', text: 'Kürzel des angemeldeten Profils', example: 'MM' },
  { key: 'rohdurchmesser', text: 'Rohteil-Ø + 2 mm (Anfahrpunkt)', example: '62.' },
  { key: 'rohlaenge', text: 'Rohteillänge', example: '130.' },
];

const templateEl = ref<HTMLTextAreaElement | null>(null);
const showPreview = ref(false);

/** Platzhalter an der Cursorposition einfügen (ersetzt eine Markierung) */
function insertPlaceholder(key: string) {
  const el = templateEl.value;
  const text = `{${key}}`;
  if (!el) {
    form.template += text;
    return;
  }
  // Direkt im Textfeld einfügen: Cursor steht sofort hinter dem Platzhalter, Weitertippen geht nahtlos
  el.focus();
  el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
  form.template = el.value;
}

// Vorschau mit Beispielwerten – gleiche Regeln wie beim Anlegen
const preview = computed(() => {
  const values = Object.fromEntries(PLACEHOLDERS.map((p) => [p.key, p.example]));
  return form.template.replace(/\{(\w+)\}/g, (m, k: string) => values[k.toLowerCase()] ?? m);
});
const unknownPlaceholders = computed(() => {
  const known = new Set(PLACEHOLDERS.map((p) => p.key));
  return [...new Set([...form.template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !known.has(k.toLowerCase())))];
});
</script>

<template>
  <div class="max-w-7xl mx-auto p-3 sm:p-6 grid lg:grid-cols-[16rem_1fr] gap-4">
    <!-- Maschinenliste -->
    <aside class="space-y-2">
      <h1 class="text-xl font-bold mb-2">Maschinen</h1>
      <button
        v-for="m in session.machines" :key="m.id"
        class="w-full card px-3 py-2.5 text-left flex items-center gap-2.5 cursor-pointer transition"
        :class="m.id === selectedId ? 'border-sky-500 ring-2 ring-sky-500/20' : 'hover:border-slate-300'"
        @click="select(m)"
      >
        <span class="h-3 w-3 rounded-full shrink-0" :style="{ backgroundColor: m.color }"></span>
        <span class="min-w-0 flex-1">
          <span class="block font-semibold truncate">{{ m.name }}</span>
          <span class="block text-xs text-slate-500">{{ m.kind === 'lathe' ? 'Drehen' : 'Fräsen' }} · {{ m.tools.length }} Werkzeuge · {{ m.program_count }} Progr.</span>
        </span>
      </button>
      <div class="flex gap-2 pt-1">
        <button class="btn-secondary flex-1 !text-xs" @click="startNew('lathe')"><Plus class="h-3.5 w-3.5" /> Drehmaschine</button>
        <button class="btn-secondary flex-1 !text-xs" @click="startNew('mill')"><Plus class="h-3.5 w-3.5" /> Fräsmaschine</button>
      </div>
      <button
        class="btn-ghost w-full !text-xs" :disabled="importing" title="Maschine aus einer Datei (*.maschine.json) anlegen – mit Achsen, Codes, Vorlage und Werkzeugen"
        @click="machineImportEl?.click()"
      ><Upload class="h-3.5 w-3.5" /> Maschine importieren</button>
      <input ref="machineImportEl" type="file" accept=".json,application/json" class="hidden" @change="importMachine" />
      <p v-if="error && !selectedId && !isNew" class="text-sm text-rose-700 whitespace-pre-line">{{ error }}</p>
    </aside>

    <section class="space-y-4 min-w-0">
      <div class="card p-4 sm:p-5">
        <div class="flex items-center gap-2 mb-4">
          <h2 class="font-bold text-lg mr-auto">{{ isNew ? 'Neue Maschine' : form.name }}</h2>
          <span v-if="saved" class="text-sm text-emerald-600 flex items-center gap-1"><Check class="h-4 w-4" /> gespeichert</span>
          <button v-if="!isNew" type="button" class="btn-ghost !py-1.5" title="Ganze Maschine als Datei speichern (Grunddaten, Achsen, Codes, Vorlage, Werkzeuge)" @click="exportConfig"><Download class="h-4 w-4" /> Export</button>
          <button v-if="!isNew" type="button" class="btn-danger !py-1.5" @click="deleteMachine"><Trash2 class="h-4 w-4" /> Löschen</button>
          <button v-if="!OWN_SAVE.includes(section)" type="button" class="btn-primary !py-1.5" @click="saveMachine">Speichern</button>
        </div>
        <div class="flex flex-wrap items-center gap-1 border-b border-slate-200 mb-4 -mx-4 sm:-mx-5 px-4 sm:px-5">
          <button
            v-for="x in visibleSections" :key="x.id" type="button"
            class="px-3 py-2 text-sm font-medium border-b-2 -mb-px cursor-pointer whitespace-nowrap"
            :class="section === x.id ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-800'"
            @click="section = x.id"
          >
            {{ x.label }}
            <span v-if="sectionCount[x.id]" class="ml-1 text-[11px] rounded-full bg-slate-100 text-slate-600 px-1.5">{{ sectionCount[x.id] }}</span>
          </button>
          <div v-if="section === 'axes' || section === 'codes'" class="ml-auto flex items-center gap-1 py-1">
            <select v-if="others.length" class="input !w-auto !py-1 !text-xs" value="" title="Achsen, Ausstattung und Codes von einer anderen Maschine übernehmen" @change="copyFrom(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
              <option value="" disabled>Kopieren von …</option>
              <option v-for="m in others" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
            <button type="button" class="btn-ghost !py-1 !text-xs" title="Achsen, Ausstattung und Codes aus einer Maschinen-Datei laden" @click="importEl?.click()"><Upload class="h-3.5 w-3.5" /> Import</button>
            <input ref="importEl" type="file" accept=".json,application/json" class="hidden" @change="importConfig" />
          </div>
        </div>
        <form v-show="!OWN_SAVE.includes(section)" @submit.prevent="saveMachine">
        <MachineConfigEditor v-if="section === 'axes' || section === 'codes'" :form="form" :section="section" />
        <div v-show="section === 'base'" class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label class="lg:col-span-2"><span class="label">Name *</span><input v-model="form.name" class="input" required maxlength="100" placeholder="z. B. Spinner TC 600" /></label>
          <label>
            <span class="label">Art</span>
            <select v-model="form.kind" class="input"><option value="lathe">Drehmaschine</option><option value="mill">Fräsmaschine</option></select>
          </label>
          <label><span class="label">Steuerung</span><input v-model="form.control" class="input" placeholder="z. B. Fanuc 0i-TF" /></label>
          <label><span class="label">Standort / Inventarnr.</span><input v-model="form.location" class="input" /></label>
          <label><span class="label">Eilgang (mm/min)</span><input v-model.number="form.rapid_rate" type="number" min="1" class="input" /></label>
          <label><span class="label">Max. Drehzahl {{ form.kind === 'lathe' ? 'Spindel ' : '' }}(1/min)</span><input v-model.number="form.max_rpm" type="number" min="1" class="input" /></label>
          <label v-if="form.kind === 'lathe' && form.features.live_tools" title="Leer = wie die Spindel">
            <span class="label">Max. Drehzahl angetr. Wz. (1/min)</span><OptionalNumber v-model="form.max_live_rpm" class="input" />
          </label>
          <label><span class="label">Dateiendung</span><input v-model="form.file_extension" class="input font-mono" maxlength="10" placeholder=".nc" /></label>
          <label v-if="form.kind === 'lathe'">
            <span class="label">G-Code-System</span>
            <select v-model="form.lathe_system" class="input">
              <option value="A" title="G90 = Längsdrehzyklus, inkrementell mit U/W">A – inkrementell mit U/W</option>
              <option value="B" title="G90/G91 = absolut/inkrementell">B – G90/G91</option>
            </select>
          </label>
          <div class="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-x-5 gap-y-2 items-center text-sm">
            <label v-if="form.kind === 'lathe'" class="flex items-center gap-2 cursor-pointer"><input v-model="form.diameter_mode" type="checkbox" class="h-4 w-4 accent-sky-600" /> X im Durchmesser</label>
            <label class="flex items-center gap-2 cursor-pointer"><input v-model="form.crlf" type="checkbox" class="h-4 w-4 accent-sky-600" /> Windows-Zeilenenden (CR/LF)</label>
            <label class="flex items-center gap-2 cursor-pointer" title="Fanuc ohne Taschenrechner-Eingabe liest X10 als 0,010 mm – ausschalten, wenn die Steuerung X10 als 10 mm liest"><input v-model="form.decimal_point_check" type="checkbox" class="h-4 w-4 accent-sky-600" /> Fehlenden Dezimalpunkt melden</label>
          </div>
          <div class="sm:col-span-2 lg:col-span-1">
            <span class="label">Farbe</span>
            <div class="flex items-center gap-1.5 h-9">
            <button
              v-for="c in COLORS" :key="c" type="button" class="h-6 w-6 rounded-full cursor-pointer ring-offset-1"
              :class="form.color === c ? 'ring-2 ring-slate-900' : ''" :style="{ backgroundColor: c }" @click="form.color = c"
            ></button>
            </div>
          </div>
          <label class="sm:col-span-2 lg:col-span-4"><span class="label">Notizen</span><textarea v-model="form.notes" rows="2" class="input" placeholder="z. B. Spannmittel, Werkzeugwechselpunkt, Besonderheiten"></textarea></label>
        </div>
        <div v-show="section === 'template'">
          <div>
            <div class="flex items-end justify-between">
              <span class="label">Kopf und Ende neuer Programme</span>
              <button v-if="!isNew" type="button" class="btn-ghost !py-0.5 !text-xs mb-1" @click="resetTemplate"><RotateCcw class="h-3 w-3" /> Standardvorlage</button>
            </div>
            <div class="grid gap-2" :class="showPreview ? 'lg:grid-cols-2' : ''">
              <textarea ref="templateEl" v-model="form.template" rows="12" class="input font-mono !text-xs" spellcheck="false" :placeholder="isNew ? 'Leer lassen = Standardvorlage' : ''"></textarea>
              <div v-if="showPreview" class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 overflow-auto max-h-72 lg:max-h-none">
                <div class="label">Vorschau mit Beispielwerten</div>
                <pre class="font-mono text-xs text-slate-700 whitespace-pre-wrap">{{ preview || '(leer – es wird die Standardvorlage verwendet)' }}</pre>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1 mt-1.5">
              <span class="text-[11px] text-slate-500 mr-1">Platzhalter einfügen:</span>
              <button
                v-for="p in PLACEHOLDERS" :key="p.key" type="button"
                class="chip bg-white border-slate-200 text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-800 font-mono cursor-pointer"
                :title="`${p.text} – z. B. „${p.example}“`" @mousedown.prevent @click="insertPlaceholder(p.key)"
              >{{ '{' + p.key + '}' }}</button>
              <button type="button" class="btn-ghost !py-0.5 !text-xs ml-auto" @click="showPreview = !showPreview">
                <EyeOff v-if="showPreview" class="h-3 w-3" /><Eye v-else class="h-3 w-3" /> Vorschau
              </button>
            </div>
            <p v-if="unknownPlaceholders.length" class="text-[11px] text-amber-700 mt-1">
              Unbekannt und wird nicht ersetzt: {{ unknownPlaceholders.map((k) => '{' + k + '}').join(', ') }}
            </p>
          </div>
        </div>
        <p v-if="error" class="text-sm text-rose-700 mt-3 whitespace-pre-line">{{ error }}</p>
        </form>

        <MachineFtpSettings v-if="selected && section === 'ftp'" :machine-id="selected.id" :extension="selected.file_extension" />

      <!-- Werkzeugliste (Grundbelegung) -->
      <div v-if="selected && section === 'tools'">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <p class="text-xs text-slate-500 mr-auto">
            Werkzeuge, die meist eingerüstet bleiben – neue Programme übernehmen sie als Rüstplan.
            Alle Werkzeuge der Werkstatt: <RouterLink to="/werkzeuge" class="text-sky-700 hover:underline">Werkzeugbestand</RouterLink>.
          </p>
          <button class="btn-secondary !py-1.5" @click="newTool"><Plus class="h-4 w-4" /> Werkzeug</button>
        </div>
        <div class="overflow-x-auto">
          <table class="tools w-full text-sm min-w-[42rem]">
            <thead class="text-[11px] text-slate-500 uppercase tracking-wide">
              <tr class="text-left">
                <th class="py-1.5 w-16">T</th><th>Bezeichnung</th><th>Art</th><th class="text-right">Ø</th><th class="text-right">r</th>
                <th>Halter / Platte</th><th class="text-right">vc</th><th class="text-right">f</th><th class="w-20"></th>
              </tr>
            </thead>
            <tbody>
                <tr v-for="t in selected.tools" :key="t.id" class="border-t border-slate-100 hover:bg-slate-50" :class="toolEdit?.id === t.id ? 'bg-sky-50' : ''">
                  <td class="py-1.5 font-mono font-bold">T{{ String(t.number).padStart(2, '0') }}</td>
                  <td>
                    {{ t.name }}
                    <span v-if="t.live && form.kind === 'lathe'" class="chip ml-1 !text-[10px] bg-violet-50 border-violet-200 text-violet-700">angetrieben</span>
                    <div v-if="t.notes" class="text-xs text-slate-500">{{ t.notes }}</div>
                  </td>
                  <td class="text-slate-600">{{ TOOL_KINDS[t.kind] }}</td>
                  <td class="text-right tabular-nums">{{ t.diameter || '' }}</td>
                  <td class="text-right tabular-nums">{{ t.corner_radius || '' }}</td>
                  <td class="text-slate-600">{{ t.holder }}</td>
                  <td class="text-right tabular-nums">{{ t.cutting_speed || '' }}</td>
                  <td class="text-right tabular-nums">{{ t.feed || '' }}</td>
                  <td class="text-right whitespace-nowrap">
                    <button class="btn-ghost !p-1" @click="editTool(t)" title="Bearbeiten"><Pencil class="h-4 w-4" /></button>
                    <button class="btn-ghost !p-1 hover:!text-rose-600" @click="deleteTool(t)" title="Löschen"><Trash2 class="h-4 w-4" /></button>
                  </td>
                </tr>
              <tr v-if="!selected.tools.length && !toolEdit"><td colspan="9" class="py-4 text-center text-slate-500">Keine Grundbelegung – neue Rüstpläne starten leer.</td></tr>
            </tbody>
          </table>
        </div>

        <form v-if="toolEdit" class="mt-3 border border-sky-200 bg-sky-50/50 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2" @submit.prevent="saveTool">
          <label><span class="label">T-Nr. *</span><input v-model.number="toolEdit.number" type="number" min="0" class="input font-mono" required /></label>
          <label class="col-span-2">
            <span class="label">Bezeichnung * <span v-if="toolEdit.catalog_id" class="normal-case text-sky-700">(aus dem Bestand)</span></span>
            <CatalogSelect v-model="toolEdit.name" :catalog="session.catalog" autofocus @pick="pickTool" @update:model-value="onToolName" />
          </label>
          <label class="col-span-2 sm:col-span-1">
            <span class="label">Art</span>
            <select v-model="toolEdit.kind" class="input"><option v-for="(l, k) in TOOL_KINDS" :key="k" :value="k">{{ l }}</option></select>
          </label>
          <label><span class="label">{{ toolSizeLabel(toolEdit.kind) }}</span><OptionalNumber v-model="toolEdit.diameter" :required="SIZE_REQUIRED_KINDS.includes(toolEdit.kind)" /></label>
          <label><span class="label">r (mm)</span><OptionalNumber v-model="toolEdit.corner_radius" /></label>
          <label class="col-span-2"><span class="label">Halter / Platte</span><input v-model="toolEdit.holder" class="input" /></label>
          <label><span class="label">vc (m/min)</span><OptionalNumber v-model="toolEdit.cutting_speed" /></label>
          <label><span class="label">{{ form.kind === 'lathe' ? 'f (mm/U)' : 'fz (mm)' }}</span><OptionalNumber v-model="toolEdit.feed" /></label>
          <label class="col-span-2 sm:col-span-3 lg:col-span-4"><span class="label">Notiz</span><input v-model="toolEdit.notes" class="input" maxlength="255" /></label>
          <label v-if="form.kind === 'lathe'" class="col-span-2 flex items-center gap-2 text-sm"><input v-model="toolEdit.live" type="checkbox" class="h-4 w-4" /> angetriebener Halter</label>
          <label v-if="!toolEdit.catalog_id" class="col-span-2 flex items-center gap-2 text-sm"><input v-model="addToCatalog" type="checkbox" class="h-4 w-4" /> in den Werkzeugbestand aufnehmen</label>
          <div class="col-span-2 sm:col-span-4 lg:col-span-8 flex items-center justify-end gap-2">
            <span v-if="toolError" class="text-sm text-rose-700 mr-auto">{{ toolError }}</span>
            <button type="button" class="btn-secondary !py-1.5" @click="cancelTool"><X class="h-4 w-4" /> Abbrechen</button>
            <button type="submit" class="btn-primary !py-1.5"><Check class="h-4 w-4" /> Übernehmen</button>
          </div>
        </form>
      </div>
      </div>
      <p v-if="isNew" class="text-sm text-slate-500">Werkzeuge und FTP lassen sich nach dem ersten Speichern einrichten.</p>
    </section>
  </div>
</template>

<style scoped>
.tools th, .tools td { padding-left: 0.4rem; padding-right: 0.4rem; }
</style>
