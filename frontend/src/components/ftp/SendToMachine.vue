<script setup lang="ts">
// Programm per FTP an die Steuerung senden – vorher prüfen, ob dort schon eine (womöglich geänderte) Datei liegt
import { computed, onMounted, ref, watch } from 'vue';
import { AlertTriangle, CheckCircle2, FolderSearch, Send } from 'lucide-vue-next';
import Modal from '../Modal.vue';
import CodeDiff from './CodeDiff.vue';
import FtpBrowser from './FtpBrowser.vue';
import { apiService, errorMessage } from '../../services/api';
import { lastProfileId } from '../../stores/session';
import { formatDateTime, formatSize } from '../../utils';
import type { Machine, SendCheck, Transfer } from '../../types';

const props = defineProps<{ programId: number; version: number; code: string; machine: Machine; defaultName: string }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'take', code: string, path: string): void }>();

const filename = ref(props.defaultName);
const directory = ref('');
const browsing = ref(false);
const check = ref<SendCheck | null>(null);
const checking = ref(false);
const sending = ref(false);
const error = ref('');
const done = ref<Transfer | null>(null);
const history = ref<Transfer[]>([]);
const showDiff = ref(false);

let timer: ReturnType<typeof setTimeout> | undefined;
async function runCheck() {
  if (!filename.value.trim()) return;
  checking.value = true;
  error.value = '';
  check.value = null;
  try {
    check.value = await apiService.checkSend(props.programId, { machine_id: props.machine.id, directory: directory.value, filename: filename.value.trim() });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    checking.value = false;
  }
}
watch([filename, directory], () => {
  clearTimeout(timer);
  timer = setTimeout(runCheck, 500);
});
onMounted(async () => {
  runCheck();
  history.value = (await apiService.getTransfers(props.programId).catch(() => [])).slice(0, 5);
});

/** Was der Knopf macht und wie dringend gewarnt wird */
const state = computed<'new' | 'same' | 'older' | 'foreign' | null>(() => {
  const c = check.value;
  if (!c) return null;
  if (!c.exists) return 'new';
  if (c.identical) return 'same';
  return c.version_match ? 'older' : 'foreign';
});

async function send() {
  if (!check.value) return;
  sending.value = true;
  error.value = '';
  try {
    done.value = await apiService.sendProgram(props.programId, {
      machine_id: props.machine.id, directory: directory.value, filename: filename.value.trim(),
      overwrite: check.value.exists, profile_id: lastProfileId(),
    });
  } catch (e) {
    error.value = errorMessage(e);
    runCheck();
  } finally {
    sending.value = false;
  }
}
function pickDir(path: string) {
  directory.value = path;
  browsing.value = false;
}
</script>

<template>
  <Modal :title="`An ${machine.name} senden`" width="max-w-2xl" @close="emit('close')">
    <div v-if="done" class="space-y-2">
      <p class="flex items-center gap-2 text-emerald-700 font-semibold"><CheckCircle2 class="h-5 w-5" /> Version {{ done.version }} gesendet.</p>
      <p class="text-sm text-slate-600">Liegt an der Steuerung als <span class="font-mono">{{ done.path }}</span> ({{ formatSize(done.size) }}).</p>
    </div>
    <form v-else class="space-y-3" @submit.prevent="send">
      <div class="grid sm:grid-cols-6 gap-3">
        <label class="sm:col-span-3"><span class="label">Dateiname an der Maschine</span><input v-model="filename" class="input font-mono" /></label>
        <label class="sm:col-span-3">
          <span class="label">Ordner</span>
          <div class="flex gap-1">
            <input v-model.trim="directory" class="input font-mono" placeholder="Programmordner (Einstellung der Maschine)" />
            <button type="button" class="btn-secondary !px-2" title="Ordner an der Steuerung wählen" @click="browsing = !browsing"><FolderSearch class="h-4 w-4" /></button>
          </div>
        </label>
      </div>
      <FtpBrowser v-if="browsing" :machine-id="machine.id" mode="dir" :start="directory" :extension="machine.file_extension" @pick="pickDir" />

      <div class="rounded-lg border px-3 py-2 text-sm" :class="state === 'foreign' ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'">
        <p v-if="checking" class="text-slate-500">Prüfe an der Steuerung …</p>
        <p v-else-if="error" class="text-rose-700">{{ error }}</p>
        <template v-else-if="check">
          <p class="font-mono text-xs text-slate-500 mb-1">{{ check.path }}</p>
          <p v-if="state === 'new'">Neue Datei – an der Maschine gibt es sie noch nicht.</p>
          <p v-else-if="state === 'same'" class="text-emerald-700">Liegt an der Maschine schon genau so (Version {{ version }}). Senden ist nicht nötig.</p>
          <p v-else-if="state === 'older'">An der Maschine liegt der Stand von <b>Version {{ check.version_match }}</b> – wird durch Version {{ version }} ersetzt.</p>
          <template v-else>
            <p class="flex items-start gap-1.5 text-amber-900">
              <AlertTriangle class="h-4 w-4 mt-0.5 shrink-0" />
              <span>Die Datei an der Maschine stimmt mit keiner Version hier überein – vermutlich wurde sie <b>an der Steuerung geändert</b>.
                Beim Senden gehen diese Änderungen verloren.</span>
            </p>
            <div class="flex flex-wrap gap-2 mt-2">
              <button type="button" class="btn-secondary !py-1 !text-xs" @click="showDiff = !showDiff">{{ showDiff ? 'Vergleich ausblenden' : 'Unterschiede ansehen' }}</button>
              <button type="button" class="btn-secondary !py-1 !text-xs" @click="emit('take', check.machine_code ?? '', check.path)">Stand der Maschine in den Editor holen</button>
            </div>
          </template>
          <p v-if="check.exists" class="text-xs text-slate-500 mt-1">
            An der Maschine: {{ formatSize(check.size) }}<template v-if="check.modified">, geändert {{ formatDateTime(check.modified) }}</template>
          </p>
          <CodeDiff v-if="showDiff && check.machine_code" class="mt-2" :old="check.machine_code" :new="code" old-label="an der Maschine" :new-label="`in Version ${version}`" />
        </template>
      </div>

      <div v-if="history.length" class="text-xs text-slate-500">
        <span class="label">Zuletzt</span>
        <ul>
          <li v-for="t in history" :key="t.id">
            {{ formatDateTime(t.at) }} · {{ t.direction === 'send' ? `v${t.version} gesendet an` : 'geholt von' }} {{ t.machine_name }}
            · <span class="font-mono">{{ t.path }}</span><template v-if="t.by"> · {{ t.by.short }}</template>
          </li>
        </ul>
      </div>
    </form>
    <template #footer>
      <button class="btn-secondary" @click="emit('close')">{{ done ? 'Schließen' : 'Abbrechen' }}</button>
      <button
        v-if="!done" class="btn-primary" :class="{ '!bg-amber-600 hover:!bg-amber-700': state === 'foreign' }"
        :disabled="!check || checking || sending || !filename.trim()" @click="send"
      >
        <Send class="h-4 w-4" /> {{ sending ? 'Sende …' : state === 'new' ? 'Senden' : state === 'same' ? 'Trotzdem senden' : 'Überschreiben' }}
      </button>
    </template>
  </Modal>
</template>
