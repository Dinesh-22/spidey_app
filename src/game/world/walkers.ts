import { RoadGraph, type Road, type RoadPoint } from './roads';
import type { CitySim } from './traffic';

export type Mode = 'walk' | 'corner' | 'wait' | 'cross' | 'idle' | 'talk' | 'startle' | 'flee';
/** What the body is doing on top of walking. */
export const enum Act { None, Phone, Talk, Fright }
export interface Walker {
  road: Road; side: 1 | -1; dir: 1 | -1; s: number; /** Distance from the road centre line. */ off: number; mode: Mode; /** Seconds left in, or spent in, the mode. */ t: number; /** Preferred pace, m/s. */ pace: number; v: number; seed: number; /** Body scale. */ size: number;
  /** Gait cycle and swing in radians; the stride they produce matches the distance walked. */ phase: number; amp: number; look: number; act: Act; fear: number;
  x: number; y: number; z: number; yaw: number; px: number; py: number; pz: number; pyaw: number; /** Where a corner or crossing leads. */ tx: number; tz: number; push: number; mate: Walker | null; back: number; dead: boolean;
}
const WALK = { /** Hip height in the model: sets how far a swing of `amp` carries the body. */ leg: 0.93, zone: [2.1, 1.3], /** Crosswalk centre from the end of the road; matches gen/streets.ts. */ crossing: 2.6, turn: 5.5, talkOff: 3.35 };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), CELL = 3, HASH = 512, key = (i: number, j: number) => ((i * 73856093) ^ (j * 19349663)) & (HASH - 1);

/** Sidewalk pedestrians. They steer in world space and only ever move the way they face, so feet do not slide. */
export class Walkers {
  list: Walker[] = []; /** People on a crosswalk right now, for the traffic. */ crossing: Walker[] = [];
  private a: RoadPoint = { x: 0, y: 0, z: 0, dx: 0, dz: 1 }; private b: RoadPoint = { x: 0, y: 0, z: 0, dx: 0, dz: 1 }; private head = new Int16Array(HASH); private next = new Int16Array(1024); private tick = 0; private alarmAt = 0;
  constructor(private sim: CitySim, private r: () => number) {}

  spawn(roads: Road[], px: number, pz: number, max: number, ok: (x: number, z: number, d: number) => boolean) {
    for (let k = 0; k < 24 && this.list.length < max; k++) {
      const r = roads[Math.floor(this.r() * roads.length)], lo = r.c0 + 5, hi = r.len - r.c1 - 5; if (hi <= lo) continue; const s = lo + this.r() * (hi - lo), side = this.r() > 0.5 ? 1 : -1, pair = this.r() < 0.09 && this.list.length + 1 < max, off = r.w / 2 + (pair ? WALK.talkOff : WALK.zone[0] + this.r() * WALK.zone[1]), p = this.at(r, s, off * side);
      if (!ok(p.x, p.z, Math.hypot(p.x - px, p.z - pz)) || this.list.some((w) => (w.x - p.x) ** 2 + (w.z - p.z) ** 2 < 1)) continue; const a = this.make(r, side, s, off); this.list.push(a);
      if (pair) { const b = this.make(r, side, s + 0.95, off); this.list.push(b); a.mate = b; b.mate = a; for (const [w, o] of [[a, b], [b, a]]) { w.mode = 'talk'; w.t = 20 + this.r() * 60; w.act = Act.Talk; w.v = 0; w.yaw = w.pyaw = Math.atan2(o.x - w.x, o.z - w.z); } }
    }
  }
  private make(road: Road, side: 1 | -1, s: number, off: number): Walker {
    const p = this.at(road, s, off * side), dir = this.r() > 0.5 ? 1 : -1, pace = 1.0 + this.r() * 0.7, seed = this.r(), yaw = Math.atan2(p.dx * dir, p.dz * dir), y = this.sim.ground?.(p.x, p.z) ?? p.y;
    return { road, side, dir, s, off, mode: 'walk', t: 0, pace, v: pace, seed, size: 0.9 + ((seed * 57.3) % 1) * 0.17, phase: this.r() * 6.28, amp: 0.36, look: 0, act: Act.None, fear: 0, x: p.x, y, z: p.z, yaw, px: p.x, py: y, pz: p.z, pyaw: yaw, tx: 0, tz: 0, push: 0, mate: null, back: 0, dead: false };
  }
  private at(r: Road, s: number, o: number) { const p = RoadGraph.at(r, s, this.a); p.x -= p.dz * o; p.z += p.dx * o; return p; }

