<script setup lang="ts">
// Startseite: Kacheln zu den Bereichen
import { Box, ClipboardList } from 'lucide-vue-next';

const tiles = [
  { to: '/auftraege', title: 'Aufträge', text: 'Aufträge mit Zeichnungen, 3D-Modellen, NC-Programmen, Rüstplänen und Messprogrammen', icon: ClipboardList, color: 'text-sky-600 bg-sky-50' },
  { to: '/viewer', title: 'Quick Model Viewer', text: '3D-Modell (STEP, IGES) schnell öffnen, messen und wiegen – ohne Auftrag', icon: Box, color: 'text-emerald-600 bg-emerald-50' },
];
</script>

<template>
  <div class="min-h-full flex items-center justify-center p-6">
    <div class="w-full max-w-3xl">
      <div class="text-center mb-8">
        <img src="/favicon.svg" alt="" class="h-14 w-14 mx-auto mb-4" />
        <h1 class="text-2xl font-extrabold text-slate-900">CNC-Werkstatt</h1>
      </div>
      <div class="grid sm:grid-cols-2 gap-4">
        <RouterLink
          v-for="t in tiles" :key="t.to" :to="t.to"
          class="card p-6 flex flex-col gap-3 hover:border-sky-400 hover:shadow-md transition"
        >
          <span class="h-12 w-12 rounded-xl flex items-center justify-center" :class="t.color">
            <component :is="t.icon" class="h-7 w-7" />
          </span>
          <span class="text-lg font-bold text-slate-900">{{ t.title }}</span>
          <span class="text-sm text-slate-500">{{ t.text }}</span>
        </RouterLink>
      </div>
    </div>
  </div>
</template>
