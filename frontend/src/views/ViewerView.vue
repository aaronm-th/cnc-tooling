<script setup lang="ts">
// Quick Model Viewer: ein 3D-Modell schnell ansehen und messen, ohne Auftrag.
// Die Datei wird nur im Browser geöffnet (Blob-URL) und nicht auf den Server hochgeladen.
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue';
import { Box, FolderOpen, X } from 'lucide-vue-next';
import { formatOf } from '../lib/step/parse';
import { session } from '../stores/session';
import MaterialInput from '../components/MaterialInput.vue';

// three.js und der STEP-Leser sind groß: erst laden, wenn wirklich ein Modell geöffnet wird
const ModelViewer = defineAsyncComponent(() => import('../components/ModelViewer.vue'));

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
  <div class="h-full flex flex-col" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="onDrop">
    <input ref="input" type="file" :accept="ACCEPT" class="hidden" @change="onPicked" />

    <template v-if="file">
      <div class="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 bg-white border-b border-slate-200 text-sm">
        <Box class="h-4 w-4 text-sky-600 shrink-0" />
        <span class="font-semibold truncate mr-auto" :title="file.name">{{ file.name }}</span>
        <label for="viewer-material" class="text-slate-500 text-xs">Werkstoff</label>
        <div class="w-56">
          <MaterialInput id="viewer-material" v-model="materialText" v-model:material-id="materialId" />
        </div>
        <button class="btn-ghost !py-1 !text-xs" title="Anderes Modell öffnen (oder Datei hierher ziehen)" @click="pick">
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
    </template>

    <div v-else class="flex-1 flex items-center justify-center p-6">
      <div class="w-full max-w-xl">
        <button
          type="button"
          class="card w-full p-10 flex flex-col items-center gap-3 text-center border-2 border-dashed cursor-pointer transition hover:border-sky-400 hover:shadow-md"
          :class="dragging ? '!border-sky-500 bg-sky-50' : ''"
          @click="pick"
        >
          <Box class="h-12 w-12 text-sky-600" />
          <span class="text-lg font-bold text-slate-800">Quick Model Viewer</span>
          <span class="text-sm text-slate-500">
            3D-Modell (STEP, IGES, BREP) hierher ziehen oder klicken.<br>
            Ansehen, messen und wiegen – ohne Auftrag. Die Datei bleibt auf diesem Gerät.
          </span>
        </button>
        <p v-if="error" class="mt-3 text-sm text-rose-700 text-center">{{ error }}</p>
      </div>
    </div>
  </div>
</template>
