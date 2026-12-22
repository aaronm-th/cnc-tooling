<script setup lang="ts">
// Messprogramme des Auftrags (z. B. DeMeet *.amp): Dateien mit Versionen – der Inhalt wird nicht gelesen
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight, Download, FileText, FileUp, Lock, Paperclip, Pencil, Ruler, Trash2, Upload } from 'lucide-vue-next';
import Modal from '../Modal.vue';
import ProfileBadge from '../ProfileBadge.vue';
import { apiService, errorMessage } from '../../services/api';
import { session, askProfile } from '../../stores/session';
import { formatDateTime, formatSize } from '../../utils';
import type { MeasureDocument, MeasureInfo, MeasureProgram, MeasureRevision } from '../../types';

const props = defineProps<{ orderId: number; programs: MeasureProgram[] }>();
const emit = defineEmits<{ (e: 'update', list: MeasureProgram[]): void }>();

const sorted = computed(() => [...props.programs].sort((a, b) => a.name.localeCompare(b.name, 'de')));
const open = ref<Record<number, boolean>>({});
const progress = ref<number | null>(null);
const error = ref('');
const fileInput = ref<HTMLInputElement | null>(null);

function replace(p: MeasureProgram) {
  const list = props.programs.some((x) => x.id === p.id) ? props.programs.map((x) => (x.id === p.id ? p : x)) : [...props.programs, p];
  emit('update', list);
}
const stem = (name: string) => name.replace(/\.[^.]+$/, '').trim().toLowerCase();

// --- Hochladen: neue Programme direkt, gleiche Datei wie ein vorhandenes -> als neue Version (mit Kommentar)
const revisionFor = ref<null | { program: MeasureProgram; file: File | null; comment: string }>(null);

const isProgramFile = (f: File) => /\.amp$/i.test(f.name);

/** Abgelegte/gewählte Dateien: *.amp werden Messprogramme, alles andere Unterlagen (solange es ein Programm gibt) */
async function uploadFiles(files: File[]) {
  error.value = '';
  const docs = props.programs.length ? files.filter((f) => !isProgramFile(f)) : [];
  if (docs.length) openDocs(null, docs);
  await uploadPrograms(files.filter((x) => !docs.includes(x)));
}
/** Dateien als Messprogramme hochladen; gleicher Name wie ein vorhandenes -> auf Wunsch als neue Version */
// Ersteller der hochgeladenen Messprogramme (einmal je Upload gefragt)
let uploader: number | null = null;
async function uploadPrograms(files: File[]) {
  const who = await askProfile(files.length > 1 ? 'Wer lädt die Messprogramme hoch?' : 'Wer lädt das Messprogramm hoch?');
  if (who === undefined) return;
  uploader = who;
  for (const f of files) {
    if (f.size > 100 * 1024 * 1024) {
      error.value = `„${f.name}“ ist zu groß (max. 100 MB).`;
      continue;
    }
    const same = props.programs.find((p) => stem(p.revisions[0]?.filename ?? '') === stem(f.name) || stem(p.name) === stem(f.name));
    if (same && confirm(`„${same.name}“ gibt es schon (v${same.revisions[0]?.version}).\nDie Datei als neue Version davon hochladen?\n\nAbbrechen = als eigenes Messprogramm anlegen.`)) {
      revisionFor.value = { program: same, file: f, comment: '' };
      return; // Kommentar abfragen, der Rest danach
    }
    await createProgram(f);
  }
}
async function createProgram(f: File) {
  progress.value = 0;
  try {
    replace(await apiService.createMeasureProgram(props.orderId, f, uploader, {}, (x) => (progress.value = x)));
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    progress.value = null;
  }
}
defineExpose({ uploadFiles });

