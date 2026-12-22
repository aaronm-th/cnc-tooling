<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CalendarClock, FileSpreadsheet, Paperclip, Plus, Repeat2, Search, Trash2 } from 'lucide-vue-next';
import { apiService, errorMessage } from '../services/api';
import { loadMachines, session, askProfile } from '../stores/session';
import type { OrderStatus, OrderSummary } from '../types';
import { ORDER_STATUS, dueState, formatDate, formatDay, programNumber, programRoute } from '../utils';
import NewOrderDialog from '../components/NewOrderDialog.vue';
import ProfileBadge from '../components/ProfileBadge.vue';
import { formatDensity, formatWeight, weightGrams } from '../lib/step/material';

const router = useRouter();
const orders = ref<OrderSummary[]>([]);
const loading = ref(true);
const error = ref('');
const q = ref(sessionStorage.getItem('cnc_q') ?? '');
const machineId = ref<number | null>(Number(sessionStorage.getItem('cnc_machine')) || null);
const status = ref<'' | OrderStatus>((sessionStorage.getItem('cnc_order_status') as OrderStatus) ?? '');
const showNew = ref(false);
const droppedFiles = ref<File[] | null>(null);
const dragOver = ref(false);

/** Gewicht je Stück aus den 3D-Modellen (bei mehreren Modellen: das erste, die anderen im Tooltip) */
function orderWeight(o: OrderSummary): { text: string; total: string; title: string } | null {
  if (!o.weight_from_model) {
    // von Hand eingetragen, z. B. aus der Zeichnung
    if (o.weight == null) return null;
    const g = o.weight * 1000;
    const total = o.quantity && o.quantity > 1 ? `${o.quantity} Stk. = ${formatWeight(g * o.quantity)}` : '';
    return { text: formatWeight(g), total, title: `Gewicht je Stück, von Hand eingetragen${total ? `\n${total}` : ''}` };
  }
  if (!o.models.length) return null;
  const mat = o.material_ref;
  if (!mat) return { text: '–', total: '', title: 'Für das Gewicht aus dem 3D-Modell im Auftrag einen Werkstoff aus der Werkstoffliste wählen' };
  const rows = o.models.map((m) => ({ m, g: weightGrams(m.volume, mat.density) }));
  const [first] = rows;
  const total = o.quantity && o.quantity > 1 ? `${o.quantity} Stk. = ${formatWeight(first.g * o.quantity)}` : '';
  const title = rows.map((r) => `${r.m.name}: ${formatWeight(r.g)}`).join('\n') + (total ? `\n${total}` : '');
  return {
    text: formatWeight(first.g) + (rows.length > 1 ? ` +${rows.length - 1}` : ''), total,
    title: `Gewicht je Stück aus dem 3D-Modell (${mat.label}, ${formatDensity(mat.density)})\n${title}`,
  };
}

let timer: number | undefined;
let req = 0;
async function load() {
  const my = ++req;
  loading.value = true;
  try {
    const list = await apiService.getOrders({ q: q.value.trim(), machine_id: machineId.value, status: status.value });
    if (my === req) {
      orders.value = list;
      error.value = '';
    }
  } catch (e) {
    if (my === req) error.value = errorMessage(e);
  } finally {
    if (my === req) loading.value = false;
  }
}

watch(q, () => {
  sessionStorage.setItem('cnc_q', q.value);
  clearTimeout(timer);
  timer = window.setTimeout(load, 200);
});
watch([machineId, status], () => {
  sessionStorage.setItem('cnc_machine', String(machineId.value ?? ''));
  sessionStorage.setItem('cnc_order_status', status.value);
  load();
});
onMounted(() => {
  load();
  loadMachines().catch(() => {});
});

const counts = computed(() => {
  const c: Record<string, number> = {};
  for (const o of orders.value) c[o.status] = (c[o.status] ?? 0) + 1;
  return c;
});

function open(o: { id: number }) {
  router.push({ name: 'order', params: { id: o.id } });
}

