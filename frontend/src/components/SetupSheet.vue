<script setup lang="ts">
// Rüstblatt zum Ausdrucken (wird nur beim Drucken angezeigt)
import { computed } from 'vue';
import type { ToolUse, Toolpath } from '../lib/gcode/types';
import type { Machine, Program, ToolSlot } from '../types';
import { slotLabel, slotOffset } from '../lib/tooling';
import { STATUS, TOOL_KINDS, formatDateTime, formatDay, formatDuration, programNumber, toolKindSize } from '../utils';

const props = defineProps<{ program: Program; code: string; machine: Machine | null; toolpath: Toolpath | null; withCode: boolean }>();

const lathe = computed(() => (props.machine?.kind ?? (props.program.stock.shape === 'cylinder' ? 'lathe' : 'mill')) === 'lathe');
const uses = computed(() => new Map((props.toolpath?.tools ?? []).map((u) => [u.number, u])));
/** Rüstplan plus aufgerufene, aber nicht belegte Plätze – nach Platz sortiert */
const rows = computed(() => {
  const plan = props.program.tooling ?? [];
  const out: { slot: ToolSlot | null; use: ToolUse | null }[] = plan.map((s) => ({ slot: s, use: uses.value.get(s.number) ?? null }));
  for (const u of props.toolpath?.tools ?? []) {
    if (!plan.some((s) => s.number === u.number)) out.push({ slot: null, use: u });
  }
  return out.sort((a, b) => (a.slot?.number ?? a.use!.number) - (b.slot?.number ?? b.use!.number));
});
const firstUse = (n: number) => uses.value.get(n)?.firstLine;
</script>

<template>
  <div class="hidden print:block text-[11pt] text-black">
    <div class="flex justify-between items-start border-b-2 border-black pb-2 mb-3">
      <div>
        <div class="text-[9pt] uppercase tracking-wide">Rüstblatt für {{ program.kind === 'mazatrol' ? 'Mazatrol-Programm' : 'NC-Programm' }}</div>
        <div class="text-xl font-bold">{{ programNumber(program) }} – {{ program.name }}</div>
      </div>
      <div class="text-right text-[9pt]">
        Version {{ program.version }} · {{ STATUS[program.status].label }}<br />
        Gedruckt {{ formatDateTime(new Date().toISOString()) }}
      </div>
    </div>
    <table class="w-full mb-4 text-[10pt]">
      <tbody>
        <tr>
          <td class="font-semibold w-40">Gilt für Programm</td>
          <td><b>{{ programNumber(program) }}</b> {{ program.name }} – Version {{ program.version }} vom {{ formatDateTime(program.updated_at) }}</td>
        </tr>
        <tr><td class="font-semibold">Auftrag</td><td>{{ program.order.number }} – {{ program.order.title }}{{ program.order.quantity ? ` (${program.order.quantity} Stk.)` : '' }}{{ program.order.due_date ? `, Termin ${formatDay(program.order.due_date)}` : '' }}</td></tr>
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
    <h3 class="font-bold border-b border-black mb-1">Rüstplan</h3>
    <table class="w-full mb-4 text-[10pt]">
      <thead>
        <tr class="text-left">
          <th class="w-12">T</th><th class="w-12">Korr.</th><th>Werkzeug</th><th>Art / Maße</th><th>Halter / Platte</th><th>Notiz</th>
          <th class="text-right w-14">ab Z.</th><th class="text-right w-16">Schnitt</th><th class="w-8 text-center" title="gerüstet">✓</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.slot?.number ?? r.use!.number" class="border-t border-gray-300 align-top">
          <template v-if="r.slot">
            <td class="font-mono font-bold">{{ slotLabel(r.slot.number) }}</td>
            <td class="font-mono">{{ String(slotOffset(r.slot)).padStart(2, '0') }}</td>
            <td>{{ r.slot.name || '–' }}<b v-if="r.slot.live && lathe && !/angetr/i.test(r.slot.name)">&nbsp;(angetrieben)</b></td>
            <td>{{ toolKindSize(r.slot) }}</td>
            <td>{{ r.slot.holder }}</td>
            <td>{{ r.slot.notes }}</td>
            <td class="text-right">{{ r.use ? r.use.firstLine + 1 : '' }}</td>
            <td class="text-right whitespace-nowrap">{{ r.use ? formatDuration(r.use.cutTime) : '–' }}</td>
          </template>
          <template v-else>
            <td class="font-mono font-bold">{{ slotLabel(r.use!.number) }}</td>
            <td></td>
            <td colspan="4"><b>Nicht im Rüstplan belegt!</b></td>
            <td class="text-right">{{ (firstUse(r.use!.number) ?? 0) + 1 }}</td>
            <td class="text-right">{{ formatDuration(r.use!.cutTime) }}</td>
          </template>
          <td class="text-center"><span class="inline-block w-3.5 h-3.5 border border-black mt-0.5"></span></td>
        </tr>
        <tr v-if="!rows.length" class="border-t border-gray-300"><td colspan="9">Kein Werkzeug im Rüstplan oder Programm.</td></tr>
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
