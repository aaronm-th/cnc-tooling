<script setup lang="ts">
// Baustein anlegen/bearbeiten – auf der Seite „Bausteine“ und im Editor („Markierung als Baustein speichern“)
import { computed, reactive, ref } from 'vue';
import { Check, TextCursorInput } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { apiService, errorMessage } from '../services/api';
import { loadSnippets, session } from '../stores/session';
import { SNIPPET_GROUPS, SNIPPET_KINDS, fieldCount as countFields } from '../lib/gcode/snippets';
import type { Snippet, SnippetData } from '../types';

const props = defineProps<{ snippet: SnippetData & { id?: number } }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', s: Snippet): void }>();

const form = reactive({ ...props.snippet, machine_ids: [...props.snippet.machine_ids] });
const error = ref('');
const saving = ref(false);
const area = ref<HTMLTextAreaElement | null>(null);

const machines = computed(() => session.machines.filter((m) => !form.kind || m.kind === form.kind));
const allMachines = computed({
  get: () => !form.machine_ids.length,
  set: (all: boolean) => { if (all) form.machine_ids = []; },
});
function toggleMachine(id: number) {
  const i = form.machine_ids.indexOf(id);
  if (i >= 0) form.machine_ids.splice(i, 1);
  else form.machine_ids.push(id);
}
// Andere Maschinenart gewählt: nicht mehr passende Maschinen abwählen
function onKind() {
  form.machine_ids = form.machine_ids.filter((id) => machines.value.some((m) => m.id === id));
}
/** Stelle direkt hinter dem eben eingefügten „??“ – solange gesetzt, wird nach einer Notiz gefragt */
const noteAt = ref<number | null>(null);
const noteText = ref('');
const noteInput = ref<HTMLInputElement | null>(null);
/** Markierte Zahl (oder Cursorstelle) durch ein Eingabefeld „??“ ersetzen, dann optional nach einer Notiz fragen */
function addField() {
  const el = area.value;
  if (!el) return;
  finishNote();
  const a = el.selectionStart, b = el.selectionEnd;
  form.code = form.code.slice(0, a) + '??' + form.code.slice(b);
  noteAt.value = a + 2;
  noteText.value = '';
  requestAnimationFrame(() => {
    el.setSelectionRange(a, a + 2); // eingefügtes Feld sichtbar markiert lassen
    noteInput.value?.focus();
  });
}
/** Notiz übernehmen (leer = keine) und zurück in den Code hinter das Feld */
function finishNote(refocus = false) {
  const at = noteAt.value;
  if (at === null) return;
  noteAt.value = null;
  const note = noteText.value.replace(/[\]\n]/g, ' ').trim();
  let end = at;
  if (note && form.code.slice(at - 2, at) === '??') {
    form.code = form.code.slice(0, at) + `[${note}]` + form.code.slice(at);
    end = at + note.length + 2;
  }
  if (refocus) {
    requestAnimationFrame(() => {
      area.value?.focus();
      area.value?.setSelectionRange(end, end);
    });
  }
}
const fieldCount = computed(() => countFields(form.code));

