<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useLeaveGuard } from '../lib/leaveGuard';
import { ArrowLeft, ChevronDown, Copy, FileUp, History, PanelRightClose, PanelRightOpen, Plus, Printer, Save, Settings2 } from 'lucide-vue-next';
import { apiService, errorMessage, isConflict } from '../services/api';
import { loadMachines, session, askProfile, lastProfileId, profileRequired } from '../stores/session';
import type { Program, ProgramMeta, Revision } from '../types';
import { STATUS, formatDateTime, formatDay, readTextFile } from '../utils';
import {
  newId, newUnit, normalizeSheet, sheetStats, sheetToText, unitCatalog, unitLabel, type MzKind, type MzLang, type MzUnitDef, type Sheet,
} from '../lib/mazatrol';
import { isMedText, medNumber, parseMed } from '../lib/mazatrolMed';
import { isMadText, parseMad } from '../lib/mazatrolMad';
import MazatrolPreview from '../components/MazatrolPreview.vue';
import DrawingPane from '../components/DrawingPane.vue';
import MazatrolPrint from '../components/MazatrolPrint.vue';
import MazatrolUnit from '../components/MazatrolUnit.vue';
import Modal from '../components/Modal.vue';
import ProfileSelect from '../components/ProfileSelect.vue';
import RevisionsPanel from '../components/RevisionsPanel.vue';
import StockFields from '../components/StockFields.vue';

const props = defineProps<{ id: number }>();
const router = useRouter();

const program = ref<Program | null>(null);
const loadError = ref('');
const sheet = ref<Sheet>({ units: [] });
const meta = reactive<ProgramMeta>({
  number: '', name: '', machine_id: null, status: 'draft',
  stock: { shape: 'cylinder', d: 50, l: 80, w: 100, h: 60, t: 30, f: 0, x0: 0, y0: 0 }, notes: '',
});
const saved = ref('');
const saving = ref(false);
const saveError = ref('');
const conflict = ref<string | null>(null);
const comment = ref('');
const lastSaved = ref<string | null>(null);
const topMenu = ref(false); // Einheiten-Menü in der Werkzeugleiste
const insertAt = ref<number | null>(null); // Einfüge-Menü an einer Einheit
const showData = ref(false);
const showVersions = ref(false);
const showDrawing = ref(localStorage.getItem('cnc_mz_drawing') !== '0');
// rechte Seite: Zeichnung des Auftrags oder Konturvorschau
const pane = ref<'drawing' | 'preview'>(localStorage.getItem('cnc_mz_pane') === 'preview' ? 'preview' : 'drawing');
watch(pane, (v) => localStorage.setItem('cnc_mz_pane', v));
const activeUnit = ref<string | null>(null);
const medInput = ref<HTMLInputElement | null>(null);
const selectedDrawing = ref<number | null>(null);
const printing = ref(false);

const snapshot = () => JSON.stringify([sheet.value, meta]);

function applyProgram(p: Program) {
  program.value = p;
  sheet.value = normalizeSheet(p.sheet);
  Object.assign(meta, {
    number: p.number, name: p.name, machine_id: p.machine?.id ?? null, status: p.status, stock: { ...p.stock }, notes: p.notes,
  });
  saved.value = snapshot();
  document.title = `WNo. ${p.number} ${p.name} – CNC-Werkstatt`;
}

async function load() {
  try {
    await loadMachines();
    const p = await apiService.getProgram(props.id);
    if (p.kind !== 'mazatrol') {
      router.replace({ name: 'editor', params: { id: p.id } });
      return;
    }
    applyProgram(p);
  } catch (e) {
    loadError.value = errorMessage(e);
  }
}
onMounted(load);
watch(() => props.id, () => {
  program.value = null;
  load();
});

const machine = computed(() => session.machines.find((m) => m.id === meta.machine_id) ?? null);
const kind = computed<MzKind>(() => machine.value?.kind ?? (meta.stock.shape === 'box' ? 'mill' : 'lathe'));
const dirty = computed(() => !!program.value && snapshot() !== saved.value);
const stats = computed(() => sheetStats(sheet.value));
/** Begriffe wie an der Steuerung (im Blatt gespeichert) */
const lang = computed<MzLang>({
  get: () => sheet.value.lang ?? 'en',
  set: (v) => {
    if (v === 'de') sheet.value.lang = 'de';
    else delete sheet.value.lang;
  },
});

