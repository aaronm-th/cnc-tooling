// Werkstoffliste: Gruppen, Suche und Gewicht aus Volumen × Dichte
import type { Material, MaterialGroup } from '../../types';

export const MATERIAL_GROUPS: { id: MaterialGroup; label: string }[] = [
  { id: 'steel', label: 'Stahl' },
  { id: 'tool_steel', label: 'Werkzeugstahl' },
  { id: 'stainless', label: 'Edelstahl' },
  { id: 'cast', label: 'Guss' },
  { id: 'aluminium', label: 'Aluminium' },
  { id: 'copper', label: 'Kupfer, Messing, Bronze' },
  { id: 'titanium', label: 'Titan' },
  { id: 'plastic', label: 'Kunststoff' },
  { id: 'other', label: 'Sonstige' },
];

export const groupLabel = (id: string) => MATERIAL_GROUPS.find((g) => g.id === id)?.label ?? id;

const norm = (s: string) => s.toLowerCase().replace(/[\s\-_.,/]+/g, '');

/** Werkstoffe zum Suchtext: genaue Treffer (Nummer, Kurzname, alte Bezeichnung) zuerst, dann Anfang, dann irgendwo */
export function searchMaterials<T extends Pick<Material, 'number' | 'name' | 'aliases'>>(list: T[], query: string): T[] {
  const q = norm(query);
  if (!q) return list;
  const scored: [number, T][] = [];
  for (const m of list) {
    const keys = [m.number, m.name, ...m.aliases.split(',')].map(norm).filter(Boolean);
    const score = keys.includes(q) ? 0 : keys.some((k) => k.startsWith(q)) ? 1
      : keys.some((k) => k.includes(q)) || norm(`${m.number}${m.name}`).includes(q) ? 2 : -1;
    if (score >= 0) scored.push([score, m]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, m]) => m);
}

export const formatDensity = (d: number) => `${d.toLocaleString('de-DE', { maximumFractionDigits: 3 })} g/cm³`;

/** Gewicht in g aus Volumen in mm³ und Dichte in g/cm³ */
export const weightGrams = (volume: number, density: number) => (volume / 1000) * density;

export function formatWeight(grams: number): string {
  const f = (v: number, d: number) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (grams < 1000) return `${f(grams, 1)} g`;
  if (grams < 100000) return `${f(grams / 1000, 3)} kg`;
  return `${f(grams / 1000, 1)} kg`;
}
