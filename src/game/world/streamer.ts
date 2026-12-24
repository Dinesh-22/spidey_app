import { Vector3 } from 'three';
import { STREAM } from '../config/tunables';
import type { PhysicsWorld } from '../physics/physics';
import type { PreparedTile } from './prepare';
import { TILE, tileKey, type LoadedTile, type WorldStore } from './store';

export type TileState = 'queued' | 'fetching' | 'staged' | 'active' | 'failed';
export interface Entry { lod: 0 | 1 | 2; x: number; z: number; key: string; hash: string; state: TileState; id: number; retries: number; retryAt: number; tile?: PreparedTile; solid?: LoadedTile; dist: number }
export interface Manifest { version: number; built: string; attribution: string[]; levels: Record<string, [x: number, z: number, bytes: number, hash: string, ...number[]][]> }
/** Rendering side of the lifecycle; implemented by TileView, absent in headless tests. */
export interface TileSink { show(e: Entry): void; hide(e: Entry): void }
const SIZE = [TILE, TILE * 4, TILE * 16] as const;

/**
 * queued -> fetching -> staged -> active -> (evicted). LOD0 near, LOD1 mid, LOD2 whole city.
 * Fetch and decode happen in workers; main-thread activation and collider insertion are budgeted.
 */
export class Streamer {
  readonly known = new Map<string, Entry>(); readonly live = new Set<Entry>(); private byId = new Map<number, Entry>(); private workers: Worker[] = []; private nextId = 1;
  private staged: Entry[] = []; private center = new Vector3(); private scanAt = 0; stats = { fetching: 0, queued: 0, near: 0, mid: 0, bytes: 0, failed: 0, evicted: 0 };
  manifest!: Manifest; paused = false;
  constructor(private store: WorldStore, private phys: PhysicsWorld, private sink: TileSink, private base = '/world') {}

