<script setup lang="ts">
// Datei von der Steuerung holen: wählen, mit dem Stand hier vergleichen, übernehmen
import { computed, ref } from 'vue';
import { Download } from 'lucide-vue-next';
import Modal from '../Modal.vue';
import CodeDiff from './CodeDiff.vue';
import FtpBrowser from './FtpBrowser.vue';
import { apiService, errorMessage } from '../../services/api';
import { session } from '../../stores/session';
import { formatSize } from '../../utils';

const props = defineProps<{
  /** vorgewählte Maschine (Programm-Maschine); ohne: Auswahl aus allen mit FTP */
  machineId?: number | null;
  /** Stand im Editor zum Vergleichen; ohne = Import als neues Programm */
  current?: string;
  currentLabel?: string;
  /** Datei mit diesem Namen vorschlagen (hervorheben) */
  hint?: string;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'take', code: string, path: string, machineId: number, name: string): void }>();

const machines = computed(() => session.machines.filter((m) => m.ftp_enabled));
const machineId = ref<number | null>(props.machineId && machines.value.some((m) => m.id === props.machineId) ? props.machineId : machines.value[0]?.id ?? null);
const machine = computed(() => machines.value.find((m) => m.id === machineId.value) ?? null);
const file = ref<null | { path: string; name: string; size: number; code: string }>(null);
const loading = ref(false);
const error = ref('');

async function pick(path: string) {
  if (!machineId.value) return;
  loading.value = true;
  error.value = '';
  try {
    file.value = await apiService.fetchFtpFile(machineId.value, path);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
const normalized = (s: string) => s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trimEnd();
const same = computed(() => file.value && props.current !== undefined && normalized(file.value.code) === normalized(props.current));
</script>

<template>
  <Modal title="Von der Maschine holen" width="max-w-3xl" @close="emit('close')">
    <p v-if="!machines.length" class="text-sm text-slate-600">
      Noch keine Maschine mit FTP eingerichtet. Unter <RouterLink to="/maschinen" class="text-sky-700 hover:underline">Maschinen</RouterLink> → „FTP zur Steuerung“ Adresse und Anmeldung eintragen.
    </p>
    <div v-else class="space-y-3">
      <label v-if="machines.length > 1 || !props.machineId" class="block">
        <span class="label">Maschine</span>
        <select v-model.number="machineId" class="input" @change="file = null">
          <option v-for="m in machines" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
      </label>
      <template v-if="machine && !file">
        <FtpBrowser :key="machine.id" :machine-id="machine.id" mode="file" :extension="machine.file_extension" @pick="pick" />
        <p class="text-xs text-slate-500">Datei anklicken, um sie zu laden<template v-if="hint"> – das Programm heißt an der Maschine vermutlich <span class="font-mono">{{ hint }}</span></template>.</p>
      </template>
      <p v-if="loading" class="text-sm text-slate-500">Lade …</p>
      <p v-if="error" class="text-sm text-rose-700">{{ error }}</p>
      <template v-if="file">
        <p class="text-sm"><span class="font-mono">{{ file.path }}</span> · {{ formatSize(file.size) }}
          <button class="text-sky-700 hover:underline ml-2 text-xs" @click="file = null">andere Datei</button></p>
        <p v-if="same" class="text-sm text-emerald-700">Identisch mit {{ currentLabel ?? 'dem Stand im Editor' }} – nichts zu übernehmen.</p>
        <CodeDiff v-else-if="current !== undefined" :old="current" :new="file.code" :old-label="currentLabel ?? 'im Editor'" new-label="an der Maschine" />
        <pre v-else class="font-mono text-xs bg-slate-50 border border-slate-200 rounded p-2 max-h-72 overflow-auto">{{ file.code }}</pre>
      </template>
    </div>
    <template #footer>
      <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
      <button v-if="file && machine" class="btn-primary" :disabled="!!same" @click="emit('take', file.code, file.path, machine.id, file.name)">
        <Download class="h-4 w-4" /> {{ current !== undefined ? 'In den Editor übernehmen' : 'Als Programm anlegen' }}
      </button>
    </template>
  </Modal>
</template>
