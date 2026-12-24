import { gridHeight, Q, Y_OFF, type TileData, type TileHeader } from '../format';
import { bridgeParts, emitBridges } from './bridges';
import { classify, emitBuilding, emitFar, type PropBag, type SocketPoint, type Wall } from './buildings';
import { contains, edgeDistance, Field } from './field';
import { Mesh } from './mesh';
import { CHUNK, minGround, SKY, terrainAt, type Building, type Source } from './pack';
import { hash2, Rng } from './rng';
import { streets } from './streets';

const TILE = 256;
/** Ground map: 512 texels plus one of true border, so filtering is continuous across tiles. */
export const GROUND_PX = 514;
const PROPS = ['lamp', 'signal', 'tree', 'watertower', 'bulkhead', 'hvac', 'vent', 'duct', 'antenna', 'skylight', 'fireescape', 'hydrant', 'trash', 'bench', 'car', 'mailbox', 'shelter', 'newsbox', 'rack', 'planter', 'barrier', 'awning', 'balcony', 'fan', 'pipes', 'hatch'];
export type Neighbours = (cx: number, cz: number) => Source | undefined;

/** Manhattan test used only for style and yard rules: between the two rivers' axes, in a frame rotated 29 degrees. */
const COS = Math.cos(0.5061), SIN = Math.sin(0.5061);
export function isManhattan(x: number, z: number) { const u = x * SIN - z * COS, v = x * COS + z * SIN; return v > -1900 && v < (u < 5200 ? 2250 : 1650) && u > -7300 && u < 14500; }

interface Ground { rgba: Uint8Array<ArrayBuffer>; road: Field; green: Field; park: Field; water: Field; sea: Field }
/** Outside Manhattan everything well back from the street counts as yard. */
const yard = (road: number, x: number, z: number) => (isManhattan(x, z) ? -Infinity : -road - 5.5);
/** Signed-distance ground map: R road, G vegetation, B water. Positive inside. */
export function groundFields(src: Source, x0: number, z0: number, size: number, clamp: number, yards = true, px = 512): Ground {
  const n = px + 2, tex = size / px, make = () => new Field(x0 - tex / 2, z0 - tex / 2, n, tex, clamp), road = make(), path = make(), park = make(), green = make(), sea = make(), water = make();
  for (const w of src.ways) if (!w.overWater) road.stroke(w.p, w.w / 2);
  for (const p of src.paths) if (p.area) path.polygon([p.p]); else path.stroke(p.p, p.w / 2);
  for (const g of src.green) park.polygon(g); for (const g of src.lake) water.polygon(g); sea.polygon(src.land, true);
  const rgba = new Uint8Array(n * n * 4), e = (v: number) => Math.max(0, Math.min(255, Math.round((v / clamp) * 127 + 128)));
  for (let i = 0, o = 0; i < n * n; i++, o += 4) {
    const r = road.d[i], w = (water.d[i] = Math.min(Math.max(water.d[i], sea.d[i]), -r)); let g = park.d[i];
    if (yards) g = Math.max(g, yard(r, x0 + ((i % n) - 0.5) * tex, z0 + (Math.floor(i / n) - 0.5) * tex)); g = green.d[i] = Math.min(g, -path.d[i], -r, -w);
    rgba[o] = e(r); rgba[o + 1] = e(g); rgba[o + 2] = e(w); rgba[o + 3] = 255;
  }
  return { rgba, road, green, park, water, sea };
}

/** (n+1)^2 heights. Vertices well inside open water sit at sea level. */
function heightGrid(src: Source, x0: number, z0: number, size: number, n: number, sea: Field) {
  const h = new Float32Array((n + 1) ** 2); for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const x = x0 + (i / n) * size, z = z0 + (j / n) * size; h[j * (n + 1) + i] = terrainAt(src, x, z) * (1 - Math.max(0, Math.min(1, sea.smooth(x, z) / 6 + 0.5))); } return h;
}