  scare(x: number, z: number, k: number) {
    const R = 5 + 9 * k;
    for (const w of this.list) {
      const d = Math.hypot(w.x - x, w.z - z); if (d > R) continue; const f = (1 - d / R) * (0.4 + k); w.fear = Math.min(1, Math.max(w.fear, f)); this.part(w);
      if (w.mode === 'cross' || w.mode === 'corner') continue; // Too late to turn round: they hurry on instead.
      if (f > 0.4) this.flee(w, x, z); else if (w.mode !== 'flee') { w.mode = 'startle'; w.t = 1.1 + w.seed; w.back = 0.35; w.act = Act.Fright; w.tx = x; w.tz = z; }
    }
  }
  alarm(x: number, z: number) {
    if (this.sim.time < this.alarmAt) return; this.alarmAt = this.sim.time + 0.8;
    for (const w of this.list) { const d = Math.hypot(w.x - x, w.z - z); if (d > 24 || w.mode === 'cross' || w.mode === 'corner') continue; this.part(w); w.fear = Math.max(w.fear, 0.6); if (d < 14) this.flee(w, x, z); else if (w.mode !== 'flee') { w.mode = 'startle'; w.t = 1.6; w.back = 0; w.act = Act.None; w.tx = x; w.tz = z; } }
  }
  private part(w: Walker) { if (!w.mate) return; const m = w.mate; w.mate = m.mate = null; for (const q of [w, m]) if (q.mode === 'talk') { q.mode = 'walk'; q.act = Act.None; } }
  private flee(w: Walker, x: number, z: number) { const p = RoadGraph.at(w.road, w.s, this.a), away = (w.x - x) * p.dx + (w.z - z) * p.dz; if (w.mode !== 'flee' || Math.abs(away) > 3) w.dir = away >= 0 ? 1 : -1; w.mode = 'flee'; w.t = 2.6 + w.seed * 2.4; w.act = Act.Fright; w.back = 0; }

