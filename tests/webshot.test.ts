import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Combat } from '@/game/combat/combat';
import { COMBAT } from '@/game/combat/data';
import { DEFAULT_BINDINGS, type Action } from '@/game/input/actions';
import { InputBuffer, makeFrame } from '@/game/input/buffer';
import { initPhysics } from '@/game/physics/physics';
import { avenue } from './city';

beforeAll(() => initPhysics());
const DT = 1 / 60;
/** Middle of the avenue: 24 m wide, towers with anchors on both sides. */
async function range() {
  const w = await avenue(new Vector3(0, 1, 0)), c = new Combat(w.phys, w.world), cam = { yaw: 0, aim: new Vector3(0, 0, -1), eye: new Vector3() };
  const step = (n: number, pressed: Action[] = [], held: Action[] = []) => { for (let i = 0; i < n; i++) { const f = makeFrame(held, i === 0 ? pressed : []); cam.eye.copy(w.player.pos); c.tick(f, w.player, cam, DT); w.player.tick(f, cam, DT); w.phys.step(); } };
  const aimAt = (v: Vector3) => { cam.aim.copy(v).sub(w.player.pos).normalize(); cam.yaw = Math.atan2(-cam.aim.x, -cam.aim.z); };
  const near = (x: number, z: number) => new Vector3(w.player.pos.x + x, w.player.pos.y + 0.05, w.player.pos.z + z);
  step(90); c.events.length = 0; return { ...w, c, cam, step, aimAt, near };
}
const kinds = (c: Combat) => c.events.map((e) => e.type);

