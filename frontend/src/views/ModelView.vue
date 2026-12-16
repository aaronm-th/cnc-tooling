<script setup lang="ts">
// 3D-Modell eines Auftrags im eigenen Fenster (z. B. auf dem zweiten Bildschirm)
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, Download } from 'lucide-vue-next';
import ModelViewer from '../components/ModelViewer.vue';
import { apiService } from '../services/api';
import type { Attachment, MaterialRef } from '../types';

const props = defineProps<{ id: number }>();
const route = useRoute();
const name = computed(() => String(route.query.name ?? 'modell.step'));
// Anhang (Volumen) und Werkstoff des Auftrags (Dichte fürs Gewicht) laden
const attachment = ref<Attachment | null>(null);
const material = ref<MaterialRef | null>(null);
const ready = ref(false);
onMounted(async () => {
  document.title = `${name.value} – CNC-Werkstatt`;
  try {
    attachment.value = await apiService.getAttachment(props.id);
    material.value = (await apiService.getOrder(attachment.value.order_id)).material_ref;
  } catch { /* Ansicht geht auch ohne */ }
  ready.value = true;
});
onBeforeUnmount(() => (document.title = 'CNC-Werkstatt'));
</script>

<template>
  <div class="h-full flex flex-col">
    <div class="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-white border-b border-slate-200 text-sm">
      <button class="btn-ghost !p-1.5" title="Zurück" @click="$router.back()"><ArrowLeft class="h-4 w-4" /></button>
      <span class="font-semibold truncate mr-auto">{{ name }}</span>
      <a :href="apiService.attachmentUrl(props.id, true)" class="btn-ghost !py-1 !text-xs"><Download class="h-4 w-4" /> Herunterladen</a>
    </div>
    <div class="flex-1 min-h-0 relative">
      <ModelViewer
        v-if="ready" :url="apiService.attachmentUrl(props.id)" :name="name" :material="material" :attachment="attachment" class="absolute inset-0"
        @updated="(u) => (attachment = u)"
      />
    </div>
  </div>
</template>
