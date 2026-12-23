<script setup lang="ts">
// Werkzeugbestand: alle Werkzeuge der Werkstatt, unabhängig von der Maschine
import { computed, onMounted, ref } from 'vue';
import { Check, Copy, Pencil, Plus, Search, Trash2, X } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadCatalog, session } from '../stores/session';
import type { CatalogTool, CatalogToolData } from '../types';
import { TOOL_KINDS, toolFieldHelp, toolFieldHints } from '../utils';
import OptionalNumber from '../components/OptionalNumber.vue';

const loading = ref(true);
const loadError = ref('');
const q = ref('');
const kindFilter = ref('');

onMounted(async () => {
  try {
    await loadCatalog(true);
  } catch (e) {
    loadError.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
});

const list = computed(() => {
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  return session.catalog.filter((t) => {
    if (kindFilter.value && t.kind !== kindFilter.value) return false;
    const hay = `${t.name} ${t.holder} ${t.notes} ${TOOL_KINDS[t.kind]} d${t.diameter} ø${t.diameter}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
});
const counts = computed(() => {
  const c: Record<string, number> = {};
  for (const t of session.catalog) c[t.kind] = (c[t.kind] ?? 0) + 1;
  return c;
});

// --- Bearbeiten
const edit = ref<(CatalogToolData & { id?: number }) | null>(null);
const error = ref('');

function blank(): CatalogToolData {
  return { name: '', kind: kindFilter.value || 'turning', diameter: 0, corner_radius: 0, holder: '', cutting_speed: 0, feed: 0, live: false, notes: '' };
}
function startNew(from?: CatalogTool) {
  error.value = '';
  if (from) {
    const { id, usage_count, ...data } = from;
    void id; void usage_count;
    edit.value = { ...data, name: `${data.name} (Kopie)`.slice(0, 150) };
  } else {
    edit.value = blank();
  }
}
function startEdit(t: CatalogTool) {
  error.value = '';
  const { usage_count, ...data } = t;
  void usage_count;
  edit.value = { ...data };
}
async function save() {
  const e = edit.value!;
  error.value = '';
  try {
    const { id, ...data } = e;
    if (id) await apiService.updateCatalogTool(id, data);
    else await apiService.createCatalogTool(data);
    await loadCatalog(true);
    edit.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  }
}
async function remove(t: CatalogTool) {
  const extra = t.usage_count ? `\nEs steht in ${t.usage_count} Grundbelegung(en); dort bleibt es als Eintrag erhalten.` : '';
  if (!confirm(`„${t.name}“ aus dem Bestand löschen?${extra}\nRüstpläne behalten ihre Werkzeugdaten.`)) return;
  await apiService.deleteCatalogTool(t.id);
  await loadCatalog(true);
}
</script>

<template>
  <div class="max-w-6xl mx-auto p-3 sm:p-5">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <div class="mr-auto">
        <h1 class="text-xl font-bold text-slate-900">Werkzeugbestand</h1>
        <p class="text-sm text-slate-500">Alle Werkzeuge der Werkstatt, unabhängig von der Maschine. Rüstpläne und Grundbelegungen wählen hieraus aus.</p>
      </div>
      <button class="btn-primary" @click="startNew()"><Plus class="h-4 w-4" /> Werkzeug</button>
    </div>

    <div class="card p-3 sm:p-4">
      <div class="flex flex-wrap gap-2 mb-3">
        <div class="relative flex-1 min-w-48">
          <Search class="h-4 w-4 absolute left-2.5 top-2.5 text-slate-400" />
          <input v-model="q" class="input !pl-8" placeholder="Suchen: Bezeichnung, Halter, Ø …" />
        </div>
        <select v-model="kindFilter" class="input !w-auto">
          <option value="">Alle Arten ({{ session.catalog.length }})</option>
          <option v-for="(l, k) in TOOL_KINDS" :key="k" :value="k">{{ l }} ({{ counts[k] ?? 0 }})</option>
        </select>
      </div>

      <form v-if="edit" class="mb-3 border border-sky-200 bg-sky-50/50 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2" @submit.prevent="save">
        <label class="col-span-2 lg:col-span-3"><span class="label">Bezeichnung *</span><input v-model="edit.name" class="input" required maxlength="150" placeholder="z. B. Bohrer VHM D5 innengekühlt" autofocus /></label>
        <label class="col-span-2">
          <span class="label">Art</span>
          <select v-model="edit.kind" class="input"><option v-for="(l, k) in TOOL_KINDS" :key="k" :value="k">{{ l }}</option></select>
        </label>
        <label><span class="label">{{ toolFieldHints(edit.kind).d.label }}</span><OptionalNumber v-model="edit.diameter" v-bind="toolFieldHints(edit.kind).d" /></label>
        <label><span class="label">{{ toolFieldHints(edit.kind).r.label }}</span><OptionalNumber v-model="edit.corner_radius" v-bind="toolFieldHints(edit.kind).r" /></label>
        <label class="flex items-center gap-2 text-sm pt-4"><input v-model="edit.live" type="checkbox" class="h-4 w-4" /> angetrieben</label>
        <label class="col-span-2 lg:col-span-3"><span class="label">Halter / Platte</span><input v-model="edit.holder" class="input" maxlength="150" /></label>
        <label><span class="label">vc (m/min)</span><OptionalNumber v-model="edit.cutting_speed" placeholder="optional" /></label>
        <label><span class="label">f (mm/U bzw. fz)</span><OptionalNumber v-model="edit.feed" placeholder="optional" /></label>
        <label class="col-span-2 lg:col-span-3"><span class="label">Notiz</span><input v-model="edit.notes" class="input" maxlength="255" placeholder="z. B. Lagerort, Hersteller-Nr." /></label>
        <p class="col-span-2 sm:col-span-4 lg:col-span-8 -mt-1 text-xs text-slate-500">{{ toolFieldHelp(edit.kind) }} * = Pflichtfeld</p>
        <div class="col-span-2 sm:col-span-4 lg:col-span-8 flex items-center justify-end gap-2">
          <span v-if="error" class="text-sm text-rose-700 mr-auto">{{ error }}</span>
          <button type="button" class="btn-secondary !py-1.5" @click="edit = null"><X class="h-4 w-4" /> Abbrechen</button>
          <button type="submit" class="btn-primary !py-1.5"><Check class="h-4 w-4" /> Speichern</button>
        </div>
      </form>

      <p v-if="loadError" class="text-rose-700 text-sm">{{ loadError }}</p>
      <div class="overflow-x-auto">
        <table class="tools w-full text-sm min-w-[44rem]">
          <thead class="text-[11px] text-slate-500 uppercase tracking-wide">
            <tr class="text-left">
              <th class="py-1.5">Bezeichnung</th><th>Art</th><th class="text-right">Ø</th><th class="text-right">r</th>
              <th>Halter / Platte</th><th class="text-right">vc</th><th class="text-right">f</th>
              <th class="text-right" title="In wie vielen Grundbelegungen von Maschinen">Grundbel.</th><th class="w-24"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in list" :key="t.id" class="border-t border-slate-100 hover:bg-slate-50" :class="edit?.id === t.id ? 'bg-sky-50' : ''">
              <td class="py-1.5">
                <span class="font-medium text-slate-800">{{ t.name }}</span>
                <span v-if="t.live" class="chip ml-1 !text-[10px] bg-violet-50 border-violet-200 text-violet-700">angetrieben</span>
                <div v-if="t.notes" class="text-xs text-slate-500">{{ t.notes }}</div>
              </td>
              <td class="text-slate-600">{{ TOOL_KINDS[t.kind] }}</td>
              <td class="text-right tabular-nums">{{ t.diameter || '' }}</td>
              <td class="text-right tabular-nums">{{ t.corner_radius || '' }}</td>
              <td class="text-slate-600">{{ t.holder }}</td>
              <td class="text-right tabular-nums">{{ t.cutting_speed || '' }}</td>
              <td class="text-right tabular-nums">{{ t.feed || '' }}</td>
              <td class="text-right tabular-nums text-slate-500">{{ t.usage_count || '' }}</td>
              <td class="text-right whitespace-nowrap">
                <button class="btn-ghost !p-1" title="Bearbeiten" @click="startEdit(t)"><Pencil class="h-4 w-4" /></button>
                <button class="btn-ghost !p-1" title="Als Vorlage für ein ähnliches Werkzeug" @click="startNew(t)"><Copy class="h-4 w-4" /></button>
                <button class="btn-ghost !p-1 hover:!text-rose-600" title="Löschen" @click="remove(t)"><Trash2 class="h-4 w-4" /></button>
              </td>
            </tr>
            <tr v-if="!loading && !list.length">
              <td colspan="9" class="py-6 text-center text-slate-500">
                {{ session.catalog.length ? 'Kein Werkzeug passt zur Suche.' : 'Noch keine Werkzeuge im Bestand.' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-[11px] text-slate-400 mt-3">
        Änderungen hier wirken auf neu belegte Plätze. Bestehende Rüstpläne behalten ihre Werkzeugdaten, damit alte Programme so bleiben, wie sie gefahren wurden.
      </p>
    </div>
  </div>
</template>

<style scoped>
.tools th, .tools td { padding-left: 0.4rem; padding-right: 0.4rem; }
</style>
