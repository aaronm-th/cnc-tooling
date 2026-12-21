<script setup lang="ts">
// Baustein anlegen/bearbeiten – auf der Seite „Bausteine“ und im Editor („Markierung als Baustein speichern“)
import { computed, reactive, ref } from 'vue';
import { Braces, Check, Cpu } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { apiService, errorMessage } from '../services/api';
import { loadSnippets, session } from '../stores/session';
import { SNIPPET_GROUPS, SNIPPET_KINDS, checkSnippetCode, fillSnippet, placeholders } from '../lib/gcode/snippets';
import { EFFECTS } from '../lib/gcode/machine';
import type { Snippet, SnippetData } from '../types';

const props = defineProps<{ snippet: SnippetData & { id?: number } }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', s: Snippet): void }>();

const form = reactive({ ...props.snippet });
const error = ref('');
const saving = ref(false);
const area = ref<HTMLTextAreaElement | null>(null);

const machines = computed(() => session.machines.filter((m) => !form.kind || m.kind === form.kind));
const found = computed(() => placeholders(form.code));
const problem = computed(() => checkSnippetCode(form.code));
const preview = computed(() => (problem.value ? '' : fillSnippet(form.code, {}, session.machines.find((m) => m.id === form.machine_id)?.codes ?? [])));
// Maschinencodes, die als {@…} sinnvoll sind (M-/G-Funktionen mit Wirkung)
const effects = Object.entries(EFFECTS).filter(([k]) => !['builtin', 'info', 'ignore'].includes(k));

/** Text an der Cursorposition einsetzen; markierter Text wird zur Vorgabe */
function insert(make: (selected: string) => string) {
  const el = area.value;
  if (!el) return;
  const a = el.selectionStart, b = el.selectionEnd;
  const text = make(form.code.slice(a, b));
  form.code = form.code.slice(0, a) + text + form.code.slice(b);
  requestAnimationFrame(() => {
    el.focus();
    // Bezeichnung markieren, damit man sie gleich überschreiben kann
    const start = a + 1, end = a + 1 + (text.indexOf(':') > 0 ? text.indexOf(':') - 1 : text.length - 2);
    el.setSelectionRange(start, end);
  });
}
const addPlaceholder = () => insert((sel) => `{Bezeichnung${sel ? ':' + sel : ''}}`);
const effect = ref('');
function addEffect() {
  if (!effect.value) return;
  const e = effect.value;
  effect.value = '';
  insert(() => `{@${e}}`);
}

async function save() {
  error.value = '';
  if (!form.name.trim()) return void (error.value = 'Bitte eine Bezeichnung eingeben.');
  if (!form.code.trim()) return void (error.value = 'Bitte Code eintragen.');
  if (problem.value) return void (error.value = problem.value);
  saving.value = true;
  try {
    const { id, ...data } = form;
    const s = id ? await apiService.updateSnippet(id, data) : await apiService.createSnippet(data);
    await loadSnippets(true);
    emit('saved', s);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Modal :title="form.id ? 'Baustein bearbeiten' : 'Neuer Baustein'" width="max-w-3xl" @close="emit('close')">
    <form class="grid sm:grid-cols-6 gap-3" @submit.prevent="save">
      <label class="sm:col-span-4"><span class="label">Bezeichnung *</span><input v-model="form.name" class="input" maxlength="100" required autofocus placeholder="z. B. Rückzug auf Wechselpunkt" /></label>
      <label class="sm:col-span-2">
        <span class="label">Gruppe</span>
        <select v-model="form.group" class="input"><option v-for="g in SNIPPET_GROUPS" :key="g.id" :value="g.id">{{ g.label }}</option></select>
      </label>
      <label class="sm:col-span-2">
        <span class="label">Für</span>
        <select v-model="form.kind" class="input" @change="form.machine_id = null"><option v-for="k in SNIPPET_KINDS" :key="k.id" :value="k.id">{{ k.label }}</option></select>
      </label>
      <label class="sm:col-span-2">
        <span class="label">Nur für Maschine</span>
        <select v-model="form.machine_id" class="input">
          <option :value="null">– alle –</option>
          <option v-for="m in machines" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
      </label>
      <label class="sm:col-span-2 flex items-center gap-2 text-sm text-slate-700 sm:pt-5">
        <input v-model="form.needs_live" type="checkbox" class="h-4 w-4" /> nur mit angetriebenen Werkzeugen / C-Achse
      </label>
      <label class="sm:col-span-6"><span class="label">Beschreibung</span><input v-model="form.description" class="input" maxlength="300" placeholder="optional – erscheint im Menü und beim Einfügen" /></label>

      <div class="sm:col-span-6">
        <div class="flex flex-wrap items-end gap-2 mb-1">
          <span class="label !mb-0 mr-auto">Code *</span>
          <button type="button" class="btn-secondary !py-1 !text-xs" title="Platzhalter an der Cursorposition einfügen – markierter Text wird zur Vorgabe" @click="addPlaceholder">
            <Braces class="h-3.5 w-3.5" /> Platzhalter
          </button>
          <div class="flex items-center gap-1">
            <Cpu class="h-3.5 w-3.5 text-slate-400" />
            <select v-model="effect" class="input !w-auto !py-1 !text-xs" title="M-/G-Code aus der Code-Tabelle der jeweiligen Maschine einsetzen" @change="addEffect">
              <option value="">Maschinencode …</option>
              <option v-for="[k, label] in effects" :key="k" :value="k">{{ label }}</option>
            </select>
          </div>
        </div>
        <textarea ref="area" v-model="form.code" rows="10" class="input font-mono !text-[13px] leading-snug" spellcheck="false" placeholder="G00 X{Anfahren Ø:52.} Z{Anfahren Z:2.}"></textarea>
        <p class="text-[11px] text-slate-500 mt-1">
          <code class="bg-slate-100 px-1 rounded">{Bezeichnung:Vorgabe}</code> wird beim Einfügen abgefragt (gleiche Bezeichnung = gleicher Wert),
          <code class="bg-slate-100 px-1 rounded">{@wirkung}</code> kommt aus der Code-Tabelle der Maschine.
        </p>
        <p v-if="problem" class="text-xs text-rose-700 mt-1">{{ problem }}</p>
        <div v-else-if="found.length" class="flex flex-wrap gap-1 mt-1.5">
          <span v-for="p in found" :key="p.name" class="chip !text-[11px] bg-sky-50 border-sky-200 text-sky-800">{{ p.name }}<template v-if="p.value"> = {{ p.value }}</template></span>
        </div>
      </div>
      <div v-if="preview && (found.length || form.code.includes('{@'))" class="sm:col-span-6">
        <span class="label">Vorschau mit Vorgaben</span>
        <pre class="bg-slate-900 text-slate-100 rounded-lg p-2.5 text-xs overflow-x-auto">{{ preview }}</pre>
      </div>
      <button type="submit" class="hidden"></button>
    </form>
    <template #footer>
      <span v-if="error" class="text-sm text-rose-700 mr-auto self-center">{{ error }}</span>
      <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
      <button class="btn-primary" :disabled="saving" @click="save"><Check class="h-4 w-4" /> Speichern</button>
    </template>
  </Modal>
</template>
