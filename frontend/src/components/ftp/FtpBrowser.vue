<script setup lang="ts">
// Ordner an der Steuerung durchsehen: Ordner öffnen, Ordner wählen (Einrichten) oder Datei wählen (Holen)
import { computed, onMounted, ref } from 'vue';
import { ArrowUp, File, FileCode2, Folder, RefreshCw } from 'lucide-vue-next';
import { apiService, errorMessage } from '../../services/api';
import { formatDateTime, formatSize } from '../../utils';
import type { FtpEntry, FtpListing, FtpSettingsData } from '../../types';

const props = defineProps<{
  machineId: number;
  mode: 'dir' | 'file';
  /** Startordner (leer = Programmordner bzw. Ordner nach der Anmeldung) */
  start?: string;
  /** Angaben aus dem Formular statt der gespeicherten (beim Einrichten) */
  settings?: FtpSettingsData;
  /** Dateiendung hervorheben, z. B. „.NC“ */
  extension?: string;
}>();
const emit = defineEmits<{ (e: 'pick', path: string, entry?: FtpEntry): void }>();

const listing = ref<FtpListing | null>(null);
const loading = ref(false);
const error = ref('');
const filter = ref('');

async function load(path = '') {
  loading.value = true;
  error.value = '';
  try {
    listing.value = await apiService.listFtp(props.machineId, path, props.settings);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(() => load(props.start ?? ''));

const join = (dir: string, name: string) => (dir.endsWith('/') ? dir : dir + '/') + name;
const parent = computed(() => {
  const p = listing.value?.path ?? '/';
  if (p === '/' || !p.includes('/')) return null;
  return p.replace(/\/[^/]+\/?$/, '') || '/';
});
const crumbs = computed(() => {
  const p = listing.value?.path ?? '';
  const parts = p.split('/').filter(Boolean);
  return [{ label: '/', path: '/' }, ...parts.map((x, i) => ({ label: x, path: '/' + parts.slice(0, i + 1).join('/') }))];
});
const ncLike = (e: FtpEntry) => !!props.extension && e.name.toLowerCase().endsWith(props.extension.toLowerCase());
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return (listing.value?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
});

function open(e: FtpEntry) {
  if (!listing.value) return;
  if (e.is_dir) load(join(listing.value.path, e.name));
  else if (props.mode === 'file') emit('pick', join(listing.value.path, e.name), e);
}
</script>

<template>
  <div class="border border-slate-200 rounded-lg overflow-hidden">
    <div class="flex items-center gap-1 px-2 py-1.5 bg-slate-50 border-b border-slate-200 text-sm">
      <button type="button" class="btn-ghost !p-1" :disabled="!parent || loading" title="Ordner höher" @click="parent && load(parent)"><ArrowUp class="h-4 w-4" /></button>
      <div class="flex items-center flex-wrap min-w-0 font-mono text-xs">
        <template v-for="(c, i) in crumbs" :key="c.path">
          <span v-if="i > 1" class="text-slate-400">/</span>
          <button type="button" class="hover:text-sky-700 hover:underline px-0.5" @click="load(c.path)">{{ c.label }}</button>
        </template>
      </div>
      <input v-model="filter" class="input !py-0.5 !text-xs !w-32 ml-auto" placeholder="Filter …" />
      <button type="button" class="btn-ghost !p-1" :disabled="loading" title="Neu laden" @click="load(listing?.path ?? start ?? '')">
        <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" />
      </button>
    </div>
    <p v-if="error" class="px-3 py-3 text-sm text-rose-700">{{ error }}</p>
    <p v-else-if="loading && !listing" class="px-3 py-3 text-sm text-slate-500">Verbinde mit der Steuerung …</p>
    <ul v-else class="max-h-72 overflow-y-auto text-sm divide-y divide-slate-100" :class="{ 'opacity-60': loading }">
      <li v-for="e in shown" :key="e.name">
        <button
          type="button" class="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-sky-50 disabled:hover:bg-transparent disabled:cursor-default"
          :disabled="!e.is_dir && mode === 'dir'" @click="open(e)"
        >
          <Folder v-if="e.is_dir" class="h-4 w-4 text-amber-500 shrink-0" />
          <FileCode2 v-else-if="ncLike(e)" class="h-4 w-4 text-indigo-500 shrink-0" />
          <File v-else class="h-4 w-4 text-slate-400 shrink-0" />
          <span class="font-mono truncate" :class="{ 'text-slate-400': !e.is_dir && mode === 'dir' }">{{ e.name }}</span>
          <span v-if="!e.is_dir && e.size" class="ml-auto text-xs text-slate-400 tabular-nums whitespace-nowrap">{{ formatSize(e.size) }}</span>
          <span v-if="e.modified" class="text-xs text-slate-400 whitespace-nowrap hidden sm:inline" :class="{ 'ml-auto': e.is_dir || !e.size }">{{ formatDateTime(e.modified) }}</span>
        </button>
      </li>
      <li v-if="listing && !shown.length" class="px-3 py-3 text-sm text-slate-500">{{ filter ? 'Nichts gefunden.' : 'Ordner ist leer.' }}</li>
    </ul>
    <div v-if="mode === 'dir' && listing" class="flex items-center gap-2 px-3 py-2 bg-slate-50 border-t border-slate-200">
      <span class="text-xs text-slate-500 truncate">Programme liegen in <span class="font-mono">{{ listing.path }}</span>?</span>
      <button type="button" class="btn-primary !py-1 !text-xs ml-auto" @click="emit('pick', listing.path)">Diesen Ordner verwenden</button>
    </div>
  </div>
</template>
