<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { X } from 'lucide-vue-next';

const props = withDefaults(defineProps<{ title: string; width?: string }>(), { width: 'max-w-lg' });
const emit = defineEmits<{ (e: 'close'): void }>();

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
void props;
</script>

<template>
  <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-start sm:items-center justify-center p-3 overflow-y-auto" @mousedown.self="emit('close')">
    <div class="card w-full my-6 flex flex-col max-h-[calc(100vh-3rem)]" :class="width">
      <div class="flex items-center justify-between px-5 py-3 border-b border-slate-200">
        <h2 class="font-bold text-slate-900">{{ title }}</h2>
        <button class="btn-ghost !p-1.5" @click="emit('close')" title="Schließen (Esc)"><X class="h-4 w-4" /></button>
      </div>
      <div class="p-5 overflow-y-auto"><slot /></div>
      <div v-if="$slots.footer" class="px-5 py-3 border-t border-slate-200 flex flex-wrap justify-end gap-2 bg-slate-50 rounded-b-xl">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
