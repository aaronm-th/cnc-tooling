<script setup lang="ts">
// Messprogramme des Auftrags (z. B. DeMeet *.amp): Dateien mit Versionen – der Inhalt wird nicht gelesen
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight, Download, FileUp, Lock, Pencil, Ruler, Trash2, Upload } from 'lucide-vue-next';
import Modal from '../Modal.vue';
import ProfileBadge from '../ProfileBadge.vue';
import { apiService, errorMessage } from '../../services/api';
import { session } from '../../stores/session';
import { formatDateTime, formatSize } from '../../utils';
import type { MeasureInfo, MeasureProgram, MeasureRevision } from '../../types';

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

async function uploadFiles(files: File[]) {
  error.value = '';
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
    progress.value = 0;
    try {
      replace(await apiService.createMeasureProgram(props.orderId, f, session.profileId, {}, (x) => (progress.value = x)));
    } catch (e) {
      error.value = errorMessage(e);
    } finally {
      progress.value = null;
    }
  }
}
defineExpose({ uploadFiles });

function pick() {
  fileInput.value?.click();
}
function onPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  uploadFiles(files);
}

function newRevision(p: MeasureProgram) {
  revisionFor.value = { program: p, file: null, comment: '' };
}
async function saveRevision() {
  const r = revisionFor.value;
  if (!r?.file) return;
  progress.value = 0;
  try {
    replace(await apiService.addMeasureRevision(r.program.id, r.file, session.profileId, r.comment.trim(), (x) => (progress.value = x)));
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
      <button class="btn-secondary !py-1.5 !text-xs" :disabled="progress !== null" @click="pick"><Upload class="h-4 w-4" /> Messprogramm hochladen</button>
      <input ref="fileInput" type="file" multiple class="hidden" @change="onPicked" />
    </div>
    <div v-if="progress !== null" class="px-4 py-2 text-xs text-slate-500 border-b border-slate-100">
      Lade hoch … {{ Math.round(progress * 100) }} %
      <div class="h-1.5 bg-slate-100 rounded mt-1 overflow-hidden"><div class="h-full bg-sky-500 transition-all" :style="{ width: progress * 100 + '%' }"></div></div>
    </div>
    <p v-if="error" class="px-4 py-2 text-sm text-rose-700 border-b border-slate-100">{{ error }}</p>

    <div v-for="p in sorted" :key="p.id" class="border-b border-slate-100 last:border-b-0">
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
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <a v-if="p.revisions[0]" class="btn-primary !py-1.5 !text-xs" :href="apiService.measureFileUrl(p.revisions[0].id)" title="Aktuelle Version für die Messmaschine herunterladen">
            <Download class="h-4 w-4" /> Herunterladen
          </a>
          <button class="btn-secondary !py-1.5 !text-xs" :disabled="progress !== null" title="Geänderte Datei als neue Version hochladen" @click="newRevision(p)">
            <FileUp class="h-4 w-4" /> Neue Version
          </button>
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
            <td>{{ r.comment || (r.version === 1 ? 'Erste Version' : '–') }}<div v-if="r.filename !== p.revisions[0].filename" class="text-[11px] font-mono">{{ r.filename }}</div></td>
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
    </button>
    <p class="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100">
      Die App verwaltet die Dateien mit Versionen, öffnet sie aber nicht: Der Programminhalt von DeMeet ist vom Hersteller verschlüsselt.
      Angezeigt wird, was die Datei offen mitbringt (Softwarestand, Speicherzeit, Pfad). Heruntergeladen wird unter dem ursprünglichen Dateinamen.
    </p>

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
