<script setup lang="ts">
// Programm per FTP an die Steuerung senden. Zwei Schritte: prüfen, was an der Maschine liegt (gleiche und ähnliche
// Dateien), dann ausdrücklich bestätigen – erst danach wird übertragen.
import { computed, onMounted, ref, watch } from 'vue';
import { AlertTriangle, ArrowLeft, CheckCircle2, FolderSearch, Send, ShieldAlert } from 'lucide-vue-next';
import Modal from '../Modal.vue';
import CodeDiff from './CodeDiff.vue';
import FtpBrowser from './FtpBrowser.vue';
import { apiService, errorMessage } from '../../services/api';
import { lastProfileId } from '../../stores/session';
import { STATUS, formatDateTime, formatSize } from '../../utils';
import type { Machine, ProgramStatus, SendCheck, SimilarFile, Transfer } from '../../types';

const props = defineProps<{
  programId: number; version: number; code: string; machine: Machine; defaultName: string;
  number: string; name: string; status: ProgramStatus;
  /** Fehler der Prüfung im Editor (Simulation) */
  errors: number;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'take', code: string, path: string): void }>();

const step = ref<'prepare' | 'confirm' | 'done'>('prepare');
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
const acknowledged = ref(false);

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

const programLabel = computed(() => [props.number ? `O${props.number}` : '', props.name].filter(Boolean).join(' – '));
const archived = computed(() => props.status === 'archived');

/** Was an der Maschine mit genau diesem Namen liegt */
const state = computed<'new' | 'same' | 'older' | 'foreign' | null>(() => {
  const c = check.value;
  if (!c) return null;
  if (!c.exists) return 'new';
  if (c.identical) return 'same';
  return c.version_match ? 'older' : 'foreign';
});
const similar = computed(() => check.value?.similar ?? []);
function similarText(s: SimilarFile) {
  const why = s.reason === 'number' ? `trägt im Programmkopf ebenfalls O${props.number}` : 'gleicher Name, nur andere Schreibweise oder Endung';
  const what = s.identical ? `identisch mit Version ${props.version}` : s.version_match ? `Stand von Version ${s.version_match}` : 'entspricht keiner Version hier';
  return `${why} · ${what}`;
}
function useName(s: SimilarFile) {
  filename.value = s.name;
  directory.value = s.path.slice(0, s.path.length - s.name.length - 1) || '/';
}

/** Hinweise im Bestätigungsfenster – „danger“ wird rot hervorgehoben */
const warnings = computed(() => {
  const w: { level: 'danger' | 'warn' | 'info'; text: string }[] = [];
  if (props.status !== 'released') {
    w.push({ level: 'danger', text: `Das Programm ist nicht freigegeben (Status „${STATUS[props.status].label}“). Nur nach Rücksprache und mit besonderer Vorsicht an der Maschine verwenden.` });
  }
  // Dateiname mit anderer O-Nummer als das Programm (O1002.nc für O1001) – Verwechslung an der Steuerung
  const key = filename.value.trim().replace(/\.[^.]*$/, '').toUpperCase().match(/^O?0*(\d+)$/)?.[1];
  const own = props.number.replace(/^0+/, '');
  if (key && own && key !== own) {
    w.push({ level: 'danger', text: `Der Dateiname „${filename.value.trim()}“ passt nicht zur Programmnummer O${props.number} im Programm. Die Steuerung kann das Programm unter der falschen Nummer führen.` });
  }
  if (props.errors) w.push({ level: 'danger', text: `Die Prüfung im Editor meldet ${props.errors} Fehler. Vor dem Senden ansehen und beheben.` });
  if (state.value === 'foreign') w.push({ level: 'danger', text: 'Die vorhandene Datei an der Maschine wurde dort vermutlich geändert. Diese Änderungen gehen beim Überschreiben verloren.' });
  else if (state.value === 'older') w.push({ level: 'warn', text: `Die vorhandene Datei (Stand Version ${check.value!.version_match}) wird ersetzt.` });
  else if (state.value === 'same') w.push({ level: 'info', text: 'An der Maschine liegt bereits genau dieser Stand – die Datei wird unverändert neu geschrieben.' });
  if (similar.value.length) {
    w.push({ level: 'warn', text: `An der Maschine liegen ${similar.value.length === 1 ? 'eine weitere Datei' : `${similar.value.length} weitere Dateien`} zu diesem Programm (${similar.value.map((s) => s.name).join(', ')}). Sie bleiben erhalten – an der Steuerung unbedingt die richtige anwählen, besser die überzählige dort löschen.` });
  }
  if (check.value && !check.value.scan_complete) w.push({ level: 'info', text: 'Der Ordner enthält viele Dateien; nicht alle wurden auf die gleiche O-Nummer geprüft.' });
  return w;
});
const risky = computed(() => warnings.value.some((w) => w.level === 'danger'));

