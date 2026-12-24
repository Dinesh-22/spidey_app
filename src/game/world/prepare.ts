import { buildSolid, gridHeight, type TileData } from './format';

/** Render-ready ground geometry. LOD1/2 are split in 4x4 blocks matching their child tiles. */
export interface GroundGeo { pos: Float32Array; nor: Int8Array; idx: Uint32Array; ranges: [number, number][] }
export interface PreparedTile { data: TileData; ground: GroundGeo; bitmap: ImageBitmap | null }

export function groundGeometry(t: TileData): GroundGeo {
  // The skyline level is only seen from kilometres away: every other height sample is plenty and saves about 1 M triangles.
  const k = t.head.lod === 2 && t.head.grid % 8 === 0 ? 2 : 1, src = t.head.grid + 1, n = t.head.grid / k, size = t.head.size, h = t.height, blocks = t.head.lod === 0 ? 1 : 4, m = n / blocks, step = size / n, half = size / 2, skirt = 5 * 3 ** t.head.lod;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], ranges: [number, number][] = [], at = (i: number, j: number) => h[Math.min(Math.max(j, 0), n) * k * src + Math.min(Math.max(i, 0), n) * k];
  for (let bj = 0; bj < blocks; bj++) for (let bi = 0; bi < blocks; bi++) {
    const base = pos.length / 3, start = idx.length, w = m + 1, ring: number[] = [];
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) {
      const gi = bi * m + i, gj = bj * m + j, dx = (at(gi - 1, gj) - at(gi + 1, gj)) / (2 * step), dz = (at(gi, gj - 1) - at(gi, gj + 1)) / (2 * step), l = Math.hypot(dx, 1, dz);
      pos.push(gi * step - half, at(gi, gj), gj * step - half); nor.push((dx / l) * 127, 127 / l, (dz / l) * 127, 0);
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1; idx.push(a, d, b, a, c, d); }
    for (let i = 0; i < m; i++) ring.push(i); for (let j = 0; j < m; j++) ring.push(j * w + m); for (let i = m; i > 0; i--) ring.push(m * w + i); for (let j = m; j > 0; j--) ring.push(j * w);
    const s = pos.length / 3; for (const r of ring) { const q = (base + r) * 3; pos.push(pos[q], pos[q + 1] - skirt, pos[q + 2]); nor.push(0, 127, 0, 0); }
    for (let k = 0; k < ring.length; k++) { const e = (k + 1) % ring.length; idx.push(base + ring[k], base + ring[e], s + e, base + ring[k], s + e, s + k); }
    ranges.push([start, idx.length - start]);
  }
  return { pos: new Float32Array(pos), nor: new Int8Array(nor), idx: new Uint32Array(idx), ranges };
}

/** Lifts signs etc. Pure CPU work only: safe in a worker and in Node tests. */
export function prepare(t: TileData): GroundGeo {
  if (t.head.lod === 0) t.solid = buildSolid(t);
  return groundGeometry(t);
}
export { gridHeight };
