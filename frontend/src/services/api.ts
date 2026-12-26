import axios from 'axios';
import type { Sheet } from '../lib/mazatrol';
import type {
  Attachment, AttachmentKind, CatalogTool, CatalogToolData, FtpListing, FtpSettings, FtpSettingsData, SendCheck, Transfer, Material, MaterialData, MeasureProgram, Snippet, SnippetData, ToolingSource, Machine, MachineData, Order, OrderData, OrderStatus, OrderSummary, Profile, Program,
  ProgramKind, ProgramMeta, Revision, RevisionSummary, Tool, ToolData,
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

  // --- Werkzeugbestand ---
  async getCatalog(): Promise<CatalogTool[]> {
    return (await api.get('/tools/')).data;
  },
  async createCatalogTool(data: CatalogToolData): Promise<CatalogTool> {
    return (await api.post('/tools/', data)).data;
  },
  async updateCatalogTool(id: number, data: CatalogToolData): Promise<CatalogTool> {
    return (await api.put(`/tools/${id}/`, data)).data;
  },
  async deleteCatalogTool(id: number): Promise<void> {
    await api.delete(`/tools/${id}/`);
  },
  // --- Werkstoffe ---
  async getMaterials(): Promise<Material[]> {
    return (await api.get('/materials/')).data;
  },
  async createMaterial(data: MaterialData): Promise<Material> {
    return (await api.post('/materials/', data)).data;
  },
  async updateMaterial(id: number, data: MaterialData): Promise<Material> {
    return (await api.put(`/materials/${id}/`, data)).data;
  },
  async deleteMaterial(id: number): Promise<void> {
    await api.delete(`/materials/${id}/`);
  },
  async restoreMaterials(): Promise<Material[]> {
    return (await api.post('/materials/restore/', {})).data;
  },
  // --- Bausteine ---
  async getSnippets(): Promise<Snippet[]> {
    return (await api.get('/snippets/')).data;
  },
  async createSnippet(data: SnippetData): Promise<Snippet> {
    return (await api.post('/snippets/', data)).data;
  },
  async updateSnippet(id: number, data: SnippetData): Promise<Snippet> {
    return (await api.put(`/snippets/${id}/`, data)).data;
  },
  async deleteSnippet(id: number): Promise<void> {
    await api.delete(`/snippets/${id}/`);
  },
  async restoreSnippets(): Promise<Snippet[]> {
    return (await api.post('/snippets/restore/', {})).data;
  },
  async resetSnippet(id: number): Promise<Snippet> {
    return (await api.post(`/snippets/${id}/reset/`, {})).data;
  },
  async toolingSources(params: { q?: string; machine_id?: number | null; exclude?: number } = {}): Promise<ToolingSource[]> {
    const p: Record<string, string | number> = {};
    if (params.q) p.q = params.q;
    if (params.machine_id) p.machine_id = params.machine_id;
    if (params.exclude) p.exclude = params.exclude;
    return (await api.get('/programs/tooling-sources/', { params: p })).data;
  },

  // --- Aufträge ---
  async getOrders(params: { q?: string; machine_id?: number | null; status?: '' | OrderStatus } = {}): Promise<OrderSummary[]> {
    const p: Record<string, string | number> = {};
    if (params.q) p.q = params.q;
    if (params.machine_id) p.machine_id = params.machine_id;
    if (params.status) p.status = params.status;
    return (await api.get('/orders/', { params: p })).data;
  },
  async nextOrderNumber(): Promise<string> {
    return (await api.get('/orders/next-number/')).data.number;
  },
  async getOrder(id: number): Promise<Order> {
    return (await api.get(`/orders/${id}/`)).data;
  },
  async createOrder(data: OrderData & { profile_id: number | null }): Promise<Order> {
    return (await api.post('/orders/', data)).data;
  },
  async updateOrder(id: number, data: OrderData & { profile_id: number | null }): Promise<Order> {
    return (await api.put(`/orders/${id}/`, data)).data;
  },
  async deleteOrder(id: number): Promise<void> {
    await api.delete(`/orders/${id}/`);
  },
  async reorderPrograms(id: number, programIds: number[]): Promise<Order> {
    return (await api.post(`/orders/${id}/reorder/`, { program_ids: programIds })).data;
  },
  async repeatOrder(id: number, profileId: number | null): Promise<Order> {
    return (await api.post(`/orders/${id}/repeat/`, { profile_id: profileId })).data;
  },

  // --- Anhänge ---
  async uploadAttachments(
    orderId: number, files: File[], profileId: number | null, onProgress?: (fraction: number) => void, kind?: AttachmentKind,
  ): Promise<Attachment[]> {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    if (profileId) form.append('profile_id', String(profileId));
    // ohne Art: der Server rät aus der Dateiendung
    if (kind) form.append('kind', kind);
    const res = await api.post(`/orders/${orderId}/attachments/`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    return res.data;
  },
  async getAttachment(id: number): Promise<Attachment> {
    return (await api.get(`/orders/attachments/${id}/`)).data;
  },
  async updateAttachment(
    id: number,
    data: { kind?: AttachmentKind; description?: string; name?: string; volume?: number },
  ): Promise<Attachment> {
    return (await api.patch(`/orders/attachments/${id}/`, data)).data;
  },
  async deleteAttachment(id: number): Promise<void> {
    await api.delete(`/orders/attachments/${id}/`);
  },
  attachmentUrl(id: number, download = false): string {
    return `/api/orders/attachments/${id}/file/${download ? '?download=1' : ''}`;
  },

  // --- Messprogramme ---
  async createMeasureProgram(
    orderId: number, file: File, profileId: number | null, opts: { name?: string; comment?: string } = {}, onProgress?: (fraction: number) => void,
  ): Promise<MeasureProgram> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (profileId) form.append('profile_id', String(profileId));
    if (opts.name) form.append('name', opts.name);
    if (opts.comment) form.append('comment', opts.comment);
    const res = await api.post(`/orders/${orderId}/measure-programs/`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    return res.data;
  },
  async addMeasureRevision(
    programId: number, file: File, profileId: number | null, comment: string, onProgress?: (fraction: number) => void,
  ): Promise<MeasureProgram> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (profileId) form.append('profile_id', String(profileId));
    if (comment) form.append('comment', comment);
    const res = await api.post(`/orders/measure-programs/${programId}/revisions/`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    return res.data;
  },
  async updateMeasureProgram(id: number, data: { name?: string; description?: string }): Promise<MeasureProgram> {
    return (await api.patch(`/orders/measure-programs/${id}/`, data)).data;
  },
  async deleteMeasureProgram(id: number): Promise<void> {
    await api.delete(`/orders/measure-programs/${id}/`);
  },
  async deleteMeasureRevision(id: number): Promise<MeasureProgram> {
    return (await api.delete(`/orders/measure-revisions/${id}/`)).data;
  },
  async addMeasureDocuments(
    programId: number, files: File[], profileId: number | null, opts: { comment?: string; revisionId?: number | null } = {},
    onProgress?: (fraction: number) => void,
  ): Promise<MeasureProgram> {
    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    if (profileId) form.append('profile_id', String(profileId));
    if (opts.comment) form.append('comment', opts.comment);
    if (opts.revisionId) form.append('revision_id', String(opts.revisionId));
    const res = await api.post(`/orders/measure-programs/${programId}/documents/`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => onProgress?.(e.total ? e.loaded / e.total : 0),
    });
    return res.data;
  },
  /** revisionId 0 = für das ganze Programm */
  async updateMeasureDocument(id: number, data: { comment?: string; revision_id?: number }): Promise<MeasureProgram> {
    return (await api.patch(`/orders/measure-documents/${id}/`, data)).data;
  },
  async deleteMeasureDocument(id: number): Promise<MeasureProgram> {
    return (await api.delete(`/orders/measure-documents/${id}/`)).data;
  },
  measureDocumentUrl(id: number, download = false): string {
    return `/api/orders/measure-documents/${id}/file/${download ? '?download=1' : ''}`;
  },
  measureFileUrl(revisionId: number): string {
    return `/api/orders/measure-revisions/${revisionId}/file/`;
  },

  // --- Programme ---
  async nextNumber(machineId: number | null): Promise<string> {
    return (await api.get('/programs/next-number/', { params: machineId ? { machine_id: machineId } : {} })).data.number;
  },
  async getProgram(id: number): Promise<Program> {
    return (await api.get(`/programs/${id}/`)).data;
  },
  async createProgram(
    data: ProgramMeta & { order_id: number; kind: ProgramKind; code?: string; sheet?: Sheet; use_template: boolean; profile_id: number | null },
  ): Promise<Program> {
    return (await api.post('/programs/', data)).data;
  },
  async updateProgram(
    id: number,
    data: ProgramMeta & { code: string; sheet?: Sheet; base_version: number; profile_id: number | null; comment: string },
  ): Promise<Program> {
    return (await api.put(`/programs/${id}/`, data)).data;
  },
  async duplicateProgram(id: number, profileId: number | null): Promise<Program> {
    return (await api.post(`/programs/${id}/duplicate/`, { profile_id: profileId })).data;
  },
  async deleteProgram(id: number): Promise<void> {
    await api.delete(`/programs/${id}/`);
  },
  // --- FTP zur Steuerung ---
  async getFtp(machineId: number): Promise<FtpSettings> {
    return (await api.get(`/machines/${machineId}/ftp/`)).data;
  },
  async saveFtp(machineId: number, data: FtpSettingsData): Promise<FtpSettings> {
    return (await api.put(`/machines/${machineId}/ftp/`, data)).data;
  },
  async testFtp(machineId: number, data: FtpSettingsData): Promise<{ ok: boolean; message: string; path: string; entries: number }> {
    return (await api.post(`/machines/${machineId}/ftp/test/`, data)).data;
  },
  /** Ordner an der Steuerung; mit data = Angaben aus dem (noch nicht gespeicherten) Formular */
  async listFtp(machineId: number, path = '', data?: FtpSettingsData): Promise<FtpListing> {
    const params = { path };
    return data
      ? (await api.post(`/machines/${machineId}/ftp/browse/`, data, { params })).data
      : (await api.get(`/machines/${machineId}/ftp/list/`, { params })).data;
  },
  async fetchFtpFile(machineId: number, path: string): Promise<{ path: string; name: string; size: number; code: string }> {
    return (await api.get(`/machines/${machineId}/ftp/file/`, { params: { path } })).data;
  },
  async checkSend(programId: number, data: { machine_id?: number | null; directory: string; filename: string }): Promise<SendCheck> {
    return (await api.post(`/programs/${programId}/send/check/`, data)).data;
  },
  async sendProgram(
    programId: number, data: { machine_id?: number | null; directory: string; filename: string; overwrite: boolean; confirmed: boolean; profile_id: number | null },
  ): Promise<Transfer> {
    return (await api.post(`/programs/${programId}/send/`, data)).data;
  },
  async logFetch(programId: number, data: { machine_id: number; path: string; profile_id: number | null }): Promise<Transfer> {
    return (await api.post(`/programs/${programId}/fetch-log/`, data)).data;
  },
  async getTransfers(programId: number): Promise<Transfer[]> {
    return (await api.get(`/programs/${programId}/transfers/`)).data;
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
  const status = anyE?.response?.status;
  // 502/504 kommen von nginx: Backend nicht erreichbar oder zu langsam
  if (status === 502 || status === 503 || status === 504) return `Server nicht erreichbar (HTTP ${status}) – läuft der Backend-Container?`;
  if (status === 413) return 'Datei zu groß für den Server (HTTP 413).';
  if (status >= 500) return `Serverfehler (HTTP ${status}) – Details stehen im Log: docker logs cnc_backend`;
  return anyE?.message || 'Unbekannter Fehler';
}

export function isConflict(e: unknown): boolean {
  return (e as any)?.response?.status === 409;
}
