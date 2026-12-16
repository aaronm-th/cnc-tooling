// Modell laden: Datei holen, im Worker triangulieren, Ergebnis kurz zwischenspeichern
import type { Box, Edges, FaceInfo, MeshData } from './geometry.ts';

export interface Model {
  meshes: MeshData[];
  /** Auswertung je B-Rep-Fläche, gleiche Reihenfolge wie meshes[i].faces */
  faces: FaceInfo[][];
  box: Box;
  /** Kanten je Teil: Liniensegmente (x1 y1 z1 x2 y2 z2 …) und erkannte CAD-Kanten */
  edges: Edges[];
  /** Volumen in mm³ (null: Modell nicht geschlossen, z. B. reines Flächenmodell) */
  volume: number | null;
  /** Oberfläche in mm² */
  area: number;
}
import type { ModelFormat } from './parse.ts';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (m: Model) => void; reject: (e: Error) => void }>();
const cache = new Map<string, Promise<Model>>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.error) p.reject(new Error(ev.data.error));
      else p.resolve(ev.data.model);
    };
    worker.onerror = (ev) => {
      for (const p of pending.values()) p.reject(new Error(ev.message || 'Der 3D-Leser ist abgestürzt.'));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

export function parseModel(buffer: ArrayBuffer, format: ModelFormat): Promise<Model> {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, format, buffer }, [buffer]);
  });
}

/** Lädt und liest ein Modell; die letzten Modelle bleiben im Speicher, damit das Umschalten sofort geht. */
export function loadModel(url: string, format: ModelFormat, onProgress?: (fraction: number) => void): Promise<Model> {
  const hit = cache.get(url);
  if (hit) return hit;
  const job = (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Datei nicht gefunden (${res.status})`);
    const total = Number(res.headers.get('Content-Length')) || 0;
    let buffer: ArrayBuffer;
    if (res.body && onProgress) {
      // Stückweise lesen für die Fortschrittsanzeige (bei gzip passt Content-Length nicht genau -> deckeln)
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        if (total) onProgress(Math.min(1, size / total));
      }
      const data = new Uint8Array(size);
      let pos = 0;
      for (const c of chunks) { data.set(c, pos); pos += c.length; }
      buffer = data.buffer;
    } else {
      buffer = await res.arrayBuffer();
    }
    return parseModel(buffer, format);
  })();
  cache.set(url, job);
  job.catch(() => cache.delete(url));
  while (cache.size > 3) cache.delete(cache.keys().next().value!);
  return job;
}
