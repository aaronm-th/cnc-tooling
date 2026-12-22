<script setup lang="ts">
// Quick Model Viewer auf der Startseite: ein 3D-Modell schnell ansehen und messen, ohne Auftrag.
// Die Datei wird nur im Browser geöffnet (Blob-URL) und nicht auf den Server hochgeladen.
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue';
import { Box, FolderOpen, X } from 'lucide-vue-next';
import { formatOf } from '../lib/step/parse';
import { session } from '../stores/session';
import MaterialInput from './MaterialInput.vue';

// three.js und der STEP-Leser sind groß: erst laden, wenn wirklich ein Modell geöffnet wird
const ModelViewer = defineAsyncComponent(() => import('./ModelViewer.vue'));

const ACCEPT = '.step,.stp,.iges,.igs,.brep';

const input = ref<HTMLInputElement | null>(null);
const file = ref<{ name: string; url: string } | null>(null);
const error = ref('');
const dragging = ref(false);
const materialText = ref('');
const materialId = ref<number | null>(null);
const material = computed(() => session.materials.find((m) => m.id === materialId.value) ?? null);

function open(f: File | undefined | null) {
  if (!f) return;
  if (!formatOf(f.name)) {
    error.value = `„${f.name}“ ist kein 3D-Modell. Möglich sind STEP (.step/.stp), IGES (.iges/.igs) und BREP.`;
    return;
  }
  error.value = '';
  close();
  file.value = { name: f.name, url: URL.createObjectURL(f) };
  document.title = `${f.name} – CNC-Werkstatt`;
}

function close() {
  if (file.value) URL.revokeObjectURL(file.value.url);
  file.value = null;
  document.title = 'CNC-Werkstatt';
}

function pick() {
  input.value?.click();
}

function onPicked(e: Event) {
  const el = e.target as HTMLInputElement;
  open(el.files?.[0]);
  el.value = ''; // dieselbe Datei später erneut öffnen können
}

function onDrop(e: DragEvent) {
  dragging.value = false;
  open(e.dataTransfer?.files?.[0]);
}

onBeforeUnmount(close);
</script>

<template>
  <input ref="input" type="file" :accept="ACCEPT" class="hidden" @change="onPicked" />

  <!-- Ablagefläche auf der Startseite -->
  <button
    type="button"
    class="card w-full p-4 flex items-center gap-4 text-left border-dashed cursor-pointer transition hover:border-sky-400 hover:shadow-md"
    :class="dragging ? '!border-sky-500 bg-sky-50' : ''"
    @click="pick"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <Box class="h-8 w-8 shrink-0 text-sky-600" />
    <span class="min-w-0">
      <span class="block font-semibold text-slate-800">Quick Model Viewer</span>
      <span class="block text-sm text-slate-500">3D-Modell (STEP, IGES) hierher ziehen oder klicken – ansehen und messen ohne Auftrag</span>
    </span>
  </button>
  <p v-if="error" class="mt-2 text-sm text-rose-700">{{ error }}</p>

  <!-- Vollbild-Ansicht -->
  <Teleport to="body">
    <div
      v-if="file" class="fixed inset-0 z-50 flex flex-col bg-white"
      @dragover.prevent @drop.prevent="onDrop"
    >
      <div class="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-slate-200 text-sm">
        <Box class="h-4 w-4 text-sky-600 shrink-0" />
        <span class="font-semibold truncate mr-auto" :title="file.name">{{ file.name }}</span>
        <label for="quick-material" class="text-slate-500 text-xs">Werkstoff</label>
        <div class="w-56">
          <MaterialInput id="quick-material" v-model="materialText" v-model:material-id="materialId" />
        </div>
        <button class="btn-ghost !py-1 !text-xs" title="Anderes Modell öffnen" @click="pick">
          <FolderOpen class="h-4 w-4" /> Öffnen …
        </button>
        <button class="btn-ghost !p-1.5" title="Schließen" @click="close"><X class="h-4 w-4" /></button>
      </div>
      <p v-if="error" class="shrink-0 px-3 py-1 text-sm text-rose-700 bg-rose-50">{{ error }}</p>
      <div class="flex-1 min-h-0 relative">
        <ModelViewer
          :key="file.url" :url="file.url" :name="file.name" :material="material" class="absolute inset-0"
          weight-hint="Gewicht: oben einen Werkstoff wählen"
        />
      </div>
    </div>
  </Teleport>
</template>
