import { RoadGraph, type Road, type RoadPoint } from './roads';

export interface Car { road: Road; dir: 1 | -1; s: number; off: number; v: number; vmax: number; kind: number; tint: number; x: number; y: number; z: number; yaw: number; px: number; pz: number; pyaw: number; turn: { x0: number; z0: number; x1: number; z1: number; x2: number; z2: number; y0: number; y1: number; len: number; t: number; next: Road; ndir: 1 | -1; noff: number } | null; dead: boolean }
export interface Walker { road: Road; side: 1 | -1; dir: 1 | -1; s: number; off: number; v: number; phase: number; seed: number; x: number; y: number; z: number; yaw: number; dead: boolean }
const pt = (): RoadPoint => ({ x: 0, y: 0, z: 0, dx: 0, dz: 1 });

/** Half length, half width and height by vehicle kind; matches carGeometry. */
export const CAR_SIZE = [[2.35, 0.93, 1.44], [2.4, 0.98, 1.76], [2.38, 0.94, 1.5], [2.85, 1.03, 2.5], [5.9, 1.28, 3.1]] as const;

/** Lane-following traffic and sidewalk pedestrians. Pure simulation: no rendering, seeded randomness. */
export class CitySim {
  cars: Car[] = []; walkers: Walker[] = []; private seed = 1234567; private a = pt(); private b = pt(); private t = 0; maxCars = 60; maxWalkers = 110; private spawnAt = 0; private near: Road[] = []; private walk: Road[] = []; private nearAt = -9;
  constructor(readonly graph: RoadGraph) {}
  private r() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  private laneOffset(r: Road, dir: number) {
    const drive = r.w - (r.cls > 0 ? 4.8 : 0), n = Math.max(r.lanes, 1), lw = drive / n; if (r.oneway) return (Math.floor(this.r() * n) - (n - 1) / 2) * lw;
    const half = Math.max(1, Math.floor(n / 2)); return dir * (n === 1 ? drive * 0.22 : (Math.floor(this.r() * half) + 0.5) * lw);
  }
  private spawn(px: number, pz: number, min: number, max: number, first: boolean) {
    // Only sample roads that can actually yield a position in range; the graph covers far more than the crowd does.
    if (this.t - this.nearAt > 1) { this.nearAt = this.t; this.near = []; this.walk = []; for (const r of this.graph.roads.values()) { const p = RoadGraph.at(r, r.len / 2, this.a), d = Math.hypot(p.x - px, p.z - pz) - r.len / 2; if (d < max && r.len > r.c0 + r.c1 + 12) { this.near.push(r); if (d < 115 && r.cls > 0) this.walk.push(r); } } }
    const list = this.near.filter((r) => this.graph.roads.has(r.id)), foot = this.walk.filter((r) => this.graph.roads.has(r.id)); if (!list.length) return;
    for (let k = 0; k < 14 && this.cars.length < this.maxCars; k++) {
      const r = list[Math.floor(this.r() * list.length)]; if (r.len < r.c0 + r.c1 + 16) continue; const s = r.c0 + 6 + this.r() * (r.len - r.c0 - r.c1 - 12), p = RoadGraph.at(r, s, this.a), d = Math.hypot(p.x - px, p.z - pz); if (d < min || d > max) continue;
      const dir = r.oneway || this.r() > 0.5 ? 1 : -1, off = this.laneOffset(r, dir); if (this.cars.some((c) => c.road === r && Math.abs(c.off - off) < 1 && Math.abs(c.s - s) < 11)) continue; const u = this.r(), kind = u < 0.34 ? 2 : u < 0.6 ? 0 : u < 0.8 ? 1 : u < 0.94 ? 3 : 4;
      const c: Car = { road: r, dir: dir as 1 | -1, s, off, v: 6, vmax: 8.5 + this.r() * 4.5, kind, tint: Math.floor(this.r() * 10), x: 0, y: 0, z: 0, yaw: 0, px: 0, pz: 0, pyaw: 0, turn: null, dead: false }; this.place(c); c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; this.cars.push(c);
    }
    for (let k = 0; k < 24 && foot.length && this.walkers.length < this.maxWalkers; k++) {
      const r = foot[Math.floor(this.r() * foot.length)]; if (r.len < r.c0 + r.c1 + 12) continue; const s = r.c0 + 4 + this.r() * (r.len - r.c0 - r.c1 - 8), p = RoadGraph.at(r, s, this.a), d = Math.hypot(p.x - px, p.z - pz); if (d < (first ? 6 : 50) || d > Math.min(max, 115)) continue;
      const w: Walker = { road: r, side: this.r() > 0.5 ? 1 : -1, dir: this.r() > 0.5 ? 1 : -1, s, off: r.w / 2 + 1.7 + this.r() * 1.7, v: 1.05 + this.r() * 0.75, phase: this.r() * 6.28, seed: this.r(), x: 0, y: 0, z: 0, yaw: 0, dead: false }; this.placeWalker(w, 1); this.walkers.push(w);
    }
  }
  private place(c: Car) { const p = RoadGraph.at(c.road, c.s, this.a), dx = p.dx * c.dir, dz = p.dz * c.dir; c.x = p.x - p.dz * c.off; c.y = p.y; c.z = p.z + p.dx * c.off; c.yaw = Math.atan2(dx, dz); }
  private placeWalker(w: Walker, k: number) { const p = RoadGraph.at(w.road, w.s, this.a), o = w.off * w.side, x = p.x - p.dz * o, z = p.z + p.dx * o; w.x += (x - w.x) * k; w.y = p.y; w.z += (z - w.z) * k; const y = Math.atan2(p.dx * w.dir, p.dz * w.dir); w.yaw += Math.atan2(Math.sin(y - w.yaw), Math.cos(y - w.yaw)) * Math.min(1, k * 1.2); }

