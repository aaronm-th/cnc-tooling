<script setup lang="ts">
// NC-Bausteine verwalten: Standardbausteine plus eigene, mit Platzhaltern
import { computed, onMounted, ref } from 'vue';
import { Copy, Pencil, Plus, RotateCcw, Search, Trash2, Undo2 } from 'lucide-vue-next';
import SnippetForm from '../components/SnippetForm.vue';
import { apiService, errorMessage } from '../services/api';
import { loadMachines, loadSnippets, session } from '../stores/session';
import { SNIPPET_GROUPS, SNIPPET_KINDS, placeholders, searchSnippets } from '../lib/gcode/snippets';
import type { Snippet, SnippetData } from '../types';

const loading = ref(true);
const loadError = ref('');
const q = ref('');
const kindFilter = ref<'' | 'lathe' | 'mill'>('');

onMounted(async () => {
  try {
    await Promise.all([loadSnippets(true), loadMachines()]);
  } catch (e) {
    loadError.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
});

const list = computed(() => searchSnippets(session.snippets.filter((s) => !kindFilter.value || !s.kind || s.kind === kindFilter.value), q.value));
const grouped = computed(() => SNIPPET_GROUPS
  .map((g) => ({ ...g, items: list.value.filter((s) => s.group === g.id).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'de')) }))
  .filter((g) => g.items.length));
const machineNames = (ids: number[]) => ids.map((id) => session.machines.find((m) => m.id === id)?.name).filter(Boolean).join(', ');
const kindLabel = (k: string) => SNIPPET_KINDS.find((x) => x.id === k)?.label ?? '';

/** Platzhalter im Code hervorheben (für die Vorschau in der Liste) */
function highlight(code: string): { text: string; ph: boolean }[] {
  const out: { text: string; ph: boolean }[] = [];
  let last = 0;
  for (const m of code.matchAll(/\{[^{}]*\}/g)) {
    if (m.index! > last) out.push({ text: code.slice(last, m.index), ph: false });
    out.push({ text: m[0], ph: true });
    last = m.index! + m[0].length;
  }
  out.push({ text: code.slice(last), ph: false });
  return out;
}

const edit = ref<(SnippetData & { id?: number }) | null>(null);
function startNew() {
  edit.value = { name: '', group: 'other', kind: kindFilter.value, machine_ids: [], needs_live: false, description: '', code: '' };
}
function startEdit(s: Snippet) {
  edit.value = { id: s.id, name: s.name, group: s.group, kind: s.kind, machine_ids: [...s.machine_ids], needs_live: s.needs_live, description: s.description, code: s.code };
}
function startCopy(s: Snippet) {
  edit.value = { name: `${s.name} (eigene)`.slice(0, 100), group: s.group, kind: s.kind, machine_ids: [...s.machine_ids], needs_live: s.needs_live, description: s.description, code: s.code };
}
async function remove(s: Snippet) {
  const hint = s.builtin ? '\nStandardbausteine lassen sich über „Standard wiederherstellen“ zurückholen.' : '';
  if (!confirm(`Baustein „${s.name}“ löschen?${hint}`)) return;
  await apiService.deleteSnippet(s.id);
  await loadSnippets(true);
}
async function reset(s: Snippet) {
  if (!confirm(`„${s.name}“ auf den Standard zurücksetzen? Eigene Änderungen daran gehen verloren.`)) return;
  await apiService.resetSnippet(s.id);
  await loadSnippets(true);
}
async function restore() {
  if (!confirm('Gelöschte Standardbausteine wieder anlegen? Eigene und geänderte Bausteine bleiben, wie sie sind.')) return;
  session.snippets = await apiService.restoreSnippets();
}
</script>