async function repeat(o: OrderSummary) {
  if (!confirm(`Wiederholauftrag zu „${o.number} ${o.title}“ anlegen?\n\nTeiledaten, Programme und Zeichnungen werden übernommen; Stückzahl und Termin trägst du neu ein.`)) return;
  const profileId = await askProfile('Wer legt den Wiederholauftrag an?');
  if (profileId === undefined) return;
  try {
    open(await apiService.repeatOrder(o.id, profileId));
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function remove(o: OrderSummary) {
  const n = o.programs.length;
  const what = [n ? `${n} Programm${n === 1 ? '' : 'e'}` : '', o.attachment_count ? `${o.attachment_count} Anhang/Anhänge` : ''].filter(Boolean).join(' und ');
  if (!confirm(`Auftrag „${o.number} ${o.title}“${what ? ` mit ${what}` : ''} endgültig löschen?\n\nTipp: Erledigte Aufträge besser archivieren.`)) return;
  try {
    await apiService.deleteOrder(o.id);
    orders.value = orders.value.filter((x) => x.id !== o.id);
  } catch (e) {
    alert(errorMessage(e));
  }
}

function onDrop(e: DragEvent) {
  dragOver.value = false;
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) droppedFiles.value = files;
}
</script>

<template>
  <div
    class="max-w-7xl mx-auto p-3 sm:p-6 min-h-full"
    @dragover.prevent="dragOver = true" @dragleave.self="dragOver = false" @drop.prevent="onDrop"
  >
    <div class="flex flex-wrap items-center gap-2 mb-4">
      <h1 class="text-xl font-bold mr-auto">Aufträge</h1>
      <button class="btn-primary" @click="showNew = true"><Plus class="h-4 w-4" /> Neuer Auftrag</button>
    </div>

    <div class="flex flex-wrap gap-2 mb-3">
      <div class="relative flex-1 min-w-56">
        <Search class="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input v-model="q" class="input !pl-9" placeholder="Suchen: Auftrag, Teil, Zeichnung, Kunde, Programmnummer …" />
      </div>
      <select v-model="machineId" class="input !w-auto">
        <option :value="null">Alle Maschinen</option>
        <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
      <select v-model="status" class="input !w-auto">
        <option value="">Aktuelle (ohne Archiv)</option>
        <option v-for="(s, key) in ORDER_STATUS" :key="key" :value="key">{{ s.label }}</option>
      </select>
    </div>

    <div v-if="dragOver" class="fixed inset-4 z-40 border-4 border-dashed border-sky-500 rounded-2xl bg-sky-50/80 flex flex-col items-center justify-center text-sky-800 font-bold text-lg pointer-events-none">
      Zeichnung oder NC-Datei hier ablegen
      <span class="text-sm font-normal mt-1">→ neuer Auftrag damit</span>
    </div>

    <p v-if="error" class="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3 mb-3">{{ error }}</p>

    <div class="card overflow-hidden">
      <table class="w-full text-sm">
        <thead class="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
          <tr>
            <th class="text-left font-semibold px-3 py-2 w-28">Auftrag</th>
            <th class="text-left font-semibold px-3 py-2">Teil</th>
            <th class="text-left font-semibold px-3 py-2 hidden md:table-cell">Programme</th>
            <th class="text-left font-semibold px-3 py-2 hidden lg:table-cell">Termin</th>
            <th class="text-right font-semibold px-3 py-2 hidden lg:table-cell">Gewicht</th>
            <th class="text-left font-semibold px-3 py-2">Status</th>
            <th class="text-left font-semibold px-3 py-2 hidden sm:table-cell">Geändert</th>
            <th class="w-20"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="o in orders" :key="o.id"
            class="border-t border-slate-100 hover:bg-sky-50/50 cursor-pointer"
            @click="open(o)"
          >
            <td class="px-3 py-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap align-top">{{ o.number || '–' }}</td>
            <td class="px-3 py-2.5 align-top">
              <div class="font-semibold text-slate-900 flex items-center gap-1.5">
                {{ o.title }}
                <span v-if="o.attachment_count" class="inline-flex items-center text-[11px] font-normal text-slate-400" :title="`${o.attachment_count} Anhänge, davon ${o.drawing_count} Zeichnungen`">
                  <Paperclip class="h-3 w-3" />{{ o.attachment_count }}
                </span>
              </div>
              <div class="text-xs text-slate-500 truncate max-w-md">
                {{ [o.part_number + (o.drawing_index ? ` Ind. ${o.drawing_index}` : ''), o.customer, o.material, o.quantity ? `${o.quantity} Stk.` : ''].filter((x) => x.trim()).join(' · ') }}
              </div>
            </td>
            <td class="px-3 py-2.5 hidden md:table-cell align-top" @click.stop>
              <div class="flex flex-wrap gap-1 max-w-xs">
                <RouterLink
                  v-for="p in o.programs.slice(0, 5)" :key="p.id" :to="programRoute(p)"
                  class="chip bg-white border-slate-200 text-slate-700 hover:border-sky-400 hover:text-sky-800 font-mono"
                  :title="`${p.name}${p.machine ? ' – ' + p.machine.name : ''}`"
                >
                  <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: p.machine?.color ?? '#cbd5e1' }"></span>
                  <FileSpreadsheet v-if="p.kind === 'mazatrol'" class="h-3 w-3 text-violet-600" />
                  {{ programNumber(p) }}
                </RouterLink>
                <span v-if="o.programs.length > 5" class="chip bg-slate-50 border-slate-200 text-slate-500">+{{ o.programs.length - 5 }}</span>
                <span v-if="!o.programs.length" class="text-xs text-slate-400">–</span>
              </div>
            </td>
            <td class="px-3 py-2.5 hidden lg:table-cell align-top whitespace-nowrap">
              <span
                v-if="o.due_date" class="inline-flex items-center gap-1"
                :class="{ 'text-rose-700 font-semibold': dueState(o.due_date, o.status) === 'overdue', 'text-amber-700 font-semibold': dueState(o.due_date, o.status) === 'soon', 'text-slate-600': !dueState(o.due_date, o.status) }"
              >
                <CalendarClock class="h-3.5 w-3.5" />{{ formatDay(o.due_date) }}
              </span>
            </td>
            <td class="px-3 py-2.5 hidden lg:table-cell align-top text-right whitespace-nowrap tabular-nums">
              <template v-if="orderWeight(o)">
                <div class="text-slate-700" :title="orderWeight(o)!.title">{{ o.weight_from_model ? '≈ ' : '' }}{{ orderWeight(o)!.text }}</div>
                <div v-if="orderWeight(o)!.total" class="text-[11px] text-slate-400">{{ orderWeight(o)!.total }}</div>
              </template>
            </td>
            <td class="px-3 py-2.5 align-top"><span class="chip" :class="ORDER_STATUS[o.status].cls">{{ ORDER_STATUS[o.status].label }}</span></td>
            <td class="px-3 py-2.5 hidden sm:table-cell align-top">
              <span class="inline-flex items-center gap-1.5 text-slate-600 whitespace-nowrap">
                <ProfileBadge :profile="o.updated_by" />{{ formatDate(o.updated_at) }}
              </span>
            </td>
            <td class="px-2 py-2.5 text-right whitespace-nowrap align-top" @click.stop>
              <button class="btn-ghost !p-1.5" title="Wiederholauftrag anlegen" @click="repeat(o)"><Repeat2 class="h-4 w-4" /></button>
              <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Löschen" @click="remove(o)"><Trash2 class="h-4 w-4" /></button>
            </td>
          </tr>
          <tr v-if="!orders.length && !loading">
            <td colspan="8" class="px-3 py-12 text-center text-slate-500">
              <template v-if="q || machineId || status">Keine Aufträge gefunden.</template>
              <template v-else>
                Noch keine Aufträge. Lege einen <button class="text-sky-700 font-semibold underline cursor-pointer" @click="showNew = true">neuen Auftrag</button> an
                oder ziehe eine Zeichnung (PDF) hierher.
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="loading && !orders.length" class="p-8 text-center text-slate-400 text-sm">Lade …</div>
    </div>
    <p class="text-xs text-slate-500 mt-2" v-if="orders.length">
      {{ orders.length }} Aufträge
      <template v-for="(s, key) in ORDER_STATUS" :key="key"><template v-if="counts[key]"> · {{ counts[key] }} {{ s.label }}</template></template>
    </p>

    <NewOrderDialog v-if="showNew" @close="showNew = false" @created="open" />
    <NewOrderDialog v-if="droppedFiles" :files="droppedFiles" @close="droppedFiles = null" @created="open" />
  </div>
</template>
