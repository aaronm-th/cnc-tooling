<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useLeaveGuard } from '../lib/leaveGuard';
import {
  AlertTriangle, ArrowLeft, Braces, ChevronDown, CircleAlert, Code2, Copy, Download, FileImage, Info, ListOrdered, MonitorPlay,
  PanelBottom, PanelRight, Printer, Puzzle, Save, Search, Send, Settings2, SquarePlus, Target, X, HardDriveDownload,
} from 'lucide-vue-next';
import DrawingPane from '../components/DrawingPane.vue';
import { apiService, errorMessage, isConflict } from '../services/api';
import { loadMachines, loadSnippets, session, askProfile, lastProfileId, profileRequired } from '../stores/session';
import type { Program, ProgramMeta, Snippet, SnippetData } from '../types';
import { STATUS, TOOL_KINDS, formatDateTime, formatDay, formatDuration, previewType, toolKindSize } from '../utils';
import { useToolpath } from '../lib/gcode/useToolpath';
import { SEG_FEED } from '../lib/gcode/types';
import { interpretOptions } from '../lib/gcode/options';
import { removeNumbers, renumber, upperCase } from '../lib/gcode/textTools';
import { SNIPPET_GROUPS, fillSnippet, placeholders, searchSnippets, snippetsFor } from '../lib/gcode/snippets';
import SnippetForm from '../components/SnippetForm.vue';
import SnippetInsert from '../components/SnippetInsert.vue';
import CodeEditor from '../components/CodeEditor.vue';
import PathViewer from '../components/PathViewer.vue';
import StockFields from '../components/StockFields.vue';
import RevisionsPanel from '../components/RevisionsPanel.vue';
import SetupSheet from '../components/SetupSheet.vue';
import Modal from '../components/Modal.vue';
import ProfileSelect from '../components/ProfileSelect.vue';
import ToolingEditor from '../components/ToolingEditor.vue';
import PartMenu from '../components/PartMenu.vue';
import SendToMachine from '../components/ftp/SendToMachine.vue';
import FetchFromMachine from '../components/ftp/FetchFromMachine.vue';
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
const options = computed(() => (program.value ? interpretOptions(meta.stock, machine.value, meta.tooling ?? []) : null));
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
    tab.value = 'data';
    showPane('details');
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
    const sentCode = code.value;
    const p = await apiService.updateProgram(props.id, {
      ...meta, code: sentCode, base_version: base, profile_id: profileId, comment: comment.value,
    });
    // Während des Speicherns weitergetippt? Dann diese Änderungen behalten
    const typed = code.value !== sentCode ? code.value : null;
    applyProgram(p);
    if (typed !== null) code.value = typed;
    comment.value = '';
    // Code kam von der Maschine: im Übertragungsprotokoll vermerken (Version = die eben gespeicherte)
    if (fetchedFrom.value && sentCode === fetchedFrom.value.code) {
      const f = fetchedFrom.value;
      fetchedFrom.value = null;
      apiService.logFetch(props.id, { machine_id: f.machineId, path: f.path, profile_id: profileId }).catch(() => {});
    }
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
  const profileId = await askProfile('Wer legt die Kopie an?');
  if (profileId === undefined) return;
  try {
    const p = await apiService.createProgram({
      ...meta, number: '', name: `${meta.name} (Kopie)`.slice(0, 150), status: 'draft', code: code.value,
      order_id: program.value!.order.id, kind: 'nc', use_template: false, profile_id: profileId,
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
  const profileId = await askProfile('Wer legt die Kopie an?');
  if (profileId === undefined) return;
  const p = await apiService.duplicateProgram(props.id, profileId);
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

// --- Bausteine (Seite „Bausteine“), passend zur Maschine; mit Platzhaltern -> erst Werte abfragen
const hasLiveTools = computed(() => {
  const m = machine.value;
  return !!m && m.kind === 'lathe' && (m.features?.live_tools || m.features?.c_axis || m.axes.some((a) => a.role === 'c_main'));
});
const snippetQ = ref('');
const snippetError = ref('');
const snippets = computed(() => snippetsFor(session.snippets, { kind: kind.value, machineId: meta.machine_id, live: hasLiveTools.value }));
const snippetGroups = computed(() => {
  const found = searchSnippets(snippets.value, snippetQ.value);
  return SNIPPET_GROUPS.map((g) => ({ ...g, items: found.filter((s) => s.group === g.id) })).filter((g) => g.items.length);
});
const inserting = ref<Snippet | null>(null);
const newSnippet = ref<SnippetData | null>(null);
async function openSnippets() {
  menu.value = menu.value === 'snippets' ? '' : 'snippets';
  if (menu.value !== 'snippets') return;
  snippetQ.value = '';
  snippetError.value = '';
  try {
    await loadSnippets();
  } catch (e) {
    snippetError.value = errorMessage(e);
  }
}
function pickSnippet(s: Snippet) {
  menu.value = '';
  if (placeholders(s.code).length) inserting.value = s;
  else insertSnippet(fillSnippet(s.code, {}, machine.value?.codes ?? []));
}
function insertSnippet(text: string) {
  inserting.value = null;
  editor.value?.insertAtCursor(text);
}
function saveSelectionAsSnippet() {
  menu.value = '';
  const code = editor.value?.selectedLines() ?? '';
  if (!code.trim()) {
    alert('Erst im Editor die Zeilen markieren, die als Baustein gespeichert werden sollen.');
    return;
  }
  newSnippet.value = { name: '', group: 'other', kind: kind.value, machine_ids: meta.machine_id ? [meta.machine_id] : [], needs_live: false, description: '', code };
}

function onPick(line: number) {
  showPane('code');
  editor.value?.gotoLine(line);
}

// --- FTP: an die Maschine senden / von ihr holen
const ftpDialog = ref<'' | 'send' | 'fetch'>('');
const fetchedFrom = ref<null | { machineId: number; path: string; code: string }>(null);
const canFtp = computed(() => !!machine.value?.ftp_enabled);
const anyFtp = computed(() => session.machines.some((m) => m.ftp_enabled));
/** wie im Backend (Program.filename): O-Nummer plus Dateiendung der Maschine */
const machineFilename = computed(() => {
  const ext = machine.value?.file_extension ?? '.nc';
  const base = meta.number ? `O${meta.number}` : (meta.name || `programm_${props.id}`);
  return base.replace(/[^\w.-]/g, '_') + ext;
});
async function openSend() {
  menu.value = '';
  if (dirty.value) {
    if (!confirm('Gesendet wird der gespeicherte Stand. Jetzt speichern und dann senden?')) return;
    await save();
    if (dirty.value) return;
  }
  ftpDialog.value = 'send';
}
function openFetch() {
  menu.value = '';
  ftpDialog.value = 'fetch';
}
function takeFromMachine(text: string, path: string, machineId?: number, confirmed = false) {
  if (dirty.value && !confirm('Ungespeicherte Änderungen im Editor werden durch den Stand der Maschine ersetzt. Weiter?')) return;
  if (!dirty.value && !confirmed && !confirm(`Code im Editor durch den Stand der Maschine (${path}) ersetzen?\n\nGespeichert wird erst mit „Speichern“ – als neue Version mit Vermerk der Herkunft.`)) return;
  const normalizedText = text.replace(/\r\n?/g, '\n');
  code.value = normalizedText;
  const m = session.machines.find((x) => x.id === (machineId ?? machine.value?.id));
  comment.value = `Von ${m?.name ?? 'der Maschine'} geholt (${path})`.slice(0, 255);
  if (m) fetchedFrom.value = { machineId: m.id, path, code: normalizedText };
  ftpDialog.value = '';
  showPane('code');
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
useLeaveGuard(dirty, () => save(), 'Das Programm hat ungespeicherte Änderungen.');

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

// --- Bereiche (Code, Simulation, Zeichnung, Details): ein-/ausblendbar, Größen verschiebbar, im Browser gemerkt
type Pane = 'code' | 'sim' | 'drawing' | 'details';
const PANES = [
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'sim', label: 'Simulation', icon: MonitorPlay },
  { id: 'drawing', label: 'Zeichnung', icon: FileImage },
  { id: 'details', label: 'Details', icon: ListOrdered },
] as const;
interface Layout {
  show: Record<Pane, boolean>;
  dock: 'bottom' | 'right'; // Details unter oder neben Simulation/Zeichnung
  code: number; // Breite Code in %
  sim: number; // Anteil Simulation neben der Zeichnung in %
  detailsBottom: number; // Höhe Details unten in %
  detailsRight: number; // Breite Details rechts in %
}
const LAYOUT_KEY = 'cnc_editor_layout';
function loadLayout(): Layout {
  const def: Layout = {
    show: { code: true, sim: true, drawing: false, details: true }, dock: 'bottom',
    code: Number(localStorage.getItem('cnc_split')) || 46, sim: 50, detailsBottom: 38, detailsRight: 38,
  };
  try {
    const s = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null');
    if (s && typeof s === 'object') return { ...def, ...s, show: { ...def.show, ...s.show } };
  } catch { /* defekter Eintrag: Standard */ }
  return def;
}
const layout = reactive(loadLayout());
watch(layout, () => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)), { deep: true });

// Schmale Bildschirme: immer nur ein Bereich, Umschalter darüber
const mq = window.matchMedia('(min-width: 1024px)');
const desktop = ref(mq.matches);
const onMq = () => (desktop.value = mq.matches);
onMounted(() => mq.addEventListener('change', onMq));
onBeforeUnmount(() => mq.removeEventListener('change', onMq));
const mobilePane = ref<Pane>('code');

const vis = (p: Pane) => (desktop.value ? layout.show[p] : mobilePane.value === p);
const shownCount = computed(() => PANES.filter((p) => layout.show[p.id]).length);
const rowVisible = computed(() => vis('sim') || vis('drawing'));
const rightVisible = computed(() => rowVisible.value || vis('details'));
const dock = computed(() => (desktop.value ? layout.dock : 'bottom'));

function togglePane(p: Pane) {
  if (layout.show[p] && shownCount.value <= 1) return; // einer bleibt immer
  layout.show[p] = !layout.show[p];
}
function showPane(p: Pane) {
  layout.show[p] = true;
  mobilePane.value = p;
}

// Bereiche ein-/ausgeblendet oder Details umgesetzt: Simulation an die neue Größe anpassen (nach dem Umbau des Layouts)
watch(() => [PANES.map((p) => vis(p.id)).join(), dock.value], () => {
  if (vis('sim')) requestAnimationFrame(() => requestAnimationFrame(() => viewer.value?.fit()));
});

const fixed = (pct: number) => ({ flex: `0 0 ${pct}%` });
const grow = { flex: '1 1 0%' };
const codeStyle = computed(() => (desktop.value && rightVisible.value ? fixed(layout.code) : grow));
const simStyle = computed(() => (desktop.value && vis('drawing') ? fixed(layout.sim) : grow));
const detailsStyle = computed(() => {
  if (!desktop.value || !rowVisible.value) return grow;
  return fixed(dock.value === 'bottom' ? layout.detailsBottom : layout.detailsRight);
});

const body = ref<HTMLDivElement | null>(null);
const rightGroup = ref<HTMLDivElement | null>(null);
const row = ref<HTMLDivElement | null>(null);
/** Ziehen an einer Trennlinie; solange liegt eine Fläche über allem, damit PDF-Vorschau & Co. die Maus nicht schlucken */
const resizing = ref<'' | 'x' | 'y'>('');
const clamp = (v: number) => Math.min(85, Math.max(15, v));
function drag(e: PointerEvent, el: HTMLElement | null, axis: 'x' | 'y', set: (f: number) => void) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const move = (ev: PointerEvent) => set(axis === 'x' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height);
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    resizing.value = '';
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  resizing.value = axis;
  e.preventDefault();
}
const dragCode = (e: PointerEvent) => drag(e, body.value, 'x', (f) => (layout.code = clamp(f * 100)));
const dragSim = (e: PointerEvent) => drag(e, row.value, 'x', (f) => (layout.sim = clamp(f * 100)));
function dragDetails(e: PointerEvent) {
  const bottom = dock.value === 'bottom';
  drag(e, rightGroup.value, bottom ? 'y' : 'x', (f) => {
    if (bottom) layout.detailsBottom = clamp((1 - f) * 100);
    else layout.detailsRight = clamp((1 - f) * 100);
  });
}