<template>
  <div class="max-w-5xl mx-auto p-3 sm:p-5">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <div class="mr-auto">
        <h1 class="text-xl font-bold text-slate-900">Bausteine</h1>
        <p class="text-sm text-slate-500">
          NC-Code zum Einfügen im Editor („Baustein“). Platzhalter wie <code class="bg-slate-100 px-1 rounded">{Ø:52.}</code> werden beim Einfügen abgefragt.
        </p>
      </div>
      <button class="btn-secondary" title="Gelöschte Standardbausteine wieder anlegen" @click="restore"><RotateCcw class="h-4 w-4" /> Standard wiederherstellen</button>
      <button class="btn-primary" @click="startNew"><Plus class="h-4 w-4" /> Baustein</button>
    </div>

    <div class="card p-3 sm:p-4">
      <div class="flex flex-wrap gap-2 mb-3">
        <div class="relative flex-1 min-w-48">
          <Search class="h-4 w-4 absolute left-2.5 top-2.5 text-slate-400" />
          <input v-model="q" class="input !pl-8" placeholder="Suchen in Name, Beschreibung und Code (z. B. G76, Abstechen) …" />
        </div>
        <select v-model="kindFilter" class="input !w-auto">
          <option value="">Drehen und Fräsen ({{ session.snippets.length }})</option>
          <option value="lathe">Drehen</option>
          <option value="mill">Fräsen</option>
        </select>
      </div>

      <p v-if="loadError" class="text-rose-700 text-sm">{{ loadError }}</p>
      <section v-for="g in grouped" :key="g.id" class="mb-4">
        <h2 class="text-xs font-bold text-slate-700 border-b border-slate-200 pb-1 mb-1">{{ g.label }}</h2>
        <div v-for="s in g.items" :key="s.id" class="snippet group">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="font-semibold text-slate-800">{{ s.name }}</span>
            <span v-if="s.kind" class="chip !text-[10px]">{{ kindLabel(s.kind) }}</span>
            <span v-if="s.machine_ids.length" class="chip !text-[10px] bg-sky-50 border-sky-200 text-sky-700" :title="machineNames(s.machine_ids)">
              nur {{ s.machine_ids.length > 3 ? `${s.machine_ids.length} Maschinen` : machineNames(s.machine_ids) }}
            </span>
            <span v-if="s.needs_live" class="chip !text-[10px] bg-violet-50 border-violet-200 text-violet-700">angetrieben / C-Achse</span>
            <span v-if="!s.builtin" class="chip !text-[10px] bg-emerald-50 border-emerald-200 text-emerald-700">eigener</span>
            <span v-if="placeholders(s.code).length" class="text-[11px] text-slate-400">{{ placeholders(s.code).length }} Platzhalter</span>
            <span class="ml-auto flex items-center">
              <button class="btn-ghost !p-1" title="Bearbeiten" @click="startEdit(s)"><Pencil class="h-4 w-4" /></button>
              <button class="btn-ghost !p-1" title="Als eigenen Baustein kopieren" @click="startCopy(s)"><Copy class="h-4 w-4" /></button>
              <button v-if="s.builtin" class="btn-ghost !p-1" title="Auf Standard zurücksetzen" @click="reset(s)"><Undo2 class="h-4 w-4" /></button>
              <button class="btn-ghost !p-1 hover:!text-rose-600" title="Löschen" @click="remove(s)"><Trash2 class="h-4 w-4" /></button>
            </span>
          </div>
          <p v-if="s.description" class="text-xs text-slate-500">{{ s.description }}</p>
          <pre class="code"><template v-for="(part, i) in highlight(s.code)" :key="i"><span v-if="part.ph" class="text-sky-700 bg-sky-50 rounded">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></pre>
        </div>
      </section>
      <p v-if="!loading && !list.length" class="py-6 text-center text-slate-500">{{ session.snippets.length ? 'Kein Baustein passt zur Suche.' : 'Noch keine Bausteine – „Standard wiederherstellen“ legt die mitgelieferten an.' }}</p>
    </div>

    <SnippetForm v-if="edit" :snippet="edit" @close="edit = null" @saved="edit = null" />
  </div>
</template>

<style scoped>
@reference "../index.css";
.snippet {
  @apply py-2 border-b border-slate-100 last:border-b-0;
}
.code {
  @apply mt-1 text-[12px] leading-snug font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2 py-1.5 overflow-x-auto max-h-40;
}
</style>