describe('web shot', () => {
  it('fires exactly one shot per key press, however long the key is held', async () => {
    const r = await range(), b = new InputBuffer(DEFAULT_BINDINGS); let shots = 0; b.codeDown('KeyB');
    for (let i = 0; i < 120; i++) { if (i % 3 === 0) b.codeDown('KeyB'); r.cam.eye.copy(r.player.pos); r.c.tick(b.sample(), r.player, r.cam, DT); shots += r.c.events.splice(0).filter((e) => e.type === 'line').length; } expect(shots).toBe(1);
  });
  it('fires with a remapped key and no longer with the old one', async () => {
    const r = await range(), b = new InputBuffer({ ...DEFAULT_BINDINGS, shoot: ['KeyP'] }), press = (k: string) => { b.codeDown(k); b.codeUp(k); r.c.tick(b.sample(), r.player, r.cam, DT); return r.c.events.splice(0).filter((e) => e.type === 'line').length; }; expect(press('KeyB')).toBe(0); expect(press('KeyP')).toBe(1);
  });
  it('keeps a press made during the short cooldown', async () => { const r = await range(); r.step(1, ['shoot']); r.step(2); r.step(1, ['shoot']); r.step(30); expect(kinds(r.c).filter((k) => k === 'line').length).toBe(2); });
  it('highlights what it hits: the enemy under the reticle', async () => {
    const r = await range(), e = r.c.spawn('grunt', r.near(0, -15)); r.aimAt(e.pos); r.step(1); expect(r.c.aim.kind).toBe('enemy'); expect(r.c.aim.enemy).toBe(e); r.step(1, ['shoot']); r.step(30); expect(e.bound).toBe(1);
  });
  it('assists a near miss but not a shot aimed well away', async () => {
    const r = await range(), e = r.c.spawn('grunt', r.near(0, -20)); r.aimAt(r.near(2.2, -20)); r.step(1); expect(r.c.aim.enemy).toBe(e); r.aimAt(r.near(12, -20)); r.step(1); expect(r.c.aim.enemy).toBeNull(); r.step(1, ['shoot']); r.step(40); expect(e.bound).toBe(0);
  });
  it('prefers the enemy beside an anchor, and the anchor when it is aimed at deliberately', async () => {
    const r = await range(), all: Vector3[] = []; r.world.sockets(r.player.pos, 40, (t, i, x, y, z) => { if (z < r.player.pos.z - 10 && x > 0) all.push(new Vector3(x, y, z)); }); const anchor = all.find((a) => { r.aimAt(a); r.step(1); return r.c.aim.kind === 'anchor' && r.c.aim.pos.distanceTo(a) < 0.1; })!; expect(anchor).toBeDefined();
    const e = r.c.spawn('grunt', r.player.pos.clone().lerp(anchor, 0.6)); r.aimAt(e.pos); r.step(1); expect(r.c.aim.enemy).toBe(e);
    r.c.clear(); const side = anchor.clone().sub(r.player.pos), d = side.length(); const f = r.c.spawn('grunt', r.player.pos.clone().add(side.applyAxisAngle(new Vector3(0, 1, 0), 0.17).setLength(d * 0.8))); f.vel.set(0, 0, 0); r.aimAt(anchor); r.step(1); expect(r.c.aim.kind).toBe('anchor');
  });
  it('shoots where the reticle is on the tick of the press, not where the mark was last refreshed', async () => {
    const r = await range(), at = (x: number) => { r.cam.aim.set(x, -0.12, -1).normalize(); }; at(0); r.step(3); expect(r.c.aim.kind).toBe('surface');
    // Small pans, so the mark may lag; pressing at every phase of the refresh must not.
    for (let i = 1; i <= 6; i++) { r.step(40 + i); at(i * 0.03); r.step(1, ['shoot']); const to = r.c.aim.pos.clone().sub(r.cam.eye).normalize(); expect(to.angleTo(r.cam.aim)).toBeLessThan(0.02); }
  });
  it('never targets an enemy behind a wall', async () => {
    const r = await range(), e = r.c.spawn('grunt', r.near(40, 2)); r.aimAt(e.pos); r.step(1); expect(r.c.aim.enemy).toBeNull(); r.step(1, ['shoot']); r.step(60); expect(e.bound).toBe(0);
  });
  it('reports a target out of range, and open sky, as misses', async () => {
    const r = await range(), e = r.c.spawn('grunt', r.near(0, -COMBAT.lineRange - 15)); r.aimAt(e.pos); r.step(1); expect(r.c.aim.kind).toBe('range'); r.step(1, ['shoot']); expect(r.c.events.some((x) => x.type === 'webMiss' && x.why === 'range')).toBe(true); r.c.events.length = 0; r.step(60);
    r.c.clear(); r.cam.aim.set(0, 1, 0); r.step(1); expect(r.c.aim.kind).toBe('none'); r.step(1, ['shoot']); expect(r.c.events.some((x) => x.type === 'webMiss' && x.why === 'none')).toBe(true);
  });
  it('never lands a shot that was marked too far', async () => {
    const r = await range(); let tried = 0; for (const extra of [1, 2, 4, 6]) { const e = r.c.spawn('grunt', r.near(0, -COMBAT.lineRange - extra)); r.aimAt(e.pos); r.step(1); if (r.c.aim.kind !== 'range') { r.c.clear(); continue; } tried++; r.c.events.length = 0; e.pos.z = r.player.pos.z - COMBAT.lineRange - extra; r.step(1, ['shoot']); r.step(70); expect(kinds(r.c)).not.toContain('webHit'); r.c.clear(); } expect(tried).toBeGreaterThan(1);
  });
  it('follows a moving mission target and reports the hit', async () => {
    const r = await range(), g = { id: 'drone', pos: r.near(0, -20).setY(8), radius: 1 }; const got: string[] = []; r.c.onGoal = (id) => got.push(id); r.c.goals = [g]; r.aimAt(g.pos); r.step(1); expect(r.c.aim.kind).toBe('goal'); r.step(1, ['shoot']); for (let i = 0; i < 40; i++) { g.pos.x += 0.1; r.step(1); } expect(got).toEqual(['drone']);
  });
  it('shooting does not attach a swing line, and swinging does not shoot', async () => { const r = await range(); r.step(1, ['shoot']); r.step(20); expect(r.player.rope).toBeNull(); r.c.events.length = 0; r.step(40, ['grapple'], ['grapple']); expect(kinds(r.c)).not.toContain('line'); });
});
