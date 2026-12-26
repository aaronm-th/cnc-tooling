<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import {
  ArrowDown, ArrowLeft, ArrowUp, Box, ChevronRight, ClipboardList, Copy, Download, FileCode2, FileSpreadsheet, FileText, FileUp,
  FolderOpen, HardDriveDownload, LayoutGrid, PanelRightOpen, Plus, Printer, Repeat2, Ruler, Save, Trash2, Upload, Wrench,
} from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadMachines, loadMaterials, session, askProfile } from '../stores/session';
import type { Attachment, AttachmentKind, Order, OrderData, Program, ProgramKind, ProgramSummary } from '../types';
import {
  ORDER_STATUS, STATUS, dueState, formatDate, formatDateTime, guessProgramInfo, isNcFile,
  TOOL_KINDS, previewType, programNumber, programRoute, readTextFile, toolKindSize, toolSize,
} from '../utils';
import DrawingPane from '../components/DrawingPane.vue';
import { formatDensity, formatWeight, weightGrams } from '../lib/step/material';
import MaterialInput from '../components/MaterialInput.vue';
import { measureMissingVolumes } from '../lib/step/volumes';
import NewProgramDialog from '../components/NewProgramDialog.vue';
import ProfileBadge from '../components/ProfileBadge.vue';
import AttachmentList from '../components/order/AttachmentList.vue';
import MeasurePrograms from '../components/order/MeasurePrograms.vue';
import FetchFromMachine from '../components/ftp/FetchFromMachine.vue';
import SetupSheet from '../components/SetupSheet.vue';
import { interpretOptions } from '../lib/gcode/options';
import { isMedText, parseMed } from '../lib/mazatrolMed';
import type { Sheet } from '../lib/mazatrol';
import type { Toolpath } from '../lib/gcode/types';

const props = defineProps<{ id: number }>();
const router = useRouter();
const route = useRoute();

const order = ref<Order | null>(null);

// --- Rüstpläne der Arbeitsgänge
const toolingView = ref<'programs' | 'tools'>('programs');
const toolingPrograms = computed(() => (order.value?.programs ?? []).filter((p) => p.tooling.length));
/** Gleiche Werkzeuge über alle Programme zusammengefasst – z. B. für die Werkzeugausgabe */
const toolTotals = computed(() => {
  const map = new Map<string, { key: string; name: string; kind: string; diameter: number; corner_radius: number; holder: string; live: boolean; uses: string[] }>();
  for (const p of toolingPrograms.value) {
    for (const s of p.tooling) {
      const key = s.catalog_id ? `c${s.catalog_id}` : `${s.name.trim().toUpperCase()}|${s.kind}|${s.diameter}|${s.corner_radius}`;
      let e = map.get(key);
      if (!e) map.set(key, (e = { key, name: s.name, kind: s.kind, diameter: s.diameter, corner_radius: s.corner_radius, holder: s.holder, live: s.live, uses: [] }));
      e.uses.push(`${programNumber(p)} T${String(s.number).padStart(2, '0')}`);
    }
  }
  return [...map.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.diameter - b.diameter || a.name.localeCompare(b.name));
});

// --- Rüstpläne drucken: dasselbe Rüstblatt wie im Programm (mit Laufzeit und „ab Zeile“), je Programm eine Seite
const printJob = ref<null | { sheets: { program: Program; toolpath: Toolpath | null }[]; toolList: boolean }>(null);
const printBusy = ref(false);
const printError = ref('');
async function printTooling(programs: ProgramSummary[], toolList = false) {
  if (printBusy.value) return;
  printBusy.value = true;
  printError.value = '';
  try {
    await loadMachines();
    const { interpret } = await import('../lib/gcode/interpreter');
    const sheets = [];
    for (const summary of programs) {
      const program = await apiService.getProgram(summary.id);
      const machine = session.machines.find((m) => m.id === program.machine?.id) ?? null;
      const toolpath = program.kind === 'nc' && program.code.trim()
        ? interpret(program.code, interpretOptions(program.stock, machine, program.tooling))
        : null;
      sheets.push({ program, toolpath });
    }
    printJob.value = { sheets, toolList };
    await nextTick();
    window.print();
  } catch (e) {
    printError.value = errorMessage(e);
  } finally {
    printJob.value = null;
    printBusy.value = false;
  }
}
const machineOf = (p: Program) => session.machines.find((m) => m.id === p.machine?.id) ?? null;

const loadError = ref('');
const form = reactive<OrderData>({
  number: '', title: '', customer: '', customer_order: '', part_number: '', drawing_index: '', material: '', material_id: null,
  quantity: null, weight_from_model: true, weight: null, due_date: null, status: 'open', notes: '',
});
const savedForm = ref('');
const saving = ref(false);
const saveError = ref('');
const uploadProgress = ref<number | null>(null);
const dragOver = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
/** Art für den nächsten Upload über den Knopf einer Kachel (undefined = aus der Dateiendung raten) */
const uploadKind = ref<AttachmentKind | undefined>(undefined);
const ncInput = ref<HTMLInputElement | null>(null);
const newProgram = ref<null | { kind: ProgramKind; code?: string; sheet?: Sheet; number?: string; name?: string; machineId?: number; fetchedPath?: string }>(null);
const selectedDrawing = ref<number | null>(null);
const selectedModel = ref<number | null>(null);

// --- Kacheln: Übersicht, beim Klick die Detailansicht (?ansicht=… – „Zurück“ im Browser führt zur Übersicht)
type Panel = 'daten' | 'zeichnung' | 'modell' | 'programme' | 'ruestplaene' | 'messprogramme' | 'dokumente';
const PANELS: Panel[] = ['daten', 'zeichnung', 'modell', 'programme', 'ruestplaene', 'messprogramme', 'dokumente'];
const panel = computed<Panel | null>(() => (PANELS.includes(route.query.ansicht as Panel) ? (route.query.ansicht as Panel) : null));
function openPanel(p: Panel | null) {
  if (p === panel.value) return;
  router.push({ query: p ? { ansicht: p } : {} });
}

