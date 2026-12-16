<script setup lang="ts">
// Textfeld mit Auswahl aus dem Werkzeugbestand: Tippen sucht, Freitext bleibt erlaubt
import { computed, ref } from 'vue';
import type { CatalogTool } from '../types';
import { TOOL_KINDS } from '../utils';

const props = defineProps<{ modelValue: string; catalog: CatalogTool[]; placeholder?: string; autofocus?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [string]; pick: [CatalogTool] }>();

const open = ref(false);
const active = ref(0);
const typed = ref(false);

function describe(t: CatalogTool) {
  return [TOOL_KINDS[t.kind], t.diameter ? `Ø${t.diameter}` : '', t.corner_radius ? `r${t.corner_radius}` : '', t.holder, t.live ? 'angetrieben' : '']
    .filter(Boolean).join(' · ');
}

const matches = computed(() => {
  // Beim Öffnen ohne Tippen alles zeigen, sonst nach allen Wörtern filtern
  const words = typed.value ? props.modelValue.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const list = props.catalog.filter((t) => {
    const hay = `${t.name} ${describe(t)} d${t.diameter}`.toLowerCase();
    return words.every((w) => hay.includes(w.replace(/^ø/, '')));
  });
  return list.slice(0, 30);
});

function onInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).value);
  typed.value = true;
  open.value = true;
  active.value = 0;
}

function pick(t: CatalogTool) {
  emit('update:modelValue', t.name);
  emit('pick', t);
  open.value = false;
  typed.value = false;
}

function onKey(e: KeyboardEvent) {
  if (!open.value || !matches.value.length) {
    if (e.key === 'ArrowDown') { open.value = true; e.preventDefault(); }
    return;
  }
  if (e.key === 'ArrowDown') { active.value = (active.value + 1) % matches.value.length; e.preventDefault(); }
  else if (e.key === 'ArrowUp') { active.value = (active.value - 1 + matches.value.length) % matches.value.length; e.preventDefault(); }
  else if (e.key === 'Enter') { pick(matches.value[active.value]); e.preventDefault(); }
  else if (e.key === 'Escape') { open.value = false; e.stopPropagation(); }
}
</script>

<template>
  <div class="relative">
    <input
      :value="modelValue" class="input" maxlength="150" :placeholder="placeholder ?? 'Aus dem Bestand suchen oder frei eingeben'"
      :autofocus="autofocus" autocomplete="off"
      @input="onInput" @focus="open = true; typed = false" @blur="open = false" @keydown="onKey"
    />
    <ul
      v-if="open && matches.length"
      class="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-auto bg-white border border-slate-200 rounded-lg shadow-lg text-sm"
    >
      <li
        v-for="(t, i) in matches" :key="t.id" class="px-2.5 py-1.5 cursor-pointer" :class="i === active ? 'bg-sky-50' : 'hover:bg-slate-50'"
        @mousedown.prevent="pick(t)" @mouseenter="active = i"
      >
        <div class="font-medium text-slate-800">{{ t.name }}</div>
        <div class="text-[11px] text-slate-500">{{ describe(t) }}</div>
      </li>
    </ul>
  </div>
</template>
