import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { BODY, MOVE, SWING, WALL } from '@/game/config/tunables';
import { constrainTarget, constrainVelocity, type Rope } from '@/game/traversal/rope';
import { swingScore } from '@/game/traversal/anchors';
import { avenue, boxTile, rig } from './city';

describe('rope solver', () => {
  const pendulum = (dt: number, secs: number) => {
    const r: Rope = { anchor: new Vector3(0, 50, 0), length: 30, taut: false, tension: 0 }, p = new Vector3(24, 32, 0), v = new Vector3(), t = new Vector3(); let stretch = 0; const e0 = 21 * p.y;
    for (let i = 0; i < secs / dt; i++) { v.y -= 21 * dt; constrainVelocity(r, p, v, dt); t.copy(p).addScaledVector(v, dt); constrainTarget(r, t, v); p.copy(t); stretch = Math.max(stretch, p.distanceTo(r.anchor) - r.length); }
    return { p, stretch, drift: (0.5 * v.lengthSq() + 21 * p.y - e0) / (21 * 12) };
  };
  it('never stretches and conserves energy with no input', () => { const r = pendulum(1 / 60, 20); expect(r.stretch).toBeLessThan(1e-6); expect(Math.abs(r.drift)).toBeLessThan(0.05); });
  it('is slack inside its length', () => { const r: Rope = { anchor: new Vector3(0, 50, 0), length: 30, taut: true, tension: 1 }, v = new Vector3(0, -5, 0); constrainVelocity(r, new Vector3(0, 40, 0), v, 1 / 60); expect(r.taut).toBe(false); expect(v.y).toBe(-5); });
});

describe('anchor scoring', () => {
  const aim = new Vector3(0, 0.15, -1).normalize(), vel = new Vector3(0, 0, -20);
  it('rejects out of range, low and behind', () => { expect(swingScore(0, 5, -5, aim, vel, 0)).toBe(-Infinity); expect(swingScore(0, 2, -40, aim, vel, 0)).toBe(-Infinity); expect(swingScore(0, 30, 30, aim, vel, 0)).toBe(-Infinity); expect(swingScore(0, 80, -80, aim, vel, 0)).toBe(-Infinity); });
  it('prefers ahead-and-up over sideways, and the requested side on ties', () => { expect(swingScore(8, 30, -30, aim, vel, 0)).toBeGreaterThan(swingScore(38, 30, -12, aim, vel, 0)); expect(swingScore(12, 30, -30, aim, vel, 1)).toBeGreaterThan(swingScore(-12, 30, -30, aim, vel, 1)); });
});

