// Werkstoffe mit Dichte für die Gewichtsberechnung aus dem 3D-Modell
export interface Material { id: string; label: string; density: number /* g/cm³ */ }

export const MATERIALS: Material[] = [
  { id: 'stahl', label: 'Stahl', density: 7.85 },
  { id: 'edelstahl', label: 'Edelstahl', density: 7.95 },
  { id: 'gjl', label: 'Grauguss (GJL)', density: 7.2 },
  { id: 'gjs', label: 'Sphäroguss (GJS)', density: 7.1 },
  { id: 'alu', label: 'Aluminium', density: 2.7 },
  { id: 'messing', label: 'Messing', density: 8.5 },
  { id: 'bronze', label: 'Bronze', density: 8.8 },
  { id: 'kupfer', label: 'Kupfer', density: 8.96 },
  { id: 'titan', label: 'Titan', density: 4.51 },
  { id: 'pom', label: 'POM', density: 1.41 },
  { id: 'pa', label: 'PA (Polyamid)', density: 1.14 },
  { id: 'peek', label: 'PEEK', density: 1.31 },
  { id: 'ptfe', label: 'PTFE', density: 2.17 },
];

// Reihenfolge zählt: spezielle Werkstoffe vor dem allgemeinen „Stahl“
const PATTERNS: [string, RegExp][] = [
  ['edelstahl', /edelstahl|nirosta|inox|v[24]a|1\.4\d{3}|aisi\s*3\d\d|x\d+crni/i],
  ['gjs', /gjs|sphäro|sphaero|ggg/i],
  ['gjl', /gjl|grauguss|\bgg\s?-?\d/i],
  ['titan', /titan|ti\s?6\s?al|3\.7\d{3}/i],
  ['messing', /messing|cuzn|\bms\s?\d|2\.0[34]\d{2}/i],
  ['bronze', /bronze|cusn|cual|\brg\s?\d/i],
  ['kupfer', /kupfer|\bcu\b|e-?cu|cu-?etp|cu-?ofe/i],
  ['alu', /alu|\bal\b|en\s?aw|almg|alzn|alsi|alcu|3\.\d{4}|\b[2567]0[0-9]{2}\b/i],
  ['pom', /\bpom\b|delrin|hostaform/i],
  ['peek', /peek/i],
  ['ptfe', /ptfe|teflon/i],
  ['pa', /\bpa\s?\d|polyamid|nylon/i],
  ['stahl', /stahl|\bst\s?\d|\bs\d{3}|\bc\d{2}|ck\s?\d|crmo|mncr|nicr|smn|1\.[0-3]\d{3}|\d\dcr/i],
];

/** Werkstoff aus dem Freitext des Auftrags erraten (z. B. „1.4301“, „AlMgSi1“, „C45“) – sonst Stahl */
export function guessMaterial(text: string | null | undefined): string {
  const t = (text ?? '').trim();
  if (!t) return 'stahl';
  return PATTERNS.find(([, re]) => re.test(t))?.[0] ?? 'stahl';
}

/** Dichte (g/cm³) für ein Modell: gewählter Werkstoff, eigene Dichte oder aus dem Werkstoff des Auftrags geraten */
export function densityOf(material: string, density: number | null, orderMaterial: string | null | undefined): number {
  if (material === 'custom' && density) return density;
  const id = MATERIALS.some((m) => m.id === material) ? material : guessMaterial(orderMaterial);
  return MATERIALS.find((m) => m.id === id)!.density;
}

/** Werkstoff-Bezeichnung für Tooltips */
export function materialLabel(material: string, density: number | null, orderMaterial: string | null | undefined): string {
  if (material === 'custom' && density) return `eigene Dichte ${density.toLocaleString('de-DE')} g/cm³`;
  const id = MATERIALS.some((m) => m.id === material) ? material : guessMaterial(orderMaterial);
  const m = MATERIALS.find((x) => x.id === id)!;
  return `${m.label} ${m.density.toLocaleString('de-DE')} g/cm³`;
}

/** Gewicht in g aus Volumen in mm³ */
export const weightGrams = (volume: number, density: number) => (volume / 1000) * density;

export function formatWeight(grams: number): string {
  const f = (v: number, d: number) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (grams < 1000) return `${f(grams, 1)} g`;
  if (grams < 100000) return `${f(grams / 1000, 3)} kg`;
  return `${f(grams / 1000, 1)} kg`;
}
