<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiService, errorMessage } from '../services/api';
import type { Revision, RevisionSummary } from '../types';
import { formatDateTime } from '../utils';
import { compactDiff, diffLines } from '../lib/diff';
import Modal from './Modal.vue';
import ProfileBadge from './ProfileBadge.vue';

// textOf: wie eine Version als Text dargestellt wird (Mazatrol-Blätter werden vorher in Text umgewandelt)
const props = withDefaults(
  defineProps<{ programId: number; version: number; currentCode: string; textOf?: (r: Revision) => string; unit?: string }>(),
  { textOf: (r: Revision) => r.code, unit: 'Z.' },
);
const emit = defineEmits<{ (e: 'load', revision: Revision): void }>();

const list = ref<RevisionSummary[]>([]);
const error = ref('');
const open = ref<Revision | null>(null);
const loading = ref(false);

async function load() {
  try {
    list.value = await apiService.getRevisions(props.programId);
    error.value = '';
  } catch (e) {
    error.value = errorMessage(e);
  }
}
watch(() => [props.programId, props.version], load, { immediate: true });

async function show(r: RevisionSummary) {
  loading.value = true;
  try {
    open.value = await apiService.getRevision(r.id);
  } catch (e) {
    alert(errorMessage(e));
  } finally {
    loading.value = false;
  }
}

const diff = computed(() => {
  if (!open.value) return null;
  const d = diffLines(props.textOf(open.value), props.currentCode);
  return d ? compactDiff(d) : null;
});
const changes = computed(() => diff.value?.filter((l) => l.type === 'add' || l.type === 'del').length ?? 0);
</script>

<template>
  <div class="text-sm">
    <p v-if="error" class="text-rose-700">{{ error }}</p>
    <p class="text-xs text-slate-500 mb-2">Bei jedem Speichern mit geändertem Inhalt entsteht eine Version. Zum Vergleichen anklicken.</p>
    <ul class="divide-y divide-slate-100">
      <li v-for="r in list" :key="r.id" class="py-1.5 flex items-center gap-2 hover:bg-slate-50 rounded px-1 cursor-pointer" @click="show(r)">
        <span class="font-mono text-xs font-bold text-slate-700 w-10">v{{ r.version }}</span>
        <ProfileBadge :profile="r.author" />
        <span class="text-slate-600 whitespace-nowrap">{{ formatDateTime(r.created_at) }}</span>
        <span class="text-slate-500 truncate flex-1">{{ r.comment }}</span>
        <span class="text-xs text-slate-400 tabular-nums">{{ r.line_count }} {{ unit }}</span>
      </li>
    </ul>

    <Modal v-if="open" :title="`Version v${open.version} vom ${formatDateTime(open.created_at)}`" width="max-w-4xl" @close="open = null">
      <p class="text-sm text-slate-600 mb-3">
        Vergleich mit dem aktuellen Stand im Editor:
        <b>{{ changes ? `${changes} geänderte Zeilen` : 'keine Unterschiede' }}</b>
        <span class="ml-2 chip bg-rose-50 border-rose-200 text-rose-700">− nur in v{{ open.version }}</span>
        <span class="ml-1 chip bg-emerald-50 border-emerald-200 text-emerald-700">+ aktuell</span>
      </p>
      <div class="font-mono text-xs border border-slate-200 rounded-lg overflow-auto max-h-[60vh]">
        <template v-if="diff">
          <div
            v-for="(l, k) in diff" :key="k" class="px-2 whitespace-pre"
            :class="l.type === 'add' ? 'bg-emerald-50 text-emerald-900' : l.type === 'del' ? 'bg-rose-50 text-rose-900' : l.type === 'gap' ? 'bg-slate-50 text-slate-400 italic' : 'text-slate-600'"
          >
            <template v-if="l.type === 'gap'">… {{ l.count }} gleiche Zeilen …</template>
            <template v-else>{{ l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' ' }} {{ l.text }}</template>
          </div>
        </template>
        <pre v-else class="p-2">{{ textOf(open) }}</pre>
      </div>
      <template #footer>
        <button class="btn-secondary" @click="open = null">Schließen</button>
        <button class="btn-primary" @click="emit('load', open); open = null">Diesen Stand laden</button>
      </template>
    </Modal>
  </div>
</template>
