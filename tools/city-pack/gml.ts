/**
 * NYC 3D Building Model (CityGML LoD2, EPSG:2263, feet) -> footprint and flat roof rings in world decimetres.
 * Runs as forked workers over byte ranges. Record: bin, tile x, tile z, ground, roofs, then per ring: height, vertices, x z...
 * The first ring is the footprint, left out when a single roof already is the footprint.
 */
import { fork } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, freemem } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E0, FEET, N0 } from '../../src/game/world/geo';
import { CACHE, log, RAW } from './paths';

const SRC = path.join(RAW, 'DA_WISE_GMLs'), DIR = path.join(CACHE, 'gml'), SPAN = 96e6, HEAD = '<bldg:Building ';
interface Job { file: string; from: number; to: number; out: string }
interface Tally { buildings: number; rejected: number; sloped: number }

/** Snaps to decimetres and drops repeated and near-collinear vertices (8 cm). */
function clean(p: number[]) {
  const q: number[] = []; for (let i = 0; i < p.length; i += 3) { const x = Math.round(p[i] * 10), z = Math.round(p[i + 2] * 10), n = q.length; if (!n || q[n - 2] !== x || q[n - 1] !== z) q.push(x, z); }
  if (q.length > 2 && q[0] === q[q.length - 2] && q[1] === q[q.length - 1]) q.length -= 2;
  for (let i = 0; i < q.length && q.length > 6; ) { const n = q.length, a = (i + n - 2) % n, c = (i + 2) % n, dx = q[c] - q[a], dz = q[c + 1] - q[a + 1], l = Math.hypot(dx, dz); if (l > 1 && Math.abs((q[i] - q[a]) * dz - (q[i + 1] - q[a + 1]) * dx) / l < 0.8 && (q[i] - q[a]) * dx + (q[i + 1] - q[a + 1]) * dz > 0) q.splice(i, 2); else i += 2; }
  return q;
}
function parse(s: string, out: number[], t: Tally) {
  const re = /<bldg:(Ground|Roof|Wall)Surface |<gml:posList>([^<]*)</g; let kind = '', ring: number[] | null = null, m; const roofs: number[][] = [];
  while ((m = re.exec(s))) {
    if (m[1]) { kind = m[1]; continue; } if (kind === 'Wall') continue; const a = m[2].trim().split(/\s+/); if (a.length < 12 || a.length % 3) continue; const p: number[] = [];
    for (let i = 0; i < a.length - 3; i += 3) p.push(Number(a[i]) * FEET - E0, Number(a[i + 2]) * FEET, N0 - Number(a[i + 1]) * FEET);
    if (p.some((v) => !Number.isFinite(v))) continue; if (kind === 'Roof') roofs.push(p); else if (!ring || p.length > ring.length) ring = p;
  }
  if (!ring || !roofs.length) { t.rejected++; return; }
  const ys = ring.filter((_, i) => i % 3 === 1).sort((a, b) => a - b), gz = ys[ys.length >> 1], n = ring.length / 3; let cx = 0, cz = 0; for (let i = 0; i < ring.length; i += 3) { cx += ring[i] / n; cz += ring[i + 2] / n; }
  const tops: [number, number[]][] = [];
  for (const r of roofs) { let y = 0, lo = Infinity, hi = -Infinity; for (let i = 1; i < r.length; i += 3) { y += (r[i] * 3) / r.length; lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); } if (hi - lo > 0.15) t.sloped++; const q = clean(r); if (q.length >= 6) tops.push([Math.round(y * 10), q]); }
  const foot = clean(ring); if (!tops.length || foot.length < 6) { t.rejected++; return; }
  const bin = Number(/name="BIN">\s*<gen:value>(\d+)/.exec(s)?.[1] ?? 0), g = Math.round(gz * 10), single = tops.length === 1 && tops[0][1].length === foot.length;
  out.push(bin, Math.floor(cx / 256), Math.floor(cz / 256), g, tops.length); if (!single && tops.length === 1) tops[0][1] = foot;
  if (tops.length > 1) out.push(g, foot.length / 2, ...foot); for (const [y, q] of tops) out.push(y, q.length / 2, ...q); t.buildings++;
}
function work({ file, from, to, out }: Job): Tally {
  const t: Tally = { buildings: 0, rejected: 0, sloped: 0 }, size = statSync(file).size, buf = Buffer.allocUnsafe(Math.min(size, to + 8e6) - from), fd = openSync(file, 'r'); let got = 0; while (got < buf.length) { const n = readSync(fd, buf, got, buf.length - got, from + got); if (!n) break; got += n; } closeSync(fd);
  const s = buf.toString('latin1', 0, got), rec: number[] = []; let a = s.indexOf(HEAD);
  while (a >= 0 && from + a < to) { const b = s.indexOf(HEAD, a + 10); if (b < 0 && from + got < size) throw new Error(`building longer than the read overlap in ${file}`); parse(s.slice(a, b < 0 ? undefined : b), rec, t); a = b; }
  const i = Int32Array.from(rec); writeFileSync(`${out}.tmp`, new Uint8Array(i.buffer)); renameSync(`${out}.tmp`, out); return t;
}

export interface RawBuilding { bin: number; tx: number; tz: number; gz: number; rings: { y: number; p: Int32Array }[]; roofs: number }
/** Parses every source file once, then streams the cached records. */
export async function extractBuildings(fresh: boolean) {
  mkdirSync(DIR, { recursive: true }); const jobs: Job[] = [];
  for (const f of readdirSync(SRC).filter((q) => q.endsWith('.gml')).sort()) { const n = statSync(path.join(SRC, f)).size, k = Math.ceil(n / SPAN), st = Math.ceil(n / k); for (let i = 0; i < k; i++) jobs.push({ file: path.join(SRC, f), from: i * st, to: (i + 1) * st, out: path.join(DIR, `${f.split('_')[0]}-${i}.i32`) }); }
  if (!jobs.length) throw new Error(`no CityGML files in ${SRC}`);
  const todo = jobs.filter((j) => fresh || !existsSync(j.out)), sum: Tally = { buildings: 0, rejected: 0, sloped: 0 }, workers = Math.max(1, Math.min(10, availableParallelism() - 2, Math.floor(freemem() / 9e8), todo.length));
  if (todo.length) { log(`reading ${todo.length} CityGML ranges with ${workers} workers`); await Promise.all(Array.from({ length: workers }, () => new Promise<void>((done, fail) => {
    const c = fork(fileURLToPath(import.meta.url), ['--gml-worker']), next = () => { const j = todo.pop(); if (j) c.send(j); else { c.disconnect(); done(); } };
    c.on('message', (t: Tally) => { for (const k of ['buildings', 'rejected', 'sloped'] as const) sum[k] += t[k]; next(); }); c.on('error', fail); c.on('exit', (code) => { if (code) fail(new Error(`CityGML worker exited with ${code}`)); }); next();
  }))); log('buildings', sum); }
  return jobs.map((j) => j.out);
}
export function* readBuildings(files: string[]): Generator<RawBuilding> {
  for (const f of files) { const b = readFileSync(f), a = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); for (let o = 0; o < a.length; ) { const [bin, tx, tz, gz, roofs] = a.subarray(o, o + 5); o += 5; const rings = []; for (let k = roofs > 1 ? roofs + 1 : 1; k > 0; k--) { const n = a[o + 1] * 2; rings.push({ y: a[o], p: a.subarray(o + 2, o + 2 + n) }); o += 2 + n; } yield { bin, tx, tz, gz, rings, roofs }; } }
}
if (process.argv[2] === '--gml-worker') process.on('message', (j: Job) => process.send!(work(j)));
