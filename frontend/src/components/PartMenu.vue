<script setup lang="ts">
// Einstellung „3D-Modell in der Simulation“: welches Modell, Lage und Nullpunkt (wird mit dem Programm gespeichert)
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Box, RotateCcw, X } from 'lucide-vue-next';
import type { Attachment, PartSetup } from '../types';
import { defaultPartSetup, type PartGeometry } from '../lib/step/placement';

const setup = defineModel<PartSetup>('setup', { required: true });
const props = defineProps<{
  kind: 'lathe' | 'mill';
  models: Attachment[];
  attachment: Attachment | null;
  geometry: PartGeometry | null;
  loading: boolean;
  error: string;
}>();

const open = ref(false);
const root = ref<HTMLElement | null>(null);
function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
onMounted(() => document.addEventListener('pointerdown', onDocClick));
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocClick));

const f = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dims = computed(() => {
  const b = props.geometry?.box;
  if (!b) return '';
  if (props.kind === 'lathe') {
    const r = Math.max(Math.abs(b.min[0]), Math.abs(b.max[0]), Math.abs(b.min[1]), Math.abs(b.max[1]));
    return `Ø ${f(2 * r)} × ${f(b.max[2] - b.min[2])} mm · Z ${f(b.min[2])} … ${f(b.max[2])}`;
  }
  return `X ${f(b.min[0])} … ${f(b.max[0])} · Y ${f(b.min[1])} … ${f(b.max[1])} · Z ${f(b.min[2])} … ${f(b.max[2])}`;
});

function reset() {
  const keep = { attachment_id: setup.value.attachment_id, show: true };
  Object.assign(setup.value, defaultPartSetup(), keep);
}
/** leere Zahlenfelder als 0 speichern */
const num = (key: 'turn' | 'dx' | 'dy' | 'dz') => {
  if (typeof setup.value[key] !== 'number' || Number.isNaN(setup.value[key])) setup.value[key] = 0;
};

const UPS: [PartSetup['up'], string][] = [['+z', '+Z (wie im CAD)'], ['-z', '−Z (umgedreht)'], ['+y', '+Y'], ['-y', '−Y'], ['+x', '+X'], ['-x', '−X']];
const REFS = {
  x: [['min', 'links'], ['center', 'Mitte'], ['max', 'rechts']],
  y: [['min', 'vorne'], ['center', 'Mitte'], ['max', 'hinten']],
  z: [['max', 'oben'], ['center', 'Mitte'], ['min', 'unten']],
} as const;
</script>

