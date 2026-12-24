/** Decoder for the baked 'HTL1' tile container (see tools/world-build/tiles.py). */
export const Q = 64, Y_OFF = 200, Y_BASE = 64, STRIDE = 24;
export const PROP_STRIDE = 5;

export type Edge = [n0: number, n1: number, width: number, lanes: number, oneway: number, cls: number, start: number, count: number, c0: number, c1: number];

export interface TileHeader {
  v: number; lod: number; tx: number; tz: number; size: number; grid: number; clamp: number; u32: boolean; top: number;
  q?: number; chunks?: [number, number][]; ranges?: [number, number][];
  props?: Record<string, [number, number]>; edges?: Edge[]; names?: [string, number, number, number][];
  blobs: Record<string, [number, number]>;
}

export interface TileData {
  head: TileHeader; cx: number; cz: number;
  vert: ArrayBuffer; idx: Uint16Array | Uint32Array; height: Float32Array; ground: Uint8Array;
  cls?: Uint8Array; mark?: Int16Array; prop?: Float32Array; sock?: Int16Array; sign?: Float32Array; epts?: Float32Array; tree?: Float32Array;
  /** Precomputed collider pieces: terrain first, then building chunks. */
  solid?: { v: Float32Array; i: Uint32Array }[];
}

export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function decodeTile(buf: ArrayBuffer): TileData {
  const dv = new DataView(buf);
  if (dv.getUint32(0, false) !== 0x48544c31) throw new Error('bad tile magic');
  const n = dv.getUint32(4, true), base = 8 + n;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as TileHeader;
  const cut = (k: string) => { const b = head.blobs[k]; return b ? buf.slice(base + b[0], base + b[0] + b[1]) : undefined; };
  const f32 = (k: string) => { const b = cut(k); return b && new Float32Array(b); };
  const i16 = (k: string) => { const b = cut(k); return b && new Int16Array(b); };
  const u8 = (k: string) => { const b = cut(k); return b && new Uint8Array(b); };
  const idx = cut('idx')!;
  return {
    head, cx: (head.tx + 0.5) * head.size, cz: (head.tz + 0.5) * head.size,
    vert: cut('vert')!, idx: head.u32 ? new Uint32Array(idx) : new Uint16Array(idx),
    height: f32('height')!, ground: u8('ground')!, cls: u8('cls'), mark: i16('mark'), prop: f32('prop'),
    sock: i16('sock'), sign: f32('sign'), epts: f32('epts'), tree: f32('tree'),
  };
}

/** Welded float vertices + indices for one collider chunk, in tile-centre space (y absolute). */
export function chunkMesh(t: TileData, start: number, count: number): { v: Float32Array; i: Uint32Array } {
  const p = new Int16Array(t.vert), key = new Map<number, number>(), out: number[] = [], idx: number[] = [], tri = [0, 0, 0];
  for (let k = start; k < start + count; k += 3) {
    for (let j = 0; j < 3; j++) {
      const o = (t.idx[k + j] * STRIDE) / 2, x = p[o], y = p[o + 1], z = p[o + 2], h = (x + 32768) * 4294967296 + (y + 32768) * 65536 + (z + 32768);
      let m = key.get(h);
      if (m === undefined) { m = out.length / 3; out.push(x / Q, y / Q + Y_OFF, z / Q); key.set(h, m); }
      tri[j] = m;
    }
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) idx.push(tri[0], tri[1], tri[2]);
  }
  return { v: new Float32Array(out), i: new Uint32Array(idx) };
}

const PIECE = 2400;
/** All collider pieces for a tile, small enough to insert a few per frame. Runs in the worker. */
export function buildSolid(t: TileData) {
  const out = [gridMesh(t.height, t.head.grid, t.head.size, 0)];
  for (const [s, n] of t.head.chunks!) for (let k = 0; k < n; k += PIECE) out.push(chunkMesh(t, s + k, Math.min(PIECE, n - k)));
  return out;
}

/** Terrain height on the exact rendered/collided triangulation; lx/lz measured from the tile's min corner. */
export function gridHeight(h: Float32Array, n: number, size: number, lx: number, lz: number): number {
  const fx = Math.min(Math.max((lx / size) * n, 0), n - 1e-6), fz = Math.min(Math.max((lz / size) * n, 0), n - 1e-6);
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, w = n + 1;
  const h00 = h[j * w + i], h10 = h[j * w + i + 1], h01 = h[(j + 1) * w + i], h11 = h[(j + 1) * w + i + 1];
  return a > b ? h00 + a * (h10 - h00) + b * (h11 - h10) : h00 + b * (h01 - h00) + a * (h11 - h01);
}

export function gridMesh(h: Float32Array, n: number, size: number, skirt: number): { v: Float32Array; i: Uint32Array } {
  const w = n + 1, v: number[] = [], idx: number[] = [], half = size / 2;
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) v.push((i / n) * size - half, h[j * w + i], (j / n) * size - half);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    idx.push(a, d, b, a, c, d);
  }
  if (skirt > 0) {
    const ring: number[] = [];
    for (let i = 0; i < n; i++) ring.push(i);
    for (let j = 0; j < n; j++) ring.push(j * w + n);
    for (let i = n; i > 0; i--) ring.push(n * w + i);
    for (let j = n; j > 0; j--) ring.push(j * w);
    const s = v.length / 3;
    for (const r of ring) v.push(v[r * 3], v[r * 3 + 1] - skirt, v[r * 3 + 2]);
    for (let k = 0; k < ring.length; k++) { const m = (k + 1) % ring.length; idx.push(ring[k], ring[m], s + m, ring[k], s + m, s + k); }
  }
  return { v: new Float32Array(v), i: new Uint32Array(idx) };
}
