<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import {
  ArrowDown, ArrowLeft, ArrowUp, Copy, Download, Eye, FileCode2, FileSpreadsheet, FileUp, PanelRightOpen, Paperclip, Plus, Repeat2,
  Save, Trash2, Upload, Wrench,
} from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadMachines, loadMaterials, session } from '../stores/session';
import type { Attachment, AttachmentKind, Order, OrderData, Program, ProgramKind, ProgramSummary } from '../types';
import {
  ATTACHMENT_KINDS, ORDER_STATUS, STATUS, dueState, formatDate, formatDateTime, formatSize, guessProgramInfo, isNcFile,
  TOOL_KINDS, previewType, programNumber, programRoute, readTextFile,
} from '../utils';
import DrawingPane from '../components/DrawingPane.vue';
import { formatDensity, formatWeight, weightGrams } from '../lib/step/material';
import MaterialInput from '../components/MaterialInput.vue';
import { measureMissingVolumes } from '../lib/step/volumes';
import NewProgramDialog from '../components/NewProgramDialog.vue';
import ProfileBadge from '../components/ProfileBadge.vue';

const props = defineProps<{ id: number }>();
const router = useRouter();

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
const ncInput = ref<HTMLInputElement | null>(null);
const newProgram = ref<null | { kind: ProgramKind; code?: string; number?: string; name?: string }>(null);
const selectedDrawing = ref<number | null>(null);
// Vorschau rechts (Zeichnung/Modell) – zuklappbar, die Wahl gilt auch für die nächsten Aufträge
const previewOpen = ref(localStorage.getItem('cnc_order_preview') !== '0');
watch(previewOpen, (v) => localStorage.setItem('cnc_order_preview', v ? '1' : '0'));
const wide = ref(window.matchMedia('(min-width: 1280px)').matches);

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
    applyOrder(await apiService.updateOrder(props.id, { ...form, profile_id: session.profileId }));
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
    const o = await apiService.repeatOrder(order.value.id, session.profileId);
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
  newProgram.value = null;
  openProgram(p);
}

