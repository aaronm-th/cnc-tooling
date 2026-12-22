<script setup lang="ts">
import { ref } from 'vue';
import { Pencil, Plus, Trash2 } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { selectProfile, session } from '../stores/session';
import type { Profile } from '../types';
import Modal from '../components/Modal.vue';
import ProfileBadge from '../components/ProfileBadge.vue';
import QuickModelViewer from '../components/QuickModelViewer.vue';

const COLORS = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#475569'];

const editing = ref<Partial<Profile> | null>(null);
const error = ref('');
const manage = ref(false);

function openNew() {
  error.value = '';
  editing.value = { name: '', short: '', color: COLORS[session.profiles.length % COLORS.length] };
}

function autoShort() {
  const e = editing.value;
  if (!e || e.id) return;
  const parts = (e.name || '').trim().split(/\s+/).filter(Boolean);
  e.short = parts.length > 1 ? (parts[0][0] + parts[parts.length - 1][0]) : (parts[0] || '').slice(0, 2);
  e.short = e.short.toUpperCase();
}

async function save() {
  const e = editing.value!;
  error.value = '';
  try {
    const data = { name: e.name!.trim(), short: e.short!.trim().toUpperCase(), color: e.color! };
    if (e.id) {
      const p = await apiService.updateProfile(e.id, data);
      session.profiles = session.profiles.map((x) => (x.id === p.id ? p : x));
    } else {
      const p = await apiService.createProfile(data);
      session.profiles.push(p);
      selectProfile(p.id);
    }
    editing.value = null;
  } catch (err) {
    error.value = errorMessage(err);
  }
}

async function remove(p: Profile) {
  if (!confirm(`Profil „${p.name}“ löschen? Programme bleiben erhalten.`)) return;
  await apiService.deleteProfile(p.id);
  session.profiles = session.profiles.filter((x) => x.id !== p.id);
}
</script>

<template>
  <div class="min-h-full flex items-center justify-center p-6">
    <div class="w-full max-w-xl text-center">
      <img src="/favicon.svg" alt="" class="h-14 w-14 mx-auto mb-4" />
      <h1 class="text-2xl font-extrabold text-slate-900">CNC-Werkstatt</h1>
      <p class="text-slate-500 mt-1 mb-8">Wer arbeitet gerade?</p>

      <p v-if="session.loadError" class="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3 mb-6">{{ session.loadError }}</p>

      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div
          v-for="p in session.profiles" :key="p.id"
          class="card p-4 flex flex-col items-center gap-2 hover:border-sky-400 hover:shadow-md transition cursor-pointer relative group"
          @click="!manage && selectProfile(p.id)"
        >
          <ProfileBadge :profile="p" size="lg" />
          <span class="font-semibold text-slate-800 truncate max-w-full">{{ p.name }}</span>
          <div v-if="manage" class="flex gap-1">
            <button class="btn-ghost !p-1.5" @click.stop="editing = { ...p }; error = ''" title="Bearbeiten"><Pencil class="h-4 w-4" /></button>
            <button class="btn-ghost !p-1.5 hover:!text-rose-600" @click.stop="remove(p)" title="Löschen"><Trash2 class="h-4 w-4" /></button>
          </div>
        </div>
        <button class="card p-4 flex flex-col items-center justify-center gap-2 border-dashed text-slate-500 hover:text-sky-700 hover:border-sky-400 cursor-pointer min-h-32" @click="openNew">
          <Plus class="h-6 w-6" />
          <span class="font-semibold">Neues Profil</span>
        </button>
      </div>
      <button v-if="session.profiles.length" class="btn-ghost mt-6 text-xs" @click="manage = !manage">
        {{ manage ? 'Fertig' : 'Profile verwalten' }}
      </button>

      <div class="mt-10">
        <QuickModelViewer />
      </div>
    </div>

    <Modal v-if="editing" :title="editing.id ? 'Profil bearbeiten' : 'Neues Profil'" @close="editing = null">
      <form class="space-y-4" @submit.prevent="save" id="profile-form">
        <div>
          <label class="label">Name</label>
          <input v-model="editing.name" class="input" required maxlength="100" autofocus @input="autoShort" placeholder="z. B. Max Mustermann" />
        </div>
        <div>
          <label class="label">Kürzel</label>
          <input v-model="editing.short" class="input uppercase w-28" required maxlength="4" />
        </div>
        <div>
          <label class="label">Farbe</label>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="c in COLORS" :key="c" type="button" class="h-8 w-8 rounded-full cursor-pointer ring-offset-2 transition"
              :class="editing.color === c ? 'ring-2 ring-slate-900' : ''" :style="{ backgroundColor: c }" @click="editing.color = c"
            ></button>
          </div>
        </div>
        <p v-if="error" class="text-sm text-rose-700">{{ error }}</p>
      </form>
      <template #footer>
        <button class="btn-secondary" @click="editing = null">Abbrechen</button>
        <button class="btn-primary" type="submit" form="profile-form">Speichern</button>
      </template>
    </Modal>
  </div>
</template>
