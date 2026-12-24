import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { avenue, hasWorld, realTile, rig } from './city';

/** Scripted player: hold, release on the rise. Guards the tuned feel in docs/tuning.md against regressions. */
function ride(g: Awaited<ReturnType<typeof avenue>>, secs: number) {
  const p = g.player, s = p.pos.clone(), sp: number[] = []; g.step([], 0, 1, 10); let swings = 0, minH = 99;
  for (let t = 0; t < secs * 60; t++) { const up = p.state === 'swing' && p.vel.y > 0.42 * p.speed && p.stateTime > 0.4; if (up) swings++; g.step(up ? [] : ['grapple'], 0, 1); sp.push(p.speed); if (p.state === 'swing') minH = Math.min(minH, p.pos.y - p.groundY); }
  sp.sort((a, b) => a - b); return { m: p.pos.distanceTo(s), swings, v50: sp[sp.length >> 1], minH };
}
describe('swing flow', () => {
  it('cruises the synthetic avenue', async () => { const r = ride(await avenue(new Vector3(0, 40, 900)), 20); expect(r.m).toBeGreaterThan(400); expect(r.swings).toBeGreaterThan(5); expect(r.v50).toBeGreaterThan(22); expect(r.minH).toBeGreaterThan(1.5); });
  it.runIf(hasWorld)('cruises 7th Avenue on baked geometry', async () => {
    const yaw = (-29 * Math.PI) / 180, x = -172, z = 306, dx = -Math.sin(yaw), dz = -Math.cos(yaw), tiles = []; for (let tx = -3; tx < 4; tx++) for (let tz = -5; tz < 4; tz++) { const cx = tx * 256 + 128 - x, cz = tz * 256 + 128 - z, al = cx * dx + cz * dz; if (al > -300 && al < 1000 && Math.abs(cx * dz - cz * dx) < 330) { const t = realTile(tx, tz); if (t) tiles.push(t); } }
    const r = ride(await rig(tiles, new Vector3(x, 60, z), yaw), 16); expect(r.m).toBeGreaterThan(380); expect(r.v50).toBeGreaterThan(24);
  });
  it.runIf(hasWorld)('gets airborne from the street with sprint, jump, swing', async () => {
    const tiles = []; for (let x = -2; x < 3; x++) for (let z = -3; z < 3; z++) { const t = realTile(x, z); if (t) tiles.push(t); }
    const res: string[] = []; let ok = 0; const spots = [[-172, 306, -139, 248], [-179, 363, -139, 248], [-3, 4, 30, -60], [85, -148, 120, -215], [181, -330, 215, -395]];
    const g = await rig(tiles, new Vector3(0, 60, 0)), p = g.player;
    for (const [x, z, gx, gz] of spots) {
      const gy = g.world.ground(x, z)!, yaw = Math.atan2(-(gx - x), -(gz - z)); p.spawn(new Vector3(x, gy + 1, z), yaw); g.look(yaw, 0.12); g.step([], 0, 0, 10);
      g.step(['forward', 'sprint'], 0, 1, 40); g.step(['forward', 'sprint', 'jump'], 0, 1, 4); g.step(['forward'], 0, 1, 10); let drops = 0, top = 0;
      for (let t = 0; t < 240; t++) { const up = p.state === 'swing' && p.vel.y > 7 && p.stateTime > 0.4; g.step(up ? ['forward'] : ['forward', 'grapple'], 0, 1); if (p.grounded) drops++; top = Math.max(top, p.pos.y - gy); }
      const good = top > 12 && drops < 6; if (good) ok++; res.push(`${x},${z}: top ${top.toFixed(1)} m, ${drops} grounded ticks, ends ${p.state}`);
    }
    expect(ok, res.join('\n')).toBeGreaterThanOrEqual(4);
  });
  it.runIf(hasWorld)('keeps the player tick cheap on dense Midtown collision', async () => {
    const tiles = []; for (let x = -1; x < 2; x++) for (let z = -1; z < 2; z++) tiles.push(realTile(x, z)!); const g = await rig(tiles, new Vector3(0, 60, 0)); g.step([], 0, 1, 60); const ms: number[] = []; for (let i = 0; i < 300; i++) { const t = performance.now(); g.step(['grapple'], 0, 1); ms.push(performance.now() - t); } ms.sort((a, b) => a - b); expect(ms[150]).toBeLessThan(2);
  });
});
