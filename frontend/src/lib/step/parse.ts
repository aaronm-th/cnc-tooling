// Ergebnis von occt-import-js in kompakte, übertragbare Arrays umwandeln
import type { MeshData, Vec3 } from './geometry.ts';

export type ModelFormat = 'step' | 'iges' | 'brep';

export interface OcctMesh {
  name?: string;
  color?: number[];
  brep_faces: { first: number; last: number; color: number[] | null }[];
  attributes: { position: { array: ArrayLike<number> }; normal?: { array: ArrayLike<number> } };
  index: { array: ArrayLike<number> };
}

export interface OcctResult {
  success: boolean;
  meshes: OcctMesh[];
}

/** Triangulierung: fein genug für runde Bohrungen, grob genug für schwache Rechner */
export const TRIANGULATION = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.35 };

export function formatOf(name: string): ModelFormat | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'step' || ext === 'stp') return 'step';
  if (ext === 'iges' || ext === 'igs') return 'iges';
  if (ext === 'brep') return 'brep';
  return null;
}

export function toMeshData(result: OcctResult): MeshData[] {
  return result.meshes.map((m) => {
    const faces = new Int32Array(m.brep_faces.length * 2);
    m.brep_faces.forEach((f, i) => { faces[i * 2] = f.first; faces[i * 2 + 1] = f.last; });
    const positions = Float32Array.from(m.attributes.position.array);
    const normals = m.attributes.normal ? Float32Array.from(m.attributes.normal.array) : new Float32Array(positions.length);
    return {
      name: m.name ?? '',
      positions,
      normals,
      index: Uint32Array.from(m.index.array),
      faces,
      color: m.color && m.color.length >= 3 ? ([m.color[0], m.color[1], m.color[2]] as Vec3) : null,
    };
  });
}
