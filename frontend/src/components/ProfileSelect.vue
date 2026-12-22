<script setup lang="ts">
// Auswahlfeld „Ersteller“/„Bearbeiter“. Die Nutzer (Profile) werden im Django-Admin angelegt.
import { onMounted } from 'vue';
import { lastProfileId, loadProfiles, rememberProfile, session } from '../stores/session';

const model = defineModel<number | null>({ required: true });
const props = withDefaults(defineProps<{ id?: string; label?: string; compact?: boolean }>(), { label: 'Ersteller' });

onMounted(async () => {
  if (!session.profiles.length) await loadProfiles();
  if (model.value == null) model.value = lastProfileId();
});

function onChange(e: Event) {
  const v = Number((e.target as HTMLSelectElement).value) || null;
  model.value = v;
  rememberProfile(v);
}
</script>

<template>
  <div>
    <label v-if="!compact" :for="props.id" class="label">{{ label }}{{ session.profiles.length ? ' *' : '' }}</label>
    <select
      v-if="session.profiles.length" :id="props.id" class="input" :value="model ?? ''" :required="!!session.profiles.length"
      :title="label" @change="onChange"
    >
      <option value="" disabled>– {{ label }} wählen –</option>
      <option v-for="p in session.profiles" :key="p.id" :value="p.id">{{ p.name }} ({{ p.short }})</option>
    </select>
    <p v-else class="text-xs text-slate-500">
      Noch keine Nutzer angelegt – im <a href="/admin/profiles/profile/" target="_blank" class="underline">Admin-Bereich unter „Profile“</a>.
    </p>
  </div>
</template>
