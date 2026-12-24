/** Coastline ways -> closed land rings. OSM draws coastlines with land on the left, so open ends join by walking the box counter-clockwise. */
import { lonLatToWorld } from '../../src/game/world/geo';
import { BBOX } from './paths';
type Pt = [number, number];
const [W, S, E, N] = BBOX, inside = (p: Pt) => p[0] > W && p[0] < E && p[1] > S && p[1] < N, same = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1];

/** Joins ways end to start. */
function stitch(ways: Pt[][]) {
  const from = new Map<string, Pt[][]>(), key = (p: Pt) => p.join(), used = new Set<Pt[]>(), into = new Set(ways.map((w) => key(w[w.length - 1]))), out: Pt[][] = []; for (const w of ways) { const k = key(w[0]), l = from.get(k); if (l) l.push(w); else from.set(k, [w]); }
  // Chains that nothing flows into go first; what remains is closed.
  for (const w of [...ways].sort((a, b) => +into.has(key(a[0])) - +into.has(key(b[0])))) { if (used.has(w)) continue; used.add(w); const c = [...w]; for (;;) { if (same(c[0], c[c.length - 1])) break; const n = from.get(key(c[c.length - 1]))?.find((q) => !used.has(q)); if (!n) break; used.add(n); c.push(...n.slice(1)); } out.push(c); }
  return out;
}
/** Segment clipped to the box, or null. */
function clip(a: Pt, b: Pt): [Pt, Pt] | null {
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1]; for (const [p, q] of [[-dx, a[0] - W], [dx, E - a[0]], [-dy, a[1] - S], [dy, N - a[1]]]) { if (p === 0) { if (q < 0) return null; continue; } const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); }
  return t0 < t1 ? [t0 ? [a[0] + dx * t0, a[1] + dy * t0] : a, t1 < 1 ? [a[0] + dx * t1, a[1] + dy * t1] : b] : null;
}
/** Position along the box edge, counter-clockwise from the south-west corner, 0 to 4. */
const along = ([x, y]: Pt) => { const d = [y - S, E - x, N - y, x - W], k = d.indexOf(Math.min(...d)); return k === 0 ? (x - W) / (E - W) : k === 1 ? 1 + (y - S) / (N - S) : k === 2 ? 2 + (E - x) / (E - W) : 3 + (N - y) / (N - S); }, CORNER: Pt[] = [[W, S], [E, S], [E, N], [W, N]];

export function landRings(ways: Pt[][]): Float64Array[] {
  const rings: Pt[][] = [], open: Pt[][] = []; let loose = 0;
  for (const c of stitch(ways)) {
    if (same(c[0], c[c.length - 1]) && c.every(inside)) { rings.push(c.slice(0, -1)); continue; }
    let run: Pt[] | null = null; const runs: Pt[][] = []; for (let i = 1; i < c.length; i++) { const s = clip(c[i - 1], c[i]); if (!s) { run = null; continue; } if (!run || !same(run[run.length - 1], s[0])) runs.push((run = [s[0]])); run.push(s[1]); if (s[1] !== c[i]) run = null; }
    if (runs.length > 1 && same(c[0], c[c.length - 1]) && same(runs[0][0], runs[runs.length - 1][runs[runs.length - 1].length - 1])) { const last = runs.pop()!; runs[0] = [...last, ...runs[0].slice(1)]; }
    for (const r of runs) if (inside(r[0]) || inside(r[r.length - 1])) loose++; else open.push(r);
  }
  if (loose) console.warn(`coastline: ${loose} loose ends inside the box were ignored`);
  const left = new Set(open), start = open.map((r) => ({ r, s: along(r[0]) })).sort((a, b) => a.s - b.s);
  while (left.size) {
    const first = left.values().next().value!, ring: Pt[] = []; let cur = first;
    for (;;) { left.delete(cur); ring.push(...cur); const e = along(cur[cur.length - 1]), n = start.find((q) => q.s > e) ?? start[0], to = n.s > e ? n.s : n.s + 4; for (let k = Math.floor(e) + 1; k < to; k++) ring.push(CORNER[k % 4]); if (n.r === first || !left.has(n.r)) break; cur = n.r; }
    rings.push(ring);
  }
  return rings.map((r) => { const o = new Float64Array(r.length * 2); r.forEach(([x, y], i) => { const p = lonLatToWorld(x, y); o[i * 2] = p.x; o[i * 2 + 1] = p.z; }); return o; });
}
