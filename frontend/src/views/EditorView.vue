<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import {
  AlertTriangle, ArrowLeft, ChevronDown, CircleAlert, Copy, Download, Info, ListOrdered, Printer, Puzzle, Save, Target,
} from 'lucide-vue-next';
import DrawingPane from '../components/DrawingPane.vue';
import { apiService, errorMessage, isConflict } from '../services/api';
import { loadMachines, session } from '../stores/session';
import type { Program, ProgramMeta } from '../types';
import { STATUS, TOOL_KINDS, formatDateTime, formatDay, formatDuration, previewType } from '../utils';
import { useToolpath } from '../lib/gcode/useToolpath';
import { SEG_FEED, type InterpretOptions } from '../lib/gcode/types';
import { LATHE_SNIPPETS, MILL_SNIPPETS, liveToolSnippets, removeNumbers, renumber, upperCase } from '../lib/gcode/textTools';
import CodeEditor from '../components/CodeEditor.vue';
import PathViewer from '../components/PathViewer.vue';
import StockFields from '../components/StockFields.vue';
import RevisionsPanel from '../components/RevisionsPanel.vue';
import SetupSheet from '../components/SetupSheet.vue';
import Modal from '../components/Modal.vue';
import ToolingEditor from '../components/ToolingEditor.vue';
import PartMenu from '../components/PartMenu.vue';
import { defaultPartSetup } from '../lib/step/placement';
import { usePart } from '../lib/step/usePart';

const props = defineProps<{ id: number }>();
const router = useRouter();

const program = ref<Program | null>(null);
const loadError = ref('');
const code = ref('');
const meta = reactive<ProgramMeta>({
  number: '', name: '', machine_id: null, status: 'draft',
  stock: { shape: 'cylinder', d: 50, l: 80, w: 100, h: 60, t: 30, f: 0, x0: 0, y0: 0 }, part: defaultPartSetup(), notes: '', tooling: [],
});
const saved = ref({ code: '', meta: '' });
const saving = ref(false);
const saveError = ref('');
const conflict = ref<string | null>(null);
const comment = ref('');
const lastSaved = ref<string | null>(null);

const editor = ref<InstanceType<typeof CodeEditor> | null>(null);
const viewer = ref<InstanceType<typeof PathViewer> | null>(null);
const cursorLine = ref(0);
const playLine = ref(-1);
const tab = ref<'check' | 'tooling' | 'tools' | 'data' | 'versions'>('check');
const mobilePane = ref<'code' | 'sim' | 'info'>('code');
// Rechte Seite: Simulation oder Zeichnung aus dem Auftrag
const rightView = ref<'sim' | 'drawing'>('sim');
const selectedDrawing = ref<number | null>(null);
const hasDrawing = computed(() => !!program.value?.order.attachments.some((a) => previewType(a)));
const menu = ref<'' | 'snippets' | 'more'>('');
const printWithCode = ref(true);
const printing = ref(false);

// --- Laden
function applyProgram(p: Program) {
  program.value = p;
  code.value = p.code;
  Object.assign(meta, {
    number: p.number, name: p.name, machine_id: p.machine?.id ?? null, status: p.status, stock: { ...p.stock },
    part: { ...defaultPartSetup(), ...p.part }, notes: p.notes,
    tooling: p.tooling.map((t) => ({ ...t })),
  });
  saved.value = { code: p.code, meta: JSON.stringify(meta) };
}

async function load() {
  try {
    await loadMachines();
    applyProgram(await apiService.getProgram(props.id));
    document.title = `O${meta.number} ${meta.name} – CNC-Werkstatt`;
  } catch (e) {
    loadError.value = errorMessage(e);
  }
}
onMounted(load);
watch(() => props.id, () => {
  program.value = null;
  load();
});
onBeforeUnmount(() => (document.title = 'CNC-Werkstatt'));

const machine = computed(() => session.machines.find((m) => m.id === meta.machine_id) ?? null);
const kind = computed<'lathe' | 'mill'>(() => machine.value?.kind ?? (meta.stock.shape === 'cylinder' ? 'lathe' : 'mill'));
const machineDefs = computed(() => ({ codes: machine.value?.codes ?? [], axes: machine.value?.axes ?? [] }));
const dirty = computed(() => code.value !== saved.value.code || JSON.stringify(meta) !== saved.value.meta);

