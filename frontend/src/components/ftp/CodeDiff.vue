<script setup lang="ts">
// Zeilenvergleich zweier Stände (Maschine ↔ App); unveränderte Blöcke werden zusammengefasst
import { computed } from 'vue';
import { diffLines, type DiffLine } from '../../lib/diff';

const props = defineProps<{ old: string; new: string; oldLabel: string; newLabel: string }>();

type Row = DiffLine | { type: 'skip'; count: number };
const rows = computed<Row[] | null>(() => {
  const d = diffLines(props.old, props.new);
  if (!d) return null;
  const out: Row[] = [];
  const near = (i: number) => d.slice(Math.max(0, i - 2), i + 3).some((l) => l.type !== 'same');
  let skipped = 0;
  d.forEach((l, i) => {
    if (l.type === 'same' && !near(i)) {
      skipped++;
      return;
    }
    if (skipped) out.push({ type: 'skip', count: skipped });
    skipped = 0;
    out.push(l);
  });
  if (skipped) out.push({ type: 'skip', count: skipped });
  return out;
});
const changes = computed(() => rows.value?.filter((r) => r.type === 'add' || r.type === 'del').length ?? 0);
</script>

<template>
  <div>
    <p class="text-xs text-slate-500 mb-1 flex flex-wrap gap-2">
      <span class="chip !text-[11px] bg-rose-50 border-rose-200 text-rose-700">− nur {{ oldLabel }}</span>
      <span class="chip !text-[11px] bg-emerald-50 border-emerald-200 text-emerald-700">+ nur {{ newLabel }}</span>
      <span>{{ changes }} geänderte Zeile(n)</span>
    </p>
    <p v-if="!rows" class="text-sm text-slate-500">Zu groß für einen Vergleich.</p>
    <pre v-else class="font-mono text-xs bg-slate-50 border border-slate-200 rounded max-h-72 overflow-auto"><template v-for="(r, i) in rows" :key="i"><div
      v-if="r.type === 'skip'" class="px-2 text-slate-400 italic bg-slate-100">… {{ r.count }} gleiche Zeile(n) …</div><div
      v-else class="px-2" :class="r.type === 'add' ? 'bg-emerald-50 text-emerald-800' : r.type === 'del' ? 'bg-rose-50 text-rose-800' : 'text-slate-600'"
    ><span class="inline-block w-4 select-none text-slate-400">{{ r.type === 'add' ? '+' : r.type === 'del' ? '−' : ' ' }}</span>{{ r.text || ' ' }}</div></template></pre>
  </div>
</template>
