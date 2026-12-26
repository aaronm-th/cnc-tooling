// Volumenmodell für die Simulation (Canvas 2D hat keinen Tiefenpuffer): Dreiecke und CAD-Kanten
// in Software mit Z-Buffer in ein Bild rastern. Eingaben in Ansichtskoordinaten: u nach rechts, v nach oben,
// w zum Betrachter (größer = näher).

export interface SolidView {
  /** je Dreieck u v w ×3 */
  tris: Float32Array;
  /** je Kante u v w ×2 */
  edges: Float32Array;
  /** Normalen an den Dreiecksecken in Ansichtskoordinaten (wie tris); fehlt/0 -> Flächennormale */
  normals?: Float32Array;
  /** Helligkeitsfaktor je Ecke (fehlt = 1) */
  shade?: Float32Array;
}

/** Abbildung Ansicht -> Pixel: x = a·u + e, y = −a·v + f (wie setWorldTransform im PathViewer) */
export interface PixelTransform { a: number; e: number; f: number }

const BASE = [150, 196, 178]; // gedecktes Grün (passend zur Kontur des Fertigteils)
const EDGE = [30, 41, 59];
const EDGE_PX = (0xff000000 | (EDGE[2] << 16) | (EDGE[1] << 8) | EDGE[0]) >>> 0;
// Licht kommt etwas von links oben aus Richtung des Betrachters
const L = (() => { const v = [-0.35, 0.45, 0.82]; const n = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / n); })();

/** Helligkeit für eine (normierte) Normale – Betrag: Umlaufsinn/Orientierung egal */
function light(nx: number, ny: number, nz: number): number {
  return 0.32 + 0.68 * Math.abs(nx * L[0] + ny * L[1] + nz * L[2]);
}

function vertexLight(N: Float32Array, o: number, fallback: number): number {
  const l = Math.hypot(N[o], N[o + 1], N[o + 2]);
  return l > 0.5 ? light(N[o] / l, N[o + 1] / l, N[o + 2] / l) : fallback;
}

