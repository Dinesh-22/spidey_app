/**
 * Lays time-trial gates along real streets: npm run city:routes [-- --write]
 * Gates are [x, z, height above street, yaw]; heights follow measured swing arcs (median 31 m over the street).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lonLatToWorld } from '../../src/game/world/geo';
import type { Way } from '../../src/game/world/gen/pack';
import * as osm from './osm';
import { ROOT } from './paths';
import { graph } from './roads';

const FILE = path.join(ROOT, 'src/game/missions/routes.json'), ROUTES: Record<string, [number, number][]> = { avenue: [[-73.99, 40.7524], [-73.9818, 40.7636]], crosstown: [[-73.9838, 40.7557], [-73.978, 40.7638], [-73.9826, 40.7657]], garment: [[-73.9858, 40.7625], [-73.993, 40.7527], [-73.9878, 40.7505]] };
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d, length = (p: Float64Array) => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
async function main() {
  await osm.extract(); const { drive } = await osm.roads(), ways = graph(drive.filter((d) => !d.service), () => false).filter((w) => w.p.every((v) => Math.abs(v) < 1450)), next = new Map<number, [number, number, Way, boolean][]>(), at = new Map<number, [number, number]>();
  for (const w of ways) { const c = length(w.p) * (w.w >= 14 ? 1 : 2.2), e = w.p.length; for (const [a, b, f] of [[w.n0, w.n1, true], [w.n1, w.n0, false]] as const) { const l = next.get(a); if (l) l.push([b, c, w, f]); else next.set(a, [[b, c, w, f]]); } at.set(w.n0, [w.p[0], w.p[1]]); at.set(w.n1, [w.p[e - 2], w.p[e - 1]]); }
  const node = ([lon, lat]: [number, number]) => { const p = lonLatToWorld(lon, lat); let best = -1, d = Infinity; for (const [k, q] of at) { const e = Math.hypot(q[0] - p.x, q[1] - p.z); if (e < d) { d = e; best = k; } } return best; };
  const walk = (a: number, b: number) => {
    const cost = new Map([[a, 0]]), prev = new Map<number, [number, Way, boolean]>(), open = new Set([a]); while (open.size) { let u = -1; for (const k of open) if (u < 0 || cost.get(k)! < cost.get(u)!) u = k; open.delete(u); if (u === b) break; for (const [v, c, w, f] of next.get(u) ?? []) { const n = cost.get(u)! + c; if (n < (cost.get(v) ?? Infinity)) { cost.set(v, n); prev.set(v, [u, w, f]); open.add(v); } } }
    const parts: [number, number][][] = []; while (b !== a) { const p = prev.get(b); if (!p) throw new Error('route is not connected'); const l: [number, number][] = []; for (let i = 0; i < p[1].p.length; i += 2) l.push([p[1].p[i], p[1].p[i + 1]]); parts.push(p[2] ? l : l.reverse()); b = p[0]; } return parts.reverse().flat();
  };
  const out: Record<string, unknown> = {};
  for (const [name, stops] of Object.entries(ROUTES)) {
    const n = stops.map(node), line = n.slice(1).flatMap((b, i) => walk(n[i], b)).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.5), s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const L = s[s.length - 1], N = Math.floor(L / 92), f = (d: number) => { d = Math.min(Math.max(d, 0), L); let i = 1; while (i < s.length - 1 && s[i] < d) i++; const t = (d - s[i - 1]) / (s[i] - s[i - 1]); return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; }, yaw = (a: number[], b: number[]) => round(Math.atan2(a[0] - b[0], a[1] - b[1]), 3);
    out[name] = { start: [round(f(0)[0], 1), round(f(0)[1], 1), yaw(f(0), f(30))], length: Math.round(L), gates: Array.from({ length: N }, (_, i) => { const d = 70 + ((L - 80) * i) / (N - 1), p = f(d); return [round(p[0], 1), round(p[1], 1), [26, 32, 24, 30][i % 4], yaw(f(d - 12), f(d + 12))]; }) };
  }
  const text = JSON.stringify(out); if (process.argv.includes('--write')) writeFileSync(FILE, text);
  type R = Record<string, { gates: number[][] }>; const old = JSON.parse(readFileSync(FILE, 'utf8')) as R; let worst = 0; for (const [k, r] of Object.entries(out as R)) { console.log(k, r.gates.length, 'gates, file has', old[k]?.gates.length); r.gates.forEach((g, i) => { const o = old[k]?.gates[i]; if (o) worst = Math.max(worst, Math.hypot(g[0] - o[0], g[1] - o[1])); }); } console.log(`largest gate move against ${path.relative(ROOT, FILE)}: ${worst.toFixed(2)} m`);
}
main().catch((e) => { console.error(e); process.exit(1); });
