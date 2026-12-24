import { describe, expect, it } from 'vitest';
import { RoadGraph, type Road } from '@/game/world/roads';
import { CAR_SIZE, CitySim, type Car } from '@/game/world/traffic';
import { realTile } from './city';

/** Square grid of two-lane, two-way streets 90 m apart. */
function grid() {
  const g = new RoadGraph(), add = (id: string, a: number[], b: number[], n0: number, n1: number) => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]), r: Road = { id, n0, n1, pts: new Float32Array([a[0], 0, a[1], b[0], 0, b[1]]), cum: new Float32Array([0, len]), len, w: 12, lanes: 2, oneway: false, cls: 2, c0: 7, c1: 7, tile: 't' }; g.roads.set(id, r); for (const n of [n0, n1]) g.nodes.set(n, [...(g.nodes.get(n) ?? []), r]); };
  for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) { const n = x * 5 + z; if (x < 4) add(`x${n}`, [x * 90, z * 90], [x * 90 + 90, z * 90], n, n + 5); if (z < 4) add(`z${n}`, [x * 90, z * 90], [x * 90, z * 90 + 90], n, n + 1); } return new CitySim(g);
}
const city = () => { const s = grid(); s.maxCars = 30; s.maxWalkers = 80; return s; };
let manhattan: RoadGraph | undefined;
/** Midtown's real streets: one-way avenues, narrow side streets, Broadway cutting across. */
const midtown = () => { if (!manhattan) { manhattan = new RoadGraph(); for (let x = -3; x < 3; x++) for (let z = -3; z < 3; z++) manhattan.addTile({ key: `${x}_${z}`, tile: { data: realTile(x, z) } } as never); } const s = new CitySim(manhattan); s.maxCars = 70; s.maxWalkers = 190; return s; };
const DT = 1 / 60, run = (s: CitySim, secs: number, f?: (i: number) => void, x = 180, y = 60, z = 180) => { for (let i = 0; i < secs * 60; i++) { s.step(DT, x, y, z); f?.(i); } };
/** Separating-axis overlap depth of two vehicle footprints. */
function overlap(a: Car, b: Car) {
  let m = 9; for (const c of [a, b]) for (const q of [0, Math.PI / 2]) { const ax = Math.sin(c.yaw + q), az = Math.cos(c.yaw + q), e = (o: Car) => { const [L, W] = CAR_SIZE[o.kind], k = Math.sin(o.yaw) * ax + Math.cos(o.yaw) * az; return L * Math.abs(k) + W * Math.sqrt(Math.max(0, 1 - k * k)); }; m = Math.min(m, e(a) + e(b) - Math.abs((a.x - b.x) * ax + (a.z - b.z) * az)); } return m;
}
const deep = (s: CitySim) => { let n = 0; for (let i = 0; i < s.cars.length; i++) for (let j = i + 1; j < s.cars.length; j++) { const a = s.cars[i], b = s.cars[j]; if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 14 && overlap(a, b) > 0.15) n++; } return n; };
const lightFor = (s: CitySim, c: Car) => { const r = c.road, end = c.dir > 0 ? r.len - r.c1 : r.c0, p = RoadGraph.at(r, end, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }); return { rem: (end - c.s) * c.dir, junction: (c.dir > 0 ? r.c1 : r.c0) > 0, light: RoadGraph.signal(c.dir > 0 ? r.n1 : r.n0, p.dx, p.dz, s.time) }; };

