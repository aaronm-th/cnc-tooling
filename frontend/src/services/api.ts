import axios from 'axios';
import type {
  Machine, MachineData, Profile, Program, ProgramMeta, ProgramSummary, Revision, RevisionSummary, Tool, ToolData,
} from '../types';

// Relativer Pfad: in Prod leitet nginx /api an Django weiter, in Dev der Vite-Proxy
const api = axios.create({ baseURL: '/api', headers: { 'Content-Type': 'application/json' } });

type ProfileData = Omit<Profile, 'id'>;

export const apiService = {
  // --- Profile ---
  async getProfiles(): Promise<Profile[]> {
    return (await api.get('/profiles/')).data;
  },
  async createProfile(data: ProfileData): Promise<Profile> {
    return (await api.post('/profiles/', data)).data;
  },
  async updateProfile(id: number, data: ProfileData): Promise<Profile> {
    return (await api.put(`/profiles/${id}/`, data)).data;
  },
  async deleteProfile(id: number): Promise<void> {
    await api.delete(`/profiles/${id}/`);
  },

  // --- Maschinen & Werkzeuge ---
  async getMachines(): Promise<Machine[]> {
    return (await api.get('/machines/')).data;
  },
  async createMachine(data: MachineData): Promise<Machine> {
    return (await api.post('/machines/', data)).data;
  },
  async updateMachine(id: number, data: MachineData): Promise<Machine> {
    return (await api.put(`/machines/${id}/`, data)).data;
  },
  async deleteMachine(id: number): Promise<void> {
    await api.delete(`/machines/${id}/`);
  },
  async defaultTemplate(id: number): Promise<string> {
    return (await api.get(`/machines/${id}/default-template/`)).data.template;
  },
  async createTool(machineId: number, data: ToolData): Promise<Tool> {
    return (await api.post(`/machines/${machineId}/tools/`, data)).data;
  },
  async updateTool(id: number, data: ToolData): Promise<Tool> {
    return (await api.put(`/machines/tools/${id}/`, data)).data;
  },
  async deleteTool(id: number): Promise<void> {
    await api.delete(`/machines/tools/${id}/`);
  },

  // --- Programme ---
  async getPrograms(params: { q?: string; machine_id?: number | null; status?: string } = {}): Promise<ProgramSummary[]> {
    const p: Record<string, string | number> = {};
    if (params.q) p.q = params.q;
    if (params.machine_id) p.machine_id = params.machine_id;
    if (params.status) p.status = params.status;
    return (await api.get('/programs/', { params: p })).data;
  },
  async nextNumber(machineId: number | null): Promise<string> {
    return (await api.get('/programs/next-number/', { params: machineId ? { machine_id: machineId } : {} })).data.number;
  },
  async getProgram(id: number): Promise<Program> {
    return (await api.get(`/programs/${id}/`)).data;
  },
  async createProgram(data: ProgramMeta & { code: string; use_template: boolean; profile_id: number | null }): Promise<Program> {
    return (await api.post('/programs/', data)).data;
  },
  async updateProgram(
    id: number,
    data: ProgramMeta & { code: string; base_version: number; profile_id: number | null; comment: string },
  ): Promise<Program> {
    return (await api.put(`/programs/${id}/`, data)).data;
  },
  async duplicateProgram(id: number, profileId: number | null): Promise<Program> {
    return (await api.post(`/programs/${id}/duplicate/`, { profile_id: profileId })).data;
  },
  async deleteProgram(id: number): Promise<void> {
    await api.delete(`/programs/${id}/`);
  },
  downloadUrl(id: number): string {
    return `/api/programs/${id}/download/`;
  },
  async getRevisions(id: number): Promise<RevisionSummary[]> {
    return (await api.get(`/programs/${id}/revisions/`)).data;
  },
  async getRevision(revisionId: number): Promise<Revision> {
    return (await api.get(`/programs/revisions/${revisionId}/`)).data;
  },
};

/** Liest eine verständliche Fehlermeldung aus einer Axios-Antwort */
export function errorMessage(e: unknown): string {
  const anyE = e as any;
  const detail = anyE?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((d: any) => `${(d.loc || []).slice(1).join('.')}: ${d.msg}`).join('\n');
  }
  if (anyE?.response?.status >= 500) return 'Serverfehler – bitte später erneut versuchen.';
  return anyE?.message || 'Unbekannter Fehler';
}

export function isConflict(e: unknown): boolean {
  return (e as any)?.response?.status === 409;
}