// --- Simulation
const options = computed<(InterpretOptions & { home: [number, number, number] }) | null>(() => {
  if (!program.value) return null;
  const m = machine.value;
  const s = meta.stock;
  const lathe = kind.value === 'lathe';
  return {
    kind: kind.value,
    diameterMode: m ? m.diameter_mode : lathe,
    latheSystem: m?.lathe_system ?? 'A',
    decimalPointCheck: m ? m.decimal_point_check : true,
    rapidRate: m?.rapid_rate ?? 10000,
    maxRpm: m?.max_rpm ?? 4000,
    // Rüstplan des Programms – nicht die Grundbelegung der Maschine
    tools: (meta.tooling ?? []).map((t) => ({ number: t.number, name: t.name, kind: t.kind, diameter: t.diameter, corner_radius: t.corner_radius, live: t.live })),
    axes: m?.axes ?? [],
    codes: m?.codes ?? [],
    subMirror: m?.features?.sub_z_mirror ?? true,
    // Startpunkt (Werkzeugwechselposition) sinnvoll neben das Rohteil legen
    home: lathe ? [Math.max(s.d / 2 + 40, 50), 0, (s.f || 0) + 80] : [s.x0 + s.w / 2, s.y0 + s.h / 2, 100],
  };
});
const { toolpath, busy } = useToolpath(code, options);

// --- 3D-Modell des Auftrags als Fertigteil in der Simulation
const partSetup = computed(() => meta.part);
const part = usePart(computed(() => program.value?.order.attachments ?? []), partSetup, kind);
const diagnostics = computed(() => toolpath.value?.diagnostics ?? []);
const counts = computed(() => {
  const c = { error: 0, warning: 0, info: 0 };
  for (const d of diagnostics.value) c[d.severity]++;
  return c;
});
const toolList = computed(() => meta.tooling ?? []);
/** Aufgerufene Werkzeuge ohne Platz im Rüstplan (für das Hinweis-Zeichen am Reiter) */
const unplanned = computed(() => (toolpath.value?.tools ?? []).filter((u) => !toolList.value.some((s) => s.number === u.number)).length);

const ranges = computed(() => {
  const b = toolpath.value?.feedBounds;
  if (!b) return null;
  const lathe = kind.value === 'lathe';
  const f = (v: number) => v.toFixed(2);
  const dm = toolpath.value!.diameterMode ? 2 : 1;
  if (lathe && toolpath.value!.hasMill) {
    // Mit C-/Y-Achse: Abstand von der Drehachse statt kartesischem X
    const tp = toolpath.value!;
    let rmin = Infinity, rmax = 0;
    for (let k = 0; k < tp.count; k++) {
      if (tp.type[k] !== SEG_FEED) continue;
      for (const o of [k * 6, k * 6 + 3]) {
        const r = Math.hypot(tp.pts[o], tp.pts[o + 1]);
        if (r < rmin) rmin = r;
        if (r > rmax) rmax = r;
      }
    }
    return [`X (Ø) ${f(rmin * dm)} … ${f(rmax * dm)}`, `Z ${f(b.min[2])} … ${f(b.max[2])}`, 'mit C-Achse'];
  }
  return lathe
    ? [`X (Ø) ${f(b.min[0] * dm)} … ${f(b.max[0] * dm)}`, `Z ${f(b.min[2])} … ${f(b.max[2])}`]
    : [`X ${f(b.min[0])} … ${f(b.max[0])}`, `Y ${f(b.min[1])} … ${f(b.max[1])}`, `Z ${f(b.min[2])} … ${f(b.max[2])}`];
});

