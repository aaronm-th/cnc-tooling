<script setup lang="ts">
import type { Stock } from '../types';
const stock = defineModel<Stock>({ required: true });
</script>

<template>
  <div class="space-y-2">
    <div class="flex bg-slate-100 rounded-lg p-0.5 w-fit">
      <button
        type="button" class="px-3 py-1 text-xs font-semibold rounded-md cursor-pointer"
        :class="stock.shape === 'cylinder' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'"
        @click="stock.shape = 'cylinder'"
      >Rundmaterial</button>
      <button
        type="button" class="px-3 py-1 text-xs font-semibold rounded-md cursor-pointer"
        :class="stock.shape === 'box' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'"
        @click="stock.shape = 'box'"
      >Quader</button>
    </div>
    <div v-if="stock.shape === 'cylinder'" class="grid grid-cols-3 gap-2">
      <label><span class="label">Ø (mm)</span><input v-model.number="stock.d" type="number" step="any" min="0.1" class="input" /></label>
      <label><span class="label">Länge (mm)</span><input v-model.number="stock.l" type="number" step="any" min="0.1" class="input" /></label>
      <label><span class="label" title="Material vor Z0">Planzugabe</span><input v-model.number="stock.f" type="number" step="any" min="0" class="input" /></label>
    </div>
    <template v-else>
      <div class="grid grid-cols-3 gap-2">
        <label><span class="label">Breite X</span><input v-model.number="stock.w" type="number" step="any" min="0.1" class="input" /></label>
        <label><span class="label">Tiefe Y</span><input v-model.number="stock.h" type="number" step="any" min="0.1" class="input" /></label>
        <label><span class="label">Dicke Z</span><input v-model.number="stock.t" type="number" step="any" min="0.1" class="input" /></label>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <label><span class="label">Ecke X</span><input v-model.number="stock.x0" type="number" step="any" class="input" /></label>
        <label><span class="label">Ecke Y</span><input v-model.number="stock.y0" type="number" step="any" class="input" /></label>
        <p class="text-[11px] text-slate-500 self-end pb-1">Oberkante liegt auf Z0. Nullpunkt in der Mitte: Ecke = −Breite/2.</p>
      </div>
    </template>
  </div>
</template>
