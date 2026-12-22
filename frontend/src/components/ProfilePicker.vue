<script setup lang="ts">
// „Wer …?“ für Aktionen ohne eigenes Formular (Programm kopieren, Auftrag wiederholen)
import { ref } from 'vue';
import { closeProfilePicker, lastProfileId, profilePicker } from '../stores/session';
import Modal from './Modal.vue';
import ProfileSelect from './ProfileSelect.vue';

const id = ref<number | null>(lastProfileId());
</script>

<template>
  <Modal title="Ersteller" width="max-w-sm" @close="closeProfilePicker(undefined)">
    <form id="profile-picker" @submit.prevent="id && closeProfilePicker(id)">
      <p class="text-sm text-slate-600 mb-3">{{ profilePicker.question }}</p>
      <ProfileSelect id="picker-profile" v-model="id" />
    </form>
    <template #footer>
      <button class="btn-secondary" @click="closeProfilePicker(undefined)">Abbrechen</button>
      <button class="btn-primary" type="submit" form="profile-picker" :disabled="!id">Weiter</button>
    </template>
  </Modal>
</template>