<template>
  <div ref="root" class="relative pointer-events-auto">
    <button
      class="flex items-center gap-1 bg-slate-800/90 border border-slate-700 text-slate-200 hover:text-white text-xs font-semibold rounded-lg px-2 py-1 cursor-pointer transition"
      :class="{ 'opacity-50': !setup.show || !models.length }" title="3D-Modell aus dem Auftrag als Fertigteil einblenden" @click="open = !open"
    >
      <Box class="h-3.5 w-3.5" :class="setup.show && geometry ? 'text-emerald-400' : ''" /> Modell
      <span v-if="loading" class="h-3 w-3 rounded-full border-2 border-slate-500 border-t-emerald-400 animate-spin"></span>
    </button>

    <div
      v-if="open"
      class="absolute left-0 top-full mt-1 z-30 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-700 bg-slate-800/95 shadow-xl p-3 text-xs text-slate-200 space-y-2.5"
    >
      <div class="flex items-center gap-2">
        <span class="font-bold text-sm text-white mr-auto">Fertigteil aus 3D-Modell</span>
        <button class="p-1 rounded hover:bg-slate-700 cursor-pointer" title="Schließen" @click="open = false"><X class="h-3.5 w-3.5" /></button>
      </div>

      <p v-if="!models.length" class="text-slate-400">
        Im Auftrag ist kein 3D-Modell (STEP/IGES) hinterlegt. Am Auftrag hochladen – dann erscheint es hier als Fertigteilkontur.
      </p>
      <template v-else>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="setup.show" type="checkbox" class="h-3.5 w-3.5 accent-emerald-500" /> In der Simulation zeigen
        </label>
        <label v-if="models.length > 1" class="block">
          <span class="text-slate-400">Modell</span>
          <select v-model="setup.attachment_id" class="pm-input">
            <option :value="null">Automatisch ({{ models[0].name }})</option>
            <option v-for="m in models" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </label>
        <div v-else class="text-slate-400 truncate">Modell: <span class="text-slate-200">{{ attachment?.name }}</span></div>

        <p v-if="error" class="text-rose-300">{{ error }}</p>
        <p v-else-if="loading" class="text-slate-400">Modell wird gelesen …</p>
        <p v-else-if="dims" class="font-mono text-[11px] text-emerald-300">{{ dims }}</p>

        <!-- Drehen -->
        <template v-if="kind === 'lathe'">
          <p class="text-slate-400">Drehachse wird aus dem Modell erkannt, Z0 liegt an der rechten Planfläche.</p>
          <label class="flex items-center gap-2 cursor-pointer">
            <input v-model="setup.flip" type="checkbox" class="h-3.5 w-3.5 accent-emerald-500" /> Teil umgedreht (andere Seite rechts)
          </label>
          <div class="grid grid-cols-2 gap-2">
            <label><span class="text-slate-400">Z-Versatz (mm)</span><input v-model.number="setup.dz" type="number" step="0.1" class="pm-input" @change="num('dz')" /></label>
            <label title="Für C-Achs-Bearbeitung: Lage von C0 am Modell"><span class="text-slate-400">Drehung um Achse (°)</span><input v-model.number="setup.turn" type="number" step="15" class="pm-input" @change="num('turn')" /></label>
          </div>
        </template>

        <!-- Fräsen -->
        <template v-else>
          <div class="grid grid-cols-2 gap-2">
            <label><span class="text-slate-400">Oben (Z+) ist im Modell</span>
              <select v-model="setup.up" class="pm-input"><option v-for="[v, l] in UPS" :key="v" :value="v">{{ l }}</option></select>
            </label>
            <label><span class="text-slate-400">Drehung um Z</span>
              <select v-model.number="setup.turn" class="pm-input"><option v-for="d in [0, 90, 180, 270]" :key="d" :value="d">{{ d }}°</option></select>
            </label>
          </div>
          <div>
            <span class="text-slate-400">Nullpunkt am Modell</span>
            <div class="grid grid-cols-3 gap-2">
              <select v-model="setup.ref_x" class="pm-input" title="X"><option v-for="[v, l] in REFS.x" :key="v" :value="v">X {{ l }}</option></select>
              <select v-model="setup.ref_y" class="pm-input" title="Y"><option v-for="[v, l] in REFS.y" :key="v" :value="v">Y {{ l }}</option></select>
              <select v-model="setup.ref_z" class="pm-input" title="Z"><option v-for="[v, l] in REFS.z" :key="v" :value="v">Z {{ l }}</option></select>
            </div>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <label><span class="text-slate-400">Versatz X</span><input v-model.number="setup.dx" type="number" step="0.1" class="pm-input" @change="num('dx')" /></label>
            <label><span class="text-slate-400">Versatz Y</span><input v-model.number="setup.dy" type="number" step="0.1" class="pm-input" @change="num('dy')" /></label>
            <label><span class="text-slate-400">Versatz Z</span><input v-model.number="setup.dz" type="number" step="0.1" class="pm-input" @change="num('dz')" /></label>
          </div>
        </template>

        <div class="flex items-center gap-2 pt-1 border-t border-slate-700">
          <span class="text-[11px] text-slate-400 mr-auto">Wird mit dem Programm gespeichert.</span>
          <button class="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-700 cursor-pointer" title="Automatische Lage wiederherstellen" @click="reset">
            <RotateCcw class="h-3.5 w-3.5" /> Zurücksetzen
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
@reference "../index.css";
.pm-input {
  @apply mt-0.5 w-full rounded-md border border-slate-600 bg-slate-900 px-1.5 py-1 text-xs text-slate-100;
}
</style>
