<script setup lang="ts">
// Werkstoff-Feld mit Vorschlägen aus der Werkstoffliste. Der Text bleibt frei (Vorlagen, Rüstblatt),
// die Dichte fürs Gewicht kommt aus dem gewählten Eintrag.
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { loadMaterials, session } from '../stores/session';
import { formatDensity, groupLabel, searchMaterials } from '../lib/step/material';
import type { Material } from '../types';

const text = defineModel<string>({ required: true });
const materialId = defineModel<number | null | undefined>('materialId');
defineProps<{ id?: string }>();

const open = ref(false);
const active = ref(0);
onMounted(() => loadMaterials().catch(() => {}));

const current = computed(() => session.materials.find((m) => m.id === materialId.value) ?? null);
const hits = computed(() => {
  // gewählter Eintrag: ganze Liste zeigen, damit man umwählen kann
  const q = current.value && text.value === current.value.label ? '' : text.value;
  return searchMaterials(session.materials, q).slice(0, 40);
});

/** genau ein Werkstoff heißt so (Nummer, Kurzname oder alte Bezeichnung) – wie die Zuordnung im Server */
function exactMatch(t: string): Material | null {
  const n = (s: string) => s.toLowerCase().replace(/[\s\-_.,/]+/g, '');
  const q = n(t);
  if (!q) return null;
  const found = session.materials.filter((m) => [m.number, m.name, m.label, ...m.aliases.split(',')].some((k) => k.trim() && n(k) === q));
  return found.length === 1 ? found[0] : null;
}

function onInput(e: Event) {
  // nicht text.value lesen: das liefert den neuen Wert erst nach dem nächsten Rendern
  const value = (e.target as HTMLInputElement).value;
  text.value = value;
  materialId.value = exactMatch(value)?.id ?? null;
  open.value = true;
  active.value = 0;
}

function choose(m: Material) {
  text.value = m.label;
  materialId.value = m.id;
  open.value = false;
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!open.value) { open.value = true; return; }
    const n = hits.value.length;
    if (n) active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
  } else if (e.key === 'Enter' && open.value && hits.value[active.value]) {
    e.preventDefault();
    choose(hits.value[active.value]);
  } else if (e.key === 'Escape') {
    open.value = false;
  }
}
</script>

<template>
  <div class="relative">
    <input
      :id="id" :value="text" class="input" maxlength="100" autocomplete="off" placeholder="z. B. C45, 1.4301, AlMgSi1, POM"
      role="combobox" :aria-expanded="open" @input="onInput" @keydown="onKey" @focus="open = true; active = 0" @blur="open = false"
    />
    <ul
      v-if="open && hits.length" class="absolute z-30 mt-1 max-h-72 w-[28rem] max-w-[calc(100vw-2rem)] overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg text-sm"
      role="listbox"
    >
      <li
        v-for="(m, i) in hits" :key="m.id" role="option" :aria-selected="m.id === materialId"
        class="px-3 py-1.5 cursor-pointer flex items-baseline gap-2" :class="i === active ? 'bg-sky-50' : ''"
        @mousedown.prevent="choose(m)" @mouseenter="active = i"
      >
        <span class="font-mono text-xs text-slate-500 w-20 shrink-0">{{ m.number }}</span>
        <span class="font-medium shrink-0">{{ m.name }}</span>
        <span v-if="m.aliases" class="text-xs text-slate-400 truncate min-w-0">{{ m.aliases }}</span>
        <span class="ml-auto shrink-0 text-xs text-slate-500 tabular-nums" :title="groupLabel(m.group)">{{ formatDensity(m.density) }}</span>
      </li>
    </ul>
    <p class="mt-1 text-xs truncate" :class="current ? 'text-slate-500' : 'text-amber-700'">
      <template v-if="current">{{ groupLabel(current.group) }} · Dichte {{ formatDensity(current.density) }}</template>
      <template v-else-if="text.trim() && session.materialsLoaded">
        Nicht in der <RouterLink :to="{ name: 'materials', query: { neu: text.trim() } }" class="underline">Werkstoffliste</RouterLink> – kein Gewicht
      </template>
    </p>
  </div>
</template>