// --- Speichern
async function save(force = false) {
  if (!program.value || saving.value) return;
  if (!meta.name.trim()) {
    tab.value = 'data';
    saveError.value = 'Bitte eine Bezeichnung eingeben.';
    return;
  }
  saving.value = true;
  saveError.value = '';
  try {
    let base = program.value.version;
    if (force) base = (await apiService.getProgram(props.id)).version;
    const sentCode = code.value;
    const p = await apiService.updateProgram(props.id, {
      ...meta, code: sentCode, base_version: base, profile_id: session.profileId, comment: comment.value,
    });
    // Während des Speicherns weitergetippt? Dann diese Änderungen behalten
    const typed = code.value !== sentCode ? code.value : null;
    applyProgram(p);
    if (typed !== null) code.value = typed;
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
  try {
    const p = await apiService.createProgram({
      ...meta, number: '', name: `${meta.name} (Kopie)`.slice(0, 150), status: 'draft', code: code.value,
      order_id: program.value!.order.id, kind: 'nc', use_template: false, profile_id: session.profileId,
    });
    saved.value = { code: code.value, meta: JSON.stringify(meta) }; // nicht nachfragen beim Verlassen
    conflict.value = null;
    router.push({ name: 'editor', params: { id: p.id } });
  } catch (e) {
    saveError.value = errorMessage(e);
  }
}

async function reload() {
  conflict.value = null;
  applyProgram(await apiService.getProgram(props.id));
}

async function duplicate() {
  menu.value = '';
  if (dirty.value && !confirm('Die Kopie wird vom gespeicherten Stand erstellt. Ungespeicherte Änderungen bleiben hier offen. Weiter?')) return;
  const p = await apiService.duplicateProgram(props.id, session.profileId);
  router.push({ name: 'editor', params: { id: p.id } });
}

async function download() {
  if (dirty.value) {
    if (!confirm('Es gibt ungespeicherte Änderungen. Jetzt speichern und dann herunterladen?')) return;
    await save();
    if (dirty.value) return;
  }
  window.location.href = apiService.downloadUrl(props.id);
}

function printSheet(withCode: boolean) {
  menu.value = '';
  printWithCode.value = withCode;
  // Rüstblatt nur zum Drucken einblenden: sonst würde es den ganzen Code bei jedem Tastendruck mitrendern
  printing.value = true;
  setTimeout(() => {
    window.print();
    printing.value = false;
  }, 50);
}

// --- Textwerkzeuge
function transform(fn: (s: string) => string) {
  menu.value = '';
  editor.value?.replaceAll(fn(code.value));
}

function insertSnippet(text: string) {
  menu.value = '';
  editor.value?.insertAtCursor(text);
}
const hasLiveTools = computed(() => {
  const m = machine.value;
  return !!m && m.kind === 'lathe' && (m.features?.live_tools || m.features?.c_axis || m.axes.some((a) => a.role === 'c_main'));
});
const snippets = computed(() => {
  if (kind.value !== 'lathe') return MILL_SNIPPETS;
  if (!hasLiveTools.value) return LATHE_SNIPPETS;
  const end = LATHE_SNIPPETS[LATHE_SNIPPETS.length - 1];
  return [...LATHE_SNIPPETS.slice(0, -1), ...liveToolSnippets(machine.value?.codes ?? []), end];
});

function onPick(line: number) {
  editor.value?.gotoLine(line);
  mobilePane.value = 'code';
}

function loadRevision(text: string, version: number) {
  code.value = text;
  comment.value = `Zurückgeholt von v${version}`;
}

// --- Verlassen mit ungespeicherten Änderungen
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    e.preventDefault();
    e.returnValue = '';
  }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload));
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));
onBeforeRouteLeave(() => !dirty.value || confirm('Ungespeicherte Änderungen verwerfen?'));

// Auch Strg+P soll das Rüstblatt drucken
const beforePrint = () => (printing.value = true);
const afterPrint = () => (printing.value = false);
onMounted(() => {
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
});
onBeforeUnmount(() => {
  window.removeEventListener('beforeprint', beforePrint);
  window.removeEventListener('afterprint', afterPrint);
});

function onGlobalKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey));

