import { computed, reactive } from 'vue';
import { apiService } from '../services/api';
import type { CatalogTool, Machine, Material, Profile, Snippet } from '../types';

const STORAGE_KEY = 'cnc_active_profile_id';

/** Kleiner globaler Zustand: Profile, aktives Profil und Maschinen (mit Werkzeugen) */
export const session = reactive({
  profiles: [] as Profile[],
  profileId: null as number | null,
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

export const currentProfile = computed(() => session.profiles.find((p) => p.id === session.profileId) ?? null);

export async function loadProfiles() {
  session.loading = true;
  session.loadError = null;
  try {
    session.profiles = await apiService.getProfiles();
    const id = parseInt(localStorage.getItem(STORAGE_KEY) ?? '', 10);
    if (session.profiles.some((p) => p.id === id)) session.profileId = id;
  } catch (e) {
    console.error(e);
    session.loadError = 'Der Server ist nicht erreichbar.';
  } finally {
    session.loading = false;
  }
}

export function selectProfile(id: number | null) {
  session.profileId = id;
  if (id) localStorage.setItem(STORAGE_KEY, String(id));
  else localStorage.removeItem(STORAGE_KEY);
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
