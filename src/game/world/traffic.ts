import { RoadGraph, type Road, type RoadPoint } from './roads';
import { Walkers, type Walker } from './walkers';
export type { Walker } from './walkers';

/** Half length, half width and height by vehicle kind (sedan, SUV, taxi, van, bus); matches carGeometry. */
export const CAR_SIZE = [[2.35, 0.93, 1.44], [2.4, 0.98, 1.76], [2.38, 0.94, 1.5], [2.85, 1.03, 2.5], [5.9, 1.28, 3.1]] as const;
/** Kind of a parked car from its stored number: used for its model and its collider. */
export const parkedKind = (s: number) => (s % 11 < 5 ? 0 : s % 11 < 8 ? 1 : s % 11 < 9 ? 2 : 3);
const DRIVE = { /** Narrowest usable lane. */ lane: 2.6, accel: 2.1, brake: 3.2, hardBrake: 8, headway: 1.1, /** Bumper gap in a queue. */ gap: 2.2, turnSpeed: 5.4, /** Stop line from the end of the road; matches the paint in gen/streets.ts. */ line: 5.6, signalAt: 34 };

/** A cubic path through a junction, planned as soon as the car is on the approach. */
interface Turn { node: number; next: Road; dir: 1 | -1; off: number; /** -1 left, 0 straight, 1 right. */ side: -1 | 0 | 1; p: number[]; len: number; /** Samples for conflict tests: x, z, distance from the start. */ way: Float32Array }
export interface Car {
  id: number; road: Road; dir: 1 | -1; s: number; off: number; v: number; vmax: number; kind: number; tint: number; x: number; y: number; z: number; yaw: number; pitch: number; px: number; py: number; pz: number; pyaw: number; dead: boolean;
  /** Set while crossing a junction; `t` runs 0..1 along it. */ turn: Turn | null; t: number; plan: Turn | null; /** Cleared to enter the junction ahead. */ go: boolean; /** Junction just left, until the rear bumper is out of it. */ tail: Turn | null;
  brake: boolean; /** -1 left, 0 off, 1 right. */ signal: -1 | 0 | 1; brakeT: number; stuck: number;
}
const pt = (): RoadPoint => ({ x: 0, y: 0, z: 0, dx: 0, dz: 1 });
interface Pose { x: number; y: number; z: number; dx: number; dz: number }

/** Point on a lane, `off` metres right of the n0->n1 centre line. The direction is averaged round bends, so nothing jumps at a vertex. */
export function lanePoint(r: Road, s: number, off: number, o: RoadPoint): RoadPoint {
  RoadGraph.at(r, s, o); if (r.cum.length > 2) { const { x, y, z } = o, a = RoadGraph.at(r, s - 2.5, o), ax = a.x, az = a.z, b = RoadGraph.at(r, s + 2.5, o), dx = b.x - ax, dz = b.z - az, l = Math.hypot(dx, dz) || 1; o.x = x; o.y = y; o.z = z; o.dx = dx / l; o.dz = dz / l; }
  o.x -= o.dz * off; o.z += o.dx * off; return o;
}
/** Lane centres for one direction, ordered from the driver's left to right. Empty when no vehicle fits. */
export function lanes(r: Road, dir: number): number[] {
  const drive = r.w - (r.cls > 0 ? 4.8 : 0), n = Math.min(Math.max(r.lanes, 1), Math.floor(drive / DRIVE.lane)); if (n < 1 || (r.oneway && dir < 0)) return []; const lw = drive / n;
  if (r.oneway) return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * lw); if (n === 1) return drive > 5.4 ? [dir * drive * 0.25] : [];
  return Array.from({ length: Math.floor(n / 2) }, (_, i) => dir * (i + 0.5) * lw);
}
const start = (r: Road, dir: number) => (dir > 0 ? r.c0 : r.len - r.c1), finish = (r: Road, dir: number) => (dir > 0 ? r.len - r.c1 : r.c0), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Lane-following traffic and sidewalk pedestrians. Pure simulation: no rendering, seeded randomness. */
export class CitySim {
  cars: Car[] = []; time = 0; maxCars = 60; maxWalkers = 110; /** Horizontal view direction. People and cars appear farther away when in front of it. */ view: { x: number; z: number } | null = null;
  /** Terrain under a point, when the caller has it; otherwise the height of the road is used. */ ground: ((x: number, z: number) => number | null) | null = null;
  private seed = 1234567; private a = pt(); private b = pt(); private q: Pose = { x: 0, y: 0, z: 0, dx: 0, dz: 1 }; private spawnAt = 0; private near: Road[] = []; private walk: Road[] = []; private nearAt = -9; private freshUntil = 2; private hx = NaN; private hz = NaN; private nextId = 1; private around: Car[] = [];
  private people = new Walkers(this, () => this.r());
  constructor(readonly graph: RoadGraph) {}
  private r() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  get walkers(): Walker[] { return this.people.list; }

