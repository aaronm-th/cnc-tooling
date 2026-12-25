<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { FileCode2, Paperclip } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { session } from '../stores/session';
import type { Order, OrderData } from '../types';
import { defaultStock, formatSize, guessProgramInfo, isNcFile, readTextFile } from '../utils';
import MaterialInput from './MaterialInput.vue';
import ProfileSelect from './ProfileSelect.vue';
import Modal from './Modal.vue';

const props = defineProps<{ files?: File[] }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'created', o: Order): void }>();

const ncFiles = computed(() => (props.files ?? []).filter(isNcFile));
const otherFiles = computed(() => (props.files ?? []).filter((f) => !isNcFile(f)));

function guessTitle(): string {
  const f = otherFiles.value[0] ?? ncFiles.value[0];
  if (!f) return '';
  return f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
}

const form = reactive<OrderData>({
  number: '', title: guessTitle(), customer: '', customer_order: '', part_number: '', drawing_index: '',
  material: '', material_id: null, quantity: null, weight_from_model: true, weight: null, due_date: null, status: 'open', notes: '',
});
const lastMachine = parseInt(localStorage.getItem('cnc_last_machine') ?? '', 10);
const machineId = ref<number | null>((session.machines.find((m) => m.id === lastMachine) ?? session.machines[0])?.id ?? null);
const suggested = ref('');
const saving = ref(false);
const progress = ref('');
const error = ref('');

onMounted(async () => {
  try {
    suggested.value = await apiService.nextOrderNumber();
  } catch { /* Nummer vergibt sonst der Server */ }
});

// Ersteller (Nutzer aus dem Admin-Bereich); gilt für den Auftrag, die Anhänge und die NC-Programme
const creator = ref<number | null>(null);

async function create() {
  saving.value = true;
  error.value = '';
  let order: Order | null = null;
  try {
    order = await apiService.createOrder({ ...form, number: form.number.trim() || suggested.value, profile_id: creator.value });
    if (otherFiles.value.length) {
      await apiService.uploadAttachments(order.id, otherFiles.value, creator.value, (f) => {
        progress.value = `Lade hoch … ${Math.round(f * 100)} %`;
      });
    }
    const machine = session.machines.find((m) => m.id === machineId.value) ?? null;
    for (const f of ncFiles.value) {
      progress.value = `Übernehme ${f.name} …`;
      const code = (await readTextFile(f)).replace(/\r\n?/g, '\n');
      const info = guessProgramInfo(code, f.name);
      await apiService.createProgram({
        order_id: order.id, kind: 'nc', number: info.number, name: info.name, machine_id: machine?.id ?? null,
        status: 'draft', stock: defaultStock(machine?.kind), notes: '', code, use_template: false, profile_id: creator.value,
      });
    }
    if (machine && ncFiles.value.length) localStorage.setItem('cnc_last_machine', String(machine.id));
    emit('created', order);
  } catch (e) {
    error.value = errorMessage(e);
    // Auftrag ist schon angelegt -> trotzdem öffnen, Rest kann man dort nachholen
    if (order) {
      alert(`Der Auftrag wurde angelegt, aber nicht alle Dateien konnten übernommen werden:\n${error.value}`);
      emit('created', order);
    }
  } finally {
    saving.value = false;
    progress.value = '';
  }
}
</script>

<template>
  <Modal title="Neuer Auftrag" width="max-w-2xl" @close="emit('close')">
    <form id="new-order" class="grid sm:grid-cols-2 gap-4" @submit.prevent="create">
      <label>
        <span class="label">Auftragsnummer</span>
        <input v-model="form.number" class="input font-mono" maxlength="30" :placeholder="suggested || 'automatisch'" />
      </label>
      <label>
        <span class="label">Bezeichnung / Teil *</span>
        <input v-model="form.title" class="input" required maxlength="150" autofocus placeholder="z. B. Welle Ø40 Getriebe" />
      </label>
      <label>
        <span class="label">Zeichnungsnr.</span>
        <input v-model="form.part_number" class="input" maxlength="100" />
      </label>
      <label>
        <span class="label">Index</span>
        <input v-model="form.drawing_index" class="input" maxlength="20" placeholder="z. B. B" />
      </label>
      <label>
        <span class="label">Kunde</span>
        <input v-model="form.customer" class="input" maxlength="100" />
      </label>
      <label>
        <span class="label">Bestellnr. Kunde</span>
        <input v-model="form.customer_order" class="input" maxlength="100" />
      </label>
      <div>
        <label for="new-order-material" class="label">Werkstoff</label>
        <MaterialInput id="new-order-material" v-model="form.material" v-model:material-id="form.material_id" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <label>
          <span class="label">Stückzahl</span>
          <input v-model.number="form.quantity" type="number" min="0" class="input" />
        </label>
        <label>
          <span class="label">Liefertermin</span>
          <input v-model="form.due_date" type="date" class="input" @change="form.due_date = form.due_date || null" />
        </label>
      </div>
      <ProfileSelect id="new-order-creator" v-model="creator" />

      <div v-if="files?.length" class="sm:col-span-2 bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm space-y-1">
        <div class="label">Wird übernommen</div>
        <div v-for="f in otherFiles" :key="f.name" class="flex items-center gap-2 text-slate-700">
          <Paperclip class="h-3.5 w-3.5 text-slate-400" /> {{ f.name }} <span class="text-xs text-slate-400">{{ formatSize(f.size) }} · Anhang</span>
        </div>
        <div v-for="f in ncFiles" :key="f.name" class="flex items-center gap-2 text-slate-700">
          <FileCode2 class="h-3.5 w-3.5 text-sky-600" /> {{ f.name }} <span class="text-xs text-slate-400">als NC-Programm</span>
        </div>
        <label v-if="ncFiles.length" class="block pt-2">
          <span class="label">Maschine für die NC-Programme</span>
          <select v-model="machineId" class="input">
            <option :value="null">– keine –</option>
            <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </label>
      </div>
      <p v-if="error" class="sm:col-span-2 text-sm text-rose-700 whitespace-pre-line">{{ error }}</p>
    </form>
    <template #footer>
      <span v-if="progress" class="text-xs text-slate-500 mr-auto self-center">{{ progress }}</span>
      <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
      <button class="btn-primary" type="submit" form="new-order" :disabled="saving">Anlegen &amp; öffnen</button>
    </template>
  </Modal>
</template>
