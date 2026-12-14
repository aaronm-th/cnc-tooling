<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Copy, Download, FileUp, Plus, Search, Trash2 } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadMachines, session } from '../stores/session';
import type { Program, ProgramStatus, ProgramSummary } from '../types';
import { STATUS, formatDate, guessProgramInfo, readTextFile } from '../utils';
import NewProgramDialog from '../components/NewProgramDialog.vue';
import ProfileBadge from '../components/ProfileBadge.vue';

const router = useRouter();
const programs = ref<ProgramSummary[]>([]);
const loading = ref(true);
const error = ref('');
const q = ref(sessionStorage.getItem('cnc_q') ?? '');
const machineId = ref<number | null>(Number(sessionStorage.getItem('cnc_machine')) || null);
const status = ref<'' | ProgramStatus>((sessionStorage.getItem('cnc_status') as ProgramStatus) ?? '');
const showNew = ref(false);
const importData = ref<{ code: string; number: string; name: string } | null>(null);
const dragOver = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

let timer: number | undefined;
let req = 0;
async function load() {
  const my = ++req;
  loading.value = true;
  try {
    const list = await apiService.getPrograms({ q: q.value.trim(), machine_id: machineId.value, status: status.value });
    if (my === req) {
      programs.value = list;
      error.value = '';
    }
  } catch (e) {
    if (my === req) error.value = errorMessage(e);
  } finally {
    if (my === req) loading.value = false;
  }
}

watch(q, () => {
  sessionStorage.setItem('cnc_q', q.value);
  clearTimeout(timer);
  timer = window.setTimeout(load, 200);
});
watch([machineId, status], () => {
  sessionStorage.setItem('cnc_machine', String(machineId.value ?? ''));
  sessionStorage.setItem('cnc_status', status.value);
  load();
});
onMounted(() => {
  load();
  loadMachines().catch(() => {});
});

const counts = computed(() => {
  const c: Record<string, number> = {};
  for (const p of programs.value) c[p.status] = (c[p.status] ?? 0) + 1;
  return c;
});

function open(p: ProgramSummary | Program) {
  router.push({ name: 'editor', params: { id: p.id } });
}

