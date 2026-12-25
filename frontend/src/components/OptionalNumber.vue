<script setup lang="ts">
// Zahlenfeld, das 0 als leer anzeigt und leer als 0 zurückgibt; als Pflichtfeld muss ein Wert > 0 eingetragen werden
defineProps<{ required?: boolean }>();
const model = defineModel<number>({ required: true });
function onInput(e: Event) {
  const v = (e.target as HTMLInputElement).value;
  model.value = v === '' ? 0 : Number(v) || 0;
}
</script>

<template>
  <input
    :value="model ? model : ''" type="number" step="any" :min="required ? 0.001 : 0" :required="required" inputmode="decimal"
    class="input [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
    @input="onInput"
  />
</template>