// --- Unterlagen: Fotos, Prüfpläne, Messprotokolle … je Messprogramm, optional zu einer Version
/** programId -1 = Dateien stattdessen als eigene Messprogramme anlegen */
const docsFor = ref<null | { programId: number; files: File[]; comment: string; revisionId: number }>(null);
const docsProgram = computed(() => props.programs.find((p) => p.id === docsFor.value?.programId) ?? null);
function openDocs(p: MeasureProgram | null, files: File[] = []) {
  const target = p ?? (sorted.value.length === 1 ? sorted.value[0] : null);
  docsFor.value = { programId: target?.id ?? sorted.value[0]?.id ?? -1, files, comment: '', revisionId: 0 };
}
function addDocFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  docsFor.value?.files.push(...Array.from(input.files ?? []));
  input.value = '';
}
async function saveDocs() {
  const d = docsFor.value;
  if (!d?.files.length) return;
  if (d.programId === -1) {
    docsFor.value = null;
    await uploadPrograms(d.files);
    return;
  }
  const big = d.files.find((f) => f.size > 100 * 1024 * 1024);
  if (big) {
    error.value = `„${big.name}“ ist zu groß (max. 100 MB).`;
    return;
  }
  progress.value = 0;
  try {
    replace(await apiService.addMeasureDocuments(d.programId, d.files, null, { comment: d.comment.trim(), revisionId: d.revisionId },
      (x) => (progress.value = x)));
    docsFor.value = null;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    progress.value = null;
  }
}
/** Dateien direkt auf ein Messprogramm gezogen: *.amp = neue Version, sonst Unterlage */
function dropOnProgram(p: MeasureProgram, e: DragEvent) {
  (e as DragEvent & { cncHandled?: boolean }).cncHandled = true;
  dropTarget.value = null;
  const files = Array.from(e.dataTransfer?.files ?? []);
  const amp = files.find(isProgramFile);
  if (amp) revisionFor.value = { program: p, file: amp, comment: '' };
  const docs = files.filter((f) => !isProgramFile(f));
  if (docs.length) openDocs(p, docs);
}
const dropTarget = ref<number | null>(null);

const editingDoc = ref<null | { doc: MeasureDocument; comment: string; revisionId: number }>(null);
async function saveDoc() {
  const e = editingDoc.value;
  if (!e) return;
  try {
    replace(await apiService.updateMeasureDocument(e.doc.id, { comment: e.comment, revision_id: e.revisionId }));
    editingDoc.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  }
}
async function removeDoc(d: MeasureDocument) {
  if (!confirm(`Unterlage „${d.filename}“ löschen?`)) return;
  try {
    replace(await apiService.deleteMeasureDocument(d.id));
  } catch (e) {
    error.value = errorMessage(e);
  }
}
const isImage = (d: MeasureDocument) => /^image\/(png|jpeg|gif|webp|bmp)$/.test(d.content_type);
const viewable = (d: MeasureDocument) => isImage(d) || d.content_type === 'application/pdf';
const versionOf = (p: MeasureProgram, d: MeasureDocument) => p.revisions.find((r) => r.id === d.revision_id)?.version;
const docsOfRevision = (p: MeasureProgram, r: MeasureRevision) => p.documents.filter((d) => d.revision_id === r.id);

function pick() {
  fileInput.value?.click();
}
function onPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  error.value = '';
  uploadPrograms(files); // ausdrücklich „Messprogramm hochladen“: alles wird Messprogramm
}

function newRevision(p: MeasureProgram) {
  revisionFor.value = { program: p, file: null, comment: '' };
}
async function saveRevision() {
  const r = revisionFor.value;
  if (!r?.file) return;
  const who = await askProfile('Wer lädt die neue Version hoch?');
  if (who === undefined) return;
  progress.value = 0;
  try {
    replace(await apiService.addMeasureRevision(r.program.id, r.file, who, r.comment.trim(), (x) => (progress.value = x)));
    open.value[r.program.id] = true;
    revisionFor.value = null;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    progress.value = null;
  }
}

// --- Bearbeiten / Löschen
const editing = ref<null | { id: number; name: string; description: string }>(null);
async function saveEdit() {
  const e = editing.value;
  if (!e || !e.name.trim()) return;
  try {
    replace(await apiService.updateMeasureProgram(e.id, { name: e.name.trim(), description: e.description }));
    editing.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  }
}
async function removeProgram(p: MeasureProgram) {
  if (!confirm(`Messprogramm „${p.name}“ mit allen ${p.revisions.length} Version(en) löschen?`)) return;
  try {
    await apiService.deleteMeasureProgram(p.id);
    emit('update', props.programs.filter((x) => x.id !== p.id));
  } catch (e) {
    error.value = errorMessage(e);
  }
}
async function removeRevision(p: MeasureProgram, r: MeasureRevision) {
  if (!confirm(`Version ${r.version} von „${p.name}“ löschen?`)) return;
  try {
    replace(await apiService.deleteMeasureRevision(r.id));
  } catch (e) {
    error.value = errorMessage(e);
  }
}

