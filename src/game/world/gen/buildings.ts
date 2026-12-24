import { Earcut } from 'three/src/extras/Earcut.js';
import { contains, edgeDistance } from './field';
import type { Look, Mesh } from './mesh';
import { Era, Mat, ringArea, type Building, type Line } from './pack';
import { Rng } from './rng';

/** Facade styles understood by render/facade.ts. The high bits mark special surfaces. */
export const enum Style { Brick, Brownstone, Limestone, Glass, Concrete, HighBrick, Steel, Siding, Industrial, Blank = 16, Roof = 32, Trim = 48 }
const PALETTE: Record<number, string[]> = {
  [Style.Brick]: ['7d4a3b', '6f4337', '8a5f4e', '633a31', '937060', '84695a'], [Style.Brownstone]: ['6b4636', '7a5444', '5e4034', '836250'],
  [Style.Limestone]: ['c9bda4', 'bdb29c', 'd3c9b4', 'b0a48e', 'a99c86'], [Style.Glass]: ['6f8a99', '5d7887', '7f98a3', '4c6470', '8096a0', '55707a'],
  [Style.Concrete]: ['a8a49a', 'b8b4ab', '8f8c85', 'c4beb2'], [Style.HighBrick]: ['94705c', 'a99480', '7d574a', 'b5aa98', 'c6c0b4', '734f43'],
  [Style.Steel]: ['2e3336', '3a3f42', '26292c', '4a4540'], [Style.Siding]: ['c9c5b8', 'a9b3b8', 'b8ab93', 'd8d3c6', '8d9a94', 'a88f7b'], [Style.Industrial]: ['8d6a55', '9a9488', '7c5a49', 'a69c8b'],
};
const LANDMARK: Record<string, [Style, string]> = {
  'Empire State Building': [Style.Limestone, 'c6bba6'], 'Chrysler Building': [Style.Limestone, 'c2c0b8'], '30 Rockefeller Plaza': [Style.Limestone, 'c9bfaa'],
  'One World Trade Center': [Style.Glass, '7e98a6'], 'MetLife Building': [Style.Concrete, 'b5ada0'], 'Seagram Building': [Style.Steel, '3a2f26'],
};
export const LANDMARKS = Object.keys(LANDMARK);
type Rgb = [number, number, number];
const rgb = (h: string): Rgb => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];

export interface Styled { style: Style; tint: Rgb; rng: Rng }
/** Mapped material, era and colour win; anything unmapped gets a deterministic guess from height and place. */
export function classify(b: Building, manhattan: boolean): Styled {
  const r = new Rng(b.seed), h = b.h, mark = b.name ? LANDMARK[b.name] : undefined; if (mark) return { style: mark[0], tint: rgb(mark[1]), rng: r };
  let s: Style;
  if (b.mat === Mat.Brick) s = h < 28 ? Style.Brick : Style.HighBrick;
  else if (b.mat === Mat.Glass) s = r.pick([[Style.Glass, 8], [Style.Steel, 2]]);
  else if (b.mat === Mat.Concrete) s = Style.Concrete;
  else if (b.mat === Mat.Metal) s = Style.Steel;
  else if (b.mat === Mat.Stone) s = Style.Limestone;
  else if (b.mat === Mat.Industrial) s = Style.Industrial;
  else if (!manhattan && h < 13) s = b.area < 220 ? r.pick([[Style.Siding, 6], [Style.Brick, 4]]) : r.pick([[Style.Brick, 5], [Style.Industrial, 5]]);
  else if (b.era === Era.Modern && h > 45) s = r.pick([[Style.Glass, 6], [Style.Steel, 1], [Style.Concrete, 1.5], [Style.HighBrick, 1.5]]);
  else if (b.era === Era.Prewar && h > 28) s = r.pick([[Style.Limestone, 6], [Style.HighBrick, 4]]);
  else if (h < 26) s = r.pick([[Style.Brick, 6], [Style.Brownstone, 1.6], [Style.Limestone, 1.2], [Style.Industrial, 0.8]]);
  else if (h < 60) s = r.pick([[Style.HighBrick, 4.5], [Style.Limestone, 3.5], [Style.Concrete, 1.2], [Style.Glass, 0.8]]);
  else if (h < 120) s = r.pick([[Style.Limestone, 3], [Style.HighBrick, 2.2], [Style.Glass, 2.8], [Style.Concrete, 1], [Style.Steel, 1]]);
  else s = r.pick([[Style.Glass, 5.5], [Style.Limestone, 2], [Style.Steel, 1.7], [Style.Concrete, 0.8]]);
  const c = b.colour >= 0 ? ([b.colour >> 16, (b.colour >> 8) & 255, b.colour & 255].map((v) => 30 + v * 0.78) as Rgb) : rgb(PALETTE[s][r.int(PALETTE[s].length)]);
  return { style: s, tint: c.map((v) => Math.max(0, Math.min(255, Math.floor(v * r.range(0.93, 1.07))))) as Rgb, rng: r };
}

