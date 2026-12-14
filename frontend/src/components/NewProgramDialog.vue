<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { apiService, errorMessage } from '../services/api';
import { session } from '../stores/session';
import type { Program, ProgramMeta } from '../types';
import { defaultStock } from '../utils';
import Modal from './Modal.vue';
import StockFields from './StockFields.vue';

const props = defineProps<{ initialCode?: string; initialNumber?: string; initialName?: string }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'created', p: Program): void }>();

const lastMachine = parseInt(localStorage.getItem('cnc_last_machine') ?? '', 10);
const startMachine = session.machines.find((m) => m.id === lastMachine) ?? session.machines[0] ?? null;

const form = reactive<ProgramMeta & { use_template: boolean }>({
  number: props.initialNumber ?? '',
  name: props.initialName ?? '',
  part_number: '',
  customer: '',
  material: '',
  machine_id: startMachine?.id ?? null,
  status: 'draft',
  stock: defaultStock(startMachine?.kind),
  notes: '',
  use_template: !props.initialCode,
});
const suggested = ref('');
const saving = ref(false);
const error = ref('');
const machine = computed(() => session.machines.find((m) => m.id === form.machine_id) ?? null);

watch(() => form.machine_id, async (id, old) => {
  const m = session.machines.find((x) => x.id === id);
  if (old !== undefined && m) form.stock = { ...defaultStock(m.kind), d: form.stock.d, l: form.stock.l };
  try {
    const next = await apiService.nextNumber(id);
    if (!form.number || form.number === suggested.value) form.number = next;
    suggested.value = next;
  } catch { /* egal: Nummer wird sonst vom Server vergeben */ }
}, { immediate: true });

async function create() {
  saving.value = true;
  error.value = '';
  try {
    const p = await apiService.createProgram({
      ...form,
      code: props.initialCode ?? '',
      profile_id: session.profileId,
    });
    if (form.machine_id) localStorage.setItem('cnc_last_machine', String(form.machine_id));
    emit('created', p);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal :title="initialCode ? 'Programm importieren' : 'Neues Programm'" width="max-w-2xl" @close="emit('close')">
    <form id="new-program" class="grid sm:grid-cols-2 gap-4" @submit.prevent="create">
      <label class="sm:col-span-2">
        <span class="label">Maschine</span>
        <select v-model="form.machine_id" class="input">
          <option :value="null">– keine (allgemein) –</option>
          <option v-for="m in session.machines" :key="m.id" :value="m.id">
            {{ m.name }} ({{ m.kind === 'lathe' ? 'Drehen' : 'Fräsen' }})
          </option>
        </select>
        <span v-if="!session.machines.length" class="text-xs text-amber-700">
          Noch keine Maschine angelegt – unter „Maschinen & Werkzeuge“ geht das in einer Minute.
        </span>
      </label>
      <label>
        <span class="label">Programmnummer (O…)</span>
        <input v-model="form.number" class="input font-mono" maxlength="20" placeholder="automatisch" />
      </label>
      <label>
        <span class="label">Bezeichnung *</span>
        <input v-model="form.name" class="input" required maxlength="150" autofocus placeholder="z. B. Welle Ø40 Seite 1" />
      </label>
      <label>
        <span class="label">Teile-/Zeichnungsnr.</span>
        <input v-model="form.part_number" class="input" />
      </label>
      <label>
        <span class="label">Kunde</span>
        <input v-model="form.customer" class="input" />
      </label>
      <label>
        <span class="label">Werkstoff</span>
        <input v-model="form.material" class="input" placeholder="z. B. C45, 1.4301, AlMgSi" />
      </label>
      <div class="sm:col-span-2">
        <span class="label">Rohteil (für die Simulation)</span>
        <StockFields v-model="form.stock" />
      </div>
      <label v-if="!initialCode && machine" class="sm:col-span-2 flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
        <input v-model="form.use_template" type="checkbox" class="h-4 w-4 accent-sky-600" />
        Mit Programmvorlage der Maschine beginnen (Kopf, Werkzeugaufruf, Programmende)
      </label>
      <p v-if="initialCode" class="sm:col-span-2 text-xs text-slate-500">
        {{ initialCode.split('\n').length }} Zeilen werden übernommen.
      </p>
      <p v-if="error" class="sm:col-span-2 text-sm text-rose-700 whitespace-pre-line">{{ error }}</p>
    </form>
    <template #footer>
      <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
      <button class="btn-primary" type="submit" form="new-program" :disabled="saving">Anlegen &amp; öffnen</button>
    </template>
  </Modal>
</template>