async function duplicateProgram(p: ProgramSummary) {
  try {
    await apiService.duplicateProgram(p.id, session.profileId);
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

async function importNc(file: File) {
  const code = (await readTextFile(file)).replace(/\r\n?/g, '\n');
  const info = guessProgramInfo(code, file.name);
  newProgram.value = { kind: 'nc', code, number: info.number, name: info.name };
}

// --- Anhänge
async function upload(files: File[]) {
  if (!order.value || !files.length) return;
  const tooBig = files.find((f) => f.size > 100 * 1024 * 1024);
  if (tooBig) {
    alert(`„${tooBig.name}“ ist zu groß (max. 100 MB).`);
    return;
  }
  uploadProgress.value = 0;
  try {
    const added = await apiService.uploadAttachments(order.value.id, files, session.profileId, (f) => (uploadProgress.value = f));
    order.value.attachments = [...order.value.attachments, ...added];
    const firstDrawing = added.find((a) => a.kind === 'drawing' && previewType(a));
    if (firstDrawing) selectedDrawing.value = firstDrawing.id;
  } catch (e) {
    alert(errorMessage(e));
  } finally {
    uploadProgress.value = null;
  }
}

async function changeKind(a: Attachment, kind: AttachmentKind) {
  try {
    Object.assign(a, await apiService.updateAttachment(a.id, { kind }));
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function changeDescription(a: Attachment, description: string) {
  if (description === a.description) return;
  try {
    Object.assign(a, await apiService.updateAttachment(a.id, { description }));
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function removeAttachment(a: Attachment) {
  if (!confirm(`Anhang „${a.name}“ löschen?`)) return;
  try {
    await apiService.deleteAttachment(a.id);
    if (order.value) order.value.attachments = order.value.attachments.filter((x) => x.id !== a.id);
  } catch (e) {
    alert(errorMessage(e));
  }
}

function showAttachment(a: Attachment) {
  if (wide.value && previewType(a)) {
    selectedDrawing.value = a.id;
    previewOpen.value = true;
  }
  else if (previewType(a) === 'model') router.push({ name: 'model', params: { id: a.id }, query: { name: a.name } });
  else window.open(apiService.attachmentUrl(a.id), '_blank');
}

const sortedAttachments = computed(() => {
  const rank: Record<string, number> = { drawing: 0, model: 1, photo: 2, program: 3, other: 4 };
  return [...(order.value?.attachments ?? [])].sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name));
});

function onDrop(e: DragEvent) {
  dragOver.value = false;
  const files = Array.from(e.dataTransfer?.files ?? []);
  const nc = files.filter(isNcFile);
  const other = files.filter((f) => !isNcFile(f));
  if (other.length) upload(other);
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
    <RouterLink to="/" class="btn-secondary">Zur Übersicht</RouterLink>
  </div>
  <div v-else-if="!order" class="p-8 text-center text-slate-400">Lade Auftrag …</div>

  <div v-else class="h-full flex flex-col" @dragover.prevent="dragOver = true" @dragleave.self="dragOver = false" @drop.prevent="onDrop">
    <!-- Kopfzeile -->
    <div class="shrink-0 bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-2">
      <RouterLink to="/" class="btn-ghost !p-1.5" title="Zur Auftragsliste"><ArrowLeft class="h-4 w-4" /></RouterLink>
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

    <div class="flex-1 min-h-0 flex">
      <div class="flex-1 min-w-0 overflow-auto">
        <div class="max-w-5xl mx-auto p-3 sm:p-5 space-y-4">
          <!-- Programme -->
          <section class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto">Programme / Arbeitsgänge</h2>
              <input ref="ncInput" type="file" class="hidden" accept=".nc,.txt,.cnc,.tap,.mpf,.spf,.h,.iso,.ngc,.gcode,.anc,.min,.prg,.eia,*" @change="($event.target as HTMLInputElement).files?.[0] && importNc(($event.target as HTMLInputElement).files![0]); ($event.target as HTMLInputElement).value = ''" />
              <button class="btn-ghost !py-1.5 !text-xs" title="NC-Datei vom Rechner/USB-Stick übernehmen" @click="ncInput?.click()"><FileUp class="h-4 w-4" /> Importieren</button>
              <button class="btn-secondary !py-1.5 !text-xs" @click="newProgram = { kind: 'mazatrol' }"><FileSpreadsheet class="h-4 w-4 text-violet-600" /> Mazatrol-Blatt</button>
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
              Noch kein Programm. Lege ein NC-Programm oder ein Mazatrol-Einrichteblatt an – oder ziehe eine NC-Datei hierher.
            </p>
          </section>

          <!-- Rüstpläne aller Arbeitsgänge -->
          <section v-if="toolingPrograms.length" class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto flex items-center gap-1.5"><Wrench class="h-4 w-4 text-slate-400" /> Rüstpläne</h2>
              <div class="flex rounded-md border border-slate-200 overflow-hidden text-xs font-semibold">
                <button class="px-2.5 py-1" :class="toolingView === 'programs' ? 'bg-slate-800 text-white' : 'hover:bg-slate-50'" @click="toolingView = 'programs'">je Programm</button>
                <button class="px-2.5 py-1 border-l border-slate-200" :class="toolingView === 'tools' ? 'bg-slate-800 text-white' : 'hover:bg-slate-50'" @click="toolingView = 'tools'">Werkzeugliste gesamt</button>
              </div>
            </div>
            <div v-if="toolingView === 'programs'" class="grid md:grid-cols-2 gap-x-6 gap-y-4 p-4">
              <div v-for="p in toolingPrograms" :key="p.id">
                <button class="font-semibold text-sm text-slate-800 hover:text-sky-700 mb-1 text-left" @click="openProgram(p)">
                  <span class="font-mono">{{ programNumber(p) }}</span> {{ p.name }}
                  <span v-if="p.machine" class="font-normal text-slate-500">· {{ p.machine.name }}</span>
                </button>
                <table class="w-full text-xs">
                  <tbody>
                    <tr v-for="s in p.tooling" :key="s.number" class="border-t border-slate-100">
                      <td class="py-0.5 font-mono font-bold w-10">T{{ String(s.number).padStart(2, '0') }}</td>
                      <td>
                        {{ s.name || '–' }}
                        <span v-if="s.live && p.machine?.kind !== 'mill'" class="text-violet-700">(angetr.)</span>
                        {{ ' ' }}<span class="text-slate-500">{{ [s.diameter ? `Ø${s.diameter}` : '', s.corner_radius ? `r${s.corner_radius}` : ''].filter(Boolean).join(' ') }}</span>
                      </td>
                      <td class="text-slate-500">{{ s.notes }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <table v-else class="w-full text-sm">
              <thead class="text-[11px] text-slate-500 uppercase">
                <tr class="text-left"><th class="px-4 py-1.5">Werkzeug</th><th class="px-2">Art / Maße</th><th class="px-2">Halter / Platte</th><th class="px-2">Programm / Platz</th></tr>
              </thead>
              <tbody>
                <tr v-for="t in toolTotals" :key="t.key" class="border-t border-slate-100">
                  <td class="px-4 py-1">{{ t.name || '–' }}<span v-if="t.live" class="text-violet-700 text-xs"> (angetrieben)</span></td>
                  <td class="px-2 text-slate-600 text-xs">{{ [TOOL_KINDS[t.kind] && t.kind !== 'other' ? TOOL_KINDS[t.kind] : '', t.diameter ? `Ø${t.diameter}` : '', t.corner_radius ? `r${t.corner_radius}` : ''].filter(Boolean).join(' ') }}</td>
                  <td class="px-2 text-slate-600 text-xs">{{ t.holder }}</td>
                  <td class="px-2 text-xs font-mono">{{ t.uses.join(', ') }}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <!-- Zeichnungen & Anhänge -->
          <section class="card">
            <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
              <h2 class="font-bold mr-auto flex items-center gap-1.5"><Paperclip class="h-4 w-4 text-slate-400" /> Zeichnungen &amp; Anhänge</h2>
              <input ref="fileInput" type="file" multiple class="hidden" @change="upload(Array.from(($event.target as HTMLInputElement).files ?? [])); ($event.target as HTMLInputElement).value = ''" />
              <button
                v-if="wide && !previewOpen && order.attachments.some((a) => previewType(a))" class="btn-ghost !py-1.5 !text-xs"
                title="Zeichnung bzw. Modell rechts neben dem Auftrag anzeigen" @click="previewOpen = true"
              ><PanelRightOpen class="h-4 w-4" /> Vorschau einblenden</button>
              <button class="btn-secondary !py-1.5 !text-xs" :disabled="uploadProgress !== null" @click="fileInput?.click()"><Upload class="h-4 w-4" /> Datei hochladen</button>
            </div>
            <div v-if="uploadProgress !== null" class="px-4 py-2 text-xs text-slate-600">
              Lade hoch … {{ Math.round(uploadProgress * 100) }} %
              <div class="h-1.5 bg-slate-100 rounded mt-1 overflow-hidden"><div class="h-full bg-sky-500 transition-all" :style="{ width: uploadProgress * 100 + '%' }"></div></div>
            </div>
            <ul v-if="sortedAttachments.length" class="divide-y divide-slate-100">
              <li
                v-for="a in sortedAttachments" :key="a.id" class="flex items-center gap-3 px-4 py-2 text-sm"
                :class="wide && previewOpen && selectedDrawing === a.id ? 'bg-sky-50' : ''"
              >
                <button class="shrink-0 h-10 w-10 rounded border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center text-[10px] font-bold text-slate-500 uppercase cursor-pointer" :title="previewType(a) ? 'Anzeigen' : 'Öffnen'" @click="showAttachment(a)">
                  <img v-if="previewType(a) === 'image'" :src="apiService.attachmentUrl(a.id)" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
                  <template v-else>{{ a.extension.replace('.', '') || '?' }}</template>
                </button>
                <div class="min-w-0 flex-1">
                  <button class="font-semibold text-slate-900 truncate max-w-full text-left hover:text-sky-700 cursor-pointer block" @click="showAttachment(a)">{{ a.name }}</button>
                  <input
                    :value="a.description" class="w-full text-xs text-slate-500 bg-transparent border-0 p-0 focus:ring-0 focus:outline-none placeholder:text-slate-300"
                    placeholder="Beschreibung hinzufügen …" maxlength="200"
                    @change="changeDescription(a, ($event.target as HTMLInputElement).value)" @keydown.enter="($event.target as HTMLInputElement).blur()"
                  />
                </div>
                <select :value="a.kind" class="input !w-auto !py-1 !text-xs hidden sm:block" @change="changeKind(a, ($event.target as HTMLSelectElement).value as AttachmentKind)">
                  <option v-for="(label, key) in ATTACHMENT_KINDS" :key="key" :value="key">{{ label }}</option>
                </select>
                <span
                  v-if="modelWeight(a)" class="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap hidden sm:block" :title="modelWeight(a)!.title"
                >{{ modelWeight(a)!.text }}</span>
                <span class="text-xs text-slate-400 tabular-nums w-16 text-right hidden md:block">{{ formatSize(a.size) }}</span>
                <span class="hidden lg:inline-flex items-center gap-1 text-xs text-slate-500 w-24"><ProfileBadge :profile="a.uploaded_by" />{{ formatDate(a.created_at) }}</span>
                <div class="whitespace-nowrap">
                  <button v-if="previewType(a)" class="btn-ghost !p-1.5" title="Anzeigen" @click="showAttachment(a)"><Eye class="h-4 w-4" /></button>
                  <a :href="apiService.attachmentUrl(a.id, true)" class="btn-ghost !p-1.5" title="Herunterladen"><Download class="h-4 w-4" /></a>
                  <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Löschen" @click="removeAttachment(a)"><Trash2 class="h-4 w-4" /></button>
                </div>
              </li>
            </ul>
            <button v-else class="w-full px-4 py-6 text-sm text-slate-500 text-center cursor-pointer hover:bg-slate-50" @click="fileInput?.click()">
              Technische Zeichnung (PDF), 3D-Modell, Fotos der Aufspannung … hierher ziehen oder klicken.
            </button>
          </section>

          <!-- Auftragsdaten -->
          <section class="card p-4">
            <h2 class="font-bold mb-3">Auftragsdaten</h2>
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
      </div>

      <!-- Zeichnungsvorschau (breite Bildschirme) -->
      <aside v-if="wide && previewOpen && order.attachments.some((a) => previewType(a))" class="w-[44%] max-w-4xl shrink-0 border-l border-slate-200">
        <DrawingPane v-model:selected="selectedDrawing" :attachments="order.attachments" :material="material" closable @close="previewOpen = false" />
      </aside>
    </div>

    <div v-if="dragOver" class="fixed inset-4 z-40 border-4 border-dashed border-sky-500 rounded-2xl bg-sky-50/80 flex flex-col items-center justify-center text-sky-800 font-bold text-lg pointer-events-none">
      Dateien hier ablegen
      <span class="text-sm font-normal mt-1">Zeichnungen, Modelle, Fotos → Anhänge · NC-Dateien → Programm importieren</span>
    </div>

    <NewProgramDialog
      v-if="newProgram" :order="order" :initial-kind="newProgram.kind" :initial-code="newProgram.code"
      :initial-number="newProgram.number" :initial-name="newProgram.name"
      @close="newProgram = null" @created="onProgramCreated"
    />
  </div>
</template>
