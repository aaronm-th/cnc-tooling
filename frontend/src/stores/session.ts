import { reactive } from 'vue';
import { apiService } from '../services/api';
import type { CatalogTool, Machine, Material, Profile, Snippet } from '../types';

// zuletzt gewählter Ersteller/Bearbeiter (Vorschlag in den Auswahlfeldern, je Gerät)
const LAST_PROFILE_KEY = 'cnc_last_profile_id';

/** Kleiner globaler Zustand: Profile (Nutzer), Maschinen (mit Werkzeugen), Werkstoffe … */
export const session = reactive({
  profiles: [] as Profile[],
  machines: [] as Machine[],
  loading: false,
  loadError: null as string | null,
  machinesLoaded: false,
  catalog: [] as CatalogTool[],
  catalogLoaded: false,
  materials: [] as Material[],
  materialsLoaded: false,
  snippets: [] as Snippet[],
  snippetsLoaded: false,
});

export async function loadProfiles() {
  session.loading = true;
  session.loadError = null;
  try {
    session.profiles = await apiService.getProfiles();
  } catch (e) {
    console.error(e);
    session.loadError = 'Der Server ist nicht erreichbar.';
  } finally {
    session.loading = false;
  }
}

/**
 * Profile (Nutzer) werden im Django-Admin gepflegt. Gebraucht werden sie nur beim Anlegen/Importieren
 * von Aufträgen und Programmen („Ersteller“) und beim Speichern von Programmen („Bearbeiter“).
 */

/** Vorschlag fürs Auswahlfeld: der zuletzt auf diesem Gerät gewählte Nutzer (falls es ihn noch gibt) */
export function lastProfileId(): number | null {
  const id = parseInt(localStorage.getItem(LAST_PROFILE_KEY) ?? '', 10);
  return session.profiles.some((p) => p.id === id) ? id : null;
}

export function rememberProfile(id: number | null) {
  if (id) localStorage.setItem(LAST_PROFILE_KEY, String(id));
}

/** Gibt es überhaupt Nutzer? Sonst geht alles auch ohne Ersteller. */
export function profileRequired(id: number | null): boolean {
  return !id && session.profiles.length > 0;
}

/** Abfrage „Wer …?“ für Aktionen ohne eigenes Formular (Kopieren, Wiederholen) – Dialog in App.vue */
export const profilePicker = reactive({
  open: false,
  question: '',
  resolve: null as ((id: number | null | undefined) => void) | null,
});

/**
 * Fragt nach dem Ersteller. Ergebnis: Nutzer-ID, null (es gibt keine Nutzer) oder
 * undefined (abgebrochen – Aktion nicht ausführen).
 */
export async function askProfile(question: string): Promise<number | null | undefined> {
  if (!session.profiles.length) return null;
  profilePicker.resolve?.(undefined);
  return new Promise((resolve) => Object.assign(profilePicker, { open: true, question, resolve }));
}

export function closeProfilePicker(id: number | null | undefined) {
  const resolve = profilePicker.resolve;
  Object.assign(profilePicker, { open: false, resolve: null });
  if (id) rememberProfile(id);
  resolve?.(id);
}

export async function loadMachines(force = false) {
  if (session.machinesLoaded && !force) return session.machines;
  session.machines = await apiService.getMachines();
  session.machinesLoaded = true;
  return session.machines;
}

export function machineById(id: number | null | undefined): Machine | null {
  return session.machines.find((m) => m.id === id) ?? null;
}

/** Werkzeugbestand (für Rüstpläne und Grundbelegungen) */
export async function loadCatalog(force = false) {
  if (session.catalogLoaded && !force) return session.catalog;
  session.catalog = await apiService.getCatalog();
  session.catalogLoaded = true;
  return session.catalog;
}

/** Werkstoffliste (Dichte fürs Gewicht aus dem 3D-Modell) */
export async function loadMaterials(force = false) {
  if (session.materialsLoaded && !force) return session.materials;
  session.materials = await apiService.getMaterials();
  session.materialsLoaded = true;
  return session.materials;
}

export async function loadSnippets(force = false) {
  if (session.snippetsLoaded && !force) return session.snippets;
  session.snippets = await apiService.getSnippets();
  session.snippetsLoaded = true;
  return session.snippets;
}
