import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Combat } from '@/game/combat/combat';
import { PLAYER_ATTACKS } from '@/game/combat/data';
import { makeFrame } from '@/game/input/buffer';
import type { Action } from '@/game/input/actions';
import { initPhysics } from '@/game/physics/physics';
import { avenue } from './city';

beforeAll(() => initPhysics());
const DT = 1 / 60;
async function arena() {
  const w = await avenue(new Vector3(0, 1, 0)); const c = new Combat(w.phys, w.world), cam = { yaw: 0, aim: new Vector3(0, 0, -1), eye: new Vector3() };
  const run = (n: number, held: Action[] = [], pressed: Action[] = [], my = 0) => { for (let i = 0; i < n; i++) { const f = makeFrame(held, i === 0 ? pressed : [], [], 0, my); cam.eye.copy(w.player.pos); c.tick(f, w.player, cam, DT); w.player.tick(f, cam, DT); w.phys.step(); } };
  run(90); return { ...w, c, cam, step: run, at: (dz: number, dx = 0) => new Vector3(w.player.pos.x + dx, w.player.pos.y + 0.05, w.player.pos.z + dz) };
}
describe('combat', () => {
  it('one attack hits a target once, inside the active window only', async () => {
    const a = await arena(), e = a.c.spawn('heavy', a.at(-1.5)), hp = e.health; a.step(1, [], ['attack']); a.step(3); expect(e.health).toBe(hp); a.step(20); expect(e.health).toBe(hp - PLAYER_ATTACKS.jab.damage);
  });
  it('chains three strikes into a finisher and defeats a grunt', async () => {
    const a = await arena(), e = a.c.spawn('grunt', a.at(-1.5)); for (let i = 0; i < 12 && e.alive; i++) a.step(16, [], ['attack']); expect(e.alive).toBe(false); expect(a.c.defeated).toBe(1);
  });
  it('launcher lifts the target', async () => { const a = await arena(), e = a.c.spawn('grunt', a.at(-1.4)); a.step(1, [], ['launcher']); let top = 0; const y = e.pos.y; for (let i = 0; i < 60; i++) { a.step(1); top = Math.max(top, e.pos.y - y); } expect(top).toBeGreaterThan(1.5); });
  it('does not hit through distance or behind the player', async () => { const a = await arena(), e = a.c.spawn('heavy', a.at(9)), hp = e.health; a.step(30, [], ['attack']); expect(e.health).toBe(hp); });
  it('grunt telegraphs, then damages; dodging avoids it', async () => {
    const a = await arena(), e = a.c.spawn('grunt', a.at(-1.5)); e.cooldown = 0; e.alert(); let wind = false; for (let i = 0; i < 240 && a.player.health === 100; i++) { a.step(1); wind ||= e.state === 'windup'; } expect(wind).toBe(true); expect(a.player.health).toBeLessThan(100);
    const b = await arena(), f = b.c.spawn('grunt', b.at(-1.5)); f.cooldown = 0; f.alert(); for (let i = 0; i < 240; i++) { b.step(1); if (f.state === 'windup' && f.t > 0.4) break; } expect(f.state).toBe('windup'); b.step(20, [], ['dodge']); expect(b.player.health).toBe(100); expect(b.c.events.some((q) => q.type === 'perfect')).toBe(true);
  });
  it('tether pulls a fresh target and captures a weakened one', async () => {
    const a = await arena(), e = a.c.spawn('grunt', a.at(-10)); a.step(1); const d = e.pos.distanceTo(a.player.pos); a.step(1, [], ['tether']); a.step(40); expect(e.pos.distanceTo(a.player.pos)).toBeLessThan(d - 2); e.health = 5; a.step(60); a.step(1, [], ['tether']); expect(e.state).toBe('captured'); expect(a.c.captured).toBe(1);
  });
  it('lock cycles through targets and releases', async () => { const a = await arena(), x = a.c.spawn('grunt', a.at(-8, -3)), y = a.c.spawn('grunt', a.at(-8, 3)); a.step(1, [], ['lock']); const f = a.c.lock; expect([x, y]).toContain(f); a.step(2); a.step(1, [], ['lock']); expect(a.c.lock).not.toBe(f); });
  it('at most two enemies attack at once', async () => { const a = await arena(); for (let i = 0; i < 6; i++) { const e = a.c.spawn('grunt', a.at(-2 - i * 0.5, i - 3)); e.cooldown = 0; e.alert(); } let most = 0; for (let i = 0; i < 300; i++) { a.player.health = 100; a.step(1); most = Math.max(most, a.c.enemies.filter((e) => e.attacking).length); } expect(most).toBeGreaterThan(0); expect(most).toBeLessThanOrEqual(2); });
  it('three line shots bind a fresh grunt; walls stop them', async () => {
    const a = await arena(), e = a.c.spawn('grunt', a.at(-12)); a.step(1); for (let i = 0; i < 2; i++) { a.step(1, [], ['shoot']); a.step(24); } expect(e.alive).toBe(true); expect(e.bound).toBe(2); a.step(1, [], ['shoot']); a.step(24); expect(e.state).toBe('captured'); expect(a.c.captured).toBe(1);
    const b = await arena(), f = b.c.spawn('grunt', b.at(0, 40)); b.cam.yaw = -Math.PI / 2; b.cam.aim.set(1, 0, 0); b.step(1, [], ['shoot']); b.step(60); expect(f.bound).toBe(0); expect(b.c.lines.length).toBe(0);
  });
  it('danger sense rises during a wind-up and points at the attacker; a perfect dodge slows time', async () => {
    const a = await arena(), e = a.c.spawn('grunt', a.at(-1.5)); a.step(1); expect(a.c.sense).toBe(0); e.cooldown = 0; e.alert(); for (let i = 0; i < 240; i++) { a.step(1); if (e.state === 'windup' && e.t > 0.4) break; }
    expect(a.c.sense).toBeGreaterThan(0.7); expect(a.c.senseFrom.distanceTo(e.pos)).toBeLessThan(0.2); a.step(1, [], ['dodge']); expect(a.c.focus).toBeGreaterThan(0.5);
  });
});
