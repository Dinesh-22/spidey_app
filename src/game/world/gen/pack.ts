/**
 * Compact city source files, written offline by tools/city-pack and read by the tile workers.
 * Container: 'HCY1', u32 header length, JSON header, then one zigzag-varint column per name; the file is gzipped.
 * Lengths are decimetres unless noted, relative to the file's min corner. This module must stay free of DOM and Node APIs.
 */
export const CHUNK = 1024, SKY = 4096, DM = 10;
/** Line and area features reach this far past the file's edge, further than any ground-map clamp distance. */
export const MARGIN = 48, SKY_MARGIN = 120;
/** Terrain samples: every 32 m, two beyond each edge, stored in 5 cm steps. */
export const HSTEP = 32, HPAD = 2, HQ = 20;

export interface PackHeader { v: number; x: number; z: number; size: number; names?: Record<string, string>; ground?: { px: number; step: number }; cols?: Record<string, [bytes: number, count: number]> }
export type Columns = Record<string, number[]>;

export function encodePack(head: PackHeader, cols: Columns): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [], meta: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(cols)) {
    if (!v.length) continue;
    const b = new Uint8Array(v.length * 5); let o = 0;
    for (const n of v) { let u = ((n << 1) ^ (n >> 31)) >>> 0; while (u > 127) { b[o++] = (u & 127) | 128; u >>>= 7; } b[o++] = u; }
    meta[k] = [o, v.length]; parts.push(b.subarray(0, o));
  }
  const j = new TextEncoder().encode(JSON.stringify({ ...head, cols: meta })), out = new Uint8Array(8 + j.length + parts.reduce((a, p) => a + p.length, 0));
  out.set([0x48, 0x43, 0x59, 0x31]); new DataView(out.buffer).setUint32(4, j.length, true); out.set(j, 8);
  let o = 8 + j.length; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export interface Pack { head: PackHeader; col(name: string): Int32Array }
const NONE = new Int32Array();
export function decodePack(b: Uint8Array): Pack {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.byteLength < 8 || dv.getUint32(0, false) !== 0x48435931) throw new Error('bad city file');
  const n = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + n))) as PackHeader, at: Record<string, number> = {};
  let o = 8 + n; for (const [k, [bytes]] of Object.entries(head.cols!)) { at[k] = o; o += bytes; }
  if (o !== b.byteLength) throw new Error('truncated city file');
  return { head, col(k) {
    const m = head.cols![k]; if (!m) return NONE;
    const out = new Int32Array(m[1]); let p = at[k];
    for (let i = 0; i < out.length; i++) { let u = 0, s = 0, c; do { c = b[p++]; u |= (c & 127) << s; s += 7; } while (c > 127); out[i] = (u >>> 1) ^ -(u & 1); }
    return out;
  } };
}

/** Appends a polyline as deltas; `last` carries the previous vertex across shapes. */
export function putLine(cols: Columns, k: string, xz: ArrayLike<number>, ox: number, oz: number, last: [number, number]) {
  const X = (cols[`${k}x`] ??= []), Z = (cols[`${k}z`] ??= []);
  for (let i = 0; i < xz.length; i += 2) { const x = xz[i] - ox, z = xz[i + 1] - oz; X.push(x - last[0]); Z.push(z - last[1]); last[0] = x; last[1] = z; }
}

/** Facade hints from OSM tags, resolved offline so no raw tags ship. */
export const enum Mat { None, Brick, Glass, Concrete, Metal, Stone, Industrial }
export const enum Era { Unknown, Prewar, Modern, Other }

/** x, z pairs in world metres. */
export type Line = Float64Array;
export interface Roof { y: number; p: Line; area: number }
export interface Building { tile: number; ring: Line; roofs: Roof[]; gz: number; top: number; h: number; area: number; mat: Mat; era: Era; colour: number; name?: string; seed: number; cx: number; cz: number; x0: number; z0: number; x1: number; z1: number }
export interface Way { p: Line; w: number; lanes: number; oneway: boolean; cls: number; service: boolean; bridge: boolean; overWater: boolean; c0: number; c1: number; n0: number; n1: number }
export interface Path { p: Line; w: number; area: boolean }
export interface Deck { width: number; w0: number; w1: number; p: Line; y: Float64Array; g: Float64Array }
export interface Source {
  x: number; z: number; size: number; tiles: Building[][]; ways: Way[]; paths: Path[]; green: Line[][]; lake: Line[][]; land: Line[]; trees: Line; decks: Deck[]; terrain: Float32Array;
  ground?: { px: number; step: number; data: Int32Array };
}
/** Signed shoelace area in the (x, z) plane. */
export function ringArea(p: ArrayLike<number>) { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a / 2; }

const CLASS_BITS = 7;
export const wayFlags = (w: { lanes: number; cls: number; oneway: boolean; service: boolean; bridge: boolean; overWater: boolean }) => Math.min(w.lanes, 15) | (w.cls << 4) | (+w.oneway << 7) | (+w.service << 8) | (+w.bridge << 9) | (+w.overWater << 10);

