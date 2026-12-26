<script setup lang="ts">
// Mazatrol-Einrichteblatt zum Ausdrucken (Querformat). Wird nur beim Drucken eingeblendet.
import { computed } from 'vue';
import type { Machine, Program } from '../types';
import { STATUS, formatDateTime, formatDay } from '../utils';
import { columnsFor, rowIsEmpty, shapeColumnsFor, unitDef, unitTitle, type MzKind, type Sheet } from '../lib/mazatrol';

const props = defineProps<{ program: Program; sheet: Sheet; machine: Machine | null; kind: MzKind }>();

const units = computed(() =>
  props.sheet.units.map((u, i) => {
    const def = unitDef(props.kind, u.type);
    const tools = u.tools.filter((r) => !rowIsEmpty(r));
    const shapes = u.shapes.filter((r) => !rowIsEmpty(r));
    return {
      no: i + 1,
      title: unitTitle(props.kind, u, props.sheet.lang),
      params: columnsFor(def.params, [u.params], props.sheet.lang),
      values: u.params,
      toolCols: columnsFor(def.tools, tools, props.sheet.lang),
      shapeCols: shapeColumnsFor(def, shapes, props.sheet.lang),
      tools,
      shapes,
      note: u.note,
      manual: u.type === 'MANUAL',
    };
  }),
);
const o = computed(() => props.program.order);
</script>

<template>
  <div class="mz-print hidden print:block text-black text-[9.5pt]">
    <div class="flex justify-between items-start border-b-2 border-black pb-1.5 mb-2">
      <div>
        <div class="text-[8pt] uppercase tracking-wide">Mazatrol-Einrichteblatt</div>
        <div class="text-lg font-bold leading-tight">WNo. {{ program.number || '–' }} – {{ program.name }}</div>
      </div>
      <table class="text-[8.5pt] head">
        <tbody>
          <tr><td>Auftrag</td><td>{{ o.number }} {{ o.title }}</td><td>Maschine</td><td>{{ machine?.name ?? '–' }}{{ machine?.control ? ` (${machine.control})` : '' }}</td></tr>
          <tr><td>Zeichnung</td><td>{{ o.part_number || '–' }}{{ o.drawing_index ? ` Ind. ${o.drawing_index}` : '' }}</td><td>Werkstoff</td><td>{{ o.material || '–' }}</td></tr>
          <tr><td>Kunde</td><td>{{ o.customer || '–' }}</td><td>Stückzahl</td><td>{{ o.quantity ?? '–' }}{{ o.due_date ? ` · Termin ${formatDay(o.due_date)}` : '' }}</td></tr>
          <tr><td>Stand</td><td>v{{ program.version }} · {{ STATUS[program.status].label }}</td><td>Erstellt</td><td>{{ program.updated_by?.name ?? '' }} · gedruckt {{ formatDateTime(new Date().toISOString()) }}</td></tr>
        </tbody>
      </table>
    </div>

    <p v-if="program.notes" class="whitespace-pre-line mb-2 border border-black px-2 py-1"><b>Hinweise:</b> {{ program.notes }}</p>

    <div v-for="u in units" :key="u.no" class="unit mb-2">
      <table class="grid-table">
        <thead>
          <tr>
            <th class="w-[5ch]">UNo.</th>
            <th class="w-[14ch]">UNIT</th>
            <th v-for="c in u.params" :key="c.key">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr class="font-bold">
            <td class="text-center">{{ u.no }}</td>
            <td>{{ u.title }}</td>
            <td v-for="c in u.params" :key="c.key" class="text-center">{{ u.values[c.key] }}</td>
          </tr>
        </tbody>
      </table>
      <table v-if="u.tools.length" class="grid-table sub">
        <thead>
          <tr><th class="w-[5ch]">SNo.</th><th v-for="c in u.toolCols" :key="c.key">{{ c.label }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in u.tools" :key="i">
            <td class="text-center">{{ i + 1 }}</td>
            <td v-for="c in u.toolCols" :key="c.key" class="text-center">{{ r[c.key] }}</td>
          </tr>
        </tbody>
      </table>
      <table v-if="u.shapes.length" class="grid-table sub">
        <thead>
          <tr><th class="w-[5ch]">{{ u.manual ? 'Satz' : 'FIG' }}</th><th v-for="c in u.shapeCols" :key="c.key">{{ c.label }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in u.shapes" :key="i">
            <td class="text-center">{{ i + 1 }}</td>
            <td v-for="c in u.shapeCols" :key="c.key" :class="u.manual ? 'text-left' : 'text-center'">{{ r[c.key] }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="u.note" class="text-[8.5pt] italic pl-[5ch]">→ {{ u.note }}</p>
    </div>
    <p class="text-[7.5pt] mt-3">
      Vorlage zum Eingeben an der Steuerung. Feldnamen können je nach Mazatrol-Generation abweichen – maßgeblich ist die Eingabe an der Maschine.
    </p>
  </div>
</template>

<style scoped>
@page mazatrol {
  size: A4 landscape;
  margin: 10mm;
}
.mz-print {
  page: mazatrol;
}
.head td {
  padding: 0 6px 0 0;
  vertical-align: top;
}
.head td:nth-child(odd) {
  font-weight: 600;
}
.unit {
  break-inside: avoid;
}
.grid-table {
  width: 100%;
  border-collapse: collapse;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 8.5pt;
}
.grid-table.sub {
  margin-top: -1px;
}
.grid-table th,
.grid-table td {
  border: 1px solid #000;
  padding: 1px 4px;
}
.grid-table th {
  background: #e5e7eb;
  font-weight: 600;
  white-space: nowrap;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
</style>