export function rasterizeSolid(view: SolidView, width: number, height: number, t: PixelTransform, edgeBias: number,
  out?: { img: ImageData; z: Float32Array }, base: readonly number[] = BASE): { img: ImageData; z: Float32Array } {
  const img = out && out.img.width === width && out.img.height === height ? out.img : new ImageData(width, height);
  const z = out && out.z.length === width * height ? out.z : new Float32Array(width * height);
  const px = img.data;
  // je Pixel ein 32-bit-Wort (RGBA, little-endian: 0xAABBGGRR)
  const px32 = new Uint32Array(px.buffer, px.byteOffset, width * height);
  px32.fill(0);
  z.fill(-Infinity);
  const { a, e, f } = t;
  const T = view.tris;

  for (let i = 0; i < T.length; i += 9) {
    const x0 = a * T[i] + e, y0 = -a * T[i + 1] + f, z0 = T[i + 2];
    const x1 = a * T[i + 3] + e, y1 = -a * T[i + 4] + f, z1 = T[i + 5];
    const x2 = a * T[i + 6] + e, y2 = -a * T[i + 7] + f, z2 = T[i + 8];
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) continue;

    // Flächennormale in Ansichtskoordinaten -> Helligkeit (Betrag: Umlaufsinn der Dreiecke egal)
    const ux = T[i + 3] - T[i], uy = T[i + 4] - T[i + 1], uz = T[i + 5] - T[i + 2];
    const vx = T[i + 6] - T[i], vy = T[i + 7] - T[i + 1], vz = T[i + 8] - T[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const kFace = light(nx / nl, ny / nl, nz / nl);
    // Weiche Schattierung: Helligkeit an den Ecken aus den CAD-Normalen, dazwischen interpoliert
    const N = view.normals;
    const SH = view.shade, si = i / 3;
    const k0 = (N ? vertexLight(N, i, kFace) : kFace) * (SH ? SH[si] : 1);
    const k1 = (N ? vertexLight(N, i + 3, kFace) : kFace) * (SH ? SH[si + 1] : 1);
    const k2 = (N ? vertexLight(N, i + 6, kFace) : kFace) * (SH ? SH[si + 2] : 1);

    // Kantenfunktionen inkrementell: je Pixel nach rechts ändern sich w0/w1/w2, Tiefe und Helligkeit linear
    const inv = 1 / area;
    // Toleranz ~0,02 px senkrecht zur Kante: keine Haarrisse an T-Stößen zusammengefasster Flächen
    const aa = Math.abs(area);
    const e0 = -0.1 * Math.hypot(x2 - x1, y2 - y1) / aa, e1 = -0.1 * Math.hypot(x0 - x2, y0 - y2) / aa, e2 = -0.1 * Math.hypot(x1 - x0, y1 - y0) / aa;
    const dw0 = (y1 - y2) * inv, dw1 = (y2 - y0) * inv, dw2 = (y0 - y1) * inv;
    const dz = dw0 * z0 + dw1 * z1 + dw2 * z2;
    const dk = dw0 * k0 + dw1 * k1 + dw2 * k2;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      // Zeile nur im Bereich des Dreiecks abtasten (lange, schräge Dreiecke hätten sonst riesige Rechtecke)
      let xl = Infinity, xr = -Infinity;
      if ((y0 <= py) !== (y1 <= py)) { const x = x0 + ((py - y0) / (y1 - y0)) * (x1 - x0); xl = Math.min(xl, x); xr = Math.max(xr, x); }
      if ((y1 <= py) !== (y2 <= py)) { const x = x1 + ((py - y1) / (y2 - y1)) * (x2 - x1); xl = Math.min(xl, x); xr = Math.max(xr, x); }
      if ((y2 <= py) !== (y0 <= py)) { const x = x2 + ((py - y2) / (y0 - y2)) * (x0 - x2); xl = Math.min(xl, x); xr = Math.max(xr, x); }
      if (xl > xr) continue;
      const sx = Math.max(minX, Math.floor(xl - 1)), ex = Math.min(maxX, Math.ceil(xr + 1));
      if (sx > ex) continue;
      const X0 = sx + 0.5;
      let w0 = ((x1 - X0) * (y2 - py) - (x2 - X0) * (y1 - py)) * inv;
      let w1 = ((x2 - X0) * (y0 - py) - (x0 - X0) * (y2 - py)) * inv;
      let w2 = 1 - w0 - w1;
      let depth = w0 * z0 + w1 * z1 + w2 * z2;
      let k = w0 * k0 + w1 * k1 + w2 * k2;
      let row = y * width + sx;
      let inside = false;
      for (let x = sx; x <= ex; x++, row++, w0 += dw0, w1 += dw1, w2 += dw2, depth += dz, k += dk) {
        if (w0 < e0 || w1 < e1 || w2 < e2) {
          if (inside) break; // Dreieck ist konvex: rechts davon kommt nichts mehr
          continue;
        }
        inside = true;
        if (depth <= z[row]) continue;
        z[row] = depth;
        px32[row] = 0xff000000 | ((base[2] * k) << 16) | ((base[1] * k) << 8) | (base[0] * k);
      }
    }
  }

  // Kanten mit Tiefentest (leicht nach vorn versetzt, damit sie auf ihren Flächen liegen)
  const E = view.edges;
  for (let i = 0; i < E.length; i += 6) {
    const xa = a * E[i] + e, ya = -a * E[i + 1] + f, za = E[i + 2];
    const xb = a * E[i + 3] + e, yb = -a * E[i + 4] + f, zb = E[i + 5];
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(xb - xa), Math.abs(yb - ya))));
    for (let s = 0; s <= n; s++) {
      const q = s / n;
      const x = Math.floor(xa + (xb - xa) * q), y = Math.floor(ya + (yb - ya) * q);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const row = y * width + x;
      const depth = za + (zb - za) * q + edgeBias;
      if (depth < z[row]) continue;
      px32[row] = EDGE_PX;
    }
  }
  return { img, z };
}