/** One exposed wall, A to B running left to right seen from outside. `u0` and `run` place it in its unbroken facade. */
export interface Wall { ax: number; az: number; bx: number; bz: number; nx: number; nz: number; lo: number; top: number; len: number; u0: number; run: number }

/**
 * Source roofs are flat polygons that tile the footprint, so walls follow from their edges: each stretch drops to the
 * highest lower roof beside it, or to the ground. Checked against the surveyed walls: total area agrees within 0.3 %.
 */
export function deriveWalls(b: Building): Wall[] {
  const out: Wall[] = [], many = b.roofs.length > 1, ts: number[] = [];
  for (const r of b.roofs) {
    const p = r.p, sg = ringArea(p) > 0 ? 1 : -1, y = r.y;
    for (let i = p.length - 2, j = 0; j < p.length; i = j, j += 2) {
      const x0 = p[i], z0 = p[i + 1], dx = p[j] - x0, dz = p[j + 1] - z0, L = Math.hypot(dx, dz); if (L < 0.05) continue;
      const nx = (dz / L) * sg, nz = (-dx / L) * sg; ts.length = 0; ts.push(0, 1);
      if (many) for (const o of b.roofs) if (o !== r) for (let k = 0; k < o.p.length; k += 2) { const vx = o.p[k] - x0, vz = o.p[k + 1] - z0, t = (vx * dx + vz * dz) / (L * L); if (t > 0.001 && t < 0.999 && Math.abs(vx * nx + vz * nz) < 0.2) ts.push(t); }
      if (ts.length > 2) ts.sort((a, c) => a - c);
      let from = 0, lo = NaN;
      const flush = (to: number) => {
        if (!(y - lo > 0.1) || (to - from) * L < 0.05) return; const a = sg > 0 ? to : from, c = sg > 0 ? from : to, len = (to - from) * L;
        out.push({ ax: x0 + dx * a, az: z0 + dz * a, bx: x0 + dx * c, bz: z0 + dz * c, nx, nz, lo, top: y, len, u0: 0, run: len });
      };
      for (let k = 1; k < ts.length; k++) {
        if ((ts[k] - ts[k - 1]) * L < 0.05 && ts.length > 2) continue;
        let g = b.gz; if (many) { const m = (ts[k] + ts[k - 1]) / 2, x = x0 + dx * m + nx * 0.12, z = z0 + dz * m + nz * 0.12; for (const o of b.roofs) if (o !== r && o.y > g && contains(o.p, x, z)) g = o.y; }
        if (g !== lo) { if (lo === lo) flush(ts[k - 1]); from = lo === lo ? ts[k - 1] : 0; lo = g; }
      }
      flush(1);
    }
  }
  // Chain walls that continue in the same plane at the same height, so windows line up across the joint.
  const key = (x: number, z: number, t: number) => ((Math.round(x * 10) & 0xffff) * 65536 + (Math.round(z * 10) & 0xffff)) * 65536 + (Math.round(t * 10) & 0xffff), start = new Map<number, number>(), next = new Int32Array(out.length).fill(-1), has = new Uint8Array(out.length);
  out.forEach((w, i) => start.set(key(w.ax, w.az, w.top), i));
  out.forEach((w, i) => { const j = start.get(key(w.bx, w.bz, w.top)); if (j !== undefined && j !== i && !has[j] && w.nx * out[j].nx + w.nz * out[j].nz > 0.998) { next[i] = j; has[j] = 1; } });
  for (let i = 0; i < out.length; i++) { if (has[i] || next[i] < 0) continue; let t = 0; for (let j = i; j >= 0; j = next[j]) { out[j].u0 = t; t += out[j].len; } for (let j = i; j >= 0; j = next[j]) out[j].run = t; }
  return out;
}

