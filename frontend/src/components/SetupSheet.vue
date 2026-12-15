<script setup lang="ts">
// Rüstblatt zum Ausdrucken (wird nur beim Drucken angezeigt)
import type { Toolpath } from '../lib/gcode/types';
import type { Machine, Program } from '../types';
import { STATUS, TOOL_KINDS, formatDateTime, formatDay, formatDuration } from '../utils';

defineProps<{ program: Program; code: string; machine: Machine | null; toolpath: Toolpath | null; withCode: boolean }>();
</script>

<template>
  <div class="hidden print:block text-[11pt] text-black">
    <div class="flex justify-between items-start border-b-2 border-black pb-2 mb-3">
      <div>
        <div class="text-[9pt] uppercase tracking-wide">Rüstblatt</div>
        <div class="text-xl font-bold">O{{ program.number }} – {{ program.name }}</div>
      </div>
      <div class="text-right text-[9pt]">
        Version {{ program.version }} · {{ STATUS[program.status].label }}<br />
        Gedruckt {{ formatDateTime(new Date().toISOString()) }}
      </div>
    </div>
    <table class="w-full mb-4 text-[10pt]">
      <tbody>
        <tr><td class="font-semibold w-40">Auftrag</td><td>{{ program.order.number }} – {{ program.order.title }}{{ program.order.quantity ? ` (${program.order.quantity} Stk.)` : '' }}{{ program.order.due_date ? `, Termin ${formatDay(program.order.due_date)}` : '' }}</td></tr>
        <tr><td class="font-semibold">Maschine</td><td>{{ machine?.name ?? '–' }} {{ machine?.control ? `(${machine.control})` : '' }}</td></tr>
        <tr><td class="font-semibold">Zeichnungsnr.</td><td>{{ program.order.part_number || '–' }}{{ program.order.drawing_index ? ` Index ${program.order.drawing_index}` : '' }}</td></tr>
        <tr><td class="font-semibold">Kunde</td><td>{{ program.order.customer || '–' }}</td></tr>
        <tr><td class="font-semibold">Werkstoff</td><td>{{ program.order.material || '–' }}</td></tr>
        <tr>
          <td class="font-semibold">Rohteil</td>
          <td v-if="program.stock.shape === 'cylinder'">Ø{{ program.stock.d }} × {{ program.stock.l }} mm (Planzugabe {{ program.stock.f || 0 }} mm)</td>
          <td v-else>{{ program.stock.w }} × {{ program.stock.h }} × {{ program.stock.t }} mm</td>
        </tr>
        <tr><td class="font-semibold">Laufzeit (geschätzt)</td><td>{{ toolpath ? formatDuration(toolpath.stats.totalTime) : '–' }} min</td></tr>
      </tbody>
    </table>
    <h3 class="font-bold border-b border-black mb-1">Werkzeuge</h3>
    <table class="w-full mb-4 text-[10pt]">
      <thead><tr class="text-left"><th class="w-16">T</th><th>Bezeichnung</th><th>Art</th><th>Halter / Platte</th><th class="text-right">Schnittzeit</th></tr></thead>
      <tbody>
        <tr v-for="t in toolpath?.tools ?? []" :key="t.number" class="border-t border-gray-300">
          <td class="font-mono">T{{ String(t.number).padStart(2, '0') }}</td>
          <td>{{ t.name || '(nicht angelegt)' }}</td>
          <td>{{ TOOL_KINDS[t.kind] ?? '' }}</td>
          <td>{{ machine?.tools.find((x) => x.number === t.number)?.holder ?? '' }}</td>
          <td class="text-right">{{ formatDuration(t.cutTime) }}</td>
        </tr>
      </tbody>
    </table>
    <template v-if="program.notes">
      <h3 class="font-bold border-b border-black mb-1">Notizen / Aufspannung</h3>
      <p class="whitespace-pre-line mb-4">{{ program.notes }}</p>
    </template>
    <template v-if="withCode">
      <h3 class="font-bold border-b border-black mb-1">Programm</h3>
      <pre class="font-mono text-[8.5pt] leading-tight whitespace-pre-wrap">{{ code }}</pre>
    </template>
  </div>
</template>