/** Footprints of this and the eight surrounding tiles in an 8 m hash, for party walls and placement. */
class Footprints {
  private cells = new Map<number, Building[]>(); private stamp = new Map<Building, number>(); private tick = 0;
  constructor(tx: number, tz: number, near: Neighbours, private x0 = tx * TILE - 8, private z0 = tz * TILE - 8) {
    for (let j = tz - 1; j <= tz + 1; j++) for (let i = tx - 1; i <= tx + 1; i++) {
      const cx = Math.floor(i / 4), cz = Math.floor(j / 4), s = near(cx, cz); if (!s) continue;
      for (const b of s.tiles[(j - cz * 4) * 4 + i - cx * 4]) { const c = (v: number, o: number) => Math.min(96, Math.max(-64, Math.floor((v - o) / 8))); for (let v = c(b.z0 - 2.5, this.z0); v <= c(b.z1 + 2.5, this.z0); v++) for (let u = c(b.x0 - 2.5, this.x0); u <= c(b.x1 + 2.5, this.x0); u++) { const k = v * 1024 + u, l = this.cells.get(k); if (l) l.push(b); else this.cells.set(k, [b]); } }
    }
  }
  private at(x: number, z: number) { return this.cells.get(Math.min(96, Math.max(-64, Math.floor((z - this.z0) / 8))) * 1024 + Math.min(96, Math.max(-64, Math.floor((x - this.x0) / 8)))); }
  /** A lot-line wall stays windowless when a neighbour hides most of it, or when it is a low-rise party wall. */
  covered = (x: number, z: number, top: number, self: Building) => { for (const b of this.at(x, z) ?? []) if (b !== self && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && (b.top - self.gz > 0.72 * (top - self.gz) || top - self.gz < 32) && contains(b.ring, x, z)) return true; return false; };
  within(x: number, z: number, d: number) { for (const b of this.at(x, z) ?? []) if (x >= b.x0 - d && x <= b.x1 + d && z >= b.z0 - d && z <= b.z1 + d && (contains(b.ring, x, z) || edgeDistance(b.ring, x, z) <= d)) return true; return false; }
}
const usable = (b: Building) => b.area >= 6 && b.h <= 600;

/** Full-detail 256 m tile. `near` supplies the packed file for a chunk; files around the tile must already be resolvable. */
export function detailTile(tx: number, tz: number, near: Neighbours): TileData {
  const cx0 = Math.floor(tx / 4), cz0 = Math.floor(tz / 4), src = near(cx0, cz0); if (!src) throw new Error(`no city data for tile ${tx},${tz}`);
  const x0 = tx * TILE, z0 = tz * TILE, cx = x0 + TILE / 2, cz = z0 + TILE / 2, man = isManhattan(cx, cz), r = new Rng(hash2(tx, tz)), key = `${tx}_${tz}`, grid = 32;
  const g = groundFields(src, x0, z0, TILE, 8), H = heightGrid(src, x0, z0, TILE, grid, g.sea), feet = new Footprints(tx, tz, near);
  const free = (x: number, z: number, d: number) => g.road.at(x, z) < -0.2 && g.water.at(x, z) <= 0 && !feet.within(x, z, d);
  const M = new Mesh(cx, cz, Q), sock: SocketPoint[] = [], props: PropBag = {}, chunks: [number, number][] = [], names: [string, number, number, number][] = [], sign: number[] = [], broadway = Math.hypot(cx, cz) < 700; let from = 0, top = 5;
  for (const b of src.tiles[(tz - cz0 * 4) * 4 + tx - cx0 * 4]) {
    if (!usable(b)) continue; const look = classify(b, man), walls = emitBuilding(b, M, look, minGround(src, b.ring), feet.covered, sock, props); top = Math.max(top, b.top);
    if (M.ni - from > 4500) { chunks.push([from, M.ni - from]); from = M.ni; }
    if (b.name && b.h > 60) names.push([b.name, Math.round(b.cx), Math.round(b.top), Math.round(b.cz)]);
    if (broadway) for (const w of walls) boards(b, w, g.road, look.rng, cx, cz, sign);
  }
  emitBridges(src, key, M); for (const s of bridgeParts(src).sockets.get(key) ?? []) sock.push(s);
  if (M.ni > from) chunks.push([from, M.ni - from]);
  const st = streets(src, tx, tz, r, H, grid, props, free), trees = (props.tree ??= []);
  for (let i = 0; i < src.trees.length; i += 2) { const x = src.trees[i], z = src.trees[i + 1]; if (x >= x0 && x < x0 + TILE && z >= z0 && z < z0 + TILE && free(x, z, 0.5)) trees.push([x, null, z, r.range(0, 6.28), r.range(0.7, 1.15)]); }
  // Parkland and yard planting on a jittered grid.
  for (let z = z0 + 4.25; z < z0 + TILE; z += 8.5) for (let x = x0 + 4.25; x < x0 + TILE; x += 8.5) {
    const px = x + r.range(-3.6, 3.6), pz = z + r.range(-3.6, 3.6), u = r.next(); if (px < x0 || px >= x0 + TILE || pz < z0 || pz >= z0 + TILE || g.green.at(px, pz) <= 0) continue;
    if (u < (g.park.at(px, pz) > 0 ? 0.12 + 0.62 * grove(px, pz) : 0.16) && free(px, pz, 2.2)) trees.push([px, null, pz, r.range(0, 6.28), r.range(0.8, 1.5)]);
  }
  const prop: number[] = [], table: Record<string, [number, number]> = {};
  for (const k of PROPS) { const l = props[k]?.filter((q) => Math.abs(q[0] - cx) < 500 && Math.abs(q[2] - cz) < 500); if (!l?.length) continue; table[k] = [prop.length / 5, l.length]; for (const q of l) prop.push(q[0] - cx, q[1] ?? gridHeight(H, grid, TILE, q[0] - x0, q[2] - z0), q[2] - cz, q[3], q[4]); }
  const S = new Int16Array(sock.length * 4); sock.forEach((q, i) => { S[i * 4] = Math.round((q[0] - cx) * Q); S[i * 4 + 1] = Math.round((q[1] - Y_OFF) * Q); S[i * 4 + 2] = Math.round((q[2] - cz) * Q); S[i * 4 + 3] = Math.round((q[3] / Math.PI) * 8000) * 2 + q[4]; });
  const cls = new Uint8Array(4096); for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const x = x0 + i * 4 + 2, z = z0 + j * 4 + 2; cls[j * 64 + i] = g.water.at(x, z) > 0 ? 3 : g.road.at(x, z) > 0 ? 1 : g.green.at(x, z) > 0 ? 2 : 0; }
  const m = M.finish(), head: TileHeader = { v: 2, lod: 0, tx, tz, size: TILE, grid, clamp: 8, u32: m.u32, chunks, props: table, edges: st.edges, names, top };
  return { head, cx, cz, vert: m.vert, idx: m.idx, height: H, ground: g.rgba, cls, mark: st.mark, prop: Float32Array.from(prop), sock: S, sign: Float32Array.from(sign), epts: st.epts };
}
const grove = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x / 41) * Math.cos(z / 37);

