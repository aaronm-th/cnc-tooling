<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { FileCode2, FileSpreadsheet } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { session } from '../stores/session';
import type { Order, Program, ProgramKind, ProgramMeta } from '../types';
import { defaultStock } from '../utils';
import { defaultSheet, type Sheet } from '../lib/mazatrol';
import Modal from './Modal.vue';
import ProfileSelect from './ProfileSelect.vue';
import StockFields from './StockFields.vue';

const props = defineProps<{ order: Order; initialCode?: string; initialSheet?: Sheet; initialNumber?: string; initialName?: string; initialKind?: ProgramKind; initialMachineId?: number | null }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'created', p: Program): void }>();

const lastMachine = parseInt(localStorage.getItem('cnc_last_machine') ?? '', 10);
const startMachine = session.machines.find((m) => m.id === props.initialMachineId)
  ?? session.machines.find((m) => m.id === lastMachine) ?? session.machines[0] ?? null;
const opCount = props.order.programs.length;

const form = reactive<ProgramMeta & { use_template: boolean }>({
  number: props.initialNumber ?? '',
  name: props.initialName ?? `OP${(opCount + 1) * 10} `,
  machine_id: startMachine?.id ?? null,
  status: 'draft',
  stock: defaultStock(startMachine?.kind),
  notes: '',
  use_template: !props.initialCode,
});
const kind = ref<ProgramKind>(props.initialCode ? 'nc' : props.initialKind ?? 'nc');
const suggested = ref('');
const saving = ref(false);
const error = ref('');
const machine = computed(() => session.machines.find((m) => m.id === form.machine_id) ?? null);

watch(() => form.machine_id, async (id, old) => {
  const m = session.machines.find((x) => x.id === id);
  if (old !== undefined && m) form.stock = { ...defaultStock(m.kind), d: form.stock.d, l: form.stock.l };
  // Pro Maschine merken, ob dort Mazatrol oder NC geschrieben wird
  const remembered = id ? (localStorage.getItem(`cnc_kind_${id}`) as ProgramKind | null) : null;
  if (!props.initialCode && !props.initialKind && remembered) kind.value = remembered;
  try {
    const next = await apiService.nextNumber(id);
    if (!form.number || form.number === suggested.value) form.number = next;
    suggested.value = next;
  } catch { /* egal: Nummer wird sonst vom Server vergeben */ }
}, { immediate: true });

// Ersteller (Nutzer aus dem Admin-Bereich)
const creator = ref<number | null>(null);

async function create() {
  if (!form.name.trim()) {
    error.value = 'Bitte eine Bezeichnung eingeben.';
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    const m = machine.value;
    const p = await apiService.createProgram({
      ...form,
      name: form.name.trim(),
      order_id: props.order.id,
      kind: kind.value,
      code: props.initialCode ?? '',
      sheet: kind.value === 'mazatrol'
        ? props.initialSheet ?? defaultSheet(m?.kind ?? (form.stock.shape === 'box' ? 'mill' : 'lathe'), { material: props.order.material, stock: form.stock, maxRpm: m?.max_rpm })
        : undefined,
      profile_id: creator.value,
    });
    if (form.machine_id) {
      localStorage.setItem('cnc_last_machine', String(form.machine_id));
      localStorage.setItem(`cnc_kind_${form.machine_id}`, kind.value);
    }
    emit('created', p);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal :title="initialSheet ? 'Mazatrol-Programm importieren' : initialCode ? 'NC-Programm importieren' : 'Neues Programm'" width="max-w-2xl" @close="emit('close')">
    <form id="new-program" class="grid sm:grid-cols-2 gap-4" @submit.prevent="create">
      <p v-if="initialSheet" class="sm:col-span-2 text-xs text-slate-500">
        {{ initialSheet.units.length }} Einheiten aus der Mazatrol-Textliste werden als Einrichteblatt übernommen.
      </p>
      <div v-if="!initialCode && !initialSheet" class="sm:col-span-2 grid grid-cols-2 gap-2">
        <button
          type="button" class="border-2 rounded-lg p-3 text-left cursor-pointer transition"
          :class="kind === 'nc' ? 'border-sky-500 bg-sky-50' : 'border-slate-200 hover:border-slate-300'"
          @click="kind = 'nc'"
        >
          <div class="font-semibold flex items-center gap-1.5"><FileCode2 class="h-4 w-4 text-sky-600" /> NC-Programm</div>
          <div class="text-xs text-slate-500 mt-0.5">G-Code (ISO/EIA) mit Simulation, Prüfung und Datei für die Maschine</div>
        </button>
        <button
          type="button" class="border-2 rounded-lg p-3 text-left cursor-pointer transition"
          :class="kind === 'mazatrol' ? 'border-violet-500 bg-violet-50' : 'border-slate-200 hover:border-slate-300'"
          @click="kind = 'mazatrol'"
        >
          <div class="font-semibold flex items-center gap-1.5"><FileSpreadsheet class="h-4 w-4 text-violet-600" /> Mazatrol-Einrichteblatt</div>
          <div class="text-xs text-slate-500 mt-0.5">Einheiten wie an der Steuerung – im Büro ausfüllen, ausdrucken, an der Maschine eintippen</div>
        </button>
      </div>
      <label class="sm:col-span-2">
        <span class="label">Maschine</span>
        <select v-model="form.machine_id" class="input">
          <option :value="null">– keine (allgemein) –</option>
          <option v-for="m in session.machines" :key="m.id" :value="m.id">
            {{ m.name }} ({{ m.kind === 'lathe' ? 'Drehen' : 'Fräsen' }}{{ m.control ? ', ' + m.control : '' }})
          </option>
        </select>
        <span v-if="!session.machines.length" class="text-xs text-amber-700">
          Noch keine Maschine angelegt – unter „Maschinen &amp; Werkzeuge“ geht das in einer Minute.
        </span>
      </label>
      <ProfileSelect id="new-program-creator" v-model="creator" class="sm:col-span-2" />
      <label>
        <span class="label">{{ kind === 'mazatrol' ? 'Programmnummer (WNo.)' : 'Programmnummer (O…)' }}</span>
        <input v-model="form.number" class="input font-mono" maxlength="20" placeholder="automatisch" />
      </label>
      <label>
        <span class="label">Arbeitsgang / Bezeichnung *</span>
        <input v-model="form.name" class="input" required maxlength="150" autofocus placeholder="z. B. OP10 Drehen Seite 1" />
      </label>
      <div class="sm:col-span-2">
        <span class="label">Rohteil{{ kind === 'nc' ? ' (für die Simulation)' : initialSheet ? '' : ' (wird ins Einrichteblatt übernommen)' }}</span>
        <StockFields v-model="form.stock" />
      </div>
      <label v-if="!initialCode && kind === 'nc' && machine" class="sm:col-span-2 flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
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
