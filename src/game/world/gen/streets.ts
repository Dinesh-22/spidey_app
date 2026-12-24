import { gridHeight, Q, Y_OFF, type Edge } from '../format';
import { SIGNAL } from '../roads';
import type { PropBag } from './buildings';
import { terrainAt, type Line, type Source, type Way } from './pack';
import { hash2, Rng } from './rng';

const TILE = 256;
const CURBSIDE = ['tree', 'lamp', 'signal', 'hydrant', 'trash', 'bench', 'mailbox', 'shelter', 'newsbox', 'rack', 'barrier', 'planter'];
interface Step { x: number; z: number; tx: number; tz: number; s: number }
const total = (p: Line) => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
/** Points every `step` metres from `start`, stopping short of `end`, with unit tangents. */
function along(p: Line, step: number, start: number, end: number): Step[] {
  const out: Step[] = []; let c = 0, s = Math.max(start, 0);
  for (let i = 2; i < p.length; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], l = Math.hypot(dx, dz); if (l < 1e-6) continue; while (s < c + l && s < end) { out.push({ x: p[i - 2] + (dx * (s - c)) / l, z: p[i - 1] + (dz * (s - c)) / l, tx: dx / l, tz: dz / l, s }); s += step; } c += l; }
  return out;
}
const reversed = (p: Line) => { const o = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = p[p.length - 2 - i]; o[i + 1] = p[p.length - 1 - i]; } return o; };
/** A road belongs to the tile holding its middle vertex. */
export const owner = (w: Way): [number, number] => { const n = w.p.length / 2; if (n === 2) return [Math.floor((w.p[0] + w.p[2]) / 2 / TILE), Math.floor((w.p[1] + w.p[3]) / 2 / TILE)]; const m = Math.floor(n / 2) * 2; return [Math.floor(w.p[m] / TILE), Math.floor(w.p[m + 1] / TILE)]; };

/** Lane paint, crosswalks, street furniture and the traffic graph for one tile. `free` rejects spots on roads, water or buildings. */
export function streets(src: Source, tx: number, tz: number, r: Rng, H: Float32Array, grid: number, props: PropBag, free: (x: number, z: number, d: number) => boolean) {
  const x0 = tx * TILE, z0 = tz * TILE, mark: number[] = [], edges: Edge[] = [], pts: number[] = [];
  const put = (k: string, x: number, z: number, yaw: number, s: number) => { (props[k] ??= []).push([x, null, z, yaw, s]); };
  /** Extra furniture draws from its own generator, so the established trees, lamps and parked cars stay where they are. */
  const extra = new Rng(hash2(tx * 31 + 7, tz * 17 - 3)), clear = (px: number, pz: number, d: number) => { for (const k of CURBSIDE) for (const q of props[k] ?? []) if (Math.hypot(q[0] - px, q[2] - pz) < d) return false; return true; };
  const i16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));
  const quad = (x: number, z: number, ax: number, az: number, hl: number, hw: number, kind: number) => {
    const lx = ax * hl, lz = az * hl, sx = -az * hw, sz = ax * hw;
    for (const [i, j] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) { const px = x + lx * i + sx * j - x0, pz = z + lz * i + sz * j - z0; mark.push(i16((px - TILE / 2) * Q), Math.round((gridHeight(H, grid, TILE, px, pz) + 0.035 - Y_OFF) * Q), i16((pz - TILE / 2) * Q), kind); }
  };
  for (const e of src.ways) {
    if (e.service) continue; const o = owner(e); if (o[0] !== tx || o[1] !== tz) continue; const { p, w } = e, m = p.length / 2;
    if (e.bridge) { let mx = 0, mz = 0; for (let i = 0; i < p.length; i += 2) { mx += p[i] / m; mz += p[i + 1] / m; } if (e.overWater || terrainAt(src, mx, mz) < 2.5) continue; }
    const L = total(p), c0 = Math.max(e.c0, 0), c1 = Math.max(e.c1, 0), a = c0 + (c0 ? 4.4 : 0), b = c1 + (c1 ? 4.4 : 0);
    edges.push([e.n0, e.n1, w, e.lanes, +e.oneway, e.cls, pts.length / 2, m, c0, c1]); for (let i = 0; i < p.length; i += 2) pts.push(p[i] - x0, p[i + 1] - z0);
    if (L < a + b + 6) continue;
    const surf = e.cls > 0, drive = w - (surf ? 4.8 : 0), n = Math.max(e.lanes, 1), lw = drive / n;
    for (const c of along(p, 9, a + 4, L - b - 4)) for (let k = 1; k < n; k++) { if (!e.oneway && k === n / 2) continue; const q = -drive / 2 + k * lw; quad(c.x - c.tz * q, c.z + c.tx * q, c.tx, c.tz, 1.5, 0.07, 0); }
    if (!e.oneway && n > 1) for (const c of along(p, 4, a + 2, L - b - 2)) for (const q of [-0.16, 0.16]) quad(c.x - c.tz * q, c.z + c.tx * q, c.tx, c.tz, 2, 0.06, 1);
    if (!surf) continue;
    if (L > 28) for (const [end, cl] of [[0, c0], [1, c1]]) {
      if (!cl) continue; const c = along(end ? reversed(p) : p, 1e6, cl + 2.6, L)[0]; if (!c) continue; const k = Math.floor(w / 1.2), sx = -c.tz, sz = c.tx;
      for (let i = 0; i < k; i++) { const q = (i - (k - 1) / 2) * 1.2; quad(c.x + sx * q, c.z + sz * q, c.tx, c.tz, 1.5, 0.3, 2); }
      if (end || !e.oneway) {
        const q = e.oneway ? 0 : -w / 4; quad(c.x + c.tx * 2.6 + sx * q, c.z + c.tz * 2.6 + sz * q, sx, sz, e.oneway ? w / 2 : w / 4, 0.22, 2);
        // Signal mast on the far-right corner, facing the approach.
        if (w > 8) { const x = c.x - c.tx * 0.2 - sx * (w / 2 + 0.9), z = c.z - c.tz * 0.2 - sz * (w / 2 + 0.9); if (free(x, z, 0.3)) put('signal', x, z, Math.atan2(c.tx, c.tz), SIGNAL.code(end ? e.n1 : e.n0, c.tx, c.tz)); }
      }
    }
    along(p, 28, a + 5, L - b - 2).forEach((c, j) => { const k = j % 2 ? 1 : -1, sx = -c.tz * k, sz = c.tx * k, x = c.x + sx * (w / 2 + 0.7), z = c.z + sz * (w / 2 + 0.7); if (free(x, z, 0.4)) put('lamp', x, z, Math.atan2(-sx, -sz), 1); });
    const quiet = e.cls >= 3;
    for (const g of [-1, 1]) for (const c of along(p, 9.5, a + 3, L - b - 2)) {
      const sx = -c.tz * g, sz = c.tx * g, x = c.x + sx * (w / 2 + 1.5), z = c.z + sz * (w / 2 + 1.5);
      if (r.next() < (quiet ? 0.5 : 0.28) && free(x, z, 1)) put('tree', x, z, r.range(0, 6.28), r.range(0.55, 0.95));
      const u = r.next(), k = u < 0.07 ? 'hydrant' : u < 0.2 ? 'trash' : u < 0.23 ? 'bench' : u < 0.26 ? 'mailbox' : ''; if (!k) continue;
      const fx = c.x + c.tx * 4.6 + sx * (w / 2 + 0.75), fz = c.z + c.tz * 4.6 + sz * (w / 2 + 0.75); if (free(fx, fz, 0.4)) put(k, fx, fz, Math.atan2(c.tx, c.tz), 1);
    }
    for (const g of [-1, 1]) {
      if (e.cls === 1 && g > 0) continue; const d = e.oneway || g > 0 ? 1 : -1;
      for (const c of along(p, 6, a + 7, L - b - 2)) if (r.next() < 0.55) put('car', c.x - c.tz * g * (w / 2 - 1.15), c.z + c.tx * g * (w / 2 - 1.15), Math.atan2(c.tx * d, c.tz * d), r.int(64));
    }
    curbLanes(p, e, L, a, b, quad); furnish(p, e, L, a, b, extra, put, (px, pz, d) => free(px, pz, d) && clear(px, pz, d + 0.9));
  }
  return { mark: Int16Array.from(mark), edges, epts: Float32Array.from(pts) };
}

