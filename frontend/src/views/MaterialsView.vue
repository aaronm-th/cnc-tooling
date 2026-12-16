<script setup lang="ts">
// Werkstoffliste: Standardwerkstoffe mit Dichte plus eigene Einträge – fürs Gewicht aus dem 3D-Modell
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { Check, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadMaterials, session } from '../stores/session';
import { MATERIAL_GROUPS, formatDensity, searchMaterials } from '../lib/step/material';
import type { Material, MaterialData, MaterialGroup } from '../types';

const route = useRoute();
const loading = ref(true);
const loadError = ref('');
const q = ref('');
const groupFilter = ref<MaterialGroup | ''>('');

onMounted(async () => {
  try {
    await loadMaterials(true);
    // aus dem Auftrag: „Nicht in der Werkstoffliste“ -> gleich anlegen
    if (route.query.neu) startNew(String(route.query.neu));
  } catch (e) {
    loadError.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
});

const list = computed(() => searchMaterials(session.materials.filter((m) => !groupFilter.value || m.group === groupFilter.value), q.value));
const grouped = computed(() => MATERIAL_GROUPS
  .map((g) => ({ ...g, items: list.value.filter((m) => m.group === g.id) }))
  .filter((g) => g.items.length));
const counts = computed(() => {
  const c: Record<string, number> = {};
  for (const m of session.materials) c[m.group] = (c[m.group] ?? 0) + 1;
  return c;
});

// --- Bearbeiten
const edit = ref<(MaterialData & { id?: number }) | null>(null);
const error = ref('');

function startNew(name = '') {
  error.value = '';
  edit.value = { group: groupFilter.value || 'other', number: '', name: name.slice(0, 60), aliases: '', density: 0 };
}
function startEdit(m: Material) {
  error.value = '';
  edit.value = { id: m.id, group: m.group, number: m.number, name: m.name, aliases: m.aliases, density: m.density };
}
async function save() {
  const e = edit.value!;
  error.value = '';
  if (!(e.density > 0)) {
    error.value = 'Bitte die Dichte in g/cm³ eintragen.';
    return;
  }
  try {
    const { id, ...data } = e;
    if (id) await apiService.updateMaterial(id, data);
    else await apiService.createMaterial(data);
    await loadMaterials(true);
    edit.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  }
}
async function remove(m: Material) {
  const extra = m.order_count ? `\n${m.order_count} Auftrag/Aufträge behalten den Werkstoff als Text, haben dann aber kein Gewicht mehr aus dem 3D-Modell.` : '';
  if (!confirm(`„${m.label}“ aus der Werkstoffliste löschen?${extra}`)) return;
  await apiService.deleteMaterial(m.id);
  await loadMaterials(true);
}
async function restore() {
  if (!confirm('Gelöschte Standardwerkstoffe wieder anlegen? Eigene und geänderte Einträge bleiben, wie sie sind.')) return;
  session.materials = await apiService.restoreMaterials();
}
</script>

<template>
  <div class="max-w-5xl mx-auto p-3 sm:p-5">
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <div class="mr-auto">
        <h1 class="text-xl font-bold text-slate-900">Werkstoffe</h1>
        <p class="text-sm text-slate-500">Werkstoffe mit Dichte. Im Auftrag wird der Werkstoff hieraus gewählt – damit rechnen 3D-Viewer und Auftragsliste das Gewicht.</p>
      </div>
      <button class="btn-secondary" title="Gelöschte Standardwerkstoffe wieder anlegen" @click="restore"><RotateCcw class="h-4 w-4" /> Standardliste</button>
      <button class="btn-primary" @click="startNew()"><Plus class="h-4 w-4" /> Werkstoff</button>
    </div>

    <div class="card p-3 sm:p-4">
      <div class="flex flex-wrap gap-2 mb-3">
        <div class="relative flex-1 min-w-48">
          <Search class="h-4 w-4 absolute left-2.5 top-2.5 text-slate-400" />
          <input v-model="q" class="input !pl-8" placeholder="Suchen: Werkstoffnummer, Kurzname, alte Bezeichnung (z. B. V2A, GG25, Ms58) …" />
        </div>
        <select v-model="groupFilter" class="input !w-auto">
          <option value="">Alle Gruppen ({{ session.materials.length }})</option>
          <option v-for="g in MATERIAL_GROUPS" :key="g.id" :value="g.id">{{ g.label }} ({{ counts[g.id] ?? 0 }})</option>
        </select>
      </div>

      <form v-if="edit" class="mb-3 border border-sky-200 bg-sky-50/50 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-6 gap-2" @submit.prevent="save">
        <label class="col-span-2">
          <span class="label">Gruppe</span>
          <select v-model="edit.group" class="input"><option v-for="g in MATERIAL_GROUPS" :key="g.id" :value="g.id">{{ g.label }}</option></select>
        </label>
        <label><span class="label">Werkstoffnr.</span><input v-model="edit.number" class="input font-mono" maxlength="30" placeholder="z. B. 1.4301" /></label>
        <label class="col-span-2"><span class="label">Kurzname *</span><input v-model="edit.name" class="input" required maxlength="60" placeholder="z. B. X5CrNi18-10" autofocus /></label>
        <label><span class="label">Dichte (g/cm³) *</span><input v-model.number="edit.density" type="number" step="0.001" min="0.001" max="25" class="input" required /></label>
        <label class="col-span-2 sm:col-span-6">
          <span class="label">Weitere Bezeichnungen (mit Komma getrennt – auch damit wird der Werkstoff im Auftrag gefunden)</span>
          <input v-model="edit.aliases" class="input" maxlength="200" placeholder="z. B. V2A, AISI 304" />
        </label>
        <div class="col-span-2 sm:col-span-6 flex items-center justify-end gap-2">
          <span v-if="error" class="text-sm text-rose-700 mr-auto">{{ error }}</span>
          <button type="button" class="btn-secondary !py-1.5" @click="edit = null"><X class="h-4 w-4" /> Abbrechen</button>
          <button type="submit" class="btn-primary !py-1.5"><Check class="h-4 w-4" /> Speichern</button>
        </div>
      </form>

      <p v-if="loadError" class="text-rose-700 text-sm">{{ loadError }}</p>
      <div class="overflow-x-auto">
        <table class="mats w-full text-sm min-w-[36rem]">
          <thead class="text-[11px] text-slate-500 uppercase tracking-wide">
            <tr class="text-left">
              <th class="py-1.5 w-28">Werkstoffnr.</th><th>Kurzname</th><th>Weitere Bezeichnungen</th><th class="text-right">Dichte</th>
              <th class="text-right" title="In wie vielen Aufträgen">Aufträge</th><th class="w-20"></th>
            </tr>
          </thead>
          <tbody v-for="g in grouped" :key="g.id">
            <tr><td colspan="6" class="pt-3 pb-1 text-xs font-bold text-slate-700 border-b border-slate-200">{{ g.label }}</td></tr>
            <tr v-for="m in g.items" :key="m.id" class="border-t border-slate-100 hover:bg-slate-50" :class="edit?.id === m.id ? 'bg-sky-50' : ''">
              <td class="py-1.5 font-mono text-xs text-slate-600">{{ m.number }}</td>
              <td>
                <span class="font-medium text-slate-800">{{ m.name }}</span>
                <span v-if="!m.builtin" class="chip ml-1 !text-[10px] bg-emerald-50 border-emerald-200 text-emerald-700">eigener</span>
              </td>
              <td class="text-slate-500 text-xs">{{ m.aliases }}</td>
              <td class="text-right tabular-nums whitespace-nowrap">{{ formatDensity(m.density) }}</td>
              <td class="text-right tabular-nums text-slate-500">{{ m.order_count || '' }}</td>
              <td class="text-right whitespace-nowrap">
                <button class="btn-ghost !p-1" title="Bearbeiten" @click="startEdit(m)"><Pencil class="h-4 w-4" /></button>
                <button class="btn-ghost !p-1 hover:!text-rose-600" title="Löschen" @click="remove(m)"><Trash2 class="h-4 w-4" /></button>
              </td>
            </tr>
          </tbody>
          <tbody v-if="!loading && !list.length">
            <tr><td colspan="6" class="py-6 text-center text-slate-500">{{ session.materials.length ? 'Kein Werkstoff passt zur Suche.' : 'Die Werkstoffliste ist leer.' }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="text-[11px] text-slate-400 mt-3">
        Dichten sind übliche Richtwerte bei Raumtemperatur. Eine geänderte Dichte gilt sofort für alle Aufträge mit diesem Werkstoff.
      </p>
    </div>
  </div>
</template>

<style scoped>
.mats th, .mats td { padding-left: 0.4rem; padding-right: 0.4rem; }
</style>
