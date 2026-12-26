<script setup lang="ts">
// Zeichnung/Foto/3D-Modell aus dem Auftrag anzeigen (PDF über den Browser-Viewer, Bilder direkt, STEP im 3D-Viewer)
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Download, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-vue-next';
import { apiService } from '../services/api';
import type { Attachment, MaterialRef } from '../types';
import { ATTACHMENT_KINDS, previewType } from '../utils';

// three.js & OpenCascade erst laden, wenn wirklich ein Modell angezeigt wird
const ModelViewer = defineAsyncComponent(() => import('./ModelViewer.vue'));
const router = useRouter();

const props = defineProps<{ attachments: Attachment[]; orderId?: number; dark?: boolean; closable?: boolean; material?: MaterialRef | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const selected = defineModel<number | null>('selected', { default: null });

// Zeichnungen zuerst, dann Fotos, dann der Rest, der sich anzeigen lässt
const viewable = computed(() => {
  const rank = (a: Attachment) => (a.kind === 'drawing' ? 0 : a.kind === 'photo' ? 1 : 2);
  return props.attachments.filter((a) => previewType(a)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
});
const current = computed(() => viewable.value.find((a) => a.id === selected.value) ?? viewable.value[0] ?? null);
watch(current, (a) => {
  if (a && selected.value !== a.id) selected.value = a.id;
}, { immediate: true });

const zoom = ref(false);
watch(() => current.value?.id, () => (zoom.value = false));

function openWindow() {
  if (!current.value) return;
  // Eigenes, wiederverwendetes Fenster – praktisch für den zweiten Bildschirm
  const a = current.value;
  const url = previewType(a) === 'model'
    ? router.resolve({ name: 'model', params: { id: a.id }, query: { name: a.name } }).href
    : apiService.attachmentUrl(a.id);
  window.open(url, 'cnc-zeichnung');
}
</script>

<template>
  <div class="h-full flex flex-col" :class="dark ? 'bg-slate-800' : 'bg-slate-100'">
    <div v-if="current" class="shrink-0 flex items-center gap-1.5 px-2 py-1.5 border-b" :class="dark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'">
      <select
        v-if="viewable.length > 1" v-model="selected"
        class="input !py-1 !text-xs !w-auto max-w-[60%]" :class="dark ? '!bg-slate-800 !text-slate-200 !border-slate-600' : ''"
      >
        <option v-for="a in viewable" :key="a.id" :value="a.id">{{ ATTACHMENT_KINDS[a.kind] }}: {{ a.name }}</option>
      </select>
      <span v-else class="text-xs font-semibold truncate" :class="dark ? 'text-slate-300' : 'text-slate-600'">{{ current.name }}</span>
      <div class="ml-auto flex items-center gap-1">
        <button v-if="previewType(current) === 'image'" class="pane-btn" :class="{ dark }" :title="zoom ? 'Einpassen' : 'Originalgröße'" @click="zoom = !zoom">
          <ZoomOut v-if="zoom" class="h-4 w-4" /><ZoomIn v-else class="h-4 w-4" />
        </button>
        <button class="pane-btn flex items-center gap-1.5" :class="{ dark }" title="In eigenem Fenster öffnen (z. B. auf dem zweiten Bildschirm)" @click="openWindow">
          <ExternalLink class="h-4 w-4 shrink-0" /><span class="hidden lg:inline text-xs font-medium whitespace-nowrap">In neuem Fenster öffnen</span>
        </button>
        <a class="pane-btn flex items-center gap-1.5" :class="{ dark }" :href="apiService.attachmentUrl(current.id, true)" title="Herunterladen">
          <Download class="h-4 w-4 shrink-0" /><span class="hidden lg:inline text-xs font-medium whitespace-nowrap">Herunterladen</span>
        </a>
        <button v-if="closable" class="pane-btn" :class="{ dark }" title="Vorschau schließen" @click="emit('close')"><X class="h-4 w-4" /></button>
      </div>
    </div>

    <div class="flex-1 min-h-0 relative">
      <template v-if="current">
        <ModelViewer
          v-if="previewType(current) === 'model'" :key="'m' + current.id" :url="apiService.attachmentUrl(current.id)" :name="current.name" :material="material" :attachment="current"
          @updated="(u) => Object.assign(current!, u)"
          :dark="dark" class="absolute inset-0"
        />
        <iframe
          v-else-if="previewType(current) === 'pdf'" :key="current.id" :src="apiService.attachmentUrl(current.id) + '#view=FitH'"
          class="absolute inset-0 w-full h-full border-0 bg-white" :title="current.name"
        ></iframe>
        <div v-else class="absolute inset-0 overflow-auto" :class="zoom ? '' : 'flex items-center justify-center p-2'">
          <img
            :src="apiService.attachmentUrl(current.id)" :alt="current.name" decoding="async"
            :class="zoom ? 'max-w-none cursor-zoom-out' : 'max-w-full max-h-full object-contain cursor-zoom-in shadow'"
            @click="zoom = !zoom"
          />
        </div>
      </template>
      <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-sm" :class="dark ? 'text-slate-400' : 'text-slate-500'">
        <p>Keine Zeichnung im Auftrag hinterlegt.</p>
        <RouterLink v-if="orderId" :to="{ name: 'order', params: { id: orderId } }" class="mt-2 underline font-semibold" :class="dark ? 'text-sky-300' : 'text-sky-700'">
          Zum Auftrag – Zeichnung hochladen
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../index.css";
.pane-btn {
  @apply p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer;
}
.pane-btn.dark {
  @apply text-slate-400 hover:bg-slate-700 hover:text-white;
}
</style>