  /** Something violent happened at (x, z). Strength 0..1 sets how far it is noticed and how hard people react. */
  scare(x: number, z: number, strength: number) { this.people.scare(x, z, strength); }
  /** Call every frame while a fight is going on; people keep clear of it. */
  alarm(x: number, z: number) { this.people.alarm(x, z); }

  private spawn(px: number, pz: number, fresh: boolean) {
    // Only sample roads that can actually yield a position in range; the graph covers far more than the crowd does.
    if (this.time - this.nearAt > 1 || fresh) { this.nearAt = this.time; this.near = []; this.walk = []; for (const r of this.graph.roads.values()) { const p = RoadGraph.at(r, r.len / 2, this.a), d = Math.hypot(p.x - px, p.z - pz) - r.len / 2; if (d < 330 && r.len > r.c0 + r.c1 + 22) { this.near.push(r); if (d < 125 && r.cls > 0) this.walk.push(r); } } }
    const hidden = (x: number, z: number, d: number, behind: number, ahead: number) => { const v = this.view; return d > (v && ((x - px) * v.x + (z - pz) * v.z) / d < 0.45 ? behind : ahead); };
    const list = this.near.filter((r) => this.graph.roads.has(r.id)), foot = this.walk.filter((r) => this.graph.roads.has(r.id));
    for (let k = 0; k < 14 && list.length && this.cars.length < this.maxCars; k++) {
      const r = list[Math.floor(this.r() * list.length)], dir = r.oneway || this.r() > 0.5 ? 1 : -1, l = lanes(r, dir), u = this.r(), kind = u < 0.34 ? 2 : u < 0.6 ? 0 : u < 0.8 ? 1 : u < 0.94 ? 3 : 4, L = CAR_SIZE[kind][0]; if (!l.length || (kind === 4 && r.len < 60)) continue;
      const lo = r.c0 + DRIVE.line + L, hi = r.len - r.c1 - DRIVE.line - L; if (hi <= lo) continue; const s = lo + this.r() * (hi - lo), off = l[Math.floor(this.r() * l.length)], p = lanePoint(r, s, off, this.a), d = Math.hypot(p.x - px, p.z - pz);
      if (d > 330 || (fresh ? d < 25 : !hidden(p.x, p.z, d, 120, 210)) || this.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < (c.road === r && Math.abs(c.off - off) < 1.5 ? L + CAR_SIZE[c.kind][0] + 6 : 3 + Math.max(0, L - 2.4)))) continue;
      const c: Car = { id: this.nextId++, road: r, dir, s, off, v: 6, vmax: 8.5 + this.r() * 4.5, kind, tint: Math.floor(this.r() * 10), x: 0, y: 0, z: 0, yaw: Math.atan2(p.dx * dir, p.dz * dir), pitch: 0, px: 0, py: 0, pz: 0, pyaw: 0, dead: false, turn: null, t: 0, plan: null, go: false, tail: null, brake: false, signal: 0, brakeT: 0, stuck: 0 };
      this.place(c, 9); c.px = c.x; c.py = c.y; c.pz = c.z; c.pyaw = c.yaw; this.cars.push(c);
    }
    if (foot.length) this.people.spawn(foot, px, pz, this.maxWalkers, (x, z, d) => d < 118 && (fresh ? d > 6 : hidden(x, z, d, 48, 88)));
  }

  /** Writes the pose from the road or junction path. Turning is limited by distance rolled, so a car can never pivot on the spot. */
  private place(c: Car, step: number) {
    const o = this.along(c, 0), want = Math.atan2(o.dx, o.dz), k = 0.4 * step; c.x = o.x; c.z = o.z; c.yaw += Math.max(-k, Math.min(k, wrap(want - c.yaw))); c.yaw = wrap(c.yaw);
    const g = this.ground; if (!g) { c.y = o.y; return; } const l = CAR_SIZE[c.kind][0] * 0.6, sx = Math.sin(c.yaw) * l, sz = Math.cos(c.yaw) * l, f = g(c.x + sx, c.z + sz) ?? o.y, b = g(c.x - sx, c.z - sz) ?? o.y; c.y = (f + b) / 2; c.pitch = Math.atan2(f - b, 2 * l);
  }
  /** Pose `d` metres ahead of the car's centre along the route it has chosen. */
  private along(c: Car, d: number): Pose {
    const q = this.q; let T = c.turn, k = 0;
    if (T) k = c.t + d / T.len; else { const s = c.s + d * c.dir, over = (s - finish(c.road, c.dir)) * c.dir; if (over <= 0 || !c.plan) { const p = lanePoint(c.road, s, c.off, this.a); q.x = p.x; q.y = p.y; q.z = p.z; q.dx = p.dx * c.dir; q.dz = p.dz * c.dir; return q; } T = c.plan; k = over / T.len; }
    if (k > 1) { const p = lanePoint(T.next, start(T.next, T.dir) + (k - 1) * T.len * T.dir, T.off, this.a); q.x = p.x; q.y = p.y; q.z = p.z; q.dx = p.dx * T.dir; q.dz = p.dz * T.dir; return q; }
    return cubic(T, k, q);
  }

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
    this.time += dt; if (!(Math.hypot(px - this.hx, pz - this.hz) < 60)) this.freshUntil = this.time + 1.5; this.hx = px; this.hz = pz;
    if (this.time > this.spawnAt) { const fresh = this.time < this.freshUntil; this.spawnAt = this.time + (fresh ? 0.05 : 0.25); this.spawn(px, pz, fresh); }
    for (const c of this.cars) this.drive(c, dt, px, py, pz);
    if (this.cars.some((c) => c.dead)) this.cars = this.cars.filter((c) => !c.dead);
    this.people.step(dt, px, py, pz);
  }

  private drive(c: Car, dt: number, px: number, py: number, pz: number) {
    c.px = c.x; c.py = c.y; c.pz = c.z; c.pyaw = c.yaw; const far = Math.hypot(c.x - px, c.z - pz), [L, W] = CAR_SIZE[c.kind]; if (far > 380 || !this.graph.roads.has(c.road.id) || (c.stuck > 40 && far > 100)) { c.dead = true; return; }
    if (c.turn && !this.graph.roads.has(c.turn.next.id)) { c.dead = true; return; } if (c.plan && !this.graph.roads.has(c.plan.next.id)) { c.plan = null; c.go = false; } if (!c.turn && !c.plan) c.plan = this.choose(c);
    const rem = c.turn ? 0 : (finish(c.road, c.dir) - c.s) * c.dir, v = c.v; let v0 = c.vmax, a = DRIVE.accel, hard = Infinity;
    /** Intelligent-driver model: ease off for whatever is `gap` metres ahead moving at `lead`. */
    const follow = (gap: number, lead: number, rest: number) => { const g = Math.max(gap, 0.05), want = rest + Math.max(0, v * DRIVE.headway * (lead > 0 ? 1 : 0.35) + (v * (v - lead)) / (2 * Math.sqrt(DRIVE.accel * DRIVE.brake))); a = Math.min(a, DRIVE.accel * (1 - (v / v0) ** 4 - (want / g) ** 2)); hard = Math.min(hard, Math.sqrt(2 * DRIVE.hardBrake * Math.max(0, gap - 0.4) + lead * lead)); };
    const T = c.turn ?? c.plan; if (T?.side) v0 = Math.min(v0, Math.sqrt(DRIVE.turnSpeed ** 2 + 2 * 2.2 * rem)); if (v > v0) a = -Math.min(5, (v - v0) * 3);
    // Queue on the same lane.
    if (!c.turn) { let best = 1e9, lead = 0; for (const o of this.cars) if (o !== c && !o.turn && o.road === c.road && o.dir === c.dir && Math.abs(o.off - c.off) < 1.4) { const g = (o.s - c.s) * c.dir; if (g > 0 && g - L - CAR_SIZE[o.kind][0] < best) { best = g - L - CAR_SIZE[o.kind][0]; lead = o.v; } } if (best < 70) follow(best, lead, DRIVE.gap); }
    // Near a junction look along the planned path at whatever is really there: cars leaving it, people crossing.
    if (c.turn || rem < 30 || c.tail) this.obstacles(c, L, W, follow);
    // The hero, on the ground in front.
    { const hx = px - c.x, hz = pz - c.z, sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), f = hx * sn + hz * cs; if (f > 0 && f < L + 24 && Math.abs(hx * cs - hz * sn) < W + 0.95 && py - c.y < 2.4) follow(f - L - 0.4, 0, 1.1); }
    // Junction entry: hold at the line unless every condition is met. Once cleared, only something in the way stops the car.
    if (!c.turn && c.plan && (c.dir > 0 ? c.road.c1 : c.road.c0) > 0) {
      const line = rem - DRIVE.line - L; if (line > -0.6) { const reach = (v * v) / (2 * DRIVE.brake) + 2; if (c.go || line < reach + 4) { const ok = this.mayEnter(c, c.plan, line); if (ok) c.go = true; else if (line > (v * v) / (2 * 6.5) - 0.3 || v < 0.6) c.go = false; } if (!c.go) follow(line + 0.4, 0, 0.5); }
    }
    a = Math.max(-DRIVE.hardBrake, a); c.v = Math.max(0, Math.min(v + a * dt, hard)); if (c.v < 0.05 && a < 0) c.v = 0; if ((c.v - v) / dt < -0.9 || c.v < 0.25) c.brakeT = 0.3; else c.brakeT -= dt; c.brake = c.brakeT > 0; c.stuck = c.v < 0.1 ? c.stuck + dt : 0; c.signal = T && T.side && rem < DRIVE.signalAt ? T.side : 0;
    this.advance(c, c.v * dt, L);
  }
  private advance(c: Car, d: number, L: number) {
    if (!c.turn) {
      const over = (c.s + d * c.dir - finish(c.road, c.dir)) * c.dir; if (over < 0) c.s += d * c.dir; else if (!c.plan) { c.dead = true; return; } else { c.turn = c.plan; c.plan = null; c.go = false; c.tail = null; c.t = over / c.turn.len; }
    } else c.t += d / speedAt(c.turn, c.t);
    if (c.turn && c.t >= 1) { const T = c.turn; c.road = T.next; c.dir = T.dir; c.off = T.off; c.s = start(T.next, T.dir) + (c.t - 1) * T.len * T.dir; c.turn = null; c.t = 0; c.tail = T; }
    if (c.tail && (c.s - start(c.road, c.dir)) * c.dir > L + 1) c.tail = null; this.place(c, d);
  }

  private obstacles(c: Car, L: number, W: number, follow: (gap: number, lead: number, rest: number) => void) {
    const reach = L + Math.min(20, 5 + (c.v * c.v) / 5), near = this.around; near.length = 0; for (const o of this.cars) if (o !== c && !o.dead && (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < (reach + CAR_SIZE[o.kind][0] + 4) ** 2 && !(o.road === c.road && !o.turn && !c.turn)) near.push(o); const crossing = this.people.crossing; let foot = !crossing.some((w) => (w.x - c.x) ** 2 + (w.z - c.z) ** 2 < (reach + 8) ** 2); if (!near.length && foot) return;
    let car = !near.length;
    for (let d = L; d < reach && !(car && foot); d += 1.2) {
      const p = this.along(c, d);
      if (!car) for (const o of near) { const dx = p.x - o.x, dz = p.z - o.z, sn = Math.sin(o.yaw), cs = Math.cos(o.yaw), S = CAR_SIZE[o.kind], f = Math.abs(dx * sn + dz * cs), l = Math.abs(dx * cs - dz * sn), al = Math.abs(p.dx * sn + p.dz * cs), same = al > 0.8 ? W : W * al + 0.6; if (f < S[0] + 0.3 + (1 - al) * W && l < S[1] + same + 0.15) { car = true; follow(d - L - 0.6, Math.max(0, o.v * (p.dx * sn + p.dz * cs)), 1.4); break; } }
      if (!foot) for (const w of crossing) { const t = Math.min(1.2, (d - L) / Math.max(c.v, 2)), vx = Math.sin(w.yaw) * w.v, vz = Math.cos(w.yaw) * w.v; for (const k of [0, t]) if ((p.x - w.x - vx * k) ** 2 + (p.z - w.z - vz * k) ** 2 < (W + 0.75) ** 2) { foot = true; follow(d - L - 0.6, 0, 1.2); break; } if (foot) break; }
    }
  }

  private mayEnter(c: Car, T: Turn, line: number): boolean {
    const p = RoadGraph.at(c.road, finish(c.road, c.dir), this.b), light = RoadGraph.signal(T.node, p.dx, p.dz, this.time); if (light === 'red') return false; const [L, W] = CAR_SIZE[c.kind];
    // On amber only finish what is under way: cars too close to stop, and a turn that has been waiting for its gap.
    if (light === 'amber' && !(c.go && line < 1) && line > (c.v * c.v) / (2 * 4.5) - 0.2 && !(T.side && c.v < 1.5 && line < 1.5)) return false;
    let queued = 0, tail = 1e9; const s0 = start(T.next, T.dir);
    for (const o of this.cars) {
      if (o === c || o.dead) continue; const S = CAR_SIZE[o.kind], lane = o.road === c.road && !o.turn && o.dir === c.dir && Math.abs(o.off - c.off) < 1.4;
      // Someone in front in this lane has not gone yet.
      if (lane) { if ((o.s - c.s) * c.dir > 0 && !o.go) return false; if (o.go && o.plan?.next === T.next && o.plan.off === T.off) queued += 2 * S[0] + DRIVE.gap; continue; }
      const U = o.turn ?? (o.go ? o.plan : null) ?? o.tail;
      if (!o.turn && o.road === T.next && o.dir === T.dir && Math.abs(o.off - T.off) < 1.4) { const free = (o.s - s0) * T.dir - S[0]; if (o.v < 4) tail = Math.min(tail, free); }
      else if (U && U.next === T.next && U.off === T.off) queued += 2 * S[0] + DRIVE.gap;
      if (U && U.node === T.node) { const same = U.p[0] === T.p[0] && U.p[1] === T.p[1]; if (!same) { const past = (o.turn ? o.t * U.len : U === o.tail ? U.len + (o.s - start(o.road, o.dir)) * o.dir : 0) - S[0] - 1; if (clash(T, U, W + S[1] + 0.35, past)) return false; } continue; }
      // Turning across oncoming traffic that also has a green.
      const V = o.plan; if (T.side && V && !V.side && V.node === T.node && !o.turn) { const r = (finish(o.road, o.dir) - o.s) * o.dir; if (r / Math.max(o.v, 4) < 5 && clash(T, V, W + S[1] + 0.35, -99)) return false; }
    }
    // Never enter without room to leave again: the far crosswalk and the junction itself stay clear.
    return tail - queued > 2 * L + DRIVE.line - 0.6;
  }

  /** Picks the next road and draws the path to it. Turns are made from the outer lanes; dead ends are avoided. */
  private choose(c: Car): Turn | null {
    const r = c.road, node = c.dir > 0 ? r.n1 : r.n0, p = lanePoint(r, finish(r, c.dir), c.off, this.b), x0 = p.x, y0 = p.y, z0 = p.z, hx = p.dx * c.dir, hz = p.dz * c.dir, own = lanes(r, c.dir), at = own.indexOf(own.reduce((m, o) => (Math.abs(o - c.off) < Math.abs(m - c.off) ? o : m), own[0] ?? 0)), L = CAR_SIZE[c.kind][0];
    let best: Turn | null = null, bs = -99;
    for (const q of this.graph.nodes.get(node) ?? []) for (const d of [1, -1] as const) {
      if ((d > 0 ? q.n0 : q.n1) !== node || q.len < q.c0 + q.c1 + 3) continue; const l = lanes(q, d); if (!l.length) continue; if (q === r && d === c.dir && r.n0 !== r.n1) continue;
      const e = RoadGraph.at(q, start(q, d), this.a), ex = e.dx * d, ez = e.dz * d, dot = ex * hx + ez * hz, right = ez * hx - ex * hz > 0, back = q === r || dot < -0.6; if (back && (q.oneway || r.oneway || c.kind === 4)) continue; const side: -1 | 0 | 1 = dot > 0.8 ? 0 : right ? 1 : -1;
      const room = q.len - q.c0 - q.c1, beyond = this.graph.nodes.get(d > 0 ? q.n1 : q.n0)?.length ?? 0; let score = (side ? 0.45 : 1) + this.r() * 0.9; if (back) score -= 20; if (beyond < 2) score -= 8; if (room < 2 * L + 14 && (d > 0 ? q.c1 : q.c0) > 0) score -= 4; if (side > 0 && at < own.length - 1) score -= 6; if (side < 0 && at > 0) score -= 6; if (side && c.kind === 4) score -= 2; if (score <= bs) continue;
      const pick = side > 0 ? l[l.length - 1] : side < 0 ? l[0] : l.reduce((m, o) => { const f = (v: number) => { const w = lanePoint(q, start(q, d), v, this.a); return Math.abs((w.x - x0) * -hz + (w.z - z0) * hx); }; return f(o) < f(m) ? o : m; }, l[0]);
      bs = score; const w = lanePoint(q, start(q, d), pick, this.a); best = path(node, q, d, pick, back ? -1 : side, x0, y0, z0, hx, hz, w.x, w.y, w.z, w.dx * d, w.dz * d, L);
    }
    return best;
  }
}