  step(dt: number, px: number, py: number, pz: number) {
    this.tick++; if (this.tick % 3 === 1) this.index(); this.crossing.length = 0; let gone = false;
    for (let i = 0; i < this.list.length; i++) {
      const w = this.list[i]; w.px = w.x; w.py = w.y; w.pz = w.z; w.pyaw = w.yaw;
      if ((w.x - px) ** 2 + (w.z - pz) ** 2 > 140 * 140 || !this.sim.graph.roads.has(w.road.id)) { this.part(w); w.dead = gone = true; continue; }
      if (i % 3 === this.tick % 3) this.avoid(w, i, px, py, pz); this.think(w, dt); this.move(w, dt); if (w.mode === 'cross') this.crossing.push(w);
    }
    if (gone) this.list = this.list.filter((w) => !w.dead);
  }
  private index() { if (this.next.length < this.list.length) this.next = new Int16Array(this.list.length * 2); this.head.fill(-1); this.list.forEach((w, i) => { const k = key(Math.floor(w.x / CELL), Math.floor(w.z / CELL)); this.next[i] = this.head[k]; this.head[k] = i; }); }
  /** Steering offset in radians, positive to the person's right, from whoever is in the way. */
  private avoid(w: Walker, self: number, px: number, py: number, pz: number) {
    const sn = Math.sin(w.yaw), cs = Math.cos(w.yaw); let turn = 0;
    // Forward is (sin, cos), so the person's right is (-cos, sin).
    const from = (x: number, z: number, r: number) => { const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz); if (d > r || d < 1e-3) return; const f = (dx * sn + dz * cs) / d; if (f < -0.2) return; const lat = -dx * cs + dz * sn; turn += (lat > 0.08 ? -1 : 1) * (1 - d / r) * (0.4 + f) * 1.5; };
    const ci = Math.floor(w.x / CELL), cj = Math.floor(w.z / CELL); for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (let k = this.head[key(i, j)]; k >= 0; k = this.next[k]) { const o = this.list[k]; if (o && k !== self) from(o.x, o.z, 2); }
    if (Math.abs(w.y - py + 0.9) < 2) from(px, pz, 2.4); w.push = Math.max(-1.1, Math.min(1.1, turn));
  }

  private think(w: Walker, dt: number) {
    w.fear = Math.max(0, w.fear - dt * 0.12); w.t -= dt; const r = w.road;
    switch (w.mode) {
      case 'walk': if (this.r() < dt * 0.014) { w.mode = 'idle'; w.t = 3 + this.r() * 6; w.act = this.r() < 0.6 ? Act.Phone : Act.None; } else if ((w.dir > 0 ? r.len - r.c1 - WALK.crossing - w.s : w.s - r.c0 - WALK.crossing) < 0.2) this.arrive(w); break;
      case 'flee': if (w.t < 0) { w.mode = 'startle'; w.t = 1.5; w.act = Act.None; w.tx = w.x - Math.sin(w.yaw); w.tz = w.z - Math.cos(w.yaw); } else if ((w.dir > 0 ? r.len - r.c1 - WALK.crossing - w.s : w.s - r.c0 - WALK.crossing) < 0.2) this.corner(w); break;
      case 'idle': case 'startle': if (w.back > 0) w.back -= dt; if (w.t < 0) { w.mode = 'walk'; w.act = Act.None; } break;
      case 'talk': if (w.t < 0) this.part(w); break;
      case 'corner': if ((w.x - w.tx) ** 2 + (w.z - w.tz) ** 2 < 0.36 || w.t < 0) { w.mode = 'walk'; this.resync(w); if (!w.fear && this.r() < 0.4) this.kerb(w); } break;
      case 'wait': if (w.fear > 0.3) { w.mode = 'walk'; w.dir = -w.dir as 1 | -1; } else if (this.clear(w)) { w.mode = 'cross'; w.act = Act.None; w.t = 30; } else if (w.t < -90) { w.act = Act.None; this.corner(w); } break; // Too wide for this pace: go round the block.
      case 'cross': if ((w.x - w.tx) ** 2 + (w.z - w.tz) ** 2 < 0.36 || w.t < 0) { w.side = -w.side as 1 | -1; w.mode = 'walk'; this.resync(w); this.corner(w); } break;
    }
  }
  private resync(w: Walker) { const p = RoadGraph.at(w.road, w.s, this.a); w.s += (w.x - p.x) * p.dx + (w.z - p.z) * p.dz; w.s = Math.max(0, Math.min(w.road.len, w.s)); }
  private arrive(w: Walker) { if (this.r() < 0.5) this.kerb(w); else this.corner(w); }
  /** Go to the edge of the crosswalk at the near end of this road and wait for the light. */
  private kerb(w: Walker) {
    const r = w.road, end = w.s > r.len / 2, c = end ? r.c1 : r.c0; if (c <= 0 || r.cls === 0 || r.len <= 28 || r.w < 7) return this.corner(w);
    const s = (end ? r.len - c - WALK.crossing : c + WALK.crossing) + (w.seed - 0.5) * 2, p = this.at(r, s, (r.w / 2 + 1.6 + w.seed * 0.5) * -w.side); w.s = s; w.tx = p.x; w.tz = p.z; w.dir = end ? 1 : -1; w.mode = 'wait'; w.t = 0; if (w.seed > 0.7) w.act = Act.Phone;
  }
  private clear(w: Walker) {
    const r = w.road, end = w.s > r.len / 2, node = end ? r.n1 : r.n0, p = RoadGraph.at(r, end ? r.len - r.c1 : r.c0, this.b), dist = Math.hypot(w.tx - w.x, w.tz - w.z); if (RoadGraph.redLeft(node, p.dx, p.dz, this.sim.time) < dist / this.hurry(w) + 1.2) return false;
    // Look before stepping out: a car already rolling onto the crossing goes first.
    const k = RoadGraph.at(r, w.s, this.a); for (const c of this.sim.cars) if (c.v > 1.5 && Math.hypot(c.x - k.x, c.z - k.z) < r.w / 2 + 6 && (c.turn || c.tail)) return false; return true;
  }
  private hurry(w: Walker) { return Math.max(1.5, w.pace); }
  /** Continue around the block on the sidewalk that starts at this corner, or turn back if there is none. */
  private corner(w: Walker) {
    const r = w.road, end = w.s > r.len / 2, node = end ? r.n1 : r.n0; let best: { r: Road; side: 1 | -1; dir: 1 | -1; s: number; x: number; z: number; off: number } | null = null, bd = 9;
    for (const q of this.sim.graph.nodes.get(node) ?? []) { if (q.cls === 0 || q.len < q.c0 + q.c1 + 10) continue; const dir = q.n0 === node ? 1 : -1, s = dir > 0 ? q.c0 + WALK.crossing + 0.4 : q.len - q.c1 - WALK.crossing - 0.4, off = q.w / 2 + WALK.zone[0] + w.seed * WALK.zone[1]; for (const side of [1, -1] as const) { if (q === r && side === w.side) continue; const p = this.at(q, s, off * side), d = Math.hypot(p.x - w.x, p.z - w.z); if (d < bd) { bd = d; best = { r: q, side, dir, s, x: p.x, z: p.z, off }; } } }
    if (!best) { w.dir = end ? -1 : 1; w.mode = w.mode === 'flee' ? 'flee' : 'walk'; w.off = r.w / 2 + WALK.zone[0] + this.r() * WALK.zone[1]; return; }
    w.road = best.r; w.side = best.side; w.dir = best.dir; w.s = best.s; w.off = best.off; w.tx = best.x; w.tz = best.z; w.mode = 'corner'; w.t = 12; w.act = Act.None;
  }

  private move(w: Walker, dt: number) {
    let face = w.yaw, want = 0, look = 0; const r = w.road;
    switch (w.mode) {
      case 'walk': case 'flee': { const p = this.at(r, w.s + w.dir * 2.4, w.off * w.side); face = Math.atan2(p.x - w.x, p.z - w.z); want = w.mode === 'flee' ? 3.4 + w.seed * 1.2 : w.pace * (1 + w.fear * 0.6); break; }
      case 'corner': case 'cross': face = Math.atan2(w.tx - w.x, w.tz - w.z); want = w.mode === 'cross' ? this.hurry(w) : w.pace; if (w.fear > 0.15) want = 3; break;
      case 'wait': { const p = this.at(r, w.s, (r.w / 2 + 0.75 + w.seed * 0.5) * w.side), d = Math.hypot(p.x - w.x, p.z - w.z); if (d > 0.4) { face = Math.atan2(p.x - w.x, p.z - w.z); want = Math.min(w.pace, d * 1.6); } else { face = Math.atan2(w.tx - w.x, w.tz - w.z); look = Math.sin(this.sim.time * 0.9 + w.seed * 40) * 0.8; } break; }
      case 'startle': face = Math.atan2(w.tx - w.x, w.tz - w.z); break;
      case 'idle': look = w.act === Act.None ? Math.sin(this.sim.time * 0.7 + w.seed * 40) * 0.9 : 0; break;
      case 'talk': if (w.mate) face = Math.atan2(w.mate.x - w.x, w.mate.z - w.z); look = Math.sin(this.sim.time * 0.5 + w.seed * 40) * 0.25; break;
    }
    const going = want > 0; if (going) { face += -w.push; if (w.mode === 'cross' && this.blocked(w)) want = 0; } else if (w.push && w.mode === 'idle') look = 0;
    const d = wrap(face - w.yaw), k = WALK.turn * dt * (w.mode === 'flee' ? 1.8 : 1); w.yaw = wrap(w.yaw + Math.max(-k, Math.min(k, d))); if (going) want *= Math.max(0.15, Math.cos(Math.min(1.5, Math.abs(d)))); if (w.back > 0) want = -1.1;
    w.v += Math.max(-7 * dt, Math.min((w.mode === 'flee' ? 9 : 3.5) * dt, want - w.v)); const m = w.v * dt, sx = Math.sin(w.yaw) * m, sz = Math.cos(w.yaw) * m; w.x += sx; w.z += sz; const p = RoadGraph.at(r, w.s, this.a); if (w.mode === 'walk' || w.mode === 'flee') w.s += sx * p.dx + sz * p.dz;
    // One full cycle carries the body four times leg * sin(amp): the planted foot stays where it is.
    const sp = Math.abs(w.v), amp = sp < 0.05 ? 0 : Math.min(0.78, 0.2 + 0.15 * sp); w.amp += (amp - w.amp) * Math.min(1, dt * 8); if (sp > 0.02) w.phase = (w.phase + (m * Math.PI * 2) / (4 * WALK.leg * w.size * Math.sin(Math.max(w.amp, 0.12)))) % 62.8318; w.look += (look - w.look) * Math.min(1, dt * 4);
    const y = this.sim.ground?.(w.x, w.z) ?? p.y; w.y = y;
  }
  /** A vehicle is standing right in front. */
  private blocked(w: Walker) { const x = w.x + Math.sin(w.yaw) * 0.7, z = w.z + Math.cos(w.yaw) * 0.7; return !!this.sim.push(x, w.y, z, 0.25); }
}