/** Illuminated original signage on facades facing the Times Square bowtie. */
function boards(b: Building, w: Wall, road: Field, r: Rng, cx: number, cz: number, out: number[]) {
  if (w.len <= 7 || w.lo >= b.gz + 1 || w.top - b.gz <= 12) return; const mx = (w.ax + w.bx) / 2, mz = (w.az + w.bz) / 2, D = Math.hypot(mx, mz - 40);
  if (D > 330 || road.at(mx + w.nx * 9, mz + w.nz * 9) < 0 || r.next() > 1.1 - D / 420) return;
  const lim = Math.min(w.top - 1, b.gz + (D < 200 ? 52 : 26)), bay = Math.max(1, Math.floor(w.len / 18));
  for (let y = b.gz + r.range(6, 8); y < lim - 4; ) { const h = Math.min(r.range(5, 13), lim - y); for (let q = 0; q < bay; q++) if (r.next() < 0.8) { const f = (q + 0.5) / bay; out.push(w.ax + (w.bx - w.ax) * f + w.nx * 0.35 - cx, y + h / 2, w.az + (w.bz - w.az) * f + w.nz * 0.35 - cz, Math.atan2(w.nx, w.nz), (w.len / bay) * 0.9, h, r.int(256), D); } y += h + 1.2; }
}

function farMesh(src: Source, lod: 1 | 2, tx: number, tz: number) {
  const size = src.size, cells = size / TILE, s = cells / 4, x0 = tx * size, z0 = tz * size, M = new Mesh(x0 + size / 2, z0 + size / 2, lod === 1 ? 32 : 8), ranges: [number, number][] = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const a = M.ni;
    for (let v = j * s; v < (j + 1) * s; v++) for (let u = i * s; u < (i + 1) * s; u++) {
      emitBridges(src, `${tx * cells + u}_${tz * cells + v}`, M);
      for (const b of src.tiles[v * cells + u]) { if (!usable(b) || (lod === 1 ? b.h < 7 && b.area < 60 : b.h < SKYLINE)) continue; emitFar(b, M, classify(b, isManhattan(b.cx, b.cz)), minGround(src, b.ring)); }
    }
    ranges.push([a, M.ni - a]);
  }
  return { M, ranges };
}
/** Buildings at least this tall appear at the farthest level. */
export const SKYLINE = 48;