function path(node: number, next: Road, dir: 1 | -1, off: number, side: -1 | 0 | 1, x0: number, y0: number, z0: number, hx: number, hz: number, x3: number, y3: number, z3: number, ex: number, ez: number, L: number): Turn {
  const D = Math.hypot(x3 - x0, z3 - z0), h = D * 0.39, T: Turn = { node, next, dir, off, side, p: [x0, z0, x0 + hx * h, z0 + hz * h, x3 - ex * h, z3 - ez * h, x3, z3, y0, y3], len: 0.05, way: new Float32Array(42) }, q: Pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0 }; let lx = x0, lz = z0, s = 0;
  for (let i = 0; i <= 11; i++) { cubic(T, i / 11, q); s += Math.hypot(q.x - lx, q.z - lz); lx = q.x; lz = q.z; T.way[i * 3] = lx; T.way[i * 3 + 1] = lz; T.way[i * 3 + 2] = s; } T.len = Math.max(s, 0.05);
  // The body still overhangs the junction when its centre is past the end.
  for (let i = 1; i <= 2; i++) { const d = (L * i) / 2; T.way.set([x3 + ex * d, z3 + ez * d, s + d], (11 + i) * 3); } return T;
}
function cubic(T: Turn, k: number, o: Pose): Pose {
  const p = T.p, i = 1 - k, a = i * i * i, b = 3 * i * i * k, c = 3 * i * k * k, d = k * k * k, da = 3 * i * i, db = 6 * i * k, dc = 3 * k * k; o.x = a * p[0] + b * p[2] + c * p[4] + d * p[6]; o.z = a * p[1] + b * p[3] + c * p[5] + d * p[7]; o.y = p[8] + (p[9] - p[8]) * k;
  const x = da * (p[2] - p[0]) + db * (p[4] - p[2]) + dc * (p[6] - p[4]), z = da * (p[3] - p[1]) + db * (p[5] - p[3]) + dc * (p[7] - p[5]), l = Math.hypot(x, z); if (l > 1e-4) { o.dx = x / l; o.dz = z / l; } return o;
}
/** Metres per unit of t, so speed stays true along the curve. */
function speedAt(T: Turn, k: number) { const p = T.p, i = 1 - k; return Math.max(0.05, Math.hypot(3 * i * i * (p[2] - p[0]) + 6 * i * k * (p[4] - p[2]) + 3 * k * k * (p[6] - p[4]), 3 * i * i * (p[3] - p[1]) + 6 * i * k * (p[5] - p[3]) + 3 * k * k * (p[7] - p[5]))); }
/** Do two junction paths come within `d` metres, ignoring the part of U already `past`? */
function clash(T: Turn, U: Turn, d: number, past: number) { const a = T.way, b = U.way, d2 = d * d; for (let j = 0; j < 42; j += 3) { if (b[j + 2] < past) continue; for (let i = 0; i < 42; i += 3) if ((a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2 < d2) return true; } return false; }
