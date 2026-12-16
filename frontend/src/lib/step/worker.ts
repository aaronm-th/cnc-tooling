// STEP/IGES im Hintergrund lesen (OpenCascade als WebAssembly), damit die Oberfläche flüssig bleibt
import occtimportjs from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { analyzeAll, bounds, featureEdges } from './geometry.ts';
import { TRIANGULATION, toMeshData, type ModelFormat, type OcctResult } from './parse.ts';

let occt: Promise<any> | null = null;

self.onmessage = async (ev: MessageEvent<{ id: number; format: ModelFormat; buffer: ArrayBuffer }>) => {
  const { id, format, buffer } = ev.data;
  try {
    occt ??= occtimportjs({ locateFile: () => wasmUrl });
    const lib = await occt;
    const result: OcctResult = lib.ReadFile(format, new Uint8Array(buffer), TRIANGULATION);
    if (!result.success) throw new Error('Die Datei konnte nicht gelesen werden (kein gültiges STEP/IGES?).');
    const meshes = toMeshData(result);
    if (!meshes.length) throw new Error('Die Datei enthält keine Volumen oder Flächen.');
    // Flächen gleich hier auswerten: Messen geht dann ohne Wartezeit, die Abmessungen sind exakt
    const faces = analyzeAll(meshes);
    const box = bounds(meshes, faces);
    const edges = meshes.map(featureEdges);
    const transfer = [
      ...meshes.flatMap((m) => [m.positions.buffer, m.normals.buffer, m.index.buffer, m.faces.buffer]),
      ...edges.flatMap((e) => [e.positions.buffer, e.corners.buffer]),
    ];
    (self as unknown as Worker).postMessage({ id, model: { meshes, faces, box, edges } }, transfer);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
