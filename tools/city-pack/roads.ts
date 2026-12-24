import type { Terrain } from './terrain';
import type { Drive } from './osm';
import type { Deck, Way } from '../../src/game/world/gen/pack';
const STEP = 12, len = (p: ArrayLike<number>) => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
type Sea = (x: number, z: number) => boolean;
const interp = (v: number, a: number, b: number, x: number, y: number) => x + ((y - x) * Math.min(1, Math.max(0, (v - a) / (b - a || 1)))), smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** Points every `step` metres including both ends. */
function resample(p: ArrayLike<number>, n: number) { const L = len(p), o = new Float64Array(n * 2); let i = 2, c = 0; for (let k = 0; k < n; k++) { const s = (L * k) / (n - 1); let l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); while (i + 2 < p.length && c + l < s) { c += l; i += 2; l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); } const t = Math.min(1, (s - c) / (l || 1)); o[k * 2] = p[i - 2] + (p[i] - p[i - 2]) * t; o[k * 2 + 1] = p[i - 1] + (p[i + 1] - p[i - 1]) * t; } return o; }
/** Metres of the line over open water. */
const wet = (p: ArrayLike<number>, sea: Sea) => { const L = len(p), n = Math.max(2, Math.ceil(L / 5) + 1), q = resample(p, n); let k = 0; for (let i = 0; i < q.length; i += 2) if (sea(q[i], q[i + 1])) k++; return (k * L) / n; };

/** Splits drivable ways at shared nodes; edges own markings, lamps and traffic. Service roads stay whole and are only drawn. */
export function graph(drive: Drive[], sea: Sea): Way[] {
  const key = (x: number, z: number) => (Math.round(x * 10) + 524288) * 1048576 + Math.round(z * 10) + 524288, at = new Map<number, number>(), many = new Set<number>(), out: Way[] = [], over = drive.map((d) => d.bridge && len(d.p) > 40 && wet(d.p, sea) > 25);
  drive.forEach((d, i) => { if (!d.service) for (let k = 0; k < d.p.length; k += 2) { const q = key(d.p[k], d.p[k + 1]), o = at.get(q); if (o === undefined) at.set(q, i); else if (o !== i) many.add(q); } });
  const ends = new Map<number, [Way, number][]>();
  drive.forEach((d, i) => {
    const base = { w: d.w, lanes: d.lanes, oneway: d.oneway, cls: d.cls, service: d.service, bridge: d.bridge, overWater: over[i], c0: 0, c1: 0 }, n = d.p.length; if (d.service) { out.push({ ...base, p: d.p, n0: 0, n1: 0 }); return; }
    for (let k = 2, a = 0; k < n; k += 2) if (k === n - 2 || many.has(key(d.p[k], d.p[k + 1]))) { const p = d.p.slice(a, k + 2); a = k; if (len(p) < 0.5) continue; const e: Way = { ...base, p, n0: key(p[0], p[1]), n1: key(p[p.length - 2], p[p.length - 1]) }; out.push(e); for (const [v, s] of [[e.n0, 0], [e.n1, 1]]) { const l = ends.get(v); if (l) l.push([e, s]); else ends.set(v, [[e, s]]); } }
  });
  const dir = (e: Way, s: number) => { const p = e.p, n = p.length, [x, z] = s ? [p[n - 4] - p[n - 2], p[n - 3] - p[n - 1]] : [p[2] - p[0], p[3] - p[1]], l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  // Clearance at each end: half the width of the widest road that actually crosses there, or -1.
  for (const l of ends.values()) for (const [e, s] of l) { const a = dir(e, s); let c = -1; for (const [o, t] of l) if (o !== e) { const b = dir(o, t); if (Math.abs(a[0] * b[0] + a[1] * b[1]) < 0.8) c = Math.max(c, o.w / 2); } if (s) e.c1 = c; else e.c0 = c; }
  return out;
}

/** Joins ways that meet end to end, wherever exactly two do. */
function merge(lines: Float64Array[]) {
  const k = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`, deg = new Map<string, number>(), todo = lines.map((l) => [...l]); for (const l of todo) for (const q of [k(l[0], l[1]), k(l[l.length - 2], l[l.length - 1])]) deg.set(q, (deg.get(q) ?? 0) + 1);
  const flip = (l: number[]) => { const o: number[] = []; for (let i = l.length - 2; i >= 0; i -= 2) o.push(l[i], l[i + 1]); return o; }, out: number[][] = [];
  while (todo.length) { let c = todo.pop()!; for (let side = 0; side < 2; side++) { for (;;) { const e = k(c[c.length - 2], c[c.length - 1]); if (deg.get(e) !== 2) break; const i = todo.findIndex((l) => k(l[0], l[1]) === e || k(l[l.length - 2], l[l.length - 1]) === e); if (i < 0) break; const l = todo.splice(i, 1)[0]; c.push(...(k(l[0], l[1]) === e ? l : flip(l)).slice(2)); } c = flip(c); } out.push(c); }
  return out;
}
/** Deck profiles for bridges over open water. Clearance is 9 % of the crossing, 8-42 m, reached at about 5 % grade. */
export function decks(drive: Drive[], sea: Sea, land: Terrain): Deck[] {
  const by = new Map<string, Drive[]>(), out: Deck[] = []; drive.forEach((d, i) => { if (!d.bridge || d.name.includes('Lower Level')) return; const k = d.name || `?${i}`, l = by.get(k); if (l) l.push(d); else by.set(k, [d]); });
  for (const ds of by.values()) {
    if (!ds.some((d) => wet(d.p, sea) > 0)) continue; const width = ds.map((d) => d.w).sort((a, b) => a - b)[ds.length >> 1];
    for (const l of merge(ds.map((d) => d.p))) {
      const L = len(l), n = Math.max(2, Math.ceil(L / STEP) + 1), p = resample(l, n), dry = Array.from({ length: n }, (_, i) => !sea(p[i * 2], p[i * 2 + 1])), k = dry.flatMap((d, i) => (d ? [] : [i])); if (k.length * STEP < 40) continue;
      const s = (i: number) => (L * i) / (n - 1), w0 = s(k[0]), w1 = s(k[k.length - 1]), W = w1 - w0, D = Math.min(42, Math.max(8, W * 0.09)), R = Math.min(D / 0.05, L * 0.42), a = Math.max(0, w0 - R), b = Math.min(L, w1 + R), g = Float64Array.from({ length: n }, (_, i) => land.at(p[i * 2], p[i * 2 + 1]));
      const y = g.map((h, i) => { const v = interp(s(i), 0, L, g[0], g[n - 1]) + D * Math.min(smooth((s(i) - a) / R), smooth((b - s(i)) / R)); return dry[i] ? Math.max(v, h + 0.05) : v; }); out.push({ width, w0, w1, p, y, g });
    }
  }
  return out;
}