async function save() {
  error.value = '';
  if (!form.name.trim()) return void (error.value = 'Bitte eine Bezeichnung eingeben.');
  if (!form.code.trim()) return void (error.value = 'Bitte Code eintragen.');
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
        <select v-model="form.kind" class="input" @change="onKind"><option v-for="k in SNIPPET_KINDS" :key="k.id" :value="k.id">{{ k.label }}</option></select>
      </label>
      <label class="sm:col-span-4 flex items-center gap-2 text-sm text-slate-700 sm:pt-5">
        <input v-model="form.needs_live" type="checkbox" class="h-4 w-4" /> nur mit angetriebenen Werkzeugen / C-Achse
      </label>
      <div class="sm:col-span-6">
        <span class="label">Maschinen, die den Baustein verwenden dürfen</span>
        <div class="flex flex-wrap gap-1.5">
          <label class="machine-pick" :class="{ on: allMachines }">
            <input v-model="allMachines" type="checkbox" class="sr-only" /> Alle{{ form.kind ? (form.kind === 'lathe' ? ' Drehmaschinen' : ' Fräsmaschinen') : '' }}
          </label>
          <label v-for="m in machines" :key="m.id" class="machine-pick" :class="{ on: form.machine_ids.includes(m.id) }">
            <input type="checkbox" class="sr-only" :checked="form.machine_ids.includes(m.id)" @change="toggleMachine(m.id)" />
            <span class="h-2 w-2 rounded-full shrink-0" :style="{ background: m.color || '#94a3b8' }"></span> {{ m.name }}
          </label>
          <span v-if="!machines.length" class="text-xs text-slate-400 self-center">Noch keine passenden Maschinen angelegt.</span>
        </div>
        <p class="text-[11px] text-slate-400 mt-1">„Alle“ gilt auch für Maschinen, die später dazukommen. Einzelne Maschinen anklicken, um den Baustein auf diese zu beschränken.</p>
      </div>
      <label class="sm:col-span-6"><span class="label">Beschreibung</span><input v-model="form.description" class="input" maxlength="300" placeholder="optional – erscheint im Menü und beim Einfügen" /></label>

      <div class="sm:col-span-6">
        <div class="flex flex-wrap items-end gap-2 mb-1">
          <span class="label !mb-0 mr-auto">Code *</span>
          <button
            type="button" class="btn-secondary !py-1 !text-xs"
            title="Markierte Zahl durch ein Eingabefeld ?? ersetzen – beim Einfügen ins Programm springt man mit Tab von Feld zu Feld"
            @mousedown.prevent @click="addField"
          ><TextCursorInput class="h-3.5 w-3.5" /> Eingabefeld ??</button>
        </div>
        <div v-if="noteAt !== null" class="flex flex-wrap items-center gap-2 mb-1.5 px-2 py-1.5 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-900">
          <span class="font-medium">Eingabefeld eingefügt.</span>
          <span>Notiz dazu (optional):</span>
          <input
            ref="noteInput" v-model="noteText" class="input !w-56 !py-1 !text-xs" maxlength="80" placeholder="z. B. Bohrtiefe"
            @keydown.enter.prevent="finishNote(true)" @keydown.esc.prevent.stop="noteText = ''; finishNote(true)" @blur="finishNote()"
          />
          <span class="text-amber-700">Enter übernimmt · Esc ohne Notiz</span>
        </div>
        <textarea ref="area" v-model="form.code" rows="10" class="input font-mono !text-[13px] leading-snug" spellcheck="false" placeholder="Code einfach hineinkopieren, z. B.&#10;G00 X52. Z2.&#10;G01 Z-20. F0.2"></textarea>
        <div class="text-[11px] text-slate-500 mt-1 space-y-0.5">
          <p>
            Code einfach hineinkopieren – beim Verwenden ändert man die Zahlen im Programm von Hand.
            Oder Zahlen, die jedes Mal anders sind, durch <code class="bg-amber-100 px-1 rounded">??</code> ersetzen (Zahl markieren, „Eingabefeld ??“):
            beim Einfügen ist das erste Feld markiert, mit <kbd class="px-1 border rounded bg-white">Tab</kbd> geht es zum nächsten.
            Nach dem Klick lässt sich eine Notiz zum Feld eintragen; sie steht als <code class="bg-amber-100 px-1 rounded">Z??[Bohrtiefe]</code> im Code
            und erscheint beim Einfügen am Feld – ins Programm kommt nur <code class="bg-amber-100 px-1 rounded">??</code>.
            <span v-if="fieldCount" class="text-amber-700 font-medium">{{ fieldCount }} Eingabefeld{{ fieldCount === 1 ? '' : 'er' }}.</span>
          </p>
        </div>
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

<style scoped>
@reference "../index.css";
.machine-pick {
  @apply flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-300 bg-white text-sm text-slate-600 cursor-pointer select-none hover:border-sky-400 transition;
}
.machine-pick.on {
  @apply bg-sky-600 border-sky-600 text-white;
}
.machine-pick:has(input:focus-visible) {
  @apply ring-2 ring-sky-300;
}
</style>
