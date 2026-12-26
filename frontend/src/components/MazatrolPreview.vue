<script setup lang="ts">
// Draufsicht eines Mazatrol-Fräsprogramms: Konturen der Einheiten je Werkstück-Nullpunkt (WPC/AGP), mit Werkzeugseite
// und dem vom Fräser überstrichenen Streifen. Die genaue Bahn rechnet die Steuerung – hier geht es um Kontur und Lage.
import { computed, ref, watch } from 'vue';
import { unitTitle, type MzKind, type MzLang, type Sheet } from '../lib/mazatrol';
import { CONTOUR_UNITS, applyShift, shiftOf, unitContour, type Pt, type Shift, type UnitContour } from '../lib/mazatrolGeom';

const props = defineProps<{ sheet: Sheet; kind: MzKind; active: string | null; lang: MzLang }>();
const emit = defineEmits<{ (e: 'select', id: string): void }>();

const COLORS = ['#0284c7', '#7c3aed', '#059669', '#d97706', '#db2777', '#0891b2', '#65a30d', '#dc2626'];

interface Item { id: string; no: number; title: string; c: UnitContour; color: string; tool: string; shift: Shift | null; part: string }
interface Group { key: string; label: string; items: Item[] }

const groups = computed<Group[]>(() => {
  const out: Group[] = [];
  let g: Group = { key: 'none', label: 'ohne Nullpunkt', items: [] };
  let colorIdx = 0;
  // Verschiebung/Drehung (KORREKT) gilt für die folgenden Einheiten bis zur nächsten oder zum nächsten Nullpunkt
  let shift: Shift | null = null;
  props.sheet.units.forEach((u, i) => {
    if (u.type === 'WPC') {
      if (g.items.length || g.key !== 'none') out.push(g);
      const name = props.lang === 'de' ? 'AGP' : 'WPC';
      g = { key: u.id, label: `${name} ${u.params.WPC || ''}`.trim(), items: [] };
      shift = null;
      return;
    }
    if (u.type === 'OFFSET') { const s = shiftOf(u); shift = s.u || s.v || s.th ? s : null; return; }
    if (!CONTOUR_UNITS.includes(u.type) || !u.shapes.length) return;
    let c = unitContour(u);
    if (c.pts.length < 2 && !c.holes.length) return;
    if (shift) c = applyShift(c, shift);
    const tools = u.tools.filter((t) => t.TOOL || t['NOM-φ']).map((t) => `${t.TOOL || ''}${t['NOM-φ'] ? ' Ø' + t['NOM-φ'].replace(/\.$/, '') : ''}${t['R/F'] ? ` (${t['R/F']})` : ''}`.trim());
    g.items.push({ id: u.id, no: i + 1, title: unitTitle(props.kind, u, props.lang), c, color: COLORS[colorIdx++ % COLORS.length], tool: tools.join(', '), shift, part: (u.type === 'CHMF OUT' ? u.params.PART ?? '' : u.type.replace(/^LINE /, '')).trim() });
  });
  if (g.items.length || g.key !== 'none') out.push(g);
  return out.filter((x) => x.items.length);
});

const groupKey = ref<string>('');
const group = computed(() => groups.value.find((g) => g.key === groupKey.value) ?? groups.value[0] ?? null);
// aktive Einheit liegt in einer anderen Aufspannung: dorthin wechseln
watch(() => props.active, (id) => {
  const g = groups.value.find((x) => x.items.some((it) => it.id === id));
  if (g) groupKey.value = g.key;
});

const view = computed(() => {
  const g = group.value;
  if (!g) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (p: Pt, r = 0) => { x0 = Math.min(x0, p[0] - r); x1 = Math.max(x1, p[0] + r); y0 = Math.min(y0, p[1] - r); y1 = Math.max(y1, p[1] + r); };
  add([0, 0]);
  for (const it of g.items) {
    for (const p of it.c.pts) add(p);
    for (const p of it.c.center) add(p, it.c.toolDia / 2);
    for (const h of it.c.holes) add(h.c, h.d / 2 || 1);
  }
  const m = Math.max(x1 - x0, y1 - y0) * 0.06 + 2;
  x0 -= m; x1 += m; y0 -= m; y1 += m;
  const span = Math.max(x1 - x0, y1 - y0);
  // Rasterweite: 1-2-5 so, dass etwa 8–16 Linien sichtbar sind
  const raw = span / 10;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? pow * 10;
  const grid: number[][] = [];
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) grid.push([x, y0, x, y1]);
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) grid.push([x0, y, x1, y]);
  return { box: `${x0} ${-y1} ${x1 - x0} ${y1 - y0}`, x0, x1, y0, y1, grid, step, span };
});