/** Simplified 1,024 m cell, split in 16 ranges matching its detail tiles. */
export function middleTile(src: Source): TileData {
  const { x: tx, z: tz } = src, size = CHUNK, x0 = tx * size, z0 = tz * size, cx = x0 + size / 2, cz = z0 + size / 2, grid = 64, r = new Rng(hash2(tx + 5000, tz)), { M, ranges } = farMesh(src, 1, tx, tz), g = groundFields(src, x0, z0, size, 32), H = heightGrid(src, x0, z0, size, grid, g.sea), tree: number[] = [];
  for (let z = z0 + 7.5; z < z0 + size; z += 15) for (let x = x0 + 7.5; x < x0 + size; x += 15) { const px = x + r.range(-6, 6), pz = z + r.range(-6, 6); if (r.next() < 0.25 + 0.7 * grove(px, pz) && g.park.at(px, pz) > 0 && g.green.at(px, pz) > 0) tree.push(px - cx, gridHeight(H, grid, size, px - x0, pz - z0), pz - cz, Math.max(0, Math.min(3, Math.floor((px - x0) / TILE))) + 4 * Math.max(0, Math.min(3, Math.floor((pz - z0) / TILE)))); }
  const m = M.finish(); return { head: { v: 2, lod: 1, tx, tz, size, q: 32, grid, clamp: 32, u32: m.u32, ranges, top: m.idx.length ? M.maxTop : 5 }, cx, cz, vert: m.vert, idx: m.idx, height: H, ground: g.rgba, tree: Float32Array.from(tree) };
}

export const SKY_CLAMP = 96;
/** 4,096 m skyline cell. Its ground map is resolved offline, since drawing it here would need every street in 16 chunks. */
export function skyTile(src: Source): TileData {
  const { x: tx, z: tz } = src, size = SKY, x0 = tx * size, z0 = tz * size, grid = 64, { M, ranges } = farMesh(src, 2, tx, tz), ground = skyGround(src), H = new Float32Array((grid + 1) ** 2);
  const sea = (x: number, z: number) => { const f = (v: number) => Math.min(GROUND_PX - 1, Math.max(0, Math.round(v / (size / 512) + 0.5))); return ((ground[(f(z - z0) * GROUND_PX + f(x - x0)) * 4 + 2] - 128) / 127) * SKY_CLAMP; };
  for (let j = 0; j <= grid; j++) for (let i = 0; i <= grid; i++) { const x = x0 + (i / grid) * size, z = z0 + (j / grid) * size; H[j * (grid + 1) + i] = terrainAt(src, x, z) * (1 - Math.max(0, Math.min(1, sea(x, z) / 6 + 0.5))); }
  const m = M.finish(); return { head: { v: 2, lod: 2, tx, tz, size, q: 8, grid, clamp: SKY_CLAMP, u32: m.u32, ranges, top: m.idx.length ? M.maxTop : 5 }, cx: x0 + size / 2, cz: z0 + size / 2, vert: m.vert, idx: m.idx, height: H, ground };
}
/** Expands the packed skyline ground map to the runtime layout. Yards are left out of the file and added here on request. */
export function skyGround(src: Source, yards = true): Uint8Array<ArrayBuffer> {
  const n = GROUND_PX, out = new Uint8Array(n * n * 4), g = src.ground; for (let i = 0; i < out.length; i += 4) { out[i + 3] = 255; out[i + 2] = 255; } if (!g) return out;
  const w = g.px + 2, v = new Float32Array(w * w), k = g.px / 512, tex = src.size / 512, metres = SKY_CLAMP / 127;
  for (let c = 0, p = 0; c < 3; c++) {
    for (let j = 0, i = 0; j < w; j++) for (let x = 0; x < w; x++, i++) v[i] = g.data[p++] + (x ? v[i - 1] : j ? v[i - w] : 0);
    for (let j = 0, o = c; j < n; j++) for (let i = 0; i < n; i++, o += 4) {
      const fx = Math.max(0, Math.min(w - 1.001, (i - 0.5) * k + 0.5)), fz = Math.max(0, Math.min(w - 1.001, (j - 0.5) * k + 0.5)), a = Math.floor(fx), b = Math.floor(fz), s = fx - a, t = fz - b, q = b * w + a;
      out[o] = Math.min(255, Math.round(((v[q] * (1 - s) + v[q + 1] * s) * (1 - t) + (v[q + w] * (1 - s) + v[q + w + 1] * s) * t) * g.step));
    }
  }
  if (yards) for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o += 4) { const y = Math.min(yard((out[o] - 128) * metres, src.x * src.size + (i - 0.5) * tex, src.z * src.size + (j - 0.5) * tex), (128 - out[o + 2]) * metres); out[o + 1] = Math.max(out[o + 1], Math.min(255, Math.round(y / metres + 128))); }
  return out;
}