/** Parking bays, and a painted bicycle lane on the curb side that avenues keep free of parked cars. */
function curbLanes(p: Line, e: Way, L: number, a: number, b: number, quad: (x: number, z: number, ax: number, az: number, hl: number, hw: number, kind: number) => void) {
  for (const g of [-1, 1]) {
    const line = (e.w / 2 - 2.35) * g, mid = (e.w / 2 - 1.3) * g;
    if (e.cls === 1 && g > 0) { for (const c of along(p, 6, a + 4, L - b - 3)) { quad(c.x - c.tz * mid, c.z + c.tx * mid, c.tx, c.tz, 3, 0.8, 3); quad(c.x - c.tz * line, c.z + c.tx * line, c.tx, c.tz, 3, 0.07, 0); } continue; }
    for (const c of along(p, 6, a + 4, L - b - 2)) { quad(c.x - c.tz * line, c.z + c.tx * line, c.tx, c.tz, 0.55, 0.05, 0); const q = line + 0.45 * g; quad(c.x - c.tz * q, c.z + c.tx * q, -c.tz, c.tx, 0.45, 0.05, 0); }
  }
}
/** Shelters, news boxes, bicycle racks, planters and the odd work site, all in the strip beside the curb so the walkway stays open. */
function furnish(p: Line, e: Way, L: number, a: number, b: number, x: Rng, put: (k: string, x: number, z: number, yaw: number, s: number) => void, open: (x: number, z: number, d: number) => boolean) {
  for (const g of [-1, 1]) {
    let shelter = e.cls <= 2 && L > 60 && x.next() < 0.45;
    for (const c of along(p, 9.5, a + 9.6, L - b - 6)) {
      const sx = -c.tz * g, sz = c.tx * g, at = (d: number): [number, number] => [c.x + sx * (e.w / 2 + d), c.z + sz * (e.w / 2 + d)], u = x.next(), road = Math.atan2(-sx, -sz);
      if (shelter) { const [px, pz] = at(1.05); if (open(px, pz, 1.9)) { put('shelter', px, pz, road, 1); shelter = false; continue; } }
      const k = u < 0.1 ? 'newsbox' : u < 0.22 ? 'rack' : u < 0.38 ? 'planter' : u < 0.415 ? 'barrier' : ''; if (!k) continue;
      const [px, pz] = at(k === 'planter' ? 0.85 : 0.7); if (open(px, pz, 0.7)) put(k, px, pz, road, 1);
    }
  }
}