describe('signals', () => {
  it('never give two axes a go together, and leave an all-red gap', () => { let gap = 0; for (let t = 0; t < 72; t += 0.05) { const a = RoadGraph.signal(3, 0.485, -0.875, t), b = RoadGraph.signal(3, 0.875, 0.485, t); expect(a === 'red' || b === 'red').toBe(true); if (a === b) gap += 0.05; } expect(gap).toBeGreaterThan(4); });
  it('redLeft counts down to the next green', () => { for (let t = 0; t < 40; t += 1.7) { const k = RoadGraph.redLeft(1, 1, 0, t); if (k > 0.1) { expect(RoadGraph.signal(1, 1, 0, t + k - 0.05)).toBe('red'); expect(RoadGraph.signal(1, 1, 0, t + k + 0.05)).toBe('green'); } } });
});
describe('traffic', () => {
  it.each([['grid', city, 180, 180], ['Midtown', midtown, 0, 0]] as const)('%s: bodies never overlap, even in turns; nobody runs a red; traffic keeps flowing', (_n, make, x, z) => {
    const s = make(); let hits = 0, samples = 0, reds = 0, turns = 0, moved = 0; const prev = new Map<number, { rem: number; road: string; light: string }>();
    run(s, 150, (i) => { if (i < 300) return; if (i % 6 === 0) { hits += deep(s); samples += s.cars.length; } for (const c of s.cars) { moved += c.v * DT; const was = prev.get(c.id); if (c.turn) { if (was) { turns++; if (was.light === 'red') reds++; prev.delete(c.id); } } else { const l = lightFor(s, c); if (l.junction) prev.set(c.id, { rem: l.rem, road: c.road.id, light: l.light }); } } }, x, 60, z);
    expect(s.cars.length).toBeGreaterThan(20); expect(turns).toBeGreaterThan(60); expect(hits / samples).toBeLessThan(0.0005); expect(reds / turns).toBeLessThan(0.03); expect(moved / (s.cars.length * 145)).toBeGreaterThan(1.8);
  }, 60000);
  it('respects both population limits', () => { const s = city(); run(s, 30); expect(s.cars.length).toBeGreaterThan(15); expect(s.cars.length).toBeLessThanOrEqual(30); expect(s.walkers.length).toBeGreaterThan(50); expect(s.walkers.length).toBeLessThanOrEqual(80); });
  it('queues behind the stop line on red', () => { const s = city(); let waited = 0, over = 0; run(s, 60, () => { for (const c of s.cars) if (!c.turn && c.v < 0.05) { const l = lightFor(s, c); if (l.junction && l.light === 'red' && l.rem < 30) { waited++; if (l.rem - CAR_SIZE[c.kind][0] < 5) over++; } } }); expect(waited).toBeGreaterThan(200); expect(over / waited).toBeLessThan(0.02); });
  it('does not enter a junction it cannot leave', () => {
    const s = city(); s.maxWalkers = 0; run(s, 20); s.maxCars = 0; const c = s.cars.find((q) => !q.turn && q.plan && lightFor(s, q).rem > 25 && !s.cars.some((o) => o !== q && o.road === q.road && o.dir === q.dir && (o.s - q.s) * q.dir > 0))!; expect(c).toBeDefined(); s.cars = s.cars.filter((q) => q === c); const T = c.plan!;
    const jam: Car = { ...structuredClone({ ...c, road: null, plan: null, turn: null, tail: null }), id: 999, road: T.next, dir: T.dir, off: T.off, plan: null, turn: null, tail: null, s: (T.dir > 0 ? T.next.c0 : T.next.len - T.next.c1) + T.dir * 8, v: 0, vmax: 0.0001 }; s.cars.push(jam); let entered = false; run(s, 38, () => { entered ||= !!c.turn; }); expect(entered).toBe(false); expect(c.v).toBeLessThan(0.1);
  });
  it('turns without sliding sideways or snapping round', () => { const s = city(); run(s, 10); let slide = 0, snap = 0, n = 0; run(s, 60, () => { for (const c of s.cars) { const dx = c.x - c.px, dz = c.z - c.pz, d = Math.hypot(dx, dz); if (d < 0.02) continue; n++; if (Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) > d * 0.25 + 0.005) slide++; if (Math.abs(Math.atan2(Math.sin(c.yaw - c.pyaw), Math.cos(c.yaw - c.pyaw))) > 0.09) snap++; } }); expect(n).toBeGreaterThan(10000); expect(slide / n).toBeLessThan(0.002); expect(snap).toBe(0); });
  it('signals before turning and shows brake lights when slowing', () => { const s = city(); run(s, 10); let turns = 0, told = 0, stops = 0, lit = 0; const on = new Map<number, number>(); run(s, 60, () => { for (const c of s.cars) { if (!c.turn) on.set(c.id, c.signal); if (c.turn?.side && c.t < 0.1) { turns++; if (on.get(c.id) === c.turn.side) told++; } if (c.v < 0.05) { stops++; if (c.brake) lit++; } } }); expect(turns).toBeGreaterThan(5); expect(told / turns).toBeGreaterThan(0.95); expect(lit / stops).toBeGreaterThan(0.99); expect(s.cars.some((c) => c.v > 5 && !c.brake)).toBe(true); });
  it('vehicles are solid and stop for someone in the road', () => {
    const s = city(); run(s, 20); const c = s.cars.find((q) => !q.turn && q.v > 4 && lightFor(s, q).rem > 25)!; expect(c).toBeDefined();
    const k = s.push(c.x + 0.2, c.y, c.z, 0.35)!; expect(Math.hypot(k.x, k.z)).toBeGreaterThan(0.5); expect(s.push(c.x + 0.2 + k.x * 1.001, c.y, c.z + k.z * 1.001, 0.35)).toBeNull(); expect(s.push(c.x, c.y + 4, c.z, 0.35)).toBeNull();
    const x = c.x + Math.sin(c.yaw) * 14, z = c.z + Math.cos(c.yaw) * 14; let hit = false; for (let i = 0; i < 300; i++) { s.step(DT, x, 0.9, z); if (s.push(x, 0, z, 0.35)) hit = true; } expect(hit).toBe(false);
  });
  it('appears out of sight', () => { const s = city(); run(s, 10); s.view = { x: 0, z: -1 }; const seen = new Set(s.cars.map((c) => c.id)); s.cars = s.cars.slice(0, 5); run(s, 20, () => { for (const c of s.cars) if (!seen.has(c.id)) { seen.add(c.id); expect(Math.hypot(c.x - 180, c.z - 180)).toBeGreaterThan(110); } }); });
  it('is deterministic', () => { const go = () => { const s = city(); run(s, 20); s.scare(180, 180, 1); run(s, 5); return [s.cars.map((c) => [c.x, c.z, c.yaw]), s.walkers.map((w) => [w.x, w.z, w.mode])]; }; expect(go()).toEqual(go()); });
});
describe('pedestrians', () => {
  it('cross only on their light, finish in time, and are never run over', () => {
    const s = midtown(); let crossings = 0, bad = 0, late = 0, hit = 0, on = 0; const was = new Map<object, string>();
    run(s, 120, (i) => { for (const w of s.walkers) { if (w.mode === 'cross') { const r = w.road, end = w.s > r.len / 2, p = RoadGraph.at(r, end ? r.len - r.c1 : r.c0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), red = RoadGraph.signal(end ? r.n1 : r.n0, p.dx, p.dz, s.time) === 'red'; if (was.get(w) === 'wait') { crossings++; if (!red) bad++; } if (i % 10 === 0) { on++; if (!red) late++; if (s.push(w.x, w.y, w.z, 0.1)) hit++; } } was.set(w, w.mode); } }, 0, 60, 0);
    expect(crossings).toBeGreaterThan(25); expect(bad).toBe(0); expect(late / on).toBeLessThan(0.03); expect(hit / on).toBeLessThan(0.005);
  }, 60000);
  it('keep to the sidewalk unless crossing', () => { const s = midtown(); let off = 0, n = 0; run(s, 40, (i) => { if (i % 30) return; for (const w of s.walkers) if (w.mode === 'walk' || w.mode === 'idle' || w.mode === 'talk') { const p = RoadGraph.at(w.road, w.s, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), l = Math.abs((w.x - p.x) * -p.dz + (w.z - p.z) * p.dx); n++; if (l < w.road.w / 2 + 0.2) off++; } }, 0, 60, 0); expect(off / n).toBeLessThan(0.01); });
  it('feet match the ground covered', () => { const s = city(); run(s, 10); let worst = 0; run(s, 5, () => { for (const w of s.walkers) { if (w.mode !== 'walk' || w.v < 0.8) continue; const d = Math.hypot(w.x - w.px, w.z - w.pz); worst = Math.max(worst, Math.abs(d - Math.abs(w.v) * DT)); } }); expect(worst).toBeLessThan(1e-6); });
  it('run from danger, then calm down', () => { const s = city(); run(s, 10); const w = s.walkers.reduce((a, b) => (Math.hypot(a.x - 180, a.z - 180) < Math.hypot(b.x - 180, b.z - 180) ? a : b)), x = w.x + 1.5, z = w.z + 1; s.scare(x, z, 1); const d = Math.hypot(w.x - x, w.z - z); run(s, 2.4); expect(Math.hypot(w.x - x, w.z - z)).toBeGreaterThan(d + 3); expect(w.fear).toBeGreaterThan(0); run(s, 14); expect(w.fear).toBe(0); expect(['flee', 'startle']).not.toContain(w.mode); });
  it('some stand and talk, some look at a phone', () => { const s = city(); s.maxWalkers = 150; let talk = 0, idle = 0; run(s, 40, () => { talk = Math.max(talk, s.walkers.filter((w) => w.mode === 'talk').length); idle = Math.max(idle, s.walkers.filter((w) => w.mode === 'idle').length); }); expect(talk).toBeGreaterThan(1); expect(idle).toBeGreaterThan(0); });
  it('a car waits for someone on the crossing', () => {
    const s = city(); run(s, 12); const c = s.cars.find((q) => q.plan?.side && !q.turn && Math.hypot(q.x - 180, q.z - 180) < 100 && lightFor(s, q).rem > 6 && !s.cars.some((o) => o !== q && o.road === q.road && o.dir === q.dir && (o.s - q.s) * q.dir > 0))!; expect(c).toBeDefined(); s.cars = [c]; s.maxCars = 0; const T = c.plan!, w = s.walkers[0], r = T.next, k = T.dir > 0 ? r.c0 + 2.6 : r.len - r.c1 - 2.6, p = RoadGraph.at(r, k, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), at = (o: number) => [p.x - p.dz * o, p.z + p.dx * o];
    let slow = 99, hit = false, passed = false, placed = false; for (let i = 0; i < 60 * 60 && !passed; i++) { if (c.turn && !placed) { placed = true; Object.assign(w, { road: r, s: k, side: 1, mode: 'cross', t: 30, pace: 1, fear: 0, x: at(T.off + 4.5)[0], z: at(T.off + 4.5)[1], tx: at(T.off - 5)[0], tz: at(T.off - 5)[1] }); } s.step(DT, 180, 60, 180); if (c.turn) slow = Math.min(slow, c.v); if (w.mode === 'cross' && s.push(w.x, 0, w.z, 0.2)) hit = true; passed = c.road === r && (c.s - k) * T.dir > 6; } expect(hit).toBe(false); expect(slow).toBeLessThan(1); expect(passed).toBe(true);
  });
  it('simulates a full crowd well inside its budget', () => { const s = midtown(); run(s, 15, undefined, 0, 60, 0); const t = performance.now(); run(s, 10, undefined, 0, 60, 0); expect((performance.now() - t) / 600).toBeLessThan(2); });
});
