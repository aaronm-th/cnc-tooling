<script setup lang="ts">
// FTP-Zugang einer Maschine einrichten: Adresse, Anmeldung, Programmordner – mit Verbindungstest und Ordnerwahl
import { computed, reactive, ref, watch } from 'vue';
import { Check, FolderSearch, PlugZap, Server } from 'lucide-vue-next';
import FtpBrowser from './FtpBrowser.vue';
import { apiService, errorMessage } from '../../services/api';
import { loadMachines } from '../../stores/session';
import type { FtpSettings, FtpSettingsData } from '../../types';

const props = defineProps<{ machineId: number; extension: string }>();

const form = reactive<FtpSettingsData>({ enabled: false, host: '', port: 21, username: '', directory: '', passive: true, timeout: 10, password: '' });
const hasPassword = ref(false);
const loaded = ref<FtpSettings | null>(null);
const busy = ref(false);
const result = ref<{ ok: boolean; message: string } | null>(null);
const browsing = ref(false);
const savedAt = ref(false);

async function load() {
  result.value = null;
  browsing.value = false;
  try {
    const s = await apiService.getFtp(props.machineId);
    loaded.value = s;
    Object.assign(form, { ...s, password: '' });
    hasPassword.value = s.has_password;
  } catch (e) {
    result.value = { ok: false, message: errorMessage(e) };
  }
}
watch(() => props.machineId, load, { immediate: true });

// leeres Kennwortfeld = gespeichertes behalten
const payload = (): FtpSettingsData => ({ ...form, password: form.password ? form.password : null });
const dirty = computed(() => !!loaded.value && (form.password !== ''
  || (['enabled', 'host', 'port', 'username', 'directory', 'passive', 'timeout'] as const).some((k) => form[k] !== loaded.value![k])));

async function test() {
  busy.value = true;
  result.value = null;
  try {
    result.value = await apiService.testFtp(props.machineId, payload());
  } catch (e) {
    result.value = { ok: false, message: errorMessage(e) };
  } finally {
    busy.value = false;
  }
}
async function save() {
  busy.value = true;
  try {
    const s = await apiService.saveFtp(props.machineId, payload());
    loaded.value = s;
    Object.assign(form, { ...s, password: '' });
    hasPassword.value = s.has_password;
    savedAt.value = true;
    setTimeout(() => (savedAt.value = false), 2000);
    await loadMachines(true); // „An Maschine senden“ im Editor freischalten
  } catch (e) {
    result.value = { ok: false, message: errorMessage(e) };
  } finally {
    busy.value = false;
  }
}
function pickDir(path: string) {
  form.directory = path;
  browsing.value = false;
}
</script>

<template>
  <div class="card p-4 sm:p-5">
    <div class="flex flex-wrap items-center gap-2 mb-1">
      <h2 class="font-bold text-lg mr-auto flex items-center gap-2"><Server class="h-5 w-5 text-slate-400" /> FTP zur Steuerung</h2>
      <label class="inline-flex items-center gap-2 text-sm"><input v-model="form.enabled" type="checkbox" /> Aktiv</label>
    </div>
    <p class="text-xs text-slate-500 mb-3">
      Programme direkt aus dem Editor an die Maschine senden und von ihr holen. Die Zugangsdaten bleiben hier gespeichert und
      kommen nicht in die Maschinen-Datei (Export). Die Verbindung baut der Server auf, auf dem die App läuft – die Maschine muss von dort erreichbar sein.
    </p>
    <form class="grid sm:grid-cols-6 gap-3" @submit.prevent="save">
      <label class="sm:col-span-3"><span class="label">Adresse (IP)</span><input v-model.trim="form.host" class="input font-mono" placeholder="192.168.178.107" /></label>
      <label class="sm:col-span-1"><span class="label">Port</span><input v-model.number="form.port" type="number" min="1" max="65535" class="input" /></label>
      <label class="sm:col-span-2"><span class="label">Zeitlimit (s)</span><input v-model.number="form.timeout" type="number" min="1" max="30" class="input" /></label>
      <label class="sm:col-span-3"><span class="label">Benutzer</span><input v-model.trim="form.username" class="input" autocomplete="off" /></label>
      <label class="sm:col-span-3">
        <span class="label">Kennwort</span>
        <input v-model="form.password" type="password" class="input" autocomplete="new-password" :placeholder="hasPassword ? '•••••• gespeichert – leer lassen zum Behalten' : ''" />
      </label>
      <label class="sm:col-span-5">
        <span class="label">Programmordner an der Steuerung</span>
        <input v-model.trim="form.directory" class="input font-mono" placeholder="leer = Ordner direkt nach der Anmeldung" />
      </label>
      <div class="sm:col-span-1 flex items-end">
        <button type="button" class="btn-secondary w-full" :disabled="!form.host || busy" title="Ordner an der Steuerung durchsehen" @click="browsing = !browsing">
          <FolderSearch class="h-4 w-4" /> Wählen
        </button>
      </div>
      <div v-if="browsing" class="sm:col-span-6">
        <FtpBrowser :machine-id="machineId" mode="dir" :settings="payload()" :start="form.directory" :extension="extension" @pick="pickDir" />
      </div>
      <label class="sm:col-span-6 inline-flex items-center gap-2 text-sm">
        <input v-model="form.passive" type="checkbox" /> Passiver Modus <span class="text-xs text-slate-400">(Standard; nur abschalten, wenn die Steuerung es verlangt – aktiv klappt aus Docker heraus meist nicht)</span>
      </label>
      <div class="sm:col-span-6 flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="!form.host || busy" @click="test"><PlugZap class="h-4 w-4" /> Verbindung testen</button>
        <span v-if="busy" class="text-sm text-slate-500">Bitte warten …</span>
        <span v-else-if="result" class="text-sm" :class="result.ok ? 'text-emerald-700' : 'text-rose-700'">{{ result.message }}</span>
        <button type="submit" class="btn-primary ml-auto" :disabled="busy || !dirty"><Check class="h-4 w-4" /> {{ savedAt ? 'Gespeichert' : 'FTP speichern' }}</button>
      </div>
    </form>
  </div>
</template>
