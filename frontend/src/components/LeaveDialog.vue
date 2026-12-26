<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { answerLeave, leaveDialog } from '../lib/leaveGuard';
</script>

<template>
  <Modal v-if="leaveDialog.open" title="Ungespeicherte Änderungen" width="max-w-md" @close="answerLeave('cancel')">
    <div class="flex gap-3 text-sm text-slate-700">
      <TriangleAlert class="h-5 w-5 shrink-0 text-amber-500" />
      <div>
        <p>{{ leaveDialog.message }}</p>
        <p class="mt-1 text-slate-500">Vor dem Verlassen speichern?</p>
      </div>
    </div>
    <template #footer>
      <button class="btn-ghost" @click="answerLeave('cancel')">Abbrechen</button>
      <button class="btn-ghost !text-rose-700" @click="answerLeave('discard')">Änderungen verwerfen</button>
      <button v-if="leaveDialog.canSave" class="btn-primary" autofocus @click="answerLeave('save')">Speichern</button>
    </template>
  </Modal>
</template>