/** Kurzinfo aus der Datei: „DeMeet · AfDM 1.5.7-6 · gespeichert 10.11.2024 12:19“ */
function infoText(i: MeasureInfo): string {
  return [i.format, i.software && i.software !== i.format ? i.software : '', i.modified ? `in der Messsoftware gespeichert ${formatDateTime(i.modified)}` : '']
    .filter(Boolean).join(' · ');
}
</script>

<template>
  <section class="card">
    <div class="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100">
      <h2 class="font-bold mr-auto flex items-center gap-1.5"><Ruler class="h-4 w-4 text-slate-400" /> Messprogramme</h2>
      <button v-if="programs.length" class="btn-secondary !py-1.5 !text-xs" :disabled="progress !== null" title="Foto, Prüfplan, Messprotokoll … zu einem Messprogramm ablegen" @click="openDocs(null)">
        <Paperclip class="h-4 w-4" /> Unterlage hinzufügen
      </button>
      <button class="btn-secondary !py-1.5 !text-xs" :disabled="progress !== null" @click="pick"><Upload class="h-4 w-4" /> Messprogramm hochladen</button>
      <input ref="fileInput" type="file" multiple class="hidden" @change="onPicked" />
    </div>
    <div v-if="progress !== null" class="px-4 py-2 text-xs text-slate-500 border-b border-slate-100">
      Lade hoch … {{ Math.round(progress * 100) }} %
      <div class="h-1.5 bg-slate-100 rounded mt-1 overflow-hidden"><div class="h-full bg-sky-500 transition-all" :style="{ width: progress * 100 + '%' }"></div></div>
    </div>
    <p v-if="error" class="px-4 py-2 text-sm text-rose-700 border-b border-slate-100">{{ error }}</p>

    <div
      v-for="p in sorted" :key="p.id" class="border-b border-slate-100 last:border-b-0 transition-colors"
      :class="{ 'bg-sky-50 ring-2 ring-inset ring-sky-400': dropTarget === p.id }"
      @dragover.prevent="dropTarget = p.id" @dragleave.self="dropTarget = null" @drop.prevent="dropOnProgram(p, $event)"
    >
      <div class="flex flex-wrap items-start gap-2 px-4 py-3">
        <button class="mt-0.5 text-slate-400 hover:text-slate-700" :title="open[p.id] ? 'Versionen ausblenden' : 'Versionen anzeigen'" @click="open[p.id] = !open[p.id]">
          <ChevronDown v-if="open[p.id]" class="h-4 w-4" /><ChevronRight v-else class="h-4 w-4" />
        </button>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-semibold text-slate-900">{{ p.name }}</span>
            <span class="chip !text-[10px] bg-teal-50 border-teal-200 text-teal-800">v{{ p.revisions[0]?.version }}</span>
            <span v-if="p.revisions.length > 1" class="text-[11px] text-slate-400">{{ p.revisions.length }} Versionen</span>
          </div>
          <p v-if="p.description" class="text-sm text-slate-600">{{ p.description }}</p>
          <div v-if="p.revisions[0]" class="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
            <span class="font-mono">{{ p.revisions[0].filename }}</span> · {{ formatSize(p.revisions[0].size) }} ·
            hochgeladen {{ formatDateTime(p.revisions[0].created_at) }}
            <ProfileBadge v-if="p.revisions[0].uploaded_by" :profile="p.revisions[0].uploaded_by" />
          </div>
          <div v-if="p.revisions[0] && infoText(p.revisions[0].info)" class="text-xs text-slate-500 flex items-center gap-1">
            <Lock v-if="p.revisions[0].info.encrypted" class="h-3 w-3 shrink-0" title="Programminhalt vom Hersteller verschlüsselt – die App verwaltet nur die Datei" />
            {{ infoText(p.revisions[0].info) }}
          </div>
          <p v-if="p.revisions[0]?.comment" class="text-xs text-slate-600 mt-0.5">„{{ p.revisions[0].comment }}“</p>

          <div v-if="p.documents.length" class="mt-2 flex flex-wrap gap-2">
            <div v-for="d in p.documents" :key="d.id" class="doc group" :title="[d.filename, d.comment, formatSize(d.size), formatDateTime(d.created_at)].filter(Boolean).join(' · ')">
              <a :href="apiService.measureDocumentUrl(d.id, !viewable(d))" :target="viewable(d) ? '_blank' : undefined" class="block">
                <img v-if="isImage(d)" :src="apiService.measureDocumentUrl(d.id)" :alt="d.filename" loading="lazy" class="h-16 w-24 object-cover rounded-t" />
                <div v-else class="h-16 w-24 flex flex-col items-center justify-center bg-slate-50 rounded-t text-slate-400">
                  <FileText class="h-6 w-6" /><span class="text-[10px] font-bold uppercase">{{ d.filename.split('.').pop()?.slice(0, 5) }}</span>
                </div>
              </a>
              <div class="px-1.5 py-1 text-[11px] leading-tight w-24">
                <div class="truncate font-medium text-slate-700">{{ d.comment || d.filename }}</div>
                <div class="flex items-center gap-1 text-slate-400">
                  <span v-if="versionOf(p, d)" class="font-mono text-teal-700">v{{ versionOf(p, d) }}</span>
                  <span v-else>alle Vers.</span>
                  <span class="ml-auto hidden group-hover:flex gap-0.5">
                    <a :href="apiService.measureDocumentUrl(d.id, true)" title="Herunterladen" class="hover:text-slate-700"><Download class="h-3.5 w-3.5" /></a>
                    <button title="Beschreibung / Version ändern" class="hover:text-slate-700" @click="editingDoc = { doc: d, comment: d.comment, revisionId: d.revision_id ?? 0 }"><Pencil class="h-3.5 w-3.5" /></button>
                    <button title="Löschen" class="hover:text-rose-600" @click="removeDoc(d)"><Trash2 class="h-3.5 w-3.5" /></button>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <a v-if="p.revisions[0]" class="btn-primary !py-1.5 !text-xs" :href="apiService.measureFileUrl(p.revisions[0].id)" title="Aktuelle Version für die Messmaschine herunterladen">
            <Download class="h-4 w-4" /> Herunterladen
          </a>
          <button class="btn-secondary !py-1.5 !text-xs" :disabled="progress !== null" title="Geänderte Datei als neue Version hochladen" @click="newRevision(p)">
            <FileUp class="h-4 w-4" /> Neue Version
          </button>
          <button class="btn-ghost !p-1.5" title="Unterlage hinzufügen (Foto, Prüfplan, Messprotokoll …)" @click="openDocs(p)"><Paperclip class="h-4 w-4" /></button>
          <button class="btn-ghost !p-1.5" title="Bezeichnung / Beschreibung ändern" @click="editing = { id: p.id, name: p.name, description: p.description }"><Pencil class="h-4 w-4" /></button>
          <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Messprogramm löschen" @click="removeProgram(p)"><Trash2 class="h-4 w-4" /></button>
        </div>
      </div>

      <table v-if="open[p.id]" class="w-full text-sm mb-2">
        <thead class="text-[11px] text-slate-500 uppercase">
          <tr class="text-left"><th class="pl-11 py-1 w-28">Version</th><th>Hochgeladen</th><th>Änderung</th><th class="hidden md:table-cell">Aus der Datei</th><th class="text-right pr-4">Größe</th><th></th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in p.revisions" :key="r.id" class="border-t border-slate-100 align-top" :class="i ? 'text-slate-500' : ''">
            <td class="pl-11 py-1.5 font-mono font-bold">v{{ r.version }}</td>
            <td class="whitespace-nowrap">
              {{ formatDateTime(r.created_at) }}
              <ProfileBadge v-if="r.uploaded_by" :profile="r.uploaded_by" />
            </td>
            <td>{{ r.comment || (r.version === 1 ? 'Erste Version' : '–') }}<div v-if="r.filename !== p.revisions[0].filename" class="text-[11px] font-mono">{{ r.filename }}</div>
              <div v-for="d in docsOfRevision(p, r)" :key="d.id" class="text-[11px]">
                <a class="inline-flex items-center gap-1 text-sky-700 hover:underline" :href="apiService.measureDocumentUrl(d.id, !viewable(d))" :target="viewable(d) ? '_blank' : undefined">
                  <Paperclip class="h-3 w-3" />{{ d.comment ? `${d.comment} (${d.filename})` : d.filename }}
                </a>
              </div></td>
            <td class="hidden md:table-cell text-xs">
              {{ [r.info.software, r.info.modified ? `gespeichert ${formatDateTime(r.info.modified)}` : ''].filter(Boolean).join(' · ') }}
              <div v-if="r.info.save_path" class="font-mono text-[11px] truncate max-w-72" :title="r.info.save_path">{{ r.info.save_path }}</div>
            </td>
            <td class="text-right pr-4 whitespace-nowrap tabular-nums">{{ formatSize(r.size) }}</td>
            <td class="text-right pr-3 whitespace-nowrap">
              <a class="btn-ghost !p-1" :href="apiService.measureFileUrl(r.id)" :title="`Version ${r.version} herunterladen`"><Download class="h-4 w-4" /></a>
              <button v-if="p.revisions.length > 1" class="btn-ghost !p-1 hover:!text-rose-600" :title="`Version ${r.version} löschen`" @click="removeRevision(p, r)"><Trash2 class="h-4 w-4" /></button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <button v-if="!programs.length" class="w-full px-4 py-8 text-sm text-slate-500 text-center cursor-pointer hover:bg-slate-50" @click="pick">
      Noch kein Messprogramm. DeMeet-Programm (*.amp) oder ein anderes Messprogramm hierher ziehen oder klicken.
      Fotos, Prüfpläne und Messprotokolle lassen sich danach je Messprogramm ablegen.
    </button>
    <p class="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100">
      Die App verwaltet die Dateien mit Versionen, öffnet sie aber nicht: Der Programminhalt von DeMeet ist vom Hersteller verschlüsselt.
      Angezeigt wird, was die Datei offen mitbringt (Softwarestand, Speicherzeit, Pfad). Heruntergeladen wird unter dem ursprünglichen Dateinamen.
      Unterlagen (Fotos, Prüfpläne, Messprotokolle) einfach auf das Messprogramm ziehen – eine *.amp darauf wird zur neuen Version.
    </p>

    <Modal v-if="docsFor" title="Unterlagen hinzufügen" @close="docsFor = null">
      <form class="space-y-3" @submit.prevent="saveDocs">
        <label class="block">
          <span class="label">Zu Messprogramm</span>
          <select v-model.number="docsFor.programId" class="input" @change="docsFor.revisionId = 0">
            <option v-for="p in sorted" :key="p.id" :value="p.id">{{ p.name }}</option>
            <option :value="-1">– keine Unterlage: als eigene(s) Messprogramm(e) anlegen –</option>
          </select>
        </label>
        <template v-if="docsFor.programId !== -1">
          <label class="block">
            <span class="label">Gehört zu</span>
            <select v-model.number="docsFor.revisionId" class="input">
              <option :value="0">allen Versionen (z. B. Aufspannung, Prüfplan)</option>
              <option v-for="r in docsProgram?.revisions ?? []" :key="r.id" :value="r.id">Version {{ r.version }}{{ r.comment ? ` – ${r.comment}` : '' }}</option>
            </select>
          </label>
          <label class="block">
            <span class="label">Beschreibung</span>
            <input v-model="docsFor.comment" class="input" maxlength="300" placeholder="z. B. Aufspannung auf der Messmaschine, Messprotokoll Erstmuster" />
          </label>
        </template>
        <div>
          <span class="label">Dateien *</span>
          <ul v-if="docsFor.files.length" class="text-sm divide-y divide-slate-100 border border-slate-200 rounded mb-2">
            <li v-for="(f, i) in docsFor.files" :key="i" class="flex items-center gap-2 px-2 py-1">
              <span class="truncate">{{ f.name }}</span><span class="ml-auto text-xs text-slate-400 whitespace-nowrap">{{ formatSize(f.size) }}</span>
              <button type="button" class="text-slate-400 hover:text-rose-600" title="Entfernen" @click="docsFor.files.splice(i, 1)"><Trash2 class="h-3.5 w-3.5" /></button>
            </li>
          </ul>
          <input type="file" multiple class="input" @change="addDocFiles" />
        </div>
      </form>
      <template #footer>
        <button class="btn-secondary" @click="docsFor = null">Abbrechen</button>
        <button class="btn-primary" :disabled="!docsFor.files.length || progress !== null" @click="saveDocs"><Upload class="h-4 w-4" /> Hochladen</button>
      </template>
    </Modal>

    <Modal v-if="editingDoc" :title="editingDoc.doc.filename" @close="editingDoc = null">
      <form class="space-y-3" @submit.prevent="saveDoc">
        <label class="block"><span class="label">Beschreibung</span><input v-model="editingDoc.comment" class="input" maxlength="300" autofocus /></label>
        <label class="block">
          <span class="label">Gehört zu</span>
          <select v-model.number="editingDoc.revisionId" class="input">
            <option :value="0">allen Versionen</option>
            <option v-for="r in programs.find((p) => p.documents.some((d) => d.id === editingDoc!.doc.id))?.revisions ?? []" :key="r.id" :value="r.id">Version {{ r.version }}</option>
          </select>
        </label>
      </form>
      <template #footer>
        <button class="btn-secondary" @click="editingDoc = null">Abbrechen</button>
        <button class="btn-primary" @click="saveDoc">Speichern</button>
      </template>
    </Modal>

    <Modal v-if="revisionFor" :title="`Neue Version: ${revisionFor.program.name}`" @close="revisionFor = null">
      <form class="space-y-3" @submit.prevent="saveRevision">
        <p class="text-sm text-slate-500">Bisher v{{ revisionFor.program.revisions[0]?.version }} vom {{ formatDateTime(revisionFor.program.revisions[0]?.created_at ?? '') }}.</p>
        <label class="block">
          <span class="label">Datei *</span>
          <input type="file" class="input" @change="revisionFor.file = ($event.target as HTMLInputElement).files?.[0] ?? null" />
          <span v-if="revisionFor.file" class="text-xs text-slate-500">{{ revisionFor.file.name }} · {{ formatSize(revisionFor.file.size) }}</span>
        </label>
        <label class="block">
          <span class="label">Was wurde geändert?</span>
          <input v-model="revisionFor.comment" class="input" maxlength="300" placeholder="z. B. Bohrung Ø8 ergänzt, Antastpunkte Fläche A verschoben" autofocus />
        </label>
      </form>
      <template #footer>
        <button class="btn-secondary" @click="revisionFor = null">Abbrechen</button>
        <button class="btn-primary" :disabled="!revisionFor.file || progress !== null" @click="saveRevision"><Upload class="h-4 w-4" /> Hochladen</button>
      </template>
    </Modal>

    <Modal v-if="editing" title="Messprogramm" @close="editing = null">
      <form class="space-y-3" @submit.prevent="saveEdit">
        <label class="block"><span class="label">Bezeichnung *</span><input v-model="editing.name" class="input" maxlength="200" required autofocus /></label>
        <label class="block"><span class="label">Beschreibung</span><input v-model="editing.description" class="input" maxlength="300" placeholder="z. B. Aufspannung B, nur Erstmuster" /></label>
      </form>
      <template #footer>
        <button class="btn-secondary" @click="editing = null">Abbrechen</button>
        <button class="btn-primary" @click="saveEdit">Speichern</button>
      </template>
    </Modal>
  </section>
</template>

<style scoped>
@reference "../../index.css";
.doc {
  @apply rounded border border-slate-200 bg-white overflow-hidden hover:border-sky-400 hover:shadow-sm;
}
</style>
