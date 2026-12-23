<script setup lang="ts">
// Zahlenfeld, das 0 als leer anzeigt (damit der Platzhalter sichtbar ist) und leer als 0 zurückgibt
defineProps<{ placeholder?: string; title?: string }>();
const model = defineModel<number>({ required: true });
function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  model.value = v === '' ? 0 : Number(v) || 0;
}
</script>

<template>
  <input :value="model ? model : ''" type="number" step="any" min="0" inputmode="decimal"
    class="input [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" :placeholder="placeholder" :title="title" @input="onInput" />
</template>