async function duplicate(p: ProgramSummary) {
  try {
    const copy = await apiService.duplicateProgram(p.id, session.profileId);
    open(copy);
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function remove(p: ProgramSummary) {
  if (!confirm(`Programm „O${p.number} ${p.name}“ mit allen Versionen löschen?\n\nTipp: Statt löschen kann man es auch archivieren.`)) return;
  try {
    await apiService.deleteProgram(p.id);
    programs.value = programs.value.filter((x) => x.id !== p.id);
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function importFile(file: File | undefined) {
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) {
    alert('Die Datei ist zu groß (max. 15 MB).');
    return;
  }
  const code = (await readTextFile(file)).replace(/\r\n?/g, '\n');
  importData.value = { code, ...guessProgramInfo(code, file.name) };
}

function onDrop(e: DragEvent) {
  dragOver.value = false;
  importFile(e.dataTransfer?.files?.[0]);
}
</script>

<template>
  <div
    class="max-w-7xl mx-auto p-3 sm:p-6 min-h-full"
    @dragover.prevent="dragOver = true" @dragleave.self="dragOver = false" @drop.prevent="onDrop"
  >
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <h1 class="text-xl font-bold mr-auto">Programme</h1>
      <input ref="fileInput" type="file" class="hidden" accept=".nc,.txt,.cnc,.tap,.mpf,.spf,.h,.iso,.ngc,.gcode,.anc,.min,.prg,*" @change="importFile(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''" />
      <button class="btn-secondary" @click="fileInput?.click()" title="NC-Datei vom Rechner/USB-Stick übernehmen">
        <FileUp class="h-4 w-4" /> Datei importieren
      </button>
      <button class="btn-primary" @click="showNew = true"><Plus class="h-4 w-4" /> Neues Programm</button>
    </div>

    <div class="flex flex-wrap gap-2 mb-3">
      <div class="relative flex-1 min-w-56">
        <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input v-model="q" class="input !pl-9" placeholder="Suchen: Nummer, Bezeichnung, Zeichnung, Kunde, Werkstoff …" />
      </div>
      <select v-model="machineId" class="input !w-auto">
        <option :value="null">Alle Maschinen</option>
        <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
      <select v-model="status" class="input !w-auto">
        <option value="">Aktuelle (ohne Archiv)</option>
        <option v-for="(s, key) in STATUS" :key="key" :value="key">{{ s.label }}</option>
      </select>
    </div>

    <div v-if="dragOver" class="fixed inset-4 z-40 border-4 border-dashed border-sky-500 rounded-2xl bg-sky-50/80 flex items-center justify-center text-sky-800 font-bold text-lg pointer-events-none">
      NC-Datei hier ablegen
    </div>

    <p v-if="error" class="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3 mb-3">{{ error }}</p>

    <div class="card overflow-hidden">
      <table class="w-full text-sm">
        <thead class="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
          <tr>
            <th class="text-left font-semibold px-3 py-2 w-24">Nr.</th>
            <th class="text-left font-semibold px-3 py-2">Bezeichnung</th>
            <th class="text-left font-semibold px-3 py-2 hidden md:table-cell">Maschine</th>
            <th class="text-left font-semibold px-3 py-2">Status</th>
            <th class="text-right font-semibold px-3 py-2 hidden lg:table-cell">Zeilen</th>
            <th class="text-left font-semibold px-3 py-2 hidden sm:table-cell">Geändert</th>
            <th class="w-28"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="p in programs" :key="p.id"
            class="border-t border-slate-100 hover:bg-sky-50/50 cursor-pointer group"
            @click="open(p)"
          >
            <td class="px-3 py-2.5 font-mono font-semibold text-slate-700">{{ p.number ? 'O' + p.number : '–' }}</td>
            <td class="px-3 py-2.5">
              <div class="font-semibold text-slate-900">{{ p.name }}</div>
              <div class="text-xs text-slate-500 truncate max-w-md">
                {{ [p.part_number, p.customer, p.material].filter(Boolean).join(' · ') }}
              </div>
            </td>
            <td class="px-3 py-2.5 hidden md:table-cell">
              <span v-if="p.machine" class="inline-flex items-center gap-1.5">
                <span class="h-2.5 w-2.5 rounded-full" :style="{ backgroundColor: p.machine.color }"></span>{{ p.machine.name }}
              </span>
              <span v-else class="text-slate-400">–</span>
            </td>
            <td class="px-3 py-2.5"><span class="chip" :class="STATUS[p.status].cls">{{ STATUS[p.status].label }}</span></td>
            <td class="px-3 py-2.5 text-right tabular-nums text-slate-500 hidden lg:table-cell">{{ p.line_count }}</td>
            <td class="px-3 py-2.5 hidden sm:table-cell">
              <span class="inline-flex items-center gap-1.5 text-slate-600">
                <ProfileBadge :profile="p.updated_by" />{{ formatDate(p.updated_at) }}
              </span>
            </td>
            <td class="px-2 py-2.5 text-right whitespace-nowrap" @click.stop>
              <a :href="apiService.downloadUrl(p.id)" class="btn-ghost !p-1.5" title="Herunterladen (für USB-Stick/Maschine)"><Download class="h-4 w-4" /></a>
              <button class="btn-ghost !p-1.5" title="Kopie anlegen" @click="duplicate(p)"><Copy class="h-4 w-4" /></button>
              <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Löschen" @click="remove(p)"><Trash2 class="h-4 w-4" /></button>
            </td>
          </tr>
          <tr v-if="!programs.length && !loading">
            <td colspan="7" class="px-3 py-12 text-center text-slate-500">
              <template v-if="q || machineId || status">Keine Programme gefunden.</template>
              <template v-else>
                Noch keine Programme. Lege ein <button class="text-sky-700 font-semibold underline cursor-pointer" @click="showNew = true">neues Programm</button> an
                oder ziehe eine NC-Datei hierher.
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="loading && !programs.length" class="p-8 text-center text-slate-400 text-sm">Lade …</div>
    </div>
    <p class="text-xs text-slate-500 mt-2" v-if="programs.length">
      {{ programs.length }} Programme
      <template v-for="(s, key) in STATUS" :key="key"><template v-if="counts[key]"> · {{ counts[key] }} {{ s.label }}</template></template>
    </p>

    <NewProgramDialog v-if="showNew" @close="showNew = false" @created="open" />
    <NewProgramDialog
      v-if="importData" :initial-code="importData.code" :initial-number="importData.number" :initial-name="importData.name"
      @close="importData = null" @created="open"
    />
  </div>
</template>