watch(() => meta.machine_id, () => loadMachines().catch(() => {}));
// Drehmaschine gewählt, Rohteil noch Quader: auf Rundmaterial umstellen (Ø/Länge bleiben)
watch(() => machine.value?.kind, (k) => { if (k === 'lathe' && meta.stock.shape === 'box') meta.stock.shape = 'cylinder'; });
const closeMenus = () => (menu.value = '');
onMounted(() => window.addEventListener('click', closeMenus));
onBeforeUnmount(() => window.removeEventListener('click', closeMenus));
</script>

<template>
  <div v-if="loadError" class="p-8 text-center">
    <p class="text-rose-700 mb-4">{{ loadError }}</p>
    <RouterLink to="/auftraege" class="btn-secondary">Zur Übersicht</RouterLink>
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
        <button class="btn-secondary !py-1.5" @click="openSnippets" title="Baustein an der Cursorposition einfügen">
          <Puzzle class="h-4 w-4" /> <span class="hidden xl:inline">Baustein</span> <ChevronDown class="h-3 w-3" />
        </button>
        <div v-if="menu === 'snippets'" class="absolute z-30 mt-1 w-80 card flex flex-col max-h-[70vh]">
          <div class="p-2 border-b border-slate-100 relative">
            <Search class="h-4 w-4 absolute left-4 top-4 text-slate-400" />
            <input v-model="snippetQ" class="input !pl-8 !py-1.5" placeholder="Baustein suchen …" autofocus
              @keydown.enter.prevent="snippetGroups[0]?.items[0] && pickSnippet(snippetGroups[0].items[0])" @keydown.esc="menu = ''" />
          </div>
          <div class="overflow-auto py-1 flex-1 min-h-0">
            <p v-if="snippetError" class="px-3 py-2 text-xs text-rose-700">{{ snippetError }}</p>
            <template v-for="g in snippetGroups" :key="g.id">
              <div class="px-3 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">{{ g.label }}</div>
              <button v-for="sn in g.items" :key="sn.id" class="w-full text-left px-3 py-1.5 text-sm hover:bg-sky-50 cursor-pointer flex items-center gap-2"
                :title="sn.description || sn.code" @click="pickSnippet(sn)">
                <span class="flex-1 min-w-0 truncate">{{ sn.name }}</span>
                <Braces v-if="placeholders(sn.code).length" class="h-3.5 w-3.5 text-sky-500 shrink-0" title="mit Platzhaltern – Werte werden abgefragt" />
              </button>
            </template>
            <p v-if="!snippetGroups.length && !snippetError" class="px-3 py-2 text-sm text-slate-500">{{ snippetQ ? 'Nichts gefunden.' : 'Keine Bausteine für diese Maschine.' }}</p>
          </div>
          <div class="border-t border-slate-100 py-1">
            <button class="menu-item" title="Markierte Zeilen im Editor als neuen Baustein speichern" @click="saveSelectionAsSnippet"><SquarePlus class="h-4 w-4" /> Markierung als Baustein speichern</button>
            <RouterLink to="/bausteine" class="menu-item" @click="menu = ''"><Settings2 class="h-4 w-4" /> Bausteine verwalten</RouterLink>
          </div>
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
          <template v-if="anyFtp">
            <hr class="my-1 border-slate-100" />
            <button v-if="canFtp" class="menu-item" @click="openSend"><Send class="h-4 w-4" /> An Maschine senden …</button>
            <button class="menu-item" @click="openFetch"><HardDriveDownload class="h-4 w-4" /> Von Maschine holen …</button>
          </template>
        </div>
      </div>

      <!-- Bereiche ein-/ausblenden -->
      <div class="hidden lg:flex bg-slate-100 border border-slate-200 rounded-lg p-0.5 gap-0.5" title="Bereiche ein- und ausblenden">
        <button
          v-for="p in PANES" :key="p.id" class="pane-toggle" :class="{ on: layout.show[p.id] }"
          :disabled="layout.show[p.id] && shownCount <= 1"
          :title="(layout.show[p.id] ? `${p.label} ausblenden` : `${p.label} einblenden`) + (p.id === 'drawing' && !hasDrawing ? ' – im Auftrag ist noch keine Zeichnung hinterlegt' : '')"
          @click="togglePane(p.id)"
        >
          <component :is="p.icon" class="h-4 w-4" /> <span class="hidden xl:inline">{{ p.label }}</span>
          <span v-if="p.id === 'details' && counts.error" class="badge bg-rose-600">{{ counts.error }}</span>
        </button>
      </div>

      <div class="ml-auto flex items-center gap-1.5">
        <span v-if="busy" class="text-[11px] text-slate-400">rechnet …</span>
        <span v-else-if="dirty" class="text-[11px] font-semibold text-amber-600">● ungespeichert</span>
        <span v-else-if="lastSaved" class="text-[11px] text-emerald-600">gespeichert {{ lastSaved }}</span>
        <button v-if="canFtp" class="btn-secondary !py-1.5" title="Per FTP an die Maschine senden" @click="openSend">
          <Send class="h-4 w-4" /> <span class="hidden lg:inline">An Maschine</span>
        </button>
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
      <button v-for="p in PANES" :key="p.id"
        class="flex-1 py-2 font-semibold cursor-pointer" :class="mobilePane === p.id ? 'text-sky-700 border-b-2 border-sky-600' : 'text-slate-500'"
        @click="mobilePane = p.id">{{ p.label }}<template v-if="p.id === 'details' && counts.error"> ({{ counts.error }})</template></button>
    </div>

    <div ref="body" class="flex-1 min-h-0 flex print:hidden">
      <!-- Code -->
      <div v-show="vis('code')" class="min-w-0 h-full" :style="codeStyle">
        <CodeEditor
          ref="editor" v-model="code" :diagnostics="diagnostics" :play-line="playLine" :machine-kind="kind" :machine-defs="machineDefs"
          @cursor-line="cursorLine = $event" @save="save()"
        />
      </div>
      <div v-if="desktop && vis('code') && rightVisible" class="resizer-x" title="Ziehen: Breite ändern" @pointerdown="dragCode"></div>

      <!-- Simulation / Zeichnung, daneben oder darunter die Details -->
      <div v-show="rightVisible" ref="rightGroup" class="min-w-0 min-h-0 flex-1 h-full flex" :class="dock === 'bottom' ? 'flex-col' : 'flex-row'">
        <div v-show="rowVisible" ref="row" class="flex-1 min-w-0 min-h-0 flex">
          <div v-show="vis('sim')" class="min-w-0 h-full relative" :style="simStyle">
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
          <div v-if="desktop && vis('sim') && vis('drawing')" class="resizer-x dark" title="Ziehen: Breite ändern" @pointerdown="dragSim"></div>
          <div v-show="vis('drawing')" class="min-w-0 h-full bg-slate-800" :style="grow">
            <DrawingPane
              v-model:selected="selectedDrawing" :attachments="program.order.attachments" :order-id="program.order.id"
              :material="program.order.material_ref" dark :closable="desktop && shownCount > 1" @close="togglePane('drawing')"
            />
          </div>
        </div>
        <div v-if="desktop && rowVisible && vis('details')" :class="dock === 'bottom' ? 'resizer-y' : 'resizer-x'" title="Ziehen: Größe ändern" @pointerdown="dragDetails"></div>

        <div v-show="vis('details')" class="min-w-0 min-h-0 bg-white flex flex-col" :style="detailsStyle">
          <div class="flex border-b border-slate-200 text-xs font-semibold shrink-0">
            <div class="flex flex-1 min-w-0 overflow-x-auto">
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
            <div v-if="desktop" class="flex items-center gap-0.5 px-1 shrink-0">
              <button v-if="rowVisible" class="icon-btn" :title="dock === 'bottom' ? 'Details rechts daneben anzeigen' : 'Details unten anzeigen'"
                @click="layout.dock = dock === 'bottom' ? 'right' : 'bottom'">
                <PanelRight v-if="dock === 'bottom'" class="h-4 w-4" /><PanelBottom v-else class="h-4 w-4" />
              </button>
              <button v-if="shownCount > 1" class="icon-btn" title="Details ausblenden" @click="togglePane('details')"><X class="h-4 w-4" /></button>
            </div>
          </div>
          <div class="flex-1 min-h-0 overflow-auto p-3">
            <!-- Prüfung -->
            <template v-if="tab === 'check'">
              <p v-if="!diagnostics.length" class="text-sm text-emerald-700">✓ Keine Auffälligkeiten gefunden.</p>
              <ul class="space-y-0.5">
                <li
                  v-for="(d, k) in diagnostics" :key="k" class="flex items-start gap-2 text-sm px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer"
                  @click="onPick(d.line)"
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
                    <td class="hidden sm:table-cell text-slate-500">{{ toolKindSize({ kind: t.kind, diameter: t.diameter, corner_radius: 0 }) }}</td>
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
                <ProfileSelect v-model="author" label="Bearbeiter" compact class="w-48 shrink-0" />
                <input v-model="comment" class="input" placeholder="Änderungsnotiz für die nächste Version (optional)" maxlength="255" @keydown.enter="save()" />
                <button class="btn-primary" :disabled="saving" @click="save()"><Save class="h-4 w-4" /> Speichern</button>
              </div>
              <RevisionsPanel :program-id="program.id" :version="program.version" :current-code="code" @load="(r) => loadRevision(r.code, r.version)" />
            </template>
          </div>
        </div>
      </div>
    </div>
    <div v-if="resizing" class="fixed inset-0 z-50" :class="resizing === 'x' ? 'cursor-col-resize' : 'cursor-row-resize'"></div>

    <SendToMachine
      v-if="ftpDialog === 'send' && machine && program" :program-id="id" :version="program.version" :code="program.code" :machine="machine"
      :default-name="machineFilename" :number="program.number" :name="program.name" :status="program.status" :errors="counts.error"
      @close="ftpDialog = ''" @take="(c, p) => takeFromMachine(c, p)"
    />
    <FetchFromMachine
      v-if="ftpDialog === 'fetch'" :machine-id="machine?.id" :current="code" :current-label="dirty ? 'im Editor' : `Version ${program?.version}`"
      :hint="machineFilename" :number="meta.number" @close="ftpDialog = ''" @take="(c, p, mid) => takeFromMachine(c, p, mid, true)"
    />
    <SnippetInsert
      v-if="inserting" :snippet="inserting" :tooling="meta.tooling ?? []" :lathe="kind === 'lathe'" :codes="machine?.codes ?? []"
      @insert="insertSnippet" @close="inserting = null"
    />
    <SnippetForm v-if="newSnippet" :snippet="newSnippet" @close="newSnippet = null" @saved="newSnippet = null" />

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
.resizer-x {
  @apply w-1.5 shrink-0 cursor-col-resize bg-slate-100 hover:bg-sky-200 transition;
}
.resizer-x.dark {
  @apply bg-slate-700 hover:bg-sky-600;
}
.resizer-y {
  @apply h-1.5 shrink-0 cursor-row-resize bg-slate-100 hover:bg-sky-200 transition;
}
.pane-toggle {
  @apply flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-slate-400 hover:text-slate-700 cursor-pointer transition;
}
.pane-toggle.on {
  @apply bg-white text-sky-700 shadow-sm;
}
.pane-toggle:disabled {
  @apply cursor-not-allowed;
}
.icon-btn {
  @apply p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer;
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