// --- Trennlinie Editor/Simulation verschiebbar
const split = ref(Number(localStorage.getItem('cnc_split')) || 46);
const body = ref<HTMLDivElement | null>(null);
function startSplit(e: PointerEvent) {
  const el = body.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const move = (ev: PointerEvent) => {
    split.value = Math.min(75, Math.max(25, ((ev.clientX - rect.left) / rect.width) * 100));
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    localStorage.setItem('cnc_split', String(Math.round(split.value)));
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  e.preventDefault();
}

watch(() => meta.machine_id, () => loadMachines().catch(() => {}));
const closeMenus = () => (menu.value = '');
onMounted(() => window.addEventListener('click', closeMenus));
onBeforeUnmount(() => window.removeEventListener('click', closeMenus));
</script>

<template>
  <div v-if="loadError" class="p-8 text-center">
    <p class="text-rose-700 mb-4">{{ loadError }}</p>
    <RouterLink to="/" class="btn-secondary">Zur Übersicht</RouterLink>
  </div>
  <div v-else-if="!program" class="p-8 text-center text-slate-400">Lade Programm …</div>

  <div v-else class="h-full flex flex-col">
    <!-- Werkzeugleiste -->
    <div class="shrink-0 bg-white border-b border-slate-200 px-2 py-1.5 flex flex-wrap items-center gap-1.5 print:hidden">
      <RouterLink :to="{ name: 'order', params: { id: program.order.id } }" class="btn-ghost !p-1.5" title="Zum Auftrag"><ArrowLeft class="h-4 w-4" /></RouterLink>
      <div class="min-w-0 mr-2">
        <div class="font-bold text-slate-900 truncate leading-tight">
          <span class="font-mono">{{ meta.number ? 'O' + meta.number : '' }}</span> {{ meta.name }}
        </div>
        <div class="text-[11px] text-slate-500 leading-tight truncate">
          <RouterLink :to="{ name: 'order', params: { id: program.order.id } }" class="hover:text-sky-700 hover:underline">Auftrag {{ program.order.number }}</RouterLink>
          · {{ machine?.name ?? 'keine Maschine' }} · v{{ program.version }}
          <template v-if="program.updated_by"> · {{ program.updated_by.short }} {{ formatDateTime(program.updated_at) }}</template>
        </div>
      </div>
      <select v-model="meta.status" class="input !w-auto !py-1 !text-xs font-semibold" :class="STATUS[meta.status].cls" title="Status">
        <option v-for="(s, key) in STATUS" :key="key" :value="key">{{ s.label }}</option>
      </select>

      <div class="relative" @click.stop>
        <button class="btn-secondary !py-1.5" @click="menu = menu === 'snippets' ? '' : 'snippets'" title="Baustein an der Cursorposition einfügen">
          <Puzzle class="h-4 w-4" /> <span class="hidden xl:inline">Baustein</span> <ChevronDown class="h-3 w-3" />
        </button>
        <div v-if="menu === 'snippets'" class="absolute z-30 mt-1 w-72 card py-1 max-h-96 overflow-auto">
          <button v-for="s in snippets" :key="s.label" class="w-full text-left px-3 py-1.5 text-sm hover:bg-sky-50 cursor-pointer" @click="insertSnippet(s.code)">
            {{ s.label }}
          </button>
        </div>
      </div>
      <div class="relative" @click.stop>
        <button class="btn-secondary !py-1.5" @click="menu = menu === 'more' ? '' : 'more'">
          <ListOrdered class="h-4 w-4" /> <span class="hidden xl:inline">Mehr</span> <ChevronDown class="h-3 w-3" />
        </button>
        <div v-if="menu === 'more'" class="absolute z-30 mt-1 w-72 card py-1">
          <button class="menu-item" @click="transform((s) => renumber(s, 10, 10))">Satznummern neu (N10, N20 …)</button>
          <button class="menu-item" @click="transform(removeNumbers)">Satznummern entfernen</button>
          <button class="menu-item" @click="transform(upperCase)">Alles in Großbuchstaben</button>
          <hr class="my-1 border-slate-100" />
          <button class="menu-item" @click="printSheet(false)"><Printer class="h-4 w-4" /> Rüstblatt drucken</button>
          <button class="menu-item" @click="printSheet(true)"><Printer class="h-4 w-4" /> Rüstblatt + Programm drucken</button>
          <button class="menu-item" @click="duplicate"><Copy class="h-4 w-4" /> Als Kopie anlegen</button>
        </div>
      </div>

      <div class="ml-auto flex items-center gap-1.5">
        <span v-if="busy" class="text-[11px] text-slate-400">rechnet …</span>
        <span v-else-if="dirty" class="text-[11px] font-semibold text-amber-600">● ungespeichert</span>
        <span v-else-if="lastSaved" class="text-[11px] text-emerald-600">gespeichert {{ lastSaved }}</span>
        <button class="btn-secondary !py-1.5" @click="download" title="Als Datei für die Maschine herunterladen">
          <Download class="h-4 w-4" /> <span class="hidden lg:inline">Datei</span>
        </button>
        <button class="btn-primary !py-1.5" :disabled="saving" @click="save()" title="Speichern (Strg+S)">
          <Save class="h-4 w-4" /> Speichern
        </button>
      </div>
      <p v-if="saveError" class="w-full text-xs text-rose-700 whitespace-pre-line">{{ saveError }}</p>
    </div>

    <!-- Umschalter für schmale Bildschirme -->
    <div class="lg:hidden flex border-b border-slate-200 bg-white text-sm print:hidden">
      <button v-for="p in ([['code', 'Code'], ['sim', 'Simulation'], ['info', 'Prüfung & Daten']] as const)" :key="p[0]"
        class="flex-1 py-2 font-semibold cursor-pointer" :class="mobilePane === p[0] ? 'text-sky-700 border-b-2 border-sky-600' : 'text-slate-500'"
        @click="mobilePane = p[0]">{{ p[1] }}<template v-if="p[0] === 'info' && counts.error"> ({{ counts.error }})</template></button>
    </div>

    <div ref="body" class="flex-1 min-h-0 flex print:hidden">
      <!-- Editor -->
      <div class="min-w-0 h-full border-r border-slate-200 lg:block" :class="mobilePane === 'code' ? 'block w-full' : 'hidden'" :style="{ '--split': split + '%' }" id="editor-pane">
        <CodeEditor
          ref="editor" v-model="code" :diagnostics="diagnostics" :play-line="playLine" :machine-kind="kind" :machine-defs="machineDefs"
          @cursor-line="cursorLine = $event" @save="save()"
        />
      </div>
      <div class="hidden lg:block w-1.5 shrink-0 cursor-col-resize bg-slate-100 hover:bg-sky-200 transition" @pointerdown="startSplit"></div>

      <!-- Simulation + Infos -->
      <div class="min-w-0 flex-1 h-full flex-col lg:flex" :class="mobilePane !== 'code' ? 'flex' : 'hidden'">
        <div class="flex-1 min-h-0 relative lg:block" :class="mobilePane === 'sim' ? 'block' : 'hidden'">
          <div class="absolute top-1.5 left-2 z-20 flex bg-slate-900/90 border border-slate-700 rounded-lg p-0.5 text-xs font-semibold">
            <button class="px-2.5 py-1 rounded-md cursor-pointer" :class="rightView === 'sim' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'" @click="rightView = 'sim'">Simulation</button>
            <button class="px-2.5 py-1 rounded-md cursor-pointer" :class="rightView === 'drawing' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'" :title="hasDrawing ? 'Zeichnung aus dem Auftrag anzeigen' : 'Im Auftrag ist noch keine Zeichnung hinterlegt'" @click="rightView = 'drawing'">Zeichnung</button>
          </div>
          <div v-if="rightView === 'drawing'" class="absolute inset-0 z-10 pt-11 bg-slate-800">
            <DrawingPane v-model:selected="selectedDrawing" :attachments="program.order.attachments" :order-id="program.order.id" :material="program.order.material_ref" dark />
          </div>
          <PathViewer
            ref="viewer" :toolpath="toolpath" :stock="meta.stock" :tools="toolList" :cursor-line="cursorLine" :part="part.part.value"
            @play-line="playLine = $event" @pick="onPick"
          >
            <PartMenu
              v-if="meta.part" v-model:setup="meta.part" :kind="kind" :models="part.models.value" :attachment="part.attachment.value"
              :geometry="part.geometry.value" :loading="part.loading.value" :error="part.error.value"
            />
            <button class="viewer-action" title="Simulation bis zur Cursorzeile im Editor" @click="viewer?.runToLine(cursorLine)">
              <Target class="h-3.5 w-3.5" /> Bis Zeile {{ cursorLine + 1 }}
            </button>
          </PathViewer>
        </div>

        <div class="lg:h-[38%] lg:min-h-48 shrink-0 bg-white border-t border-slate-200 flex-col lg:flex" :class="mobilePane === 'info' ? 'flex flex-1' : 'hidden'">
          <div class="flex border-b border-slate-200 text-xs font-semibold shrink-0 overflow-x-auto">
            <button class="tab" :class="{ active: tab === 'check' }" @click="tab = 'check'">
              Prüfung
              <span v-if="counts.error" class="badge bg-rose-600">{{ counts.error }}</span>
              <span v-if="counts.warning" class="badge bg-amber-500">{{ counts.warning }}</span>
            </button>
            <button class="tab" :class="{ active: tab === 'tooling' }" @click="tab = 'tooling'">
              Rüstplan
              <span v-if="unplanned" class="badge bg-amber-500" :title="`${unplanned} aufgerufene(s) Werkzeug(e) nicht belegt`">{{ unplanned }}</span>
            </button>
            <button class="tab" :class="{ active: tab === 'tools' }" @click="tab = 'tools'">Laufzeit</button>
            <button class="tab" :class="{ active: tab === 'data' }" @click="tab = 'data'">Programmdaten</button>
            <button class="tab" :class="{ active: tab === 'versions' }" @click="tab = 'versions'">Versionen</button>
          </div>
          <div class="flex-1 min-h-0 overflow-auto p-3">
            <!-- Prüfung -->
            <template v-if="tab === 'check'">
              <p v-if="!diagnostics.length" class="text-sm text-emerald-700">✓ Keine Auffälligkeiten gefunden.</p>
              <ul class="space-y-0.5">
                <li
                  v-for="(d, k) in diagnostics" :key="k" class="flex items-start gap-2 text-sm px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer"
                  @click="editor?.gotoLine(d.line); mobilePane = 'code'"
                >
                  <CircleAlert v-if="d.severity === 'error'" class="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <AlertTriangle v-else-if="d.severity === 'warning'" class="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  <Info v-else class="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                  <span class="font-mono text-xs text-slate-400 w-12 shrink-0 mt-0.5">Z. {{ d.line + 1 }}</span>
                  <span class="text-slate-700">{{ d.message }}</span>
                </li>
              </ul>
              <p class="text-[11px] text-slate-400 mt-3">
                Die Prüfung ersetzt kein Einfahren an der Maschine: Korrekturen, Nullpunkte und Spannmittel kennt die Simulation nicht.
              </p>
            </template>

            <!-- Rüstplan -->
            <template v-else-if="tab === 'tooling'">
              <ToolingEditor
                v-model="meta.tooling!" :code="code" :lathe="kind === 'lathe'" :machine="machine" :program-id="program.id"
                :uses="toolpath?.tools ?? []" @goto="onPick"
              />
            </template>

            <!-- Laufzeit -->
            <template v-else-if="tab === 'tools'">
              <div v-if="toolpath" class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                <div class="stat"><span>Laufzeit gesamt</span><b>{{ formatDuration(toolpath.stats.totalTime) }}</b></div>
                <div class="stat"><span>davon Schnitt</span><b>{{ formatDuration(toolpath.stats.feedTime) }}</b></div>
                <div class="stat"><span>Eilgang</span><b>{{ formatDuration(toolpath.stats.rapidTime) }}</b></div>
                <div class="stat"><span>Werkzeugwechsel</span><b>{{ toolpath.stats.toolChanges }}</b></div>
                <div class="stat"><span>Schnittweg</span><b>{{ (toolpath.stats.feedLength / 1000).toFixed(2) }} m</b></div>
                <div class="stat"><span>Eilgangweg</span><b>{{ (toolpath.stats.rapidLength / 1000).toFixed(2) }} m</b></div>
                <div class="stat col-span-2"><span>Bearbeitungsbereich</span><b class="!text-xs font-mono">{{ ranges?.join('  ·  ') ?? '–' }}</b></div>
              </div>
              <table class="w-full text-sm">
                <thead class="text-[11px] text-slate-500 uppercase"><tr><th class="text-left py-1">T</th><th class="text-left">Werkzeug</th><th class="text-left hidden sm:table-cell">Art</th><th class="text-right">ab Zeile</th><th class="text-right">Schnittzeit</th></tr></thead>
                <tbody>
                  <tr v-for="t in toolpath?.tools ?? []" :key="t.number" class="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" @click="editor?.gotoLine(t.firstLine)">
                    <td class="py-1 font-mono font-bold">T{{ String(t.number).padStart(2, '0') }}</td>
                    <td :class="t.known ? '' : 'text-amber-700'">{{ t.name || (t.known ? '–' : 'nicht im Rüstplan') }}</td>
                    <td class="hidden sm:table-cell text-slate-500">{{ TOOL_KINDS[t.kind] ?? '' }}{{ t.diameter ? ` Ø${t.diameter}` : '' }}</td>
                    <td class="text-right tabular-nums">{{ t.firstLine + 1 }}</td>
                    <td class="text-right tabular-nums">{{ formatDuration(t.cutTime) }}</td>
                  </tr>
                  <tr v-if="!toolpath?.tools.length"><td colspan="5" class="py-2 text-slate-500">Kein Werkzeugaufruf (T…) im Programm.</td></tr>
                </tbody>
              </table>
              <p class="text-[11px] text-slate-400 mt-2">
                Zeiten sind Schätzwerte aus Vorschub, Drehzahl und Eilgang der Maschine (ohne Beschleunigung und Werkzeugwechselzeit).
              </p>
            </template>

            <!-- Programmdaten -->
            <template v-else-if="tab === 'data'">
              <div class="grid sm:grid-cols-2 gap-3">
                <label><span class="label">Bezeichnung *</span><input v-model="meta.name" class="input" maxlength="150" /></label>
                <label><span class="label">Programmnummer</span><input v-model="meta.number" class="input font-mono" maxlength="20" /></label>
                <label>
                  <span class="label">Maschine</span>
                  <select v-model="meta.machine_id" class="input">
                    <option :value="null">– keine –</option>
                    <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }}</option>
                  </select>
                </label>
                <div class="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm">
                  <span class="label">Auftrag</span>
                  <RouterLink :to="{ name: 'order', params: { id: program.order.id } }" class="font-semibold text-sky-700 hover:underline">{{ program.order.number }} {{ program.order.title }}</RouterLink>
                  <div class="text-xs text-slate-500">
                    {{ [program.order.part_number && `Zeichnung ${program.order.part_number}${program.order.drawing_index ? ' Ind. ' + program.order.drawing_index : ''}`, program.order.customer, program.order.material, program.order.quantity ? program.order.quantity + ' Stk.' : '', program.order.due_date ? 'Termin ' + formatDay(program.order.due_date) : ''].filter(Boolean).join(' · ') }}
                  </div>
                </div>
                <div class="sm:col-span-2"><span class="label">Rohteil</span><StockFields v-model="meta.stock" /></div>
                <label class="sm:col-span-2">
                  <span class="label">Notizen / Aufspannung / Hinweise für den Werker</span>
                  <textarea v-model="meta.notes" rows="4" class="input" placeholder="z. B. Spannlänge 45 mm, weiche Backen, Nullpunkt Stirnseite"></textarea>
                </label>
              </div>
              <p class="text-[11px] text-slate-400 mt-2">Änderungen werden mit „Speichern“ übernommen. Angelegt von {{ program.created_by?.name ?? '–' }} am {{ formatDateTime(program.created_at) }}.</p>
            </template>

            <!-- Versionen -->
            <template v-else>
              <div class="flex gap-2 mb-3">
                <input v-model="comment" class="input" placeholder="Änderungsnotiz für die nächste Version (optional)" maxlength="255" @keydown.enter="save()" />
                <button class="btn-primary" :disabled="saving" @click="save()"><Save class="h-4 w-4" /> Speichern</button>
              </div>
              <RevisionsPanel :program-id="program.id" :version="program.version" :current-code="code" @load="(r) => loadRevision(r.code, r.version)" />
            </template>
          </div>
        </div>
      </div>
    </div>

    <SetupSheet v-if="printing" :program="{ ...program, ...meta }" :code="code" :machine="machine" :toolpath="toolpath" :with-code="printWithCode" />

    <Modal v-if="conflict" title="Programm wurde zwischenzeitlich geändert" @close="conflict = null">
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
@media (min-width: 1024px) {
  #editor-pane { width: var(--split); flex: none; }
}
.menu-item {
  @apply w-full text-left px-3 py-1.5 text-sm hover:bg-sky-50 cursor-pointer flex items-center gap-2;
}
.tab {
  @apply px-3 py-2 text-slate-500 hover:text-slate-900 border-b-2 border-transparent cursor-pointer flex items-center gap-1 whitespace-nowrap;
}
.tab.active {
  @apply text-sky-700 border-sky-600;
}
.badge {
  @apply text-white text-[10px] rounded-full px-1.5 min-w-4 text-center;
}
.stat {
  @apply bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 flex flex-col;
}
.stat span {
  @apply text-[10px] uppercase tracking-wide text-slate-500 font-semibold;
}
.viewer-action {
  @apply pointer-events-auto flex items-center gap-1 bg-slate-800/90 border border-slate-700 text-slate-200 hover:text-white
         text-xs font-semibold rounded-lg px-2 py-1 cursor-pointer transition;
}
.stat b {
  @apply text-slate-900 tabular-nums;
}
</style>