export type PropPoint = [x: number, y: number | null, z: number, yaw: number, scale: number];
export type PropBag = Record<string, PropPoint[]>;
export type SocketPoint = [x: number, y: number, z: number, yaw: number, kind: number];
const RADIUS: Record<string, number> = { watertower: 2.6, bulkhead: 2.4, hvac: 1.8, duct: 2 }, KIT = ['hvac', 'hvac', 'vent', 'vent', 'duct', 'antenna', 'skylight'];
/** Collision-free roof clutter, drawn from its own generator so the established layout and its colliders never move. */
const CLUTTER = ['fan', 'fan', 'pipes', 'vent', 'hatch', 'pipes', 'antenna'], SPARE: Record<string, number> = { fan: 0.9, pipes: 2.1, hatch: 1 };
/** The facade shader's hash, so geometry can line up with the windows and shop bays it paints. */
const fr = (v: number) => v - Math.floor(v);
export function h21(a: number, b: number) { let x = fr(a * 0.1031), y = fr(b * 0.1031), z = x; const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33); x += d; y += d; z += d; return fr((x + y) * z); }
const triangulate = (p: Line) => Earcut.triangulate(p as unknown as number[], []);

/** Full-detail building. `covered` tells whether a neighbour hides the wall at a point. Returns the walls for signage. */
export function emitBuilding(b: Building, M: Mesh, { style, tint, rng: r }: Styled, groundMin: number, covered: (x: number, z: number, top: number, b: Building) => boolean, sockets: SocketPoint[], props: PropBag): Wall[] {
  const look: Look = { base: b.gz, h: b.h, tint, seed: r.int(256) };
  for (const q of b.roofs) M.flat(q.p, q.y, triangulate(q.p), Style.Roof, look);
  const walls = deriveWalls(b), parapet = b.h > 7 && style !== Style.Siding, ph = style === Style.Glass || style === Style.Steel ? 0.55 : 0.95, old = style === Style.Brick || style === Style.Brownstone || style === Style.Limestone;
  let longest: Wall | null = null, front: Wall | null = null;
  for (const w of walls) {
    const { ax, az, bx, bz, nx, nz } = w, party = covered((ax + bx) / 2 + nx * 0.9, (az + bz) / 2 + nz * 0.9, w.top, b), low = w.lo < b.gz + 0.6, par = parapet && w.len > 0.3, t = w.top + (par ? ph : 0), yaw = Math.atan2(nx, nz);
    if (!longest || w.len > longest.len) longest = w;
    // Ground-level walls run below grade so they never float above interpolated terrain.
    M.wall(ax, az, bx, bz, low ? Math.min(w.lo, groundMin - 1.5) : w.lo, t, nx, nz, w.u0, w.u0 + w.len, w.run, t, party ? style | Style.Blank : style, look);
    if (par) {
      const ox = nx * 0.3, oz = nz * 0.3;
      M.wall(bx - ox, bz - oz, ax - ox, az - oz, t - ph, t, -nx, -nz, 0, 0, 0, t, Style.Trim, look);
      M.quad(ax, t, az, bx, t, bz, bx - ox, t, bz - oz, ax - ox, t, az - oz, 0, 1, 0, 0, 0, 0, t, Style.Trim, look);
      if (old && !party && w.run > 4 && t - b.gz < 45) {
        // Projecting cornice on older street walls.
        const cx = nx * 0.45, cz = nz * 0.45, hi = t - 0.05, lo = t - 0.7, st = Style.Trim + 1;
        M.wall(ax + cx, az + cz, bx + cx, bz + cz, lo, hi, nx, nz, 0, 0, 0, t, st, look);
        M.quad(ax + cx, hi, az + cz, bx + cx, hi, bz + cz, bx, hi, bz, ax, hi, az, 0, 1, 0, 0, 0, 0, t, st, look);
        M.quad(ax, lo, az, bx, lo, bz, bx + cx, lo, bz + cz, ax + cx, lo, az + cz, 0, -1, 0, 0, 0, 0, t, st, look);
      }
    }
    if (party) continue;
    if (low && w.len > 5 && (!front || w.len > front.len)) front = w;
    // Grapple sockets on exposed, wide, high walls. Kind 0 = roof edge, 1 = facade.
    if (w.len > 2.5 && w.top - b.gz > 7) {
      const k = Math.max(1, Math.floor(w.len / 9)), floor = Math.max(w.lo + 2, b.gz + 11);
      for (let j = 0; j < k; j++) { const f = (j + 0.5) / k, x = ax + (bx - ax) * f, z = az + (bz - az) * f; sockets.push([x, t - 0.4, z, yaw, 0]); for (let y = t - 14, m = 1; y > floor && m < 24; y -= 14, m++) sockets.push([x, y, z, yaw, 1]); }
    }
  }
  if (style === Style.Brick && b.h > 11 && b.h < 27 && front && r.next() < 0.55) for (let f = 0, n = Math.floor((front.top - b.gz - 4.4) / 3.3); f < n; f++) (props.fireescape ??= []).push([(front.ax + front.bx) / 2, b.gz + 4.4 + f * 3.3, (front.az + front.bz) / 2, Math.atan2(front.nx, front.nz), 1]);
  dress(b, walls, style, look.seed, covered, props);
  if (longest) for (const q of b.roofs) rooftop(b, q.p, q.y, q.area, style, Math.atan2(longest.nx, longest.nz), r, props);
  return walls;
}