function toConfirm() {
  acknowledged.value = false;
  step.value = 'confirm';
}
async function send() {
  if (!check.value || !acknowledged.value) return;
  sending.value = true;
  error.value = '';
  try {
    done.value = await apiService.sendProgram(props.programId, {
      machine_id: props.machine.id, directory: directory.value, filename: filename.value.trim(),
      overwrite: check.value.exists, confirmed: true, profile_id: lastProfileId(),
    });
    step.value = 'done';
  } catch (e) {
    error.value = errorMessage(e);
    step.value = 'prepare';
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
  <Modal :title="step === 'confirm' ? `Übertragung an ${machine.name} bestätigen` : `An ${machine.name} senden`" width="max-w-2xl" @close="emit('close')">
    <!-- 3. Fertig -->
    <div v-if="step === 'done' && done" class="space-y-2">
      <p class="flex items-center gap-2 text-emerald-700 font-semibold"><CheckCircle2 class="h-5 w-5" /> Version {{ done.version }} übertragen.</p>
      <p class="text-sm text-slate-600">Liegt an der Steuerung als <span class="font-mono">{{ done.path }}</span> ({{ formatSize(done.size) }}).</p>
      <p class="text-sm text-slate-600">An der Maschine dieses Programm anwählen und vor dem Start Programmnummer, Werkzeuge und Korrekturen prüfen.</p>
    </div>

    <!-- 2. Bestätigen -->
    <div v-else-if="step === 'confirm' && check" class="space-y-3 text-sm">
      <table class="w-full">
        <tbody class="[&_th]:text-left [&_th]:font-normal [&_th]:text-slate-500 [&_th]:pr-3 [&_th]:py-0.5 [&_th]:align-top [&_th]:whitespace-nowrap">
          <tr><th>Maschine</th><td class="font-semibold">{{ machine.name }}</td></tr>
          <tr><th>Programm</th><td>{{ programLabel }} · <b>Version {{ version }}</b> · {{ STATUS[status].label }}</td></tr>
          <tr><th>Datei an der Steuerung</th><td class="font-mono">{{ check.path }}</td></tr>
          <tr>
            <th>Vorgang</th>
            <td :class="check.exists ? 'text-amber-800 font-semibold' : ''">{{ check.exists ? 'Vorhandene Datei wird überschrieben' : 'Neue Datei wird angelegt' }}</td>
          </tr>
        </tbody>
      </table>

      <ul v-if="warnings.length" class="space-y-1.5">
        <li
          v-for="(w, i) in warnings" :key="i" class="flex items-start gap-2 rounded px-2.5 py-1.5 border"
          :class="w.level === 'danger' ? 'bg-rose-50 border-rose-200 text-rose-900' : w.level === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'"
        >
          <ShieldAlert v-if="w.level === 'danger'" class="h-4 w-4 mt-0.5 shrink-0" /><AlertTriangle v-else class="h-4 w-4 mt-0.5 shrink-0" />
          <span>{{ w.text }}</span>
        </li>
      </ul>

      <div class="rounded-lg border border-slate-300 bg-white px-3 py-2.5">
        <p class="mb-1.5">
          Mit dem Bestätigen wird <b>Version {{ version }}</b> von <b>{{ programLabel }}</b> in den Programmspeicher der Maschine
          <b>{{ machine.name }}</b> geschrieben<template v-if="check.exists"> – die dort vorhandene Datei wird dabei ersetzt und lässt sich
          an der Steuerung nicht wiederherstellen</template>.
        </p>
        <p class="font-semibold mb-1">Vor dem Start an der Maschine:</p>
        <ul class="list-disc pl-5 space-y-0.5 text-slate-700">
          <li>Das richtige Programm anwählen – Programmnummer und Kopfzeile mit dieser Version vergleichen.</li>
          <li>Rüstplan abgleichen: Werkzeuge auf den richtigen Plätzen, Korrekturwerte (Länge/Radius bzw. Geometrie/Verschleiß) eingetragen.</li>
          <li>Nullpunkt, Spannmittel, Rohteil und Ausspannlänge kontrollieren.</li>
          <li>Erster Lauf mit reduziertem Eilgang und Vorschub (Override), im Einzelsatz oder Probelauf – Hand an NOT-HALT bzw. Vorschub-Halt.</li>
        </ul>
        <p class="text-xs text-slate-500 mt-1.5">
          Die Simulation und die Prüfung in der App ersetzen das Einfahren an der Maschine nicht: Korrekturwerte, Nullpunkte,
          Spannmittel und Parameter der Steuerung kennt die App nicht.
        </p>
      </div>

      <label class="flex items-start gap-2 cursor-pointer select-none rounded-lg px-2.5 py-2" :class="acknowledged ? 'bg-emerald-50' : 'bg-slate-100'">
        <input v-model="acknowledged" type="checkbox" class="mt-0.5" />
        <span>Ich habe Maschine, Datei und Version geprüft und kontrolliere das Programm an der Maschine, bevor ich es starte.</span>
      </label>
      <p v-if="error" class="text-rose-700">{{ error }}</p>
    </div>

    <!-- 1. Ziel wählen und prüfen -->
    <form v-else class="space-y-3" @submit.prevent="check && !archived && toConfirm()">
      <p v-if="archived" class="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
        Archivierte Programme werden nicht an Maschinen gesendet. Zum Senden den Status zuerst ändern.
      </p>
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
        <p v-if="checking" class="text-slate-500">Prüfe den Ordner an der Steuerung …</p>
        <p v-else-if="error" class="text-rose-700">{{ error }}</p>
        <template v-else-if="check">
          <p class="font-mono text-xs text-slate-500 mb-1">{{ check.path }}</p>
          <p v-if="state === 'new'">Neue Datei – an der Maschine gibt es sie unter diesem Namen noch nicht.</p>
          <p v-else-if="state === 'same'" class="text-emerald-700">Liegt an der Maschine schon genau so (Version {{ version }}). Senden ist nicht nötig.</p>
          <p v-else-if="state === 'older'">An der Maschine liegt der Stand von <b>Version {{ check.version_match }}</b> – würde durch Version {{ version }} ersetzt.</p>
          <template v-else>
            <p class="flex items-start gap-1.5 text-amber-900">
              <AlertTriangle class="h-4 w-4 mt-0.5 shrink-0" />
              <span>Die Datei an der Maschine stimmt mit keiner Version hier überein – vermutlich wurde sie <b>an der Steuerung geändert</b>.
                Beim Überschreiben gehen diese Änderungen verloren.</span>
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

      <div v-if="similar.length" class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
        <p class="flex items-start gap-1.5 text-amber-900 font-semibold">
          <AlertTriangle class="h-4 w-4 mt-0.5 shrink-0" />
          An der Maschine {{ similar.length === 1 ? 'liegt eine ähnliche Datei' : `liegen ${similar.length} ähnliche Dateien` }} zu diesem Programm:
        </p>
        <ul class="mt-1 space-y-1">
          <li v-for="s in similar" :key="s.path" class="flex flex-wrap items-center gap-x-2">
            <span class="font-mono">{{ s.name }}</span>
            <span class="text-xs text-amber-900/80">{{ similarText(s) }}</span>
            <button type="button" class="ml-auto text-xs text-sky-700 hover:underline" title="Stattdessen diese Datei überschreiben" @click="useName(s)">Diesen Namen verwenden</button>
          </li>
        </ul>
        <p class="text-xs text-amber-900/80 mt-1">Sonst entstehen zwei Dateien desselben Programms an der Steuerung – Verwechslungsgefahr.</p>
      </div>
      <p v-else-if="check && !check.scan_complete" class="text-xs text-slate-500">Viele Dateien im Ordner – nicht alle wurden auf die gleiche O-Nummer geprüft.</p>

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
      <template v-if="step === 'done'">
        <button class="btn-primary" @click="emit('close')">Schließen</button>
      </template>
      <template v-else-if="step === 'confirm'">
        <button class="btn-secondary mr-auto" :disabled="sending" @click="step = 'prepare'"><ArrowLeft class="h-4 w-4" /> Zurück</button>
        <button class="btn-secondary" :disabled="sending" @click="emit('close')">Abbrechen</button>
        <button
          class="btn-primary" :class="{ '!bg-rose-600 hover:!bg-rose-700': risky, '!bg-amber-600 hover:!bg-amber-700': !risky && check?.exists }"
          :disabled="!acknowledged || sending" @click="send"
        >
          <Send class="h-4 w-4" /> {{ sending ? 'Übertrage …' : `Jetzt an ${machine.name} übertragen` }}
        </button>
      </template>
      <template v-else>
        <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
        <button class="btn-primary" :disabled="!check || checking || !filename.trim() || archived" @click="toConfirm">
          Weiter zur Bestätigung
        </button>
      </template>
    </template>
  </Modal>
</template>