  /** Shortest horizontal push that takes an upright body of radius r out of any moving vehicle, or null. `feet` above the roof is clear. */
  push(x: number, feet: number, z: number, r: number): { x: number; z: number; v: number } | null {
    for (const c of this.cars) {
      const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz > 49) continue; const [L, W, H] = CAR_SIZE[c.kind]; if (feet > c.y + H || feet < c.y - 2.5) continue;
      const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), f = dx * sn + dz * cs, l = dx * cs - dz * sn, of = L + r - Math.abs(f), ol = W + r - Math.abs(l); if (of <= 0 || ol <= 0) continue;
      if (ol <= of) { const k = ol * (l < 0 ? -1 : 1); return { x: cs * k, z: -sn * k, v: c.v }; } const k = of * (f < 0 ? -1 : 1); return { x: sn * k, z: cs * k, v: c.v };
    }
    return null;
  }

  step(dt: number, px: number, py: number, pz: number) {
    this.t += dt; if (this.t > this.spawnAt) { this.spawnAt = this.t + 0.25; const first = this.cars.length < this.maxCars * 0.4; this.spawn(px, pz, first ? 25 : 150, 330, first || this.walkers.length < this.maxWalkers * 0.4); }
    for (const c of this.cars) {
      c.px = c.x; c.pz = c.z; c.pyaw = c.yaw; const far = Math.hypot(c.x - px, c.z - pz); if (far > 380 || !this.graph.roads.has(c.road.id)) { c.dead = true; continue; }
      const hx = px - c.x, hz = pz - c.z, hf = hx * Math.sin(c.yaw) + hz * Math.cos(c.yaw), hl = Math.abs(hx * Math.cos(c.yaw) - hz * Math.sin(c.yaw)), ahead = hf > 0 && hf < 20 && hl < 1.9 && py - c.y < 2.4 ? hf - CAR_SIZE[c.kind][0] - 1.2 : 60;
      if (c.turn) {
        const q = c.turn; c.v += (Math.min(c.vmax, 6.5) - c.v) * Math.min(1, dt * 2); if (ahead < 6) c.v = ahead < 0.6 ? 0 : Math.min(c.v, ahead); q.t = Math.min(1, q.t + (c.v * dt) / q.len); const k = q.t, i = 1 - k; const x = i * i * q.x0 + 2 * i * k * q.x1 + k * k * q.x2, z = i * i * q.z0 + 2 * i * k * q.z1 + k * k * q.z2, dx = 2 * i * (q.x1 - q.x0) + 2 * k * (q.x2 - q.x1), dz = 2 * i * (q.z1 - q.z0) + 2 * k * (q.z2 - q.z1); c.x = x; c.z = z; c.y = q.y0 + (q.y1 - q.y0) * k; c.yaw = Math.atan2(dx, dz);
        if (k >= 1) { c.road = q.next; c.dir = q.ndir; c.off = q.noff; c.s = q.ndir > 0 ? q.next.c0 : q.next.len - q.next.c1; c.turn = null; } continue;
      }
      const r = c.road, end = c.dir > 0 ? r.len - r.c1 : r.c0, rem = (end - c.s) * c.dir, L = c.kind === 4 ? 12 : 5; let gap = 60;
      for (const o of this.cars) if (o !== c && !o.dead) { if (o.road === r && !o.turn && o.dir === c.dir && Math.abs(o.off - c.off) < 1.4) { const g = (o.s - c.s) * c.dir; if (g > 0) gap = Math.min(gap, g - L); } else if (rem < 14) { const dx = o.x - c.x, dz = o.z - c.z, f = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw), l = Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)); if (f > 1 && f < 12 && l < 1.9 && (o.turn || Math.cos(o.yaw - c.yaw) > 0.3)) gap = Math.min(gap, f - L); } }
      gap = Math.min(gap, ahead);
      const node = c.dir > 0 ? r.n1 : r.n0, junction = (c.dir > 0 ? r.c1 : r.c0) > 0; RoadGraph.at(r, c.s, this.b); if (junction && !RoadGraph.green(node, this.b.dx, this.b.dz, this.t) && rem > 1.5) gap = Math.min(gap, rem - 5.6);
      const want = Math.min(c.vmax, Math.sqrt(Math.max(0, 2 * 3.6 * Math.max(0, gap - 0.8)))); c.v += Math.min(Math.max(want - c.v, -9 * dt), 2.6 * dt); if (gap < 0.6) c.v = 0; c.s += c.v * c.dir * dt;
      if ((end - c.s) * c.dir <= 0) this.turn(c, node); else this.place(c);
    }
    for (const w of this.walkers) {
      if (Math.hypot(w.x - px, w.z - pz) > 140 || !this.graph.roads.has(w.road.id)) { w.dead = true; continue; } const r = w.road, near = Math.hypot(w.x - px, w.z - pz) < 1.3 && Math.abs(w.y - py + 0.9) < 2; const sp = near ? 0 : w.v; w.s += sp * w.dir * dt; w.phase += sp * dt * 4.3; const lo = r.c0 + 2.4, hi = r.len - r.c1 - 2.4;
      if (w.s < lo || w.s > hi) this.corner(w); this.placeWalker(w, Math.min(1, dt * 4));
    }
    if (this.cars.some((c) => c.dead)) this.cars = this.cars.filter((c) => !c.dead); if (this.walkers.some((w) => w.dead)) this.walkers = this.walkers.filter((w) => !w.dead);
  }
  private turn(c: Car, node: number) {
    const opts = (this.graph.nodes.get(node) ?? []).filter((r) => r !== c.road && r.len > r.c0 + r.c1 + 3 && (r.n0 === node || !r.oneway)); if (!opts.length) { c.dead = true; return; }
    const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw); let best = opts[0], bs = -9, bd: 1 | -1 = 1; for (const r of opts) { const d = r.n0 === node ? 1 : -1, p = RoadGraph.at(r, d > 0 ? 0 : r.len, this.a), dot = (p.dx * hx + p.dz * hz) * d; if (dot < -0.55) continue; const s = dot + this.r() * 1.1; if (s > bs) { bs = s; best = r; bd = d as 1 | -1; } } if (bs === -9) { c.dead = true; return; }
    this.place(c); const straight = bs > 0.9 && best.oneway === c.road.oneway && best.lanes === c.road.lanes, noff = straight ? c.off : this.laneOffset(best, bd), p = RoadGraph.at(best, bd > 0 ? best.c0 : best.len - best.c1, this.a), x2 = p.x - p.dz * noff, z2 = p.z + p.dx * noff, D = Math.hypot(x2 - c.x, z2 - c.z) || 0.1, ex = p.dx * bd, ez = p.dz * bd, den = hx * ez - hz * ex; let x1 = (c.x + x2) / 2, z1 = (c.z + z2) / 2; if (Math.abs(den) > 0.2) { const t = ((x2 - c.x) * ez - (z2 - c.z) * ex) / den; if (t > 0 && t < D * 1.6) { x1 = c.x + hx * t; z1 = c.z + hz * t; } } c.turn = { x0: c.x, z0: c.z, x1, z1, x2, z2, y0: c.y, y1: p.y, len: D * 1.08 + 0.05, t: 0, next: best, ndir: bd, noff };
  }
  /** Continue around the block: pick the nearest sidewalk that starts at this corner. */
  private corner(w: Walker) {
    const r = w.road, atEnd = w.dir > 0, node = atEnd ? r.n1 : r.n0; let best: { r: Road; side: 1 | -1; dir: 1 | -1; s: number; d: number } | null = null;
    for (const q of this.graph.nodes.get(node) ?? []) { if (q.cls === 0 || q.len < q.c0 + q.c1 + 10) continue; const dir = q.n0 === node ? 1 : -1, s = dir > 0 ? q.c0 + 2.5 : q.len - q.c1 - 2.5; for (const side of [1, -1] as const) { if (q === r && side === w.side) continue; const p = RoadGraph.at(q, s, this.a), o = (q.w / 2 + 2.2) * side, d = Math.hypot(p.x - p.dz * o - w.x, p.z + p.dx * o - w.z) * (0.7 + this.r() * 0.6); if (d < (this.r() < 0.35 ? 30 : 11) && (!best || d < best.d)) best = { r: q, side, dir: dir as 1 | -1, s, d }; } }
    if (best) { w.off = best.r.w / 2 + 1.7 + this.r() * 1.7; w.road = best.r; w.side = best.side; w.dir = best.dir; w.s = best.s; } else { w.dir = -w.dir as 1 | -1; w.s = Math.min(Math.max(w.s, r.c0 + 2.5), r.len - r.c1 - 2.5); }
  }
}