const path = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(4)} ${p[1].toFixed(4)}`).join(' ');
/** Pfeil am Anfang der Kontur: Laufrichtung */
function arrow(pts: Pt[], size: number): string {
  if (pts.length < 2) return '';
  const [a] = pts;
  let b = pts[1];
  for (const p of pts) if (Math.hypot(p[0] - a[0], p[1] - a[1]) > size * 2) { b = p; break; }
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const tip = [a[0] + u[0] * size * 2.2, a[1] + u[1] * size * 2.2];
  const base = [a[0] + u[0] * size * 0.8, a[1] + u[1] * size * 0.8];
  const n = [-u[1] * size * 0.7, u[0] * size * 0.7];
  return `M${tip[0]} ${tip[1]} L${base[0] + n[0]} ${base[1] + n[1]} L${base[0] - n[0]} ${base[1] - n[1]} Z`;
}
const sideText = (s: UnitContour['side']) => (s === 1 ? 'Werkzeug links' : s === -1 ? 'Werkzeug rechts' : s === 0 ? 'auf Konturmitte' : '');
function info(it: Item): string {
  const c = it.c;
  const parts: string[] = [];
  if (c.mode === 'holes') parts.push(`${c.holes.length} ${c.holes.length === 1 ? 'Bohrung' : 'Bohrungen'}${c.holes[0]?.d ? ' Ø' + fmt(c.holes[0].d) : ''}`);
  parts.push(`Tiefe ${fmt(c.depth)}`, it.tool || 'kein Werkzeug');
  if (c.mode === 'area') parts.push('Fläche');
  const where = it.part === 'OUT' ? 'außen' : it.part === 'IN' ? 'innen' : sideText(c.side) || 'Seite unbekannt';
  if (c.mode === 'chamfer') parts.push(`Fase ${where}`);
  else if (c.mode === 'path') parts.push(where);
  if (it.shift) parts.push(`verschoben ${fmt(it.shift.u)}/${fmt(it.shift.v)}${it.shift.th ? ` · ${fmt(it.shift.th)}°` : ''}`);
  return parts.join(' · ');
}
const fmt = (v: number | null) => (v === null ? '–' : String(Math.round(v * 1000) / 1000));
const hover = ref<string | null>(null);
const highlight = computed(() => hover.value ?? props.active);
</script>

<template>
  <div class="h-full flex flex-col bg-white">
    <div v-if="kind !== 'mill'" class="p-6 text-sm text-slate-500">Die Konturvorschau gibt es bisher nur für Mazatrol-Fräsprogramme.</div>
    <div v-else-if="!group" class="p-6 text-sm text-slate-500">
      Noch keine Kontur zum Zeichnen – Konturen erscheinen hier, sobald eine Fräseinheit (z. B. {{ lang === 'de' ? 'LINIE-L' : 'LINE LFT' }}) Formelemente hat.
    </div>
    <template v-else>
      <div class="shrink-0 flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-slate-200 text-xs">
        <span class="text-slate-500 mr-1">Aufspannung</span>
        <button
          v-for="g in groups" :key="g.key" class="chip cursor-pointer font-mono"
          :class="g.key === group.key ? 'bg-violet-600 border-violet-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-violet-400'"
          @click="groupKey = g.key"
        >{{ g.label }}</button>
        <span class="ml-auto text-slate-400">Raster {{ view!.step }} mm · Draufsicht, Nullpunkt = Kreuz</span>
      </div>
      <div class="flex-1 min-h-0 relative bg-slate-50">
        <svg :viewBox="view!.box" class="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMid meet">
          <g transform="scale(1,-1)">
            <line v-for="(l, i) in view!.grid" :key="i" :x1="l[0]" :y1="l[1]" :x2="l[2]" :y2="l[3]" stroke="#e2e8f0" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line :x1="view!.x0" y1="0" :x2="view!.x1" y2="0" stroke="#94a3b8" stroke-width="1" stroke-dasharray="6 4" vector-effect="non-scaling-stroke" />
            <line x1="0" :y1="view!.y0" x2="0" :y2="view!.y1" stroke="#94a3b8" stroke-width="1" stroke-dasharray="6 4" vector-effect="non-scaling-stroke" />
            <g
              v-for="it in group.items" :key="it.id" class="cursor-pointer"
              :opacity="highlight && highlight !== it.id ? 0.25 : 1"
              @mouseenter="hover = it.id" @mouseleave="hover = null" @click="emit('select', it.id)"
            >
              <!-- vom Fräser überstrichener Streifen -->
              <path
                v-if="it.c.center.length" :d="path(it.c.center)" fill="none" :stroke="it.color" :stroke-width="it.c.toolDia"
                stroke-linecap="round" stroke-linejoin="round" opacity="0.16"
              />
              <path v-if="it.c.center.length" :d="path(it.c.center)" fill="none" :stroke="it.color" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke" />
              <!-- Tasche/Planfläche: bearbeitete Fläche -->
              <path v-if="it.c.mode === 'area'" :d="path(it.c.pts) + ' Z'" :fill="it.color" fill-opacity="0.18" stroke="none" />
              <path
                v-if="it.c.pts.length > 1" :d="path(it.c.pts)" fill="none" :stroke="it.color" :stroke-width="highlight === it.id ? 3 : 2"
                :stroke-dasharray="it.c.mode === 'chamfer' ? '2 3' : undefined" vector-effect="non-scaling-stroke" stroke-linejoin="round"
              />
              <path v-if="it.c.mode === 'path' || it.c.mode === 'chamfer'" :d="arrow(it.c.pts, view!.span / 90)" :fill="it.color" />
              <!-- Bohrungen -->
              <g v-for="(h, k) in it.c.holes" :key="k">
                <circle :cx="h.c[0]" :cy="h.c[1]" :r="h.d / 2 || view!.span / 150" :fill="it.color" fill-opacity="0.2" :stroke="it.color" :stroke-width="highlight === it.id ? 2.5 : 1.5" vector-effect="non-scaling-stroke" />
                <path :d="`M${h.c[0] - view!.span / 120} ${h.c[1]} L${h.c[0] + view!.span / 120} ${h.c[1]} M${h.c[0]} ${h.c[1] - view!.span / 120} L${h.c[0]} ${h.c[1] + view!.span / 120}`" :stroke="it.color" stroke-width="1" vector-effect="non-scaling-stroke" />
              </g>
            </g>
            <path :d="`M${-view!.span / 60} 0 L${view!.span / 60} 0 M0 ${-view!.span / 60} L0 ${view!.span / 60}`" stroke="#0f172a" stroke-width="2" vector-effect="non-scaling-stroke" />
          </g>
        </svg>
      </div>
      <div class="shrink-0 max-h-[38%] overflow-auto border-t border-slate-200 text-xs">
        <button
          v-for="it in group.items" :key="it.id" class="w-full flex items-baseline gap-2 px-2 py-1 text-left hover:bg-violet-50 cursor-pointer"
          :class="highlight === it.id ? 'bg-violet-50' : ''" @mouseenter="hover = it.id" @mouseleave="hover = null" @click="emit('select', it.id)"
        >
          <span class="inline-block h-2.5 w-2.5 rounded-full shrink-0" :style="{ background: it.color }"></span>
          <span class="font-mono font-bold w-24 shrink-0">{{ it.no }} {{ it.title }}</span>
          <span class="text-slate-600">{{ info(it) }}</span>
          <span v-if="it.c.warnings.length" class="text-amber-700 ml-auto" :title="it.c.warnings.join('\n')">⚠ {{ it.c.warnings.length }}</span>
        </button>
        <p class="px-2 py-1.5 text-[11px] text-slate-400">
          Durchgezogen: programmierte Kontur, Pfeil = Laufrichtung. Gestrichelt: Fräsermittelpunkt, farbig hinterlegt: vom Fräser überstrichener Bereich
          bzw. Tasche/Planfläche. Gepunktet: Fase. Kreise: Bohrungen. Verschiebungen (KORREKT) sind eingerechnet.
          An-/Abfahren und Zustellungen rechnet die Steuerung selbst.
        </p>
      </div>
    </template>
  </div>
</template>