function rooftop(b: Building, p: Line, y: number, area: number, style: Style, yaw: number, r: Rng, props: PropBag) {
  if (area < 45) return; const inset = 2.6; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  x0 += inset; z0 += inset; x1 -= inset; z1 -= inset; if (x0 >= x1 || z0 >= z1) return;
  const want: string[] = [], up = y - b.gz, used: [number, number, number][] = [];
  if ((style === Style.Brick || style === Style.HighBrick || style === Style.Limestone || style === Style.Industrial) && up > 16 && up < 110 && area > 90 && r.next() < 0.5) want.push('watertower');
  if (area > 70) want.push('bulkhead');
  for (let i = Math.floor(Math.min(2 + area / 130, 9)); i > 0; i--) want.push(KIT[r.int(KIT.length)]);
  for (const w of want) for (let k = 0, rad = RADIUS[w] ?? 0.8; k < 6; k++) {
    const x = r.range(x0, x1), z = r.range(z0, z1);
    if (used.some((q) => Math.hypot(x - q[0], z - q[1]) <= rad + q[2]) || !contains(p, x, z) || edgeDistance(p, x, z) < inset) continue;
    // A taller tier may stand on this roof polygon.
    if (b.roofs.some((q) => q.y > y + 0.2 && contains(q.p, x, z))) continue;
    used.push([x, z, rad]); (props[w] ??= []).push([x, y, z, yaw, r.range(0.85, 1.2)]); break;
  }
  const e = new Rng((b.seed ^ 0x51f1) + p.length + Math.round(y * 8));
  for (let i = Math.floor(Math.min(1 + area / 110, 10)); i > 0; i--) {
    const w = CLUTTER[e.int(CLUTTER.length)], rad = SPARE[w] ?? 0.8;
    for (let k = 0; k < 5; k++) {
      const x = e.range(x0, x1), z = e.range(z0, z1), turn = e.next() < 0.5 ? 0 : Math.PI / 2, scale = e.range(0.8, 1.25);
      if (used.some((q) => Math.hypot(x - q[0], z - q[1]) <= rad + q[2]) || !contains(p, x, z) || edgeDistance(p, x, z) < rad + 0.5 || b.roofs.some((q) => q.y > y + 0.2 && contains(q.p, x, z))) continue;
      used.push([x, z, rad]); (props[w] ??= []).push([x, y, z, yaw + turn, scale]); break;
    }
  }
}