describe('player on the synthetic avenue', () => {
  it('stands, runs, sprints and stops without sinking', async () => {
    const g = await avenue(new Vector3(0, 1.2, 0)); g.step([], 0, 0, 30); expect(g.player.state).toBe('ground'); expect(g.player.pos.y).toBeCloseTo(BODY.feet, 1);
    g.step([], 0, 1, 60); expect(g.player.speed).toBeCloseTo(MOVE.run, 0); g.step(['sprint'], 0, 1, 60); expect(g.player.state).toBe('sprint'); expect(g.player.speed).toBeCloseTo(MOVE.sprint, 0);
    g.step([], 0, 0, 40); expect(g.player.speed).toBeLessThan(0.1); expect(g.player.pos.z).toBeLessThan(-10);
  });
  it('jumps once per press and charges when held at rest', async () => {
    const g = await avenue(new Vector3(0, 1.2, 0)); g.step([], 0, 0, 20); g.step([], 0, 1, 30); const y0 = g.player.pos.y; g.step(['jump'], 0, 1, 12); g.step([], 0, 1, 3); const h1 = g.player.pos.y; expect(h1).toBeGreaterThan(y0 + 1); g.step([], 0, 1, 90);
    expect(g.log.filter((e) => e === 'jump').length).toBe(1); g.step([], 0, 0, 40); g.step(['jump'], 0, 0, 60); expect(g.player.state).toBe('ground'); let top = 0; g.step([]); for (let i = 0; i < 80; i++) { g.step([]); top = Math.max(top, g.player.pos.y); } expect(top).toBeGreaterThan(7);
  });
  it('swings several blocks using only real sockets, never stretching the rope or touching the ground', async () => {
    const g = await avenue(new Vector3(0, 40, 700)); g.step([], 0, 1, 10); let swings = 0, stretch = 0, minY = 99, maxV = 0, t = 0; const p = g.player, z0 = p.pos.z;
    while (t++ < 60 * 22) {
      // Hold through the arc, let go on the way up: what a player does.
      const up = p.state === 'swing' && p.vel.y > 7 && p.stateTime > 0.5; if (up) swings++; g.step(up ? [] : ['grapple'], 0, 1);
      if (p.rope) { expect(g.world.alive(p.rope.socket)).toBe(true); stretch = Math.max(stretch, p.rope.anchor.distanceTo(p.pos) - p.rope.length); }
      minY = Math.min(minY, p.pos.y); maxV = Math.max(maxV, p.speed);
    }
    const dist = z0 - p.pos.z; console.log({ dist, swings, stretch, minY, maxV, avg: dist / 22, end: p.state });
    expect(swings).toBeGreaterThan(5); expect(dist).toBeGreaterThan(300); expect(stretch).toBeLessThan(0.05); expect(minY).toBeGreaterThan(1.5); expect(maxV).toBeLessThan(MOVE.hardCap);
  });
  it('keeps velocity continuous across release', async () => {
    const g = await avenue(new Vector3(0, 40, 700)); g.player.assist = false; g.step([], 0, 1, 10); g.step(['grapple'], 0, 1, 70); expect(g.player.state).toBe('swing'); const v = g.player.vel.clone(); g.step([], 0, 1); expect(g.player.state).toBe('fall'); expect(g.player.vel.distanceTo(v)).toBeLessThan(1);
  });
  it('gives feedback instead of attaching to the sky', async () => { const g = await rig([boxTile(0, 0, [])], new Vector3(128, 60, 128)); g.step(['grapple'], 0, 0, 30); expect(g.player.rope).toBeNull(); expect(g.log).toContain('noanchor'); });
  it('releases when the anchor tile is evicted', async () => { const g = await avenue(new Vector3(0, 40, 700)); g.step(['grapple'], 0, 1, 30); const r = g.player.rope!; expect(r).toBeTruthy(); g.world.unsolidify(g.world.tiles.get(r.socket.tile)!); g.phys.step(); g.step(['grapple'], 0, 1); expect(g.player.rope?.socket.tile).not.toBe(r.socket.tile); });
  it('climbs a wall, tops out onto the roof', async () => {
    const g = await avenue(new Vector3(14 - 3, 1.2, 40 - 37)); g.look(-Math.PI / 2, 0.1); g.step([], 0, 0, 20); g.step(['sprint'], 0, 1, 40); expect(g.player.onWall).toBe(true); let t = 0; while (g.player.onWall && t++ < 900) g.step(['sprint'], 0, 1); g.step([], 0, 0, 40);
    expect(g.player.state).toBe('ground'); expect(g.player.pos.y).toBeGreaterThan(44);
  });
  it('wall-jumps away and does not immediately re-stick', async () => {
    const g = await avenue(new Vector3(11, 1.2, 3)); g.look(-Math.PI / 2, 0.1); g.step(['sprint'], 0, 1, 90); expect(g.player.onWall).toBe(true); const x = g.player.pos.x; g.step(['jump'], 0, 0, 8); expect(g.player.airborne).toBe(true); expect(x - g.player.pos.x).toBeGreaterThan(0.5); expect(WALL.jumpOut).toBeGreaterThan(5);
  });
  it('zips to a roof edge and perches', async () => {
    const g = await avenue(new Vector3(0, 1.2, 40)); g.step([], 0, 0, 20); g.look(-0.55, 0.85); g.step([], 0, 0, 6); expect(g.player.selector.zip?.edge).toBe(true); g.step(['zip'], 0, 0, 2); let t = 0; while (g.player.state !== 'perch' && t++ < 400) g.step([]);
    expect(g.player.state).toBe('perch'); expect(g.player.pos.y).toBeGreaterThan(44); g.step([], 0, 0, 30); expect(g.player.state).toBe('perch');
  });
  it('glides without gaining height and lands', async () => {
    const g = await avenue(new Vector3(0, 120, 700)); g.step([], 0, 1, 20); g.step(['glide']); let t = 0, y = g.player.pos.y; while (g.player.state === 'glide' && t++ < 3600) { g.step([], 0, 0); expect(g.player.pos.y).toBeLessThanOrEqual(y + 1e-3); y = g.player.pos.y; } expect(t).toBeGreaterThan(300);
  });
  it('vaults a low barrier', async () => {
    const g = await rig([boxTile(0, 0, [{ x: 128, z: 120, w: 30, d: 0.5, h: 1 }])], new Vector3(128, 1.2, 128)); g.step(['sprint'], 0, 1, 90); expect(g.log).toContain('vault'); expect(g.player.pos.z).toBeLessThan(118);
  });
  it('does not tunnel at the hard speed cap', async () => {
    const g = await rig([boxTile(0, 0, [{ x: 128, z: 100, w: 60, d: 0.3, h: 60 }])], new Vector3(128, 30, 128)); g.player.autoWall = false; g.player.vel.set(0, 10, -MOVE.hardCap + 2); g.step([], 0, 0, 60); expect(g.player.pos.z).toBeGreaterThan(100); expect(SWING.hardCap).toBeLessThan(MOVE.hardCap);
  });
  it('recovers even when the safe spot has been streamed out, so streaming can follow', async () => {
    const g = await avenue(new Vector3(0, 40, 700)), p = g.player; p.safe.set(5000, 20, 5000); p.recover(); g.step([], 0, 0, 60);
    expect(p.pos.distanceTo(p.safe)).toBeLessThan(3); expect(p.state).not.toBe('recover');
  });
  it('is unaffected by floating-origin rebases', async () => {
    const run = async (rebase: boolean) => { const g = await avenue(new Vector3(0, 40, 700)); for (let i = 0; i < 300; i++) { if (rebase && i % 60 === 30) g.phys.rebase(256 * (i % 7), 512); g.step(i % 100 < 80 ? ['grapple'] : [], 0, 1); } return g.player.pos.clone(); };
    expect((await run(true)).distanceTo(await run(false))).toBeLessThan(0.5);
  });
  it('slingshots off the street between two real anchors, harder with charge', async () => {
    const fly = async (hold: number) => { const g = await avenue(new Vector3(0, 1.2, 40)); g.step([], 0, 0, 20); g.step(['sling'], 0, 0, hold); expect(g.player.sling).toBeTruthy(); expect(g.player.sling!.a.pos.x).toBeGreaterThan(0); expect(g.player.sling!.b.pos.x).toBeLessThan(0); g.step([]); expect(g.log).toContain('sling'); let top = 0; for (let i = 0; i < 90; i++) { g.step([]); top = Math.max(top, g.player.pos.y); } return top; };
    const low = await fly(20), high = await fly(70); expect(low).toBeGreaterThan(2); expect(high).toBeGreaterThan(low + 3);
  });
  it('slingshot pressed just before landing still braces', async () => { const g = await avenue(new Vector3(0, 3, 40)); g.step(['sling'], 0, 0, 2); expect(g.player.grounded).toBe(false); g.step(['sling'], 0, 0, 60); expect(g.player.sling).toBeTruthy(); });
  it('slingshot needs anchors, and moving on cancels it', async () => {
    const e = await rig([boxTile(0, 0, [])], new Vector3(128, 1.2, 128)); e.step([], 0, 0, 20); e.step(['sling'], 0, 0, 5); expect(e.player.sling).toBeNull(); expect(e.log).toContain('noanchor');
    const g = await avenue(new Vector3(0, 1.2, 40)); g.step([], 0, 0, 20); g.step(['sling'], 0, 0, 30); g.step(['sling', 'crouch']); expect(g.player.sling).toBeNull(); g.step([], 0, 0, 10); expect(g.player.grounded).toBe(true);
  });
});