function chipLabel(u: Sheet['units'][number]) {
  if (u.type === 'FREE') return u.params.UNIT || 'FREI';
  const d = unitCatalog(kind.value).find((x) => x.type === u.type);
  return d ? unitLabel(d, lang.value) : u.type;
}

function selectFromPreview(id: string) {
  activeUnit.value = id;
  jumpTo(id);
}

/** Mazatrol-Programm (.MAD oder Textliste .med) einlesen – ersetzt die Einheiten des Blatts */
async function importMed(file: File) {
  const text = await readTextFile(file);
  const mad = isMadText(text);
  if (!mad && !isMedText(text)) {
    alert(`„${file.name}“ sieht nicht wie ein Mazatrol-Programm (.MAD) oder eine Textliste (.med) aus.`);
    return;
  }
  const r = mad ? parseMad(text) : parseMed(text);
  const filled = sheet.value.units.some((u) => u.tools.length + u.shapes.length > 1 || Object.values(u.params).some((v) => v.trim() && v !== 'G54'));
  if (filled && !confirm(`Die ${sheet.value.units.length} Einheiten dieses Blatts durch die ${r.sheet.units.length} Einheiten aus „${file.name}“ ersetzen?`)) return;
  sheet.value = r.sheet;
  if (!meta.number) meta.number = medNumber(r, file.name);
  comment.value = `Import aus ${file.name}`;
  if (kind.value === 'mill') pane.value = 'preview';
  showDrawing.value = true;
  if (r.warnings.length) alert(`Übernommen mit Hinweisen:\n\n${r.warnings.join('\n')}`);
}

const groups = computed(() => {
  const map = new Map<string, MzUnitDef[]>();
  for (const d of unitCatalog(kind.value)) {
    if (!map.has(d.group)) map.set(d.group, []);
    map.get(d.group)!.push(d);
  }
  return [...map.entries()];
});

// --- Einheiten bearbeiten
function defaultInsertIndex() {
  const units = sheet.value.units;
  return units.length && units[units.length - 1].type === 'END' ? units.length - 1 : units.length;
}