/** Awnings over shop bays and balconies on some apartment blocks. Sizes repeat the facade shader's own layout rules. */
function dress(b: Building, walls: Wall[], style: Style, seed: number, covered: (x: number, z: number, top: number, b: Building) => boolean, props: PropBag) {
  const e = new Rng(b.seed ^ 0x2a65), glass = style === Style.Glass || style === Style.Steel, gf = glass ? 5.2 : b.h > 20 ? 4.9 : 4.1, shops = style !== Style.Siding && b.h > 13.2, homes = (style === Style.HighBrick || style === Style.Concrete) && b.h > 24 && b.h < 110 && e.next() < 0.3;
  const bay = style === Style.HighBrick ? 2.7 + h21(seed, 1.7) : 3 + 1.4 * h21(seed, 1.7), fh = style === Style.HighBrick ? 3.05 : 3.4;
  for (const w of walls) {
    if (w.lo > b.gz + 0.6 || w.run < 4) continue;
    if (covered((w.ax + w.bx) / 2 + w.nx * 0.9, (w.az + w.bz) / 2 + w.nz * 0.9, w.top, b)) continue;
    const yaw = Math.atan2(w.nx, w.nz), on = (u: number): [number, number] => { const f = (u - w.u0) / w.len; return [w.ax + (w.bx - w.ax) * f, w.az + (w.bz - w.az) * f]; }, held = (u: number, half: number) => u - half > w.u0 + 0.1 && u + half < w.u0 + w.len - 0.1;
    if (shops) {
      const bw = Math.min(9, Math.max(1.6, w.run / Math.max(Math.floor(w.run / 5.2), 1)));
      for (let i = 0; i < Math.floor(w.run / bw + 1e-6); i++) { const u = (i + 0.5) * bw; if (h21(Math.floor(i / 2) + 11, seed) < 0.62 || bw < 3.6 || !held(u, bw / 2 - 0.3)) continue; const [x, z] = on(u), cloth = Math.floor(h21(Math.floor(i / 2) + 47, seed) * 7); // Whole turns carry the cloth colour.
        (props.awning ??= []).push([x, b.gz + gf * 0.665, z, yaw + cloth * 2 * Math.PI, (bw - 0.5) / 4.5]); }
    }
    if (!homes || w.run < 11) continue;
    const bays = Math.max(Math.floor((w.run - 0.7) / bay), 1), bw = Math.min(bay, w.run / bays), x0 = (w.run - bays * bw) / 2;
    for (let i = 1; i < bays - 1; i += 3) { const u = x0 + (i + 0.5) * bw; if (!held(u, 1.4)) continue; const [x, z] = on(u); for (let y = b.gz + gf + fh, n = 0; y < w.top - fh && n < 30; y += fh, n++) (props.balcony ??= []).push([x, y, z, yaw, 1]); }
  }
}

/** Douglas-Peucker on a closed ring, split at the vertex farthest from the first. */
export function simplifyRing(p: ArrayLike<number>, tol: number): Line {
  const n = p.length / 2; if (n < 5) return Float64Array.from(p); const keep = new Uint8Array(n); let far = 0, fd = -1;
  for (let i = 1; i < n; i++) { const d = Math.hypot(p[i * 2] - p[0], p[i * 2 + 1] - p[1]); if (d > fd) { fd = d; far = i; } } keep[0] = keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [a, c] = stack.pop()!, e = (c % n) * 2, ax = p[a * 2], az = p[a * 2 + 1], dx = p[e] - ax, dz = p[e + 1] - az, l2 = dx * dx + dz * dz || 1e-9; let m = -1, md = tol * tol;
    for (let i = a + 1; i < c; i++) { const x = p[i * 2] - ax, z = p[i * 2 + 1] - az, t = Math.min(1, Math.max(0, (x * dx + z * dz) / l2)), d = (x - dx * t) ** 2 + (z - dz * t) ** 2; if (d > md) { md = d; m = i; } }
    if (m > 0) { keep[m] = 1; stack.push([a, m], [m, c]); }
  }
  const out: number[] = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]); return Float64Array.from(out);
}

/** Silhouette version: setbacks survive on tall buildings, others become one prism. */
export function emitFar(b: Building, M: Mesh, { style, tint, rng: r }: Styled, groundMin: number) {
  const look: Look = { base: b.gz, h: b.h, tint, seed: r.int(256) }, y0 = groundMin - 2; let parts: { p: Line; y: number }[];
  if (b.h < 40) { let a = 0, s = 0; for (const q of b.roofs) { const w = Math.max(q.area, 0.1); a += w; s += w * q.y; } parts = [{ p: b.ring, y: s / a }]; }
  else parts = b.roofs.filter((q) => q.area > 0.06 * b.area);
  for (const { p: raw, y } of parts) {
    const p = simplifyRing(raw, 1.6), a = ringArea(p); if (p.length < 6 || Math.abs(a) < 8) continue;
    M.flat(p, y, triangulate(p), Style.Roof, look); const sg = a > 0 ? 1 : -1;
    for (let i = p.length - 2, j = 0; j < p.length; i = j, j += 2) { const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], L = Math.hypot(dx, dz); if (L < 0.05) continue; const [s, e] = sg > 0 ? [j, i] : [i, j]; M.wall(p[s], p[s + 1], p[e], p[e + 1], y0, y, (dz / L) * sg, (-dx / L) * sg, 0, L, L, y, style, look); }
  }
}