export function readSource(pack: Pack): Source {
  const { head } = pack, ox = head.x * head.size, oz = head.z * head.size, OX = ox * DM, OZ = oz * DM;
  const lines = (k: string) => { const X = pack.col(`${k}x`), Z = pack.col(`${k}z`); let i = 0, x = 0, z = 0; return (n: number): Line => { const p = new Float64Array(n * 2); for (let j = 0; j < n; j++, i++) { x += X[i]; z += Z[i]; p[j * 2] = (x + OX) / DM; p[j * 2 + 1] = (z + OZ) / DM; } return p; }; };

  const tiles: Building[][] = Array.from({ length: (head.size / 256) ** 2 }, () => []);
  {
    const T = pack.col('bt'), G = pack.col('bg'), F = pack.col('bf'), R = pack.col('br'), N = pack.col('bn'), Y = pack.col('by'), C = pack.col('bc'), next = lines('b'); let r = 0, y = 0, c = 0, tile = 0, gz = 0;
    for (let i = 0; i < T.length; i++) {
      tile += T[i]; gz += G[i]; const f = F[i], nr = R[i], ring = next(N[r++]), roofs: Roof[] = [];
      if (nr === 1) roofs.push({ y: (gz + Y[y++]) / DM, p: ring, area: Math.abs(ringArea(ring)) });
      else for (let k = 0; k < nr; k++) { const p = next(N[r++]); roofs.push({ y: (gz + Y[y++]) / DM, p, area: Math.abs(ringArea(p)) }); }
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, cx = 0, cz = 0, top = -Infinity; for (let k = 0; k < ring.length; k += 2) { const a = ring[k], b = ring[k + 1]; cx += a; cz += b; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < z0) z0 = b; if (b > z1) z1 = b; }
      for (const q of roofs) top = Math.max(top, q.y);
      const m = ring.length / 2;
      tiles[tile].push({ tile, ring, roofs, gz: gz / DM, top, h: Math.max(top - gz / DM, 2.5), area: Math.abs(ringArea(ring)), mat: f & 7, era: (f >> 3) & 3, colour: f & 32 ? C[c++] : -1, name: f & 64 ? head.names?.[i] : undefined, seed: (Math.imul(Math.round(ring[0] * DM), 73856093) ^ Math.imul(Math.round(ring[1] * DM), 19349663)) >>> 0, cx: cx / m, cz: cz / m, x0, z0, x1, z1 });
    }
  }
  const ways: Way[] = [];
  { const N = pack.col('wn'), W = pack.col('ww'), F = pack.col('wf'), A = pack.col('wa'), B = pack.col('wb'), next = lines('w'), id = (x: number, z: number) => (Math.round(x * DM) + 524288) * 1048576 + Math.round(z * DM) + 524288;
    for (let i = 0; i < N.length; i++) { const p = next(N[i]), f = F[i], e = p.length; ways.push({ p, w: W[i] / DM, lanes: f & 15, cls: (f >> 4) & CLASS_BITS, oneway: !!(f & 128), service: !!(f & 256), bridge: !!(f & 512), overWater: !!(f & 1024), c0: A[i] / 20, c1: B[i] / 20, n0: id(p[0], p[1]), n1: id(p[e - 2], p[e - 1]) }); } }
  const paths: Path[] = [];
  { const N = pack.col('pn'), W = pack.col('pw'), next = lines('p'); for (let i = 0; i < N.length; i++) paths.push({ p: next(N[i]), w: Math.abs(W[i]) / DM, area: W[i] < 0 }); }
  const areas = (k: string) => { const R = pack.col(`${k}r`), N = pack.col(`${k}n`), next = lines(k), out: Line[][] = []; let n = 0; for (const r of R) { const rings: Line[] = []; for (let j = 0; j < r; j++) rings.push(next(N[n++])); out.push(rings); } return out; };
  const decks: Deck[] = [];
  { const N = pack.col('dn'), M = pack.col('dm'), Y = pack.col('dy'), G = pack.col('dg'), next = lines('d'); let k = 0; for (let i = 0; i < N.length; i++) { const n = N[i], cm = (a: Int32Array) => Float64Array.from(a.subarray(k, k + n), (v) => v / 100); decks.push({ width: M[i * 3] / DM, w0: M[i * 3 + 1] / DM, w1: M[i * 3 + 2] / DM, p: next(n), y: cm(Y), g: cm(G) }); k += n; } }
  const tn = pack.col('tx').length, H = pack.col('h'), w = head.size / HSTEP + HPAD * 2, terrain = new Float32Array(w * w), raw = new Int32Array(w * w);
  for (let j = 0, i = 0; j < w; j++) for (let k = 0; k < w; k++, i++) { raw[i] = (H[i] ?? 0) + (k ? raw[i - 1] : 0) + (j ? raw[i - w] : 0) - (k && j ? raw[i - w - 1] : 0); terrain[i] = raw[i] / HQ; }
  return { x: head.x, z: head.z, size: head.size, tiles, ways, paths, green: areas('g'), lake: areas('l'), land: areas('s').flat(), trees: lines('t')(tn), decks, terrain, ground: head.ground && { ...head.ground, data: pack.col('m') } };
}

/** Bilinear ground elevation from the 32 m samples. */
export function terrainAt(s: Source, x: number, z: number) {
  const w = s.size / HSTEP + HPAD * 2, fx = Math.min(Math.max((x - s.x * s.size) / HSTEP - 0.5 + HPAD, 0), w - 1.001), fz = Math.min(Math.max((z - s.z * s.size) / HSTEP - 0.5 + HPAD, 0), w - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, h = s.terrain, o = j * w + i;
  return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + w] * (1 - a) + h[o + w + 1] * a) * b;
}
export function minGround(s: Source, ring: Line) { let m = Infinity; for (let i = 0; i < ring.length; i += 2) m = Math.min(m, terrainAt(s, ring[i], ring[i + 1])); return m; }
