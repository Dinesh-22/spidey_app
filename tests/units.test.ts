import { describe, expect, it } from 'vitest';
import { FixedClock } from '@/game/runtime/loop';
import { InputBuffer, makeFrame } from '@/game/input/buffer';
import { ACTIONS, conflicts, DEFAULT_BINDINGS } from '@/game/input/actions';
import { lonLatToWorld, worldToLonLat } from '@/game/world/geo';
import { defaultSettings, degrade, isIntegrated, mergeSettings, PRESETS } from '@/shared/settings';
import { newSave, parseSave } from '@/game/missions/save';
import { MISSIONS, routes } from '@/game/missions/data';
import { RoadGraph, type Road } from '@/game/world/roads';
import { CitySim } from '@/game/world/traffic';

describe('fixed clock', () => {
  it.each([30, 60, 75, 120, 144])('runs 60 ticks per second at %i FPS', (fps) => { const c = new FixedClock(); let n = 0; for (let i = 0; i < fps * 4; i++) c.advance(1 / fps, () => n++); expect(Math.abs(n - 240)).toBeLessThanOrEqual(1); });
  it('is invariant to irregular frame times', () => { const c = new FixedClock(); let n = 0, t = 0, s = 7; while (t < 10) { s = (s * 16807) % 2147483647; const d = 0.004 + (s / 2147483647) * 0.05; t += d; c.advance(d, () => n++); } expect(Math.abs(n - t * 60)).toBeLessThanOrEqual(1); });
  it('bounds catch-up after a stall and keeps alpha in range', () => { const c = new FixedClock(); let n = 0; const a = c.advance(9, () => n++); expect(n).toBe(5); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(1); n = 0; c.advance(1 / 60, () => n++); expect(n).toBeLessThanOrEqual(2); });
});
describe('input buffer', () => {
  const b = () => new InputBuffer(structuredClone(DEFAULT_BINDINGS));
  it('delivers a press and release between ticks exactly once', () => { const i = b(); i.codeDown('Space'); i.codeUp('Space'); const f = i.sample(); expect([f.pressed('jump'), f.released('jump'), f.held('jump')]).toEqual([true, true, false]); expect(i.sample().pressed('jump')).toBe(false); });
  it('ignores auto-repeat', () => { const i = b(); i.codeDown('Space'); i.sample(); i.codeDown('Space'); expect(i.sample().pressed('jump')).toBe(false); });
  it('clear releases everything and drops look', () => { const i = b(); i.codeDown('Mouse2'); i.look(9, 9); i.sample(); i.clear(); const f = i.sample(); expect([f.held('grapple'), f.released('grapple')]).toEqual([false, true]); expect(i.takeLook({ x: 1, y: 1 })).toEqual({ x: 0, y: 0 }); });
  it('normalises diagonals', () => { const i = b(); i.codeDown('KeyW'); i.codeDown('KeyD'); const f = i.sample(); expect(Math.hypot(f.moveX, f.moveY)).toBeCloseTo(1); });
  it('toggle mode latches the swing line', () => { const i = b(); i.toggleGrapple = true; i.codeDown('Mouse2'); i.codeUp('Mouse2'); expect(i.sample().held('grapple')).toBe(true); i.codeDown('Mouse2'); i.codeUp('Mouse2'); expect(i.sample().held('grapple')).toBe(false); });
  it('two keys for one action: releasing one keeps it held', () => { const i = b(); i.codeDown('KeyW'); i.codeDown('ArrowUp'); i.codeUp('KeyW'); expect(i.sample().held('forward')).toBe(true); });
  it('defaults have no conflicts and cover every action', () => { expect(conflicts(DEFAULT_BINDINGS).size).toBe(0); for (const a of ACTIONS) expect(DEFAULT_BINDINGS[a].length).toBeGreaterThan(0); expect(makeFrame(['jump']).held('jump')).toBe(true); });
});
describe('geography', () => {
  // Reference values from pyproj 4326 -> 2263, tools/world-build/common.py.
  it.each([[-73.9855, 40.758, 0, 0], [-74.0445, 40.6892, -4985.95, 7639.27], [-73.7781, 40.6413, 17546.05, 12935.62], [-73.9654, 40.7829, 1696.19, -2765.6], [-74.1502, 40.5795, -13941.55, 19811.18]])('matches pyproj at %f, %f', (lon, lat, x, z) => { const w = lonLatToWorld(lon, lat); expect(Math.abs(w.x - x)).toBeLessThan(0.05); expect(Math.abs(w.z - z)).toBeLessThan(0.05); const g = worldToLonLat(w.x, w.z); expect(g.lon).toBeCloseTo(lon, 7); expect(g.lat).toBeCloseTo(lat, 7); });
});
describe('persistence', () => {
  it('settings survive a round trip', () => { const s = defaultSettings(); s.sensitivity = 1.7; s.bindings.zip = ['KeyP']; s.graphics.ao = false; expect(mergeSettings(JSON.parse(JSON.stringify(s)))).toEqual(s); });
  it.each([null, 3, [], { version: 2 }, { version: 1, sensitivity: 'fast', graphics: 7, bindings: { jump: [] }, weather: 'lava' }])('malformed settings fall back: %j', (x) => expect(mergeSettings(x)).toEqual(defaultSettings()));
  it('saves round trip; malformed ones are rejected', () => { const s = newSave(); s.pos = [1, 2, 3]; s.xp = 40; s.done = ['first-line']; s.best = { avenue: 61.2 }; expect(parseSave(JSON.parse(JSON.stringify(s)))).toEqual(s); for (const x of [null, {}, { version: 1, pos: [1, 2] }, { version: 1, pos: [1, null, 3], yaw: 0, xp: 0 }]) expect(parseSave(x)).toBeNull(); });
});
describe('missions', () => {
  it('every prerequisite exists and the graph is reachable', () => { const done = new Set<string>(); for (let i = 0; i < MISSIONS.length; i++) for (const m of MISSIONS) if (!m.needs || done.has(m.needs)) done.add(m.id); expect(done.size).toBe(MISSIONS.length); });
  it('gates are spaced for swinging', () => { for (const r of Object.values(routes)) r.gates.forEach((g, i) => { if (i) { const d = Math.hypot(g[0] - r.gates[i - 1][0], g[1] - r.gates[i - 1][1]); expect(d).toBeGreaterThan(35); expect(d).toBeLessThan(130); } }); });
});
describe('traffic', () => {
  const city = () => { const g = new RoadGraph(), add = (id: string, a: number[], b: number[], n0: number, n1: number) => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]), r: Road = { id, n0, n1, pts: new Float32Array([a[0], 0, a[1], b[0], 0, b[1]]), cum: new Float32Array([0, len]), len, w: 12, lanes: 2, oneway: false, cls: 2, c0: 7, c1: 7, tile: 't' }; g.roads.set(id, r); for (const n of [n0, n1]) g.nodes.set(n, [...(g.nodes.get(n) ?? []), r]); }; for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) { const n = x * 5 + z; if (x < 4) add(`x${n}`, [x * 90, z * 90], [x * 90 + 90, z * 90], n, n + 5); if (z < 4) add(`z${n}`, [x * 90, z * 90], [x * 90, z * 90 + 90], n, n + 1); } return new CitySim(g); };
  it('fills to its limits, keeps cars apart and respects the cap', () => {
    const s = city(); s.maxCars = 30; s.maxWalkers = 60; let hits = 0, samples = 0; for (let i = 0; i < 60 * 40; i++) { s.step(1 / 60, 180, 0, 180); if (i > 600 && i % 30 === 0) for (const a of s.cars) for (const b of s.cars) if (a !== b && !a.turn && !b.turn && a.road === b.road && a.dir === b.dir && Math.abs(a.off - b.off) < 1) { samples++; if (Math.abs(a.s - b.s) < 3.5) hits++; } }
    expect(s.cars.length).toBeGreaterThan(15); expect(s.cars.length).toBeLessThanOrEqual(30); expect(s.walkers.length).toBeGreaterThan(40); expect(s.walkers.length).toBeLessThanOrEqual(60); expect(hits / Math.max(1, samples)).toBeLessThan(0.02);
  });
  it('vehicles are solid and stop for someone in the road', () => {
    const s = city(); s.maxCars = 30; for (let i = 0; i < 1200; i++) s.step(1 / 60, 180, 0, 180); const c = s.cars.find((q) => !q.turn && q.v > 4)!; expect(c).toBeDefined();
    const k = s.push(c.x + 0.2, c.y, c.z, 0.35)!; expect(Math.hypot(k.x, k.z)).toBeGreaterThan(0.5); expect(s.push(c.x + 0.2 + k.x * 1.001, c.y, c.z + k.z * 1.001, 0.35)).toBeNull(); expect(s.push(c.x, c.y + 4, c.z, 0.35)).toBeNull();
    const x = c.x + Math.sin(c.yaw) * 14, z = c.z + Math.cos(c.yaw) * 14; let hit = false; for (let i = 0; i < 300; i++) { s.step(1 / 60, x, 0.9, z); if (s.push(x, 0, z, 0.35)) hit = true; } expect(hit).toBe(false);
  });
  it('is deterministic', () => { const run = () => { const s = city(); for (let i = 0; i < 900; i++) s.step(1 / 60, 180, 0, 180); return s.cars.map((c) => [c.x.toFixed(4), c.z.toFixed(4)]); }; expect(run()).toEqual(run()); });
});

describe('graphics governor', () => {
  it('only ever lowers cost, and leaves tier 0 untouched', () => {
    for (const k of ['low', 'medium', 'high'] as const) { const g = { preset: k, ...PRESETS[k] }; expect(degrade(g, 0)).toBe(g); let last = degrade(g, 0); for (const t of [1, 2]) { const n = degrade(g, t); expect(n.shadows).toBeLessThanOrEqual(last.shadows); expect(n.msaa).toBeLessThanOrEqual(last.msaa); expect(n.crowd).toBeLessThanOrEqual(last.crowd); expect(n.foliage).toBeLessThanOrEqual(last.foliage); last = n; } }
  });
  it.each([['ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)', true], ['ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA NVIDIA GeForce RTX 4060 Laptop GPU (0x000028A0)), NVIDIA)', false], ['ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics)', false], ['ANGLE (AMD, AMD Radeon(TM) Graphics)', true], ['ANGLE (AMD, AMD Radeon RX 7800 XT)', false], ['Google SwiftShader', true], ['', false]])('classifies %s', (n, v) => expect(isIntegrated(n)).toBe(v));
});