  async init(): Promise<void> {
    const r = await fetch(`${this.base}/manifest.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error('World data is missing. Run `npm run world:build` first.');
    this.manifest = await r.json();
    for (const lod of [0, 1, 2] as const) for (const [x, z, , hash] of this.manifest.levels[lod] ?? []) { const key = `${lod}/${x}_${z}`; this.known.set(key, { lod, x, z, key, hash, state: 'queued', id: 0, retries: 0, retryAt: 0, dist: 0 }); }
    for (let i = 0; i < 3; i++) { const w = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e) => this.onMessage(e.data); this.workers.push(w); }
  }

  private distTo(e: Entry, p: Vector3) {
    const s = SIZE[e.lod], dx = Math.max(e.x * s - p.x, 0, p.x - (e.x + 1) * s), dz = Math.max(e.z * s - p.z, 0, p.z - (e.z + 1) * s); return Math.hypot(dx, dz);
  }
  private onMessage(m: { id: number; tile?: PreparedTile; error?: string; aborted?: boolean }) {
    const e = this.byId.get(m.id); this.byId.delete(m.id);
    if (!e || e.id !== m.id) { m.tile?.bitmap?.close(); return; }
    if (m.tile) { e.tile = m.tile; e.state = 'staged'; this.staged.push(e); return; }
    if (m.aborted) { e.state = 'queued'; return; }
    e.retries++; e.retryAt = performance.now() + 800 * 2 ** e.retries; e.state = e.retries > 4 ? 'failed' : 'queued'; if (e.state === 'failed') this.stats.failed++;
    console.warn(`tile ${e.key} failed (${e.retries}): ${m.error}`);
  }
  private fetchTile(e: Entry) { e.id = this.nextId++; e.state = 'fetching'; this.byId.set(e.id, e); this.workers[e.id % this.workers.length].postMessage({ id: e.id, url: `${this.base}/${e.key}.bin?h=${e.hash}` }); }
  private cancel(e: Entry) { this.workers[e.id % this.workers.length].postMessage({ id: e.id, cancel: true }); }
  private evict(e: Entry) {
    if (e.state === 'active') { this.sink.hide(e); if (e.lod === 0) this.store.remove(tileKey(e.x, e.z)); } else if (e.state === 'staged') this.staged.splice(this.staged.indexOf(e), 1);
    e.tile?.bitmap?.close(); e.tile = undefined; e.solid = undefined; e.state = 'queued'; this.live.delete(e); this.stats.evicted++;
  }

  /** Call once per rendered frame. `budgetMs` bounds main-thread activation work. */
  update(pos: Vector3, vel: Vector3, budgetMs: number = STREAM.colliderBudgetMs) {
    const now = performance.now(), ahead = this.center.copy(pos).addScaledVector(vel, STREAM.prefetchSeconds * 0.5); ahead.y = 0;
    if (now > this.scanAt) {
      this.scanAt = now + 120; const want: Entry[] = []; let fetching = 0; const s = this.stats; s.near = s.mid = s.queued = 0;
      for (const e of this.known.values()) {
        const d = Math.min(this.distTo(e, pos), this.distTo(e, ahead) + 40), lim = e.lod === 0 ? STREAM.near : e.lod === 1 ? STREAM.mid : Infinity, out = e.lod === 0 ? STREAM.nearOut : e.lod === 1 ? STREAM.midOut : Infinity; e.dist = d;
        if (e.state === 'queued') { if (d < lim && now > e.retryAt) want.push(e); }
        else if (e.state === 'fetching') { if (d > out) this.cancel(e); else fetching++; }
        else if (e.state === 'staged' || e.state === 'active') { if (d > out && !(e.solid && e.solid.pins > 0)) this.evict(e); else if (e.lod === 0) s.near++; else if (e.lod === 1) s.mid++; }
      }
      // Coarse levels first inside a distance band so there is always something behind the detail.
      want.sort((a, b) => a.dist - (a.lod ? 260 * a.lod : 0) - (b.dist - (b.lod ? 260 * b.lod : 0)));
      for (const e of want.slice(0, Math.max(0, STREAM.concurrent - fetching))) { this.fetchTile(e); fetching++; }
      s.fetching = fetching; s.queued = want.length;
      this.rebase(pos);
    }
    const t0 = performance.now();
    this.staged.sort((a, b) => a.dist - b.dist);
    while (this.staged.length && performance.now() - t0 < budgetMs) {
      const e = this.staged.shift()!; e.state = 'active'; this.live.add(e);
      if (e.lod === 0) e.solid = this.store.add(e.tile!.data);
      this.sink.show(e);
    }
    // Collision: nearest first, biased towards where the player will be.
    let best: Entry | null = null;
    do {
      best = null; let bd = Infinity;
      for (const e of this.live) if (e.solid) {
        const d = Math.min(this.distTo(e, pos), this.distTo(e, ahead) + 20);
        if (e.solid.solid) { if (d > STREAM.collideOut && e.solid.pins === 0) this.store.unsolidify(e.solid); } else if (d < STREAM.collide && d < bd) { bd = d; best = e; }
      }
      if (best) this.store.solidifyStep(best.solid!);
    } while (best && performance.now() - t0 < budgetMs);
  }
  private rebase(p: Vector3) {
    const o = this.phys.origin; if (Math.hypot(p.x - o.x, p.z - o.z) > STREAM.rebase) this.phys.rebase(Math.round(p.x / TILE) * TILE, Math.round(p.z / TILE) * TILE);
  }
  /** Fraction of the immediate surroundings that is resident and solid. */
  readiness(p: Vector3): number {
    let n = 0, ok = 0;
    for (const e of this.known.values()) { const d = this.distTo(e, p); if (e.lod === 0 && d < 200) { n += 2; ok += (e.state === 'active' ? 1 : 0) + (e.solid?.solid ? 1 : 0); } else if (e.lod === 0 && d < 420) { n++; ok += e.state === 'active' ? 1 : 0; } else if (e.lod === 1 && d < 1500) { n++; ok += e.state === 'active' ? 1 : 0; } }
    return n ? ok / n : 0;
  }
  covered(x: number, z: number) { return this.known.has(`0/${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`); }
  dispose() { for (const w of this.workers) w.terminate(); this.workers = []; for (const e of [...this.live]) this.evict(e); this.staged = []; this.byId.clear(); }
}
