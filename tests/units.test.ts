import { describe, expect, it } from 'vitest';
import { FixedClock } from '@/game/runtime/loop';
import { InputBuffer, makeFrame } from '@/game/input/buffer';
import { ACTIONS, conflicts, DEFAULT_BINDINGS } from '@/game/input/actions';
import { lonLatToWorld, worldToLonLat } from '@/game/world/geo';
import { defaultSettings, degrade, isIntegrated, mergeSettings, PRESETS } from '@/shared/settings';
import { newSave, parseSave } from '@/game/missions/save';
import { MISSIONS, routes } from '@/game/missions/data';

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
  // Reference values from pyproj 4326 -> 2263.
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
describe('graphics governor', () => {
  it('only ever lowers cost, and leaves tier 0 untouched', () => {
    for (const k of ['low', 'medium', 'high'] as const) { const g = { preset: k, ...PRESETS[k] }; expect(degrade(g, 0)).toBe(g); let last = degrade(g, 0); for (const t of [1, 2]) { const n = degrade(g, t); expect(n.shadows).toBeLessThanOrEqual(last.shadows); expect(n.msaa).toBeLessThanOrEqual(last.msaa); expect(n.crowd).toBeLessThanOrEqual(last.crowd); expect(n.foliage).toBeLessThanOrEqual(last.foliage); last = n; } }
  });
  it.each([['ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)', true], ['ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA NVIDIA GeForce RTX 4060 Laptop GPU (0x000028A0)), NVIDIA)', false], ['ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics)', false], ['ANGLE (AMD, AMD Radeon(TM) Graphics)', true], ['ANGLE (AMD, AMD Radeon RX 7800 XT)', false], ['Google SwiftShader', true], ['', false]])('classifies %s', (n, v) => expect(isIntegrated(n)).toBe(v));
});