// Anhänge nach Kachel: Zeichnungen, 3D-Modelle, alles andere
const isModel = (a: Attachment) => a.kind === 'model' || (previewType(a) === 'model' && a.kind !== 'drawing');
const byName = (a: Attachment, b: Attachment) => a.name.localeCompare(b.name);
const drawings = computed(() => (order.value?.attachments ?? []).filter((a) => a.kind === 'drawing' && !isModel(a)).sort(byName));
const models = computed(() => (order.value?.attachments ?? []).filter(isModel).sort(byName));
const documents = computed(() => (order.value?.attachments ?? []).filter((a) => a.kind !== 'drawing' && !isModel(a))
  .sort((a, b) => (a.kind === 'photo' ? 0 : 1) - (b.kind === 'photo' ? 0 : 1) || byName(a, b)));
const panelFiles = computed(() => (panel.value === 'zeichnung' ? drawings.value : models.value));

// Vorschau rechts neben den Auftragsdaten – zuklappbar, die Wahl gilt auch für die nächsten Aufträge
const previewOpen = ref(localStorage.getItem('cnc_order_preview') !== '0');
watch(previewOpen, (v) => localStorage.setItem('cnc_order_preview', v ? '1' : '0'));
const wide = ref(window.matchMedia('(min-width: 1280px)').matches);
const sideDrawing = computed(() => wide.value && previewOpen.value && drawings.value.some((a) => previewType(a)));

// Volumen neuer/noch nie geöffneter 3D-Modelle im Hintergrund berechnen (fürs Gewicht in der Auftragsliste)
watch(() => order.value?.attachments.map((a) => a.id).join(','), () => {
  if (order.value) measureMissingVolumes(order.value.attachments);
});

/** Werkstoff aus der Werkstoffliste, wie er gerade im Formular steht (Dichte fürs Gewicht) */
const material = computed(() => {
  if (!form.material_id) return null;
  return session.materials.find((m) => m.id === form.material_id)
    ?? (order.value?.material_ref?.id === form.material_id ? order.value.material_ref : null);
});

/** Gewicht eines 3D-Modells mit dem Werkstoff des Auftrags */
function modelWeight(a: Attachment): { text: string; title: string } | null {
  if (!a.volume || !material.value) return null;
  const g = weightGrams(a.volume, material.value.density);
  const qty = form.quantity && form.quantity > 1 ? ` · ${form.quantity} Stk. = ${formatWeight(g * form.quantity)}` : '';
  return {
    text: `≈ ${formatWeight(g)}`,
    title: `Gewicht aus dem 3D-Modell: ${(a.volume / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} cm³ × ${material.value.label} ${formatDensity(material.value.density)}${qty}`,
  };
}

/** Gewicht je Stück aus dem (ersten) 3D-Modell – für das Feld „Gewicht je Stück“ */
const modelWeightText = computed(() => {
  const a = order.value?.attachments.find((x) => x.volume);
  if (!a || !material.value) return '';
  return `≈ ${formatWeight(weightGrams(a.volume!, material.value.density))}`;
});
const hasModelVolume = computed(() => order.value?.attachments.some((x) => x.volume) ?? false);
const modelPending = computed(() => order.value?.attachments.some((x) => x.volume == null && previewType(x) === 'model') ?? false);

interface Tile {
  id: Panel; label: string; icon: unknown; iconCls: string;
  /** Anzahl rechts oben (null = keine) */
  count: number | null;
  /** [Bezeichnung, Wert, Klasse] */
  facts: [string, string, string?][];
  empty: string;
}
const fmtDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const tiles = computed<Tile[]>(() => {
  const o = order.value;
  if (!o) return [];
  const due = dueState(form.due_date, form.status);
  const weight = form.weight_from_model ? modelWeightText.value : form.weight != null ? `${form.weight.toLocaleString('de-DE')} kg` : '';
  const files = (list: Attachment[], n = 3): [string, string][] => list.slice(0, n).map((a, i) => [i ? '' : 'Dateien', a.name]);
  const progs = o.programs;
  const tooled = toolingPrograms.value;
  return [
    {
      id: 'daten', label: 'Auftragsdaten', icon: ClipboardList, iconCls: 'bg-sky-50 text-sky-700', count: null, empty: '',
      facts: ([
        ['Kunde', [form.customer, form.customer_order && `Best. ${form.customer_order}`].filter(Boolean).join(' · ')],
        ['Zeichnung', [form.part_number, form.drawing_index && `Ind. ${form.drawing_index}`].filter(Boolean).join(' ')],
        ['Werkstoff', form.material],
        ['Stückzahl', form.quantity ? `${form.quantity} Stk.` : ''],
        ['Gewicht', weight ? `${weight} je Stück` : ''],
        ['Termin', form.due_date ? fmtDay(form.due_date) : '', due === 'overdue' ? 'text-rose-700 font-semibold' : due === 'soon' ? 'text-amber-700 font-semibold' : ''],
        ['Notizen', form.notes.split('\n')[0]],
      ] as [string, string, string?][]).filter((f) => f[1]),
    },
    {
      id: 'zeichnung', label: 'Zeichnung', icon: FileText, iconCls: 'bg-rose-50 text-rose-700', count: drawings.value.length,
      facts: files(drawings.value), empty: 'Keine Zeichnung',
    },
    {
      id: 'modell', label: '3D-Modell', icon: Box, iconCls: 'bg-emerald-50 text-emerald-700', count: models.value.length,
      facts: models.value.length ? [
        ...files(models.value, 2),
        ...(models.value.find((a) => a.volume) ? [['Volumen', `${(models.value.find((a) => a.volume)!.volume! / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} cm³`]] : []),
        ...(modelWeightText.value ? [['Gewicht', `${modelWeightText.value} je Stück`]] : []),
      ] as [string, string][] : [],
      empty: 'Kein 3D-Modell',
    },
    {
      id: 'programme', label: 'CNC-Programme', icon: FileCode2, iconCls: 'bg-indigo-50 text-indigo-700', count: progs.length,
      facts: progs.slice(0, 4).map((p) => [programNumber(p), `${p.name} · ${STATUS[p.status].label}`] as [string, string]),
      empty: 'Keine Programme',
    },
    {
      id: 'ruestplaene', label: 'Rüstpläne', icon: Wrench, iconCls: 'bg-amber-50 text-amber-700', count: tooled.length,
      facts: tooled.length ? [
        ['Werkzeuge', `${toolTotals.value.length} verschiedene`],
        ...tooled.slice(0, 3).map((p) => [programNumber(p), `${p.tooling.length} Plätze · ${p.name}`] as [string, string]),
        ...(progs.length > tooled.length ? [['Ohne Rüstplan', `${progs.length - tooled.length} Programm(e)`, 'text-amber-700']] : []),
      ] as [string, string, string?][] : [],
      empty: progs.length ? 'Noch kein Rüstplan' : 'Keine Rüstpläne',
    },
    {
      id: 'messprogramme', label: 'Messprogramme', icon: Ruler, iconCls: 'bg-teal-50 text-teal-700', count: o.measure_programs.length,
      facts: o.measure_programs.slice(0, 4).map((m) => [
        `v${m.revisions[0]?.version ?? 1}`,
        [m.name, m.revisions[0]?.info.software, m.documents.length ? `${m.documents.length} Unterlage${m.documents.length > 1 ? 'n' : ''}` : '']
          .filter(Boolean).join(' · '),
      ] as [string, string]),
      empty: 'Keine Messprogramme',
    },
    {
      id: 'dokumente', label: 'Fotos & Dokumente', icon: FolderOpen, iconCls: 'bg-slate-100 text-slate-600', count: documents.value.length,
      facts: files(documents.value), empty: 'Keine Dateien',
    },
  ];
});

