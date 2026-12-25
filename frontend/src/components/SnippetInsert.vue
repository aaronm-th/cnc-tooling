<script setup lang="ts">
// Baustein mit Platzhaltern einfügen: Werte abfragen, Vorschau zeigen
import { computed, onMounted, reactive, ref } from 'vue';
import { CornerDownLeft } from 'lucide-vue-next';
import Modal from './Modal.vue';
import { fillSnippetResult, isToolPlaceholder, placeholders, toolSuggestions } from '../lib/gcode/snippets';
import type { MachineCode } from '../lib/gcode/machine';
import type { Snippet, ToolSlot } from '../types';

const props = defineProps<{ snippet: Snippet; tooling: ToolSlot[]; lathe: boolean; codes: MachineCode[] }>();
const emit = defineEmits<{ (e: 'insert', code: string): void; (e: 'close'): void }>();

const fields = placeholders(props.snippet.code);
const values = reactive<Record<string, string>>(Object.fromEntries(fields.map((p) => [p.name, p.value])));
const touched = reactive<Record<string, boolean>>({});
const filled = computed(() => fillSnippetResult(props.snippet.code, values, props.codes));
const result = computed(() => filled.value.code);
function insert() {
  if (!filled.value.error) emit('insert', result.value);
}
const first = ref<HTMLInputElement[] | null>(null);

const suggestions = Object.fromEntries(fields.filter(isToolPlaceholder).map((p) => [p.name, toolSuggestions(p.value, props.tooling, props.lathe)]));
// Werkzeug gewählt -> „Bezeichnung“ mit dem Namen aus dem Rüstplan füllen, solange sie nicht selbst geändert wurde
const nameField = fields.find((p) => /^(bezeichnung|werkzeugname|name)$/i.test(p.name));
function onInput(name: string) {
  touched[name] = true;
  const s = suggestions[name]?.find((x) => x.value.toUpperCase() === values[name].trim().toUpperCase());
  if (s?.label && nameField && !touched[nameField.name]) values[nameField.name] = s.label.toUpperCase();
}

onMounted(() => {
  const el = first.value?.[0];
  el?.focus();
  el?.select();
});
</script>

<template>
  <Modal :title="snippet.name" width="max-w-2xl" @close="emit('close')">
    <p v-if="snippet.description" class="text-sm text-slate-500 -mt-1 mb-3">{{ snippet.description }}</p>
    <form class="grid sm:grid-cols-2 gap-x-3 gap-y-2" @submit.prevent="insert">
      <label v-for="p in fields" :key="p.name">
        <span class="label !normal-case">{{ p.name }}</span>
        <input
          ref="first" v-model="values[p.name]" class="input font-mono" :placeholder="p.value" :list="suggestions[p.name]?.length ? `sn-${p.name}` : undefined"
          autocomplete="off" @input="onInput(p.name)"
        />
        <datalist v-if="suggestions[p.name]?.length" :id="`sn-${p.name}`">
          <option v-for="s in suggestions[p.name]" :key="s.value" :value="s.value">{{ s.label }}</option>
        </datalist>
      </label>
      <button type="submit" class="hidden"></button>
    </form>
    <div class="mt-3">
      <span class="label">Wird eingefügt</span>
      <p v-if="filled.error" class="text-sm text-rose-700 mb-1">{{ filled.error }}</p>
      <pre class="bg-slate-900 text-slate-100 rounded-lg p-2.5 text-xs overflow-x-auto max-h-64">{{ result }}</pre>
      <p class="text-[11px] text-slate-400 mt-1">Ganze Zahlen bekommen den Dezimalpunkt, wenn die Vorgabe einen hat (52 → 52.). Leere Felder nehmen die Vorgabe.</p>
    </div>
    <template #footer>
      <button class="btn-secondary" @click="emit('close')">Abbrechen</button>
      <button class="btn-primary" :disabled="!!filled.error" @click="insert"><CornerDownLeft class="h-4 w-4" /> Einfügen</button>
    </template>
  </Modal>
</template>