async function addUnit(def: MzUnitDef) {
  const at = insertAt.value ?? defaultInsertIndex();
  insertAt.value = null;
  topMenu.value = false;
  // Werkstoff ist in der Kopfeinheit schon drin – Teil-Seite gleich vorbelegen
  const params: Record<string, string> = {};
  if (def.params.some((c) => c.key === 'PART') && ['BAR', 'CPY', 'CORNER'].includes(def.type)) params.PART = 'OUT';
  const unit = newUnit(kind.value, def.type, params);
  sheet.value.units.splice(at, 0, unit);
  await nextTick();
  const el = document.getElementById(`unit-${unit.id}`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
}

function moveUnit(i: number, dir: -1 | 1) {
  const units = sheet.value.units;
  const j = i + dir;
  if (j < 0 || j >= units.length) return;
  [units[i], units[j]] = [units[j], units[i]];
}

function duplicateUnit(i: number) {
  const copy = JSON.parse(JSON.stringify(sheet.value.units[i]));
  copy.id = newId();
  sheet.value.units.splice(i + 1, 0, copy);
}

function removeUnit(i: number) {
  const u = sheet.value.units[i];
  const filled = u.tools.length + u.shapes.length > 2 || Object.values(u.params).some((v) => v.trim());
  if (filled && !confirm(`Einheit ${i + 1} (${u.type}) mit allen Eingaben löschen?`)) return;
  sheet.value.units.splice(i, 1);
}

function jumpTo(id: string) {
  document.getElementById(`unit-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- Speichern
// Bearbeiter dieser Version (Nutzer aus dem Admin-Bereich); vorausgewählt: zuletzt gewählter Nutzer
const author = ref<number | null>(lastProfileId());
/** Bearbeiter fürs Speichern – fehlt er (und gibt es Nutzer), einmal nachfragen. undefined: abgebrochen */
async function authorId(): Promise<number | null | undefined> {
  if (author.value == null) author.value = lastProfileId(); // Nutzerliste war beim Öffnen evtl. noch nicht geladen
  if (!profileRequired(author.value)) return author.value;
  const id = await askProfile('Wer hat das Programm bearbeitet?');
  if (id) author.value = id;
  return id;
}

async function save(force = false) {
  if (!program.value || saving.value) return;
  if (!meta.name.trim()) {
    showData.value = true;
    saveError.value = 'Bitte eine Bezeichnung eingeben.';
    return;
  }
  const profileId = await authorId();
  if (profileId === undefined) return;
  saving.value = true;
  saveError.value = '';
  try {
    let base = program.value.version;
    if (force) base = (await apiService.getProgram(props.id)).version;
    const sent = snapshot();
    const p = await apiService.updateProgram(props.id, {
      ...meta, code: '', sheet: sheet.value, base_version: base, profile_id: profileId, comment: comment.value,
    });
    // Während des Speicherns weitergetippt? Dann diese Eingaben behalten
    const keep = snapshot() !== sent ? JSON.parse(JSON.stringify(sheet.value)) : null;
    applyProgram(p);
    if (keep) sheet.value = keep;
    comment.value = '';
    conflict.value = null;
    lastSaved.value = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    if (isConflict(e)) conflict.value = errorMessage(e);
    else saveError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function saveAsCopy() {
  if (!program.value) return;
  const profileId = await askProfile('Wer legt die Kopie an?');
  if (profileId === undefined) return;
  try {
    const p = await apiService.createProgram({
      ...meta, number: '', name: `${meta.name} (Kopie)`.slice(0, 150), status: 'draft', sheet: sheet.value,
      order_id: program.value.order.id, kind: 'mazatrol', use_template: false, profile_id: profileId,
    });
    saved.value = snapshot();
    conflict.value = null;
    router.push({ name: 'mazatrol', params: { id: p.id } });
  } catch (e) {
    saveError.value = errorMessage(e);
  }
}

async function reload() {
  conflict.value = null;
  applyProgram(await apiService.getProgram(props.id));
}

async function duplicate() {
  if (dirty.value && !confirm('Die Kopie wird vom gespeicherten Stand erstellt. Ungespeicherte Änderungen bleiben hier offen. Weiter?')) return;
  const profileId = await askProfile('Wer legt die Kopie an?');
  if (profileId === undefined) return;
  const p = await apiService.duplicateProgram(props.id, profileId);
  router.push({ name: 'mazatrol', params: { id: p.id } });
}

function loadRevision(r: Revision) {
  if (!r.sheet) return;
  sheet.value = normalizeSheet(r.sheet);
  comment.value = `Zurückgeholt von v${r.version}`;
  showVersions.value = false;
}
const revisionText = (r: Revision) => sheetToText(kind.value, r.sheet);
const currentText = computed(() => (showVersions.value ? sheetToText(kind.value, sheet.value) : ''));

// --- Drucken: Blatt nur dafür rendern
function print() {
  printing.value = true;
  setTimeout(() => {
    window.print();
    printing.value = false;
  }, 50);
}
const beforePrint = () => (printing.value = true);
const afterPrint = () => (printing.value = false);

watch(showDrawing, (v) => localStorage.setItem('cnc_mz_drawing', v ? '1' : '0'));

// --- Tastatur & Verlassen
function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
  }
  if (e.key === 'Escape') {
    topMenu.value = false;
    insertAt.value = null;
  }
}
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    e.preventDefault();
    e.returnValue = '';
  }
}
const closeMenus = () => (topMenu.value = false);
onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
  window.addEventListener('click', closeMenus);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', beforeUnload);
  window.removeEventListener('beforeprint', beforePrint);
  window.removeEventListener('afterprint', afterPrint);
  window.removeEventListener('click', closeMenus);
  document.title = 'CNC-Werkstatt';
});
useLeaveGuard(dirty, () => save(), 'Das Einrichteblatt hat ungespeicherte Änderungen.');
</script>

<template>
  <div v-if="loadError" class="p-8 text-center">
    <p class="text-rose-700 mb-4">{{ loadError }}</p>
    <RouterLink to="/auftraege" class="btn-secondary">Zur Übersicht</RouterLink>
  </div>
  <div v-else-if="!program" class="p-8 text-center text-slate-400">Lade Einrichteblatt …</div>

  <div v-else class="h-full flex flex-col">
    <!-- Werkzeugleiste -->
    <div class="shrink-0 bg-white border-b border-slate-200 px-2 py-1.5 flex flex-wrap items-center gap-1.5 print:hidden">
      <RouterLink :to="{ name: 'order', params: { id: program.order.id } }" class="btn-ghost !p-1.5" title="Zum Auftrag"><ArrowLeft class="h-4 w-4" /></RouterLink>
      <div class="min-w-0 mr-2">
        <div class="font-bold text-slate-900 truncate leading-tight">
          <span class="font-mono text-violet-700">WNo. {{ meta.number }}</span> {{ meta.name }}
        </div>
        <div class="text-[11px] text-slate-500 leading-tight truncate">
          <RouterLink :to="{ name: 'order', params: { id: program.order.id } }" class="hover:text-sky-700 hover:underline">Auftrag {{ program.order.number }}</RouterLink>
          · {{ machine?.name ?? 'keine Maschine' }} · Mazatrol {{ kind === 'lathe' ? 'Drehen' : 'Fräsen' }} · v{{ program.version }}
        </div>
      </div>
      <select v-model="meta.status" class="input !w-auto !py-1 !text-xs font-semibold" :class="STATUS[meta.status].cls" title="Status">
        <option v-for="(s, key) in STATUS" :key="key" :value="key">{{ s.label }}</option>
      </select>

      <div class="relative" @click.stop>
        <button class="btn-secondary !py-1.5" @click="topMenu = !topMenu">
          <Plus class="h-4 w-4" /> Einheit <ChevronDown class="h-3 w-3" />
        </button>
        <div v-if="topMenu" class="absolute z-30 mt-1 w-80 card py-1 max-h-[70vh] overflow-auto">
          <p class="px-3 py-1 text-[11px] text-slate-500">Einfügen als UNo. {{ defaultInsertIndex() + 1 }} (vor END)</p>
          <template v-for="[group, defs] in groups" :key="group">
            <div class="px-3 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">{{ group }}</div>
            <button v-for="d in defs" :key="d.type" class="w-full text-left px-3 py-1 hover:bg-violet-50 cursor-pointer flex items-baseline gap-2" @click="addUnit(d)">
              <span class="font-mono font-bold text-sm w-24 shrink-0">{{ unitLabel(d, lang) }}</span>
              <span class="text-xs text-slate-500">{{ d.desc }}</span>
            </button>
          </template>
        </div>
      </div>
      <button class="btn-ghost !py-1.5" title="Programmdaten (Nummer, Maschine, Rohteil, Hinweise)" @click="showData = !showData">
        <Settings2 class="h-4 w-4" /> <span class="hidden xl:inline">Daten</span>
      </button>
      <button class="btn-ghost !py-1.5" title="Versionen vergleichen / zurückholen" @click="showVersions = true">
        <History class="h-4 w-4" /> <span class="hidden xl:inline">Versionen</span>
      </button>
      <button class="btn-ghost !py-1.5" title="Als Kopie anlegen" @click="duplicate"><Copy class="h-4 w-4" /></button>
      <input ref="medInput" type="file" class="hidden" accept=".mad,.med,.txt,.z01,.z02,.z03,.z04,.z05,.z06,.z07,.z08,.z09" @change="($event.target as HTMLInputElement).files?.[0] && importMed(($event.target as HTMLInputElement).files![0]); ($event.target as HTMLInputElement).value = ''" />
      <button class="btn-ghost !py-1.5" title="Mazatrol-Programm von der Steuerung einlesen (.MAD oder Textliste .med) – ersetzt die Einheiten" @click="medInput?.click()">
        <FileUp class="h-4 w-4" /> <span class="hidden xl:inline">Einlesen</span>
      </button>
      <label class="flex items-center gap-1 text-xs text-slate-500" title="Begriffe wie an der Steuerung: deutsch (z. B. LINIE-L, AGP) oder englisch (LINE LFT, WPC)">
        Begriffe
        <select v-model="lang" class="input !w-auto !py-1 !text-xs"><option value="en">EN</option><option value="de">DE</option></select>
      </label>

      <div class="ml-auto flex items-center gap-1.5">
        <span v-if="dirty" class="text-[11px] font-semibold text-amber-600">● ungespeichert</span>
        <span v-else-if="lastSaved" class="text-[11px] text-emerald-600">gespeichert {{ lastSaved }}</span>
        <button class="btn-ghost !p-1.5 hidden lg:inline-flex" :title="showDrawing ? 'Zeichnung ausblenden' : 'Zeichnung einblenden'" @click="showDrawing = !showDrawing">
          <PanelRightClose v-if="showDrawing" class="h-4 w-4" /><PanelRightOpen v-else class="h-4 w-4" />
        </button>
        <button class="btn-secondary !py-1.5" title="Einrichteblatt drucken (Querformat)" @click="print">
          <Printer class="h-4 w-4" /> <span class="hidden lg:inline">Drucken</span>
        </button>
        <button class="btn-primary !py-1.5" :disabled="saving" title="Speichern (Strg+S)" @click="save()">
          <Save class="h-4 w-4" /> Speichern
        </button>
      </div>
      <p v-if="saveError" class="w-full text-xs text-rose-700 whitespace-pre-line">{{ saveError }}</p>
    </div>

    <div class="flex-1 min-h-0 flex print:hidden">
      <!-- Blatt -->
      <div class="flex-1 min-w-0 overflow-auto bg-slate-100">
        <div class="p-3 sm:p-4 space-y-3 max-w-[1400px]">
          <!-- Programmdaten -->
          <section v-if="showData" class="card p-4">
            <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label><span class="label">Bezeichnung / Arbeitsgang *</span><input v-model="meta.name" class="input" maxlength="150" /></label>
              <label><span class="label">Programmnummer (WNo.)</span><input v-model="meta.number" class="input font-mono" maxlength="20" /></label>
              <label>
                <span class="label">Maschine</span>
                <select v-model="meta.machine_id" class="input">
                  <option :value="null">– keine –</option>
                  <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }} ({{ m.kind === 'lathe' ? 'Drehen' : 'Fräsen' }})</option>
                </select>
              </label>
              <div class="sm:col-span-2 lg:col-span-1"><span class="label">Rohteil</span><StockFields v-model="meta.stock" /></div>
              <label class="sm:col-span-2">
                <span class="label">Hinweise für den Werker (erscheinen oben auf dem Ausdruck)</span>
                <textarea v-model="meta.notes" rows="4" class="input" placeholder="z. B. Spannlänge 45 mm, weiche Backen, Nullpunkt Stirnseite"></textarea>
              </label>
            </div>
            <p class="text-[11px] text-slate-400 mt-2">
              Auftrag {{ program.order.number }} · {{ [program.order.part_number, program.order.customer, program.order.material, program.order.due_date ? 'Termin ' + formatDay(program.order.due_date) : ''].filter(Boolean).join(' · ') }}
              · angelegt von {{ program.created_by?.name ?? '–' }} am {{ formatDateTime(program.created_at) }}
            </p>
          </section>

          <!-- Übersicht der Einheiten -->
          <div class="flex flex-wrap items-center gap-1 text-xs">
            <button
              v-for="(u, i) in sheet.units" :key="u.id"
              class="chip bg-white border-slate-200 text-slate-700 hover:border-violet-400 font-mono cursor-pointer" @click="jumpTo(u.id)"
            >{{ i + 1 }} {{ chipLabel(u) }}</button>
            <span class="text-slate-400 ml-1">{{ stats.units }} Einheiten · {{ stats.tools }} Werkzeuge · {{ stats.shapes }} Formelemente</span>
          </div>

          <MazatrolUnit
            v-for="(u, i) in sheet.units" :key="u.id" :unit="u" :index="i" :count="sheet.units.length" :kind="kind" :lang="lang"
            :class="activeUnit === u.id && showDrawing && pane === 'preview' ? 'ring-2 ring-violet-400' : ''"
            @focusin="activeUnit = u.id" @click="activeUnit = u.id"
            @move="moveUnit(i, $event)" @duplicate="duplicateUnit(i)" @remove="removeUnit(i)" @add-after="insertAt = i + 1"
          />
          <button v-if="!sheet.units.length" class="card w-full p-6 text-sm text-slate-500 hover:bg-slate-50 cursor-pointer" @click="insertAt = 0">
            Noch keine Einheit – oben über „Einheit“ hinzufügen.
          </button>
          <p class="text-[11px] text-slate-400 pb-6">
            Die Feldnamen orientieren sich an den Mazatrol-Steuerungen und können je nach Generation etwas abweichen. Alle Felder sind freie Eingaben;
            Vorschläge erscheinen beim Tippen. Enter springt in die nächste Zeile.
          </p>
        </div>
      </div>

      <!-- Zeichnung daneben -->
      <aside v-if="showDrawing" class="hidden lg:flex flex-col w-[42%] max-w-3xl shrink-0 border-l border-slate-200">
        <div class="shrink-0 flex gap-1 px-2 pt-1.5 bg-white border-b border-slate-200 text-xs">
          <button class="pane-tab" :class="pane === 'drawing' ? 'pane-tab-on' : ''" @click="pane = 'drawing'">Zeichnung</button>
          <button class="pane-tab" :class="pane === 'preview' ? 'pane-tab-on' : ''" @click="pane = 'preview'">Konturvorschau</button>
        </div>
        <div class="flex-1 min-h-0">
          <DrawingPane v-if="pane === 'drawing'" v-model:selected="selectedDrawing" :attachments="program.order.attachments" :order-id="program.order.id" :material="program.order.material_ref" />
          <MazatrolPreview v-else :sheet="sheet" :kind="kind" :active="activeUnit" :lang="lang" @select="selectFromPreview" />
        </div>
      </aside>
    </div>

    <!-- Einfüge-Menü an einer Einheit -->
    <div v-if="insertAt !== null" class="fixed inset-0 z-40 bg-slate-900/20 flex items-start justify-center pt-24" @click="insertAt = null">
      <div class="card w-80 py-1 max-h-[70vh] overflow-auto" @click.stop>
        <p class="px-3 py-1 text-[11px] text-slate-500">Einfügen als UNo. {{ insertAt + 1 }}</p>
        <template v-for="[group, defs] in groups" :key="group">
          <div class="px-3 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">{{ group }}</div>
          <button v-for="d in defs" :key="d.type" class="w-full text-left px-3 py-1 hover:bg-violet-50 cursor-pointer flex items-baseline gap-2" @click="addUnit(d)">
            <span class="font-mono font-bold text-sm w-24 shrink-0">{{ unitLabel(d, lang) }}</span>
            <span class="text-xs text-slate-500">{{ d.desc }}</span>
          </button>
        </template>
      </div>
    </div>

    <MazatrolPrint v-if="printing" :program="{ ...program, ...meta }" :sheet="sheet" :machine="machine" :kind="kind" />

    <Modal v-if="showVersions" title="Versionen" width="max-w-2xl" @close="showVersions = false">
      <div class="flex gap-2 mb-3">
        <ProfileSelect v-model="author" label="Bearbeiter" compact class="w-48 shrink-0" />
        <input v-model="comment" class="input" placeholder="Änderungsnotiz für die nächste Version (optional)" maxlength="255" @keydown.enter="save()" />
        <button class="btn-primary" :disabled="saving" @click="save()"><Save class="h-4 w-4" /> Speichern</button>
      </div>
      <RevisionsPanel
        :program-id="program.id" :version="program.version" :current-code="currentText" :text-of="revisionText" unit="Einh."
        @load="loadRevision"
      />
    </Modal>

    <Modal v-if="conflict" title="Einrichteblatt wurde zwischenzeitlich geändert" @close="conflict = null">
      <p class="text-sm text-slate-700 mb-2">{{ conflict }}</p>
      <p class="text-sm text-slate-500">Was soll mit deinen Änderungen passieren?</p>
      <template #footer>
        <button class="btn-secondary" @click="reload">Verwerfen &amp; neu laden</button>
        <button class="btn-secondary" @click="saveAsCopy">Als Kopie speichern</button>
        <button class="btn-danger" @click="save(true)">Trotzdem überschreiben</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
@reference "../index.css";
.pane-tab {
  @apply px-3 py-1.5 -mb-px border-b-2 border-transparent font-semibold text-slate-500 hover:text-slate-800 cursor-pointer;
}
.pane-tab-on {
  @apply border-violet-600 text-violet-700;
}
</style>