function applyOrder(o: Order, keepForm = false) {
  order.value = o;
  if (!keepForm) {
    Object.assign(form, {
      number: o.number, title: o.title, customer: o.customer, customer_order: o.customer_order, part_number: o.part_number,
      drawing_index: o.drawing_index, material: o.material, material_id: o.material_ref?.id ?? null, quantity: o.quantity,
      weight_from_model: o.weight_from_model, weight: o.weight, due_date: o.due_date, status: o.status, notes: o.notes,
    });
    savedForm.value = JSON.stringify(form);
  }
  document.title = `${o.number} ${o.title} – CNC-Werkstatt`;
}

async function load() {
  try {
    loadMachines().catch(() => {});
    loadMaterials().catch(() => {});
    applyOrder(await apiService.getOrder(props.id));
  } catch (e) {
    loadError.value = errorMessage(e);
  }
}
onMounted(load);
watch(() => props.id, load);

const dirty = computed(() => !!order.value && JSON.stringify(form) !== savedForm.value);

async function save() {
  if (!order.value || saving.value || !dirty.value) return;
  if (!form.title.trim()) {
    saveError.value = 'Bitte eine Bezeichnung eingeben.';
    return;
  }
  saving.value = true;
  saveError.value = '';
  try {
    applyOrder(await apiService.updateOrder(props.id, { ...form, profile_id: null }));
  } catch (e) {
    saveError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function setStatus(status: OrderData['status']) {
  form.status = status;
  await save();
}

async function repeat() {
  if (!order.value) return;
  if (!confirm('Wiederholauftrag anlegen? Teiledaten, Programme und Zeichnungen werden übernommen.')) return;
  try {
    const profileId = await askProfile('Wer legt den neuen Auftrag an?');
    if (profileId === undefined) return;
    const o = await apiService.repeatOrder(order.value.id, profileId);
    savedForm.value = JSON.stringify(form);
    router.push({ name: 'order', params: { id: o.id } });
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function removeOrder() {
  if (!order.value) return;
  const o = order.value;
  if (!confirm(`Auftrag „${o.number} ${o.title}“ mit ${o.programs.length} Programm(en) und ${o.attachments.length} Anhang/Anhängen endgültig löschen?`)) return;
  try {
    await apiService.deleteOrder(o.id);
    savedForm.value = JSON.stringify(form);
    router.push({ name: 'orders' });
  } catch (e) {
    alert(errorMessage(e));
  }
}

// --- Programme
function openProgram(p: { id: number; kind: ProgramKind }) {
  router.push(programRoute(p));
}

function onProgramCreated(p: Program) {
  const from = newProgram.value;
  newProgram.value = null;
  // von der Maschine geholt: im Übertragungsprotokoll des neuen Programms vermerken
  if (from?.machineId && from.fetchedPath) {
    apiService.logFetch(p.id, { machine_id: from.machineId, path: from.fetchedPath, profile_id: p.created_by?.id ?? null }).catch(() => {});
  }
  openProgram(p);
}

async function duplicateProgram(p: ProgramSummary) {
  const profileId = await askProfile('Wer legt die Kopie an?');
  if (profileId === undefined) return;
  try {
    await apiService.duplicateProgram(p.id, profileId);
    applyOrder(await apiService.getOrder(props.id), true);
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function deleteProgram(p: ProgramSummary) {
  if (!confirm(`„${programNumber(p)} ${p.name}“ mit allen Versionen löschen?`)) return;
  try {
    await apiService.deleteProgram(p.id);
    if (order.value) order.value.programs = order.value.programs.filter((x) => x.id !== p.id);
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function move(index: number, dir: -1 | 1) {
  if (!order.value) return;
  const list = [...order.value.programs];
  const j = index + dir;
  if (j < 0 || j >= list.length) return;
  [list[index], list[j]] = [list[j], list[index]];
  order.value.programs = list; // sofort anzeigen
  try {
    applyOrder(await apiService.reorderPrograms(order.value.id, list.map((p) => p.id)), true);
  } catch (e) {
    alert(errorMessage(e));
    load();
  }
}

// --- Programm von einer Maschine (FTP) holen
const fetching = ref(false);
const anyFtp = computed(() => session.machines.some((m) => m.ftp_enabled));
function takeFromMachine(code: string, path: string, machineId: number, name: string) {
  fetching.value = false;
  const text = code.replace(/\r\n?/g, '\n');
  const info = guessProgramInfo(text, name);
  newProgram.value = { kind: 'nc', code: text, number: info.number, name: info.name, machineId, fetchedPath: path };
}

async function importNc(file: File) {
  const code = (await readTextFile(file)).replace(/\r\n?/g, '\n');
  // Mazatrol-Textliste (.med): als Einrichteblatt übernehmen
  if (isMedText(code)) {
    const r = parseMed(code);
    if (r.warnings.length) alert(`Übernommen mit Hinweisen:\n\n${r.warnings.join('\n')}`);
    const base = file.name.replace(/\.[^.]+$/, '');
    // Fräsprogramm: zuletzt genutzte Fräsmaschine vorschlagen
    const mill = session.machines.find((m) => m.kind === 'mill' && localStorage.getItem(`cnc_kind_${m.id}`) === 'mazatrol') ?? session.machines.find((m) => m.kind === 'mill');
    newProgram.value = { kind: 'mazatrol', sheet: r.sheet, number: r.number || base, name: r.name || `Mazatrol ${r.number || base}`, machineId: mill?.id };
    return;
  }
  if (/\.(mad|z\d\d)$/i.test(file.name)) {
    alert('Mazatrol-Maschinendateien (.MAD) können (noch) nicht gelesen werden – bitte die Textliste (.med) desselben Programms importieren.');
    return;
  }
  const info = guessProgramInfo(code, file.name);
  newProgram.value = { kind: 'nc', code, number: info.number, name: info.name };
}

// --- Anhänge
function pickFiles(kind: AttachmentKind) {
  uploadKind.value = kind;
  fileInput.value?.click();
}

async function upload(files: File[], kind?: AttachmentKind) {
  if (!order.value || !files.length) return;
  const tooBig = files.find((f) => f.size > 100 * 1024 * 1024);
  if (tooBig) {
    alert(`„${tooBig.name}“ ist zu groß (max. 100 MB).`);
    return;
  }
  uploadProgress.value = 0;
  try {
    // „Sonstiges“ über die Dokumente-Kachel: Bilder als Foto, der Rest als Sonstiges (eine PDF ist dort keine Zeichnung)
    const groups: [File[], AttachmentKind | undefined][] = kind === 'other'
      ? [[files.filter((f) => /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(f.name)), 'photo'], [files.filter((f) => !/\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(f.name)), 'other']]
      : [[files, kind]];
    const added: Attachment[] = [];
    for (const [list, k] of groups) {
      if (list.length) added.push(...await apiService.uploadAttachments(order.value.id, list, null, (f) => (uploadProgress.value = f), k));
    }
    order.value.attachments = [...order.value.attachments, ...added];
    const firstDrawing = added.find((a) => a.kind === 'drawing' && previewType(a));
    if (firstDrawing) selectedDrawing.value = firstDrawing.id;
    const firstModel = added.find(isModel);
    if (firstModel) selectedModel.value = firstModel.id;
  } catch (e) {
    alert(errorMessage(e));
  } finally {
    uploadProgress.value = null;
    uploadKind.value = undefined;
  }
}

function onRemoved(a: Attachment) {
  if (order.value) order.value.attachments = order.value.attachments.filter((x) => x.id !== a.id);
}

/** Anhang anzeigen: Zeichnungen und Modelle in ihrer Kachel, sonst im Browser */
function showAttachment(a: Attachment) {
  if (isModel(a)) {
    selectedModel.value = a.id;
    openPanel('modell');
  } else if (a.kind === 'drawing' && previewType(a)) {
    selectedDrawing.value = a.id;
    openPanel('zeichnung');
  } else {
    window.open(apiService.attachmentUrl(a.id), '_blank');
  }
}

// --- Messprogramme: Dateien gehen an die Kachel, die sie bei Bedarf erst öffnet
const measureRef = ref<InstanceType<typeof MeasurePrograms> | null>(null);
const pendingMeasure = ref<File[]>([]);
const isMeasureFile = (f: File) => /\.amp$/i.test(f.name);
function uploadMeasure(files: File[]) {
  if (measureRef.value) measureRef.value.uploadFiles(files);
  else {
    pendingMeasure.value = files;
    openPanel('messprogramme');
  }
}
watch(measureRef, (c) => {
  if (c && pendingMeasure.value.length) {
    c.uploadFiles(pendingMeasure.value);
    pendingMeasure.value = [];
  }
});

function onDrop(e: DragEvent) {
  dragOver.value = false;
  if ((e as DragEvent & { cncHandled?: boolean }).cncHandled) return; // schon von einem Messprogramm übernommen
  let files = Array.from(e.dataTransfer?.files ?? []);
  // DeMeet-Programme immer, in der Messprogramm-Ansicht alles außer NC-Dateien
  const measure = files.filter((f) => isMeasureFile(f) || (panel.value === 'messprogramme' && !isNcFile(f)));
  if (measure.length) uploadMeasure(measure);
  files = files.filter((f) => !measure.includes(f));
  const nc = files.filter(isNcFile);
  const other = files.filter((f) => !isNcFile(f));
  // in der Zeichnungs-/Modell-/Dokumente-Ansicht gehören abgelegte Dateien dorthin
  const kind = panel.value === 'zeichnung' ? 'drawing' : panel.value === 'modell' ? 'model' : panel.value === 'dokumente' ? 'other' : undefined;
  if (other.length) upload(other, kind);
  if (nc.length) importNc(nc[0]);
}

// --- Tastatur & Verlassen
function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    save();
  }
}
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    e.preventDefault();
    e.returnValue = '';
  }
}
const mq = window.matchMedia('(min-width: 1280px)');
const onMq = () => (wide.value = mq.matches);
onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', beforeUnload);
  mq.addEventListener('change', onMq);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('beforeunload', beforeUnload);
  mq.removeEventListener('change', onMq);
  document.title = 'CNC-Werkstatt';
});
onBeforeRouteLeave(() => !dirty.value || confirm('Ungespeicherte Änderungen am Auftrag verwerfen?'));
</script>

<template>
  <div v-if="loadError" class="p-8 text-center">
    <p class="text-rose-700 mb-4">{{ loadError }}</p>
    <RouterLink to="/auftraege" class="btn-secondary">Zur Übersicht</RouterLink>
  </div>
  <div v-else-if="!order" class="p-8 text-center text-slate-400">Lade Auftrag …</div>

  <div v-else class="h-full flex flex-col" :class="{ 'print:hidden': printJob }" @dragover.prevent="dragOver = true" @dragleave.self="dragOver = false" @drop.prevent="onDrop">
    <!-- Kopfzeile -->
    <div class="shrink-0 bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2">
      <RouterLink to="/auftraege" class="btn-ghost !p-1.5" title="Zur Auftragsliste"><ArrowLeft class="h-4 w-4" /></RouterLink>
      <div class="min-w-0 mr-2">
        <div class="font-bold text-slate-900 truncate leading-tight"><span class="font-mono">{{ order.number }}</span> {{ order.title }}</div>
        <div class="text-[11px] text-slate-500 leading-tight truncate">
          {{ [order.customer, order.part_number].filter(Boolean).join(' · ') || 'Auftrag' }}
          <template v-if="order.updated_by"> · zuletzt {{ order.updated_by.short }} {{ formatDateTime(order.updated_at) }}</template>
        </div>
      </div>
      <select :value="form.status" class="input !w-auto !py-1 !text-xs font-semibold" :class="ORDER_STATUS[form.status].cls" title="Status" @change="setStatus(($event.target as HTMLSelectElement).value as OrderData['status'])">
        <option v-for="(s, key) in ORDER_STATUS" :key="key" :value="key">{{ s.label }}</option>
      </select>
      <div class="ml-auto flex items-center gap-1.5">
        <span v-if="dirty" class="text-[11px] font-semibold text-amber-600">● ungespeichert</span>
        <button class="btn-ghost !py-1.5" title="Wiederholauftrag anlegen (gleiches Teil erneut fertigen)" @click="repeat">
          <Repeat2 class="h-4 w-4" /> <span class="hidden md:inline">Wiederholauftrag</span>
        </button>
        <button class="btn-ghost !py-1.5 hover:!text-rose-600" title="Auftrag löschen" @click="removeOrder"><Trash2 class="h-4 w-4" /></button>
        <button class="btn-primary !py-1.5" :disabled="saving || !dirty" title="Auftragsdaten speichern (Strg+S)" @click="save">
          <Save class="h-4 w-4" /> Speichern
        </button>
      </div>
      <p v-if="saveError" class="w-full text-xs text-rose-700">{{ saveError }}</p>
    </div>

    <div class="flex-1 min-h-0 overflow-auto">
      <input ref="fileInput" type="file" multiple class="hidden" @change="upload(Array.from(($event.target as HTMLInputElement).files ?? []), uploadKind); ($event.target as HTMLInputElement).value = ''" />
      <div v-if="uploadProgress !== null" class="max-w-6xl mx-auto px-3 sm:px-5 pt-3 text-xs text-slate-600">
        Lade hoch … {{ Math.round(uploadProgress * 100) }} %
        <div class="h-1.5 bg-slate-100 rounded mt-1 overflow-hidden"><div class="h-full bg-sky-500 transition-all" :style="{ width: uploadProgress * 100 + '%' }"></div></div>
      </div>

      <!-- Übersicht: Kacheln -->
      <div v-if="!panel" class="max-w-6xl mx-auto p-3 sm:p-5">
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4">
          <button v-for="t in tiles" :key="t.id" class="card tile group" @click="openPanel(t.id)">
            <div class="flex items-center gap-2.5 mb-2">
              <span class="h-9 w-9 rounded-lg flex items-center justify-center shrink-0" :class="t.iconCls"><component :is="t.icon" class="h-5 w-5" /></span>
              <span class="font-bold text-slate-900">{{ t.label }}</span>
              <span v-if="t.count !== null" class="ml-auto text-xs font-bold rounded-full px-2 py-0.5" :class="t.count ? 'bg-slate-100 text-slate-700' : 'bg-slate-50 text-slate-400'">{{ t.count }}</span>
              <ChevronRight class="h-4 w-4 text-slate-300 group-hover:text-sky-600 transition" :class="t.count === null ? 'ml-auto' : ''" />
            </div>
            <dl v-if="t.facts.length" class="text-sm space-y-0.5 min-w-0">
              <div v-for="f in t.facts" :key="f[0]" class="flex gap-2 min-w-0">
                <dt class="text-slate-400 shrink-0 w-24 truncate">{{ f[0] }}</dt>
                <dd class="text-slate-700 truncate" :class="f[2]">{{ f[1] }}</dd>
              </div>
            </dl>
            <p v-else class="text-sm text-slate-400">{{ t.empty }}</p>
          </button>
        </div>
        <p class="text-xs text-slate-400 mt-4 text-center">
          Dateien einfach auf die Seite ziehen – sie landen in der passenden Kachel.
        </p>
      </div>

      <!-- Detailansicht -->
      <div v-else class="max-w-6xl mx-auto p-3 sm:p-5" :class="panel === 'zeichnung' || panel === 'modell' || (panel === 'daten' && sideDrawing) ? '!max-w-none' : ''">
        <nav class="flex gap-1.5 overflow-x-auto pb-3 -mx-1 px-1">
          <button class="tab-chip" title="Zurück zur Übersicht" @click="openPanel(null)"><LayoutGrid class="h-4 w-4" /> Übersicht</button>
          <button v-for="t in tiles" :key="t.id" class="tab-chip" :class="{ active: panel === t.id }" @click="openPanel(t.id)">
            <component :is="t.icon" class="h-4 w-4" /> {{ t.label }}
            <span v-if="t.count" class="text-[10px] font-bold rounded-full px-1.5 bg-slate-200/70 text-slate-600">{{ t.count }}</span>
          </button>
        </nav>

        <!-- Auftragsdaten -->
        <div v-if="panel === 'daten'" class="flex gap-4 items-start">
          <div class="flex-1 min-w-0">
            <section class="card p-4">
              <div class="flex items-center gap-2 mb-3">
                <h2 class="font-bold mr-auto">Auftragsdaten</h2>
                <button
                  v-if="wide && drawings.length" class="btn-ghost !py-1 !text-xs" :title="sideDrawing ? 'Zeichnung ausblenden' : 'Zeichnung neben den Auftragsdaten anzeigen – praktisch zum Abtippen'"
                  @click="previewOpen = !previewOpen"
                ><PanelRightOpen class="h-4 w-4" /> {{ sideDrawing ? 'Zeichnung ausblenden' : 'Zeichnung anzeigen' }}</button>
              </div>
              <form class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3" @submit.prevent="save">
                <label><span class="label">Auftragsnummer</span><input v-model="form.number" class="input font-mono" maxlength="30" /></label>
                <label class="lg:col-span-3"><span class="label">Bezeichnung / Teil *</span><input v-model="form.title" class="input" maxlength="150" required /></label>
                <label><span class="label">Zeichnungsnr.</span><input v-model="form.part_number" class="input" maxlength="100" /></label>
                <label><span class="label">Index</span><input v-model="form.drawing_index" class="input" maxlength="20" /></label>
                <label><span class="label">Kunde</span><input v-model="form.customer" class="input" maxlength="100" /></label>
                <label><span class="label">Bestellnr. Kunde</span><input v-model="form.customer_order" class="input" maxlength="100" /></label>
                <div><label for="order-material" class="label">Werkstoff</label><MaterialInput id="order-material" v-model="form.material" v-model:material-id="form.material_id" /></div>
                <label><span class="label">Stückzahl</span><input v-model.number="form.quantity" type="number" min="0" class="input" @change="form.quantity = typeof form.quantity === 'number' ? form.quantity : null" /></label>
                <div>
                  <label for="order-weight" class="label">Gewicht je Stück</label>
                  <div class="relative">
                    <input
                      v-if="form.weight_from_model" id="order-weight" :value="modelWeightText" disabled class="input !bg-slate-50 !text-slate-600"
                      :placeholder="modelPending ? 'wird berechnet …' : !hasModelVolume ? 'kein 3D-Modell' : 'Werkstoff wählen'" title="Volumen aus dem 3D-Modell × Dichte des Werkstoffs"
                    />
                    <template v-else>
                      <input
                        id="order-weight" v-model.number="form.weight" type="number" min="0" step="0.001" class="input pr-9"
                        :placeholder="modelWeightText ? `Modell: ${modelWeightText}` : 'z. B. aus der Zeichnung'"
                        @change="form.weight = typeof form.weight === 'number' ? form.weight : null"
                      />
                      <span class="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400 pointer-events-none">kg</span>
                    </template>
                  </div>
                  <label class="mt-1 flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                    <input v-model="form.weight_from_model" type="checkbox" class="rounded border-slate-300" /> Gewicht aus 3D-Modell übernehmen
                  </label>
                </div>
                <label>
                  <span class="label">Liefertermin</span>
                  <input
                    v-model="form.due_date" type="date" class="input" @change="form.due_date = form.due_date || null"
                    :class="{ '!border-rose-400 !text-rose-700': dueState(form.due_date, form.status) === 'overdue', '!border-amber-400': dueState(form.due_date, form.status) === 'soon' }"
                  />
                </label>
                <div class="flex items-end">
                  <button type="submit" class="btn-secondary w-full" :disabled="saving || !dirty"><Save class="h-4 w-4" /> Speichern</button>
                </div>
                <label class="sm:col-span-2 lg:col-span-4">
                  <span class="label">Notizen (Spannmittel, Besonderheiten, Absprachen mit dem Kunden …)</span>
                  <textarea v-model="form.notes" rows="3" class="input"></textarea>
                </label>
              </form>
              <p class="text-[11px] text-slate-400 mt-2">
                Angelegt von {{ order.created_by?.name ?? '–' }} am {{ formatDateTime(order.created_at) }}.
                Zeichnungsnr., Kunde und Werkstoff stehen auch in den Programmvorlagen ({teilenummer}, {kunde}, {material}) und auf dem Rüstblatt.
              </p>
            </section>
          </div>
          <aside v-if="sideDrawing" class="w-[48%] shrink-0 h-[calc(100vh-12rem)] min-h-96 card overflow-hidden sticky top-0">
            <DrawingPane v-model:selected="selectedDrawing" :attachments="drawings" :material="material" closable @close="previewOpen = false" />
          </aside>
        </div>

        <!-- Zeichnung / 3D-Modell -->
        <div v-else-if="panel === 'zeichnung' || panel === 'modell'" class="space-y-3">
          <section class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto">{{ panel === 'zeichnung' ? 'Zeichnungen' : '3D-Modelle' }}</h2>
              <span v-if="panel === 'modell' && modelWeightText" class="text-sm text-slate-600" :title="material ? `${material.label}, ${formatDensity(material.density)}` : ''">
                Gewicht je Stück {{ modelWeightText }}
              </span>
              <button class="btn-secondary !py-1.5 !text-xs" :disabled="uploadProgress !== null" @click="pickFiles(panel === 'zeichnung' ? 'drawing' : 'model')">
                <Upload class="h-4 w-4" /> {{ panel === 'zeichnung' ? 'Zeichnung hochladen' : 'Modell hochladen' }}
              </button>
            </div>
            <AttachmentList
              v-if="panelFiles.length" :attachments="panelFiles" :selected="panel === 'zeichnung' ? selectedDrawing : selectedModel" :extra="modelWeight" hide-kind
              @show="showAttachment" @removed="onRemoved"
            />
            <button v-else class="w-full px-4 py-8 text-sm text-slate-500 text-center cursor-pointer hover:bg-slate-50" @click="pickFiles(panel === 'zeichnung' ? 'drawing' : 'model')">
              {{ panel === 'zeichnung' ? 'PDF oder Bild hierher ziehen oder klicken' : 'STEP/IGES hierher ziehen oder klicken' }}
            </button>
          </section>
          <div v-if="panelFiles.some((a) => previewType(a))" class="card overflow-hidden h-[calc(100vh-14rem)] min-h-96">
            <DrawingPane v-if="panel === 'zeichnung'" v-model:selected="selectedDrawing" :attachments="drawings" :material="material" />
            <DrawingPane v-else v-model:selected="selectedModel" :attachments="models" :material="material" />
          </div>
        </div>

        <!-- Programme -->
        <div v-else-if="panel === 'programme'">
          <section class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto">CNC-Programme / Arbeitsgänge</h2>
              <input ref="ncInput" type="file" class="hidden" accept=".nc,.txt,.cnc,.tap,.mpf,.spf,.h,.iso,.ngc,.gcode,.anc,.min,.prg,.eia,.med,*" @change="($event.target as HTMLInputElement).files?.[0] && importNc(($event.target as HTMLInputElement).files![0]); ($event.target as HTMLInputElement).value = ''" />
              <button class="btn-ghost !py-1.5 !text-xs" title="NC-Datei oder Mazatrol-Textliste (.med) vom Rechner/USB-Stick übernehmen" @click="ncInput?.click()"><FileUp class="h-4 w-4" /> Importieren</button>
              <button class="btn-secondary !py-1.5 !text-xs" @click="newProgram = { kind: 'mazatrol' }"><FileSpreadsheet class="h-4 w-4 text-violet-600" /> Mazatrol-Blatt</button>
              <button v-if="anyFtp" class="btn-secondary !py-1.5 !text-xs" title="NC-Programm per FTP von einer Maschine holen" @click="fetching = true">
                <HardDriveDownload class="h-4 w-4" /> Von Maschine
              </button>
              <button class="btn-primary !py-1.5 !text-xs" @click="newProgram = { kind: 'nc' }"><Plus class="h-4 w-4" /> NC-Programm</button>
            </div>
            <table v-if="order.programs.length" class="w-full text-sm">
              <tbody>
                <tr v-for="(p, i) in order.programs" :key="p.id" class="border-t border-slate-100 first:border-0 hover:bg-sky-50/50 cursor-pointer group" @click="openProgram(p)">
                  <td class="pl-2 w-7 align-middle" @click.stop>
                    <div class="flex flex-col opacity-30 group-hover:opacity-100 transition">
                      <button class="hover:text-sky-700 cursor-pointer disabled:invisible" :disabled="i === 0" title="Nach oben" @click="move(i, -1)"><ArrowUp class="h-3.5 w-3.5" /></button>
                      <button class="hover:text-sky-700 cursor-pointer disabled:invisible" :disabled="i === order.programs.length - 1" title="Nach unten" @click="move(i, 1)"><ArrowDown class="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                  <td class="px-2 py-2.5 w-8">
                    <FileSpreadsheet v-if="p.kind === 'mazatrol'" class="h-5 w-5 text-violet-600" title="Mazatrol-Einrichteblatt" />
                    <FileCode2 v-else class="h-5 w-5 text-sky-600" title="NC-Programm" />
                  </td>
                  <td class="px-2 py-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap w-20">{{ programNumber(p) }}</td>
                  <td class="px-2 py-2.5">
                    <div class="font-semibold text-slate-900">{{ p.name }}</div>
                    <div class="text-xs text-slate-500 flex items-center gap-1.5">
                      <template v-if="p.machine"><span class="h-2 w-2 rounded-full" :style="{ backgroundColor: p.machine.color }"></span>{{ p.machine.name }} · </template>
                      {{ p.kind === 'mazatrol' ? `${p.unit_count} Einheiten` : `${p.line_count} Zeilen` }}{{ p.tooling.length ? ` · ${p.tooling.length} Werkzeuge` : '' }} · v{{ p.version }}
                    </div>
                  </td>
                  <td class="px-2 py-2.5 hidden sm:table-cell"><span class="chip" :class="STATUS[p.status].cls">{{ STATUS[p.status].label }}</span></td>
                  <td class="px-2 py-2.5 hidden sm:table-cell whitespace-nowrap">
                    <span class="inline-flex items-center gap-1.5 text-slate-600"><ProfileBadge :profile="p.updated_by" />{{ formatDate(p.updated_at) }}</span>
                  </td>
                  <td class="px-2 py-2.5 text-right whitespace-nowrap" @click.stop>
                    <a v-if="p.kind === 'nc'" :href="apiService.downloadUrl(p.id)" class="btn-ghost !p-1.5" title="Herunterladen (für USB-Stick/Maschine)"><Download class="h-4 w-4" /></a>
                    <button class="btn-ghost !p-1.5" title="Kopie anlegen" @click="duplicateProgram(p)"><Copy class="h-4 w-4" /></button>
                    <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Löschen" @click="deleteProgram(p)"><Trash2 class="h-4 w-4" /></button>
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="px-4 py-6 text-sm text-slate-500 text-center">
              Noch kein Programm – anlegen oder NC-Datei hierher ziehen
            </p>
          </section>

        </div>

        <!-- Rüstpläne -->
        <div v-else-if="panel === 'ruestplaene'">
          <section v-if="toolingPrograms.length" class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto flex items-center gap-1.5"><Wrench class="h-4 w-4 text-slate-400" /> Rüstpläne</h2>
              <div class="flex rounded-md border border-slate-200 overflow-hidden text-xs font-semibold">
                <button class="px-2.5 py-1" :class="toolingView === 'programs' ? 'bg-slate-800 text-white' : 'hover:bg-slate-50'" @click="toolingView = 'programs'">je Programm</button>
                <button class="px-2.5 py-1 border-l border-slate-200" :class="toolingView === 'tools' ? 'bg-slate-800 text-white' : 'hover:bg-slate-50'" @click="toolingView = 'tools'">Werkzeugliste gesamt</button>
              </div>
              <button v-if="toolingView === 'programs'" class="btn-secondary !py-1.5 !text-xs" :disabled="printBusy"
                :title="toolingPrograms.length > 1 ? 'Alle Rüstblätter drucken, je Programm eine Seite' : 'Rüstblatt drucken'" @click="printTooling(toolingPrograms)">
                <Printer class="h-4 w-4" /> {{ printBusy ? 'Bereite vor …' : toolingPrograms.length > 1 ? `Alle drucken (${toolingPrograms.length})` : 'Drucken' }}
              </button>
              <button v-else class="btn-secondary !py-1.5 !text-xs" :disabled="printBusy" title="Werkzeugliste aller Programme drucken" @click="printTooling([], true)">
                <Printer class="h-4 w-4" /> Werkzeugliste drucken
              </button>
            </div>
            <p v-if="printError" class="px-4 py-2 text-sm text-rose-700 border-b border-slate-100">{{ printError }}</p>
            <div v-if="toolingView === 'programs'" class="grid md:grid-cols-2 gap-x-6 gap-y-4 p-4">
              <div v-for="p in toolingPrograms" :key="p.id" class="border border-slate-200 rounded-lg overflow-hidden">
                <div class="flex items-start gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
                  <button class="min-w-0 flex-1 text-left group" title="Programm öffnen" @click="openProgram(p)">
                    <div class="text-[10px] uppercase tracking-wide font-semibold text-slate-400">Rüstplan für {{ p.kind === 'mazatrol' ? 'Mazatrol-Programm' : 'NC-Programm' }}</div>
                    <div class="font-semibold text-sm text-slate-800 group-hover:text-sky-700 truncate">
                      <span class="font-mono">{{ programNumber(p) }}</span> {{ p.name }}
                    </div>
                    <div class="text-[11px] text-slate-500 flex items-center gap-1 flex-wrap">
                      <template v-if="p.machine"><span class="h-2 w-2 rounded-full" :style="{ backgroundColor: p.machine.color }"></span>{{ p.machine.name }} ·</template>
                      v{{ p.version }} · {{ STATUS[p.status].label }} · {{ p.tooling.length }} Werkzeug{{ p.tooling.length === 1 ? '' : 'e' }}
                    </div>
                  </button>
                  <button class="btn-ghost !p-1.5" :disabled="printBusy" title="Dieses Rüstblatt drucken" @click="printTooling([p])"><Printer class="h-4 w-4" /></button>
                </div>
                <div class="px-3 py-1.5">
                <table class="w-full text-xs">
                  <tbody>
                    <tr v-for="s in p.tooling" :key="s.number" class="border-t border-slate-100">
                      <td class="py-0.5 font-mono font-bold w-10">T{{ String(s.number).padStart(2, '0') }}</td>
                      <td>
                        {{ s.name || '–' }}
                        <span v-if="s.live && p.machine?.kind !== 'mill'" class="text-violet-700">(angetr.)</span>
                        {{ ' ' }}<span class="text-slate-500">{{ toolSize(s) }}</span>
                      </td>
                      <td class="text-slate-500">{{ s.notes }}</td>
                    </tr>
                  </tbody>
                </table>
                </div>
              </div>
            </div>
            <table v-else class="w-full text-sm">
              <thead class="text-[11px] text-slate-500 uppercase">
                <tr class="text-left"><th class="px-4 py-1.5">Werkzeug</th><th class="px-2">Art / Maße</th><th class="px-2">Halter / Platte</th><th class="px-2">Programm / Platz</th></tr>
              </thead>
              <tbody>
                <tr v-for="t in toolTotals" :key="t.key" class="border-t border-slate-100">
                  <td class="px-4 py-1">{{ t.name || '–' }}<span v-if="t.live" class="text-violet-700 text-xs"> (angetrieben)</span></td>
                  <td class="px-2 text-slate-600 text-xs">{{ toolKindSize(t) }}</td>
                  <td class="px-2 text-slate-600 text-xs">{{ t.holder }}</td>
                  <td class="px-2 text-xs font-mono">{{ t.uses.join(', ') }}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <div v-else class="card px-4 py-8 text-sm text-slate-500 text-center">
            Noch kein Rüstplan – wird im Programm angelegt (Reiter „Rüstplan“)
          </div>
        </div>

        <MeasurePrograms
          v-else-if="panel === 'messprogramme'" ref="measureRef" :order-id="order.id" :programs="order.measure_programs"
          @update="order.measure_programs = $event"
        />

        <!-- Sonstige Dokumente -->
        <section v-else class="card">
          <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
            <h2 class="font-bold mr-auto">Fotos &amp; Dokumente</h2>
            <button class="btn-secondary !py-1.5 !text-xs" :disabled="uploadProgress !== null" @click="pickFiles('other')"><Upload class="h-4 w-4" /> Datei hochladen</button>
          </div>
          <AttachmentList v-if="documents.length" :attachments="documents" @show="showAttachment" @removed="onRemoved" />
          <button v-else class="w-full px-4 py-8 text-sm text-slate-500 text-center cursor-pointer hover:bg-slate-50" @click="pickFiles('other')">
            Dateien hierher ziehen oder klicken
          </button>
          <p class="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100">
            Die Art eines Anhangs bestimmt die Kachel: „Zeichnung“ und „3D-/CAD-Modell“ haben eigene Kacheln, alles andere steht hier.
          </p>
        </section>
      </div>
    </div>

    <div v-if="dragOver" class="fixed inset-4 z-40 border-4 border-dashed border-sky-500 rounded-2xl bg-sky-50/80 flex flex-col items-center justify-center text-sky-800 font-bold text-lg pointer-events-none">
      Dateien hier ablegen
      <span class="text-sm font-normal mt-1">Zeichnungen, Modelle, Fotos → Anhänge · NC-Dateien → Programm importieren</span>
    </div>

    <FetchFromMachine v-if="fetching" @close="fetching = false" @take="takeFromMachine" />
    <NewProgramDialog
      v-if="newProgram" :order="order" :initial-kind="newProgram.kind" :initial-code="newProgram.code" :initial-sheet="newProgram.sheet"
      :initial-number="newProgram.number" :initial-name="newProgram.name" :initial-machine-id="newProgram.machineId"
      @close="newProgram = null" @created="onProgramCreated"
    />
  </div>

  <!-- Druck: Rüstblätter bzw. Werkzeugliste (nur beim Drucken sichtbar) -->
  <div v-if="printJob && order" class="hidden print:block">
    <div v-for="(sh, i) in printJob.sheets" :key="sh.program.id" :style="i ? { breakBefore: 'page' } : {}">
      <SetupSheet :program="sh.program" :code="sh.program.code" :machine="machineOf(sh.program)" :toolpath="sh.toolpath" :with-code="false" />
    </div>
    <div v-if="printJob.toolList" class="text-[11pt] text-black">
      <div class="flex justify-between items-start border-b-2 border-black pb-2 mb-3">
        <div>
          <div class="text-[9pt] uppercase tracking-wide">Werkzeugliste</div>
          <div class="text-xl font-bold">Auftrag {{ order.number }} – {{ order.title }}</div>
        </div>
        <div class="text-right text-[9pt]">
          {{ [order.part_number, order.material].filter(Boolean).join(' · ') }}<br />Gedruckt {{ formatDateTime(new Date().toISOString()) }}
        </div>
      </div>
      <p class="text-[10pt] mb-2">Programme: {{ toolingPrograms.map((p) => `${programNumber(p)} ${p.name}${p.machine ? ` (${p.machine.name})` : ''}`).join(' · ') }}</p>
      <table class="w-full text-[10pt]">
        <thead><tr class="text-left"><th>Werkzeug</th><th>Art / Maße</th><th>Halter / Platte</th><th>Programm / Platz</th><th class="w-8 text-center">✓</th></tr></thead>
        <tbody>
          <tr v-for="t in toolTotals" :key="t.key" class="border-t border-gray-300 align-top">
            <td>{{ t.name || '–' }}<b v-if="t.live"> (angetrieben)</b></td>
            <td>{{ toolKindSize(t) }}</td>
            <td>{{ t.holder }}</td>
            <td class="font-mono">{{ t.uses.join(', ') }}</td>
            <td class="text-center"><span class="inline-block w-3.5 h-3.5 border border-black mt-0.5"></span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
@reference "../index.css";
.tile {
  @apply flex flex-col justify-start w-full min-w-0 text-left p-4 cursor-pointer transition hover:border-sky-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-sky-500 min-h-36;
}
.tab-chip {
  @apply shrink-0 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-600
         cursor-pointer transition hover:text-slate-900 hover:border-slate-300 whitespace-nowrap;
}
.tab-chip.active {
  @apply bg-slate-800 border-slate-800 text-white;
}
</style>
