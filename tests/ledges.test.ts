import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { hasWorld, realTile, rig } from './city';

/** Baked buildings have thin parapets that the synthetic avenue lacks. These cases run on the real tiles. */
describe.skipIf(!hasWorld)('recovery beside water', () => {
  it('finds dry land instead of looping when the safe spot is over a lake', async () => {
    const tiles = []; for (let x = 2; x < 6; x++) for (let z = -10; z < -5; z++) { const t = realTile(x, z); if (t) tiles.push(t); }
    const g = await rig(tiles, new Vector3(1012, 40, -1836)), p = g.player; let n = 0, was = ''; expect(g.world.surface(1012, -1836)).toBe(3);
    for (let i = 0; i < 900; i++) { g.step([], 0, 0, 1); if (p.state === 'recover' && was !== 'recover') n++; was = p.state; }
    expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(2); expect(p.grounded).toBe(true); expect(g.world.surface(p.pos.x, p.pos.z)).not.toBe(3);
  });
});
describe.skipIf(!hasWorld)('roof edges on baked geometry', () => {
  const load = async () => { const g = await rig([realTile(-1, 0)!, realTile(-1, 1)!, realTile(0, 0)!, realTile(0, 1)!], new Vector3(-150, 60, 250)); const edges: { pos: Vector3; normal: Vector3 }[] = []; g.world.sockets(new Vector3(-128, 40, 256), 150, (t, i) => { const s = g.world.socket(t, i); if (s.edge && s.pos.y > 25 && s.pos.y < 110) edges.push(s); }); return { g, edges: edges.filter((_, i) => i % Math.ceil(edges.length / 40) === 0) }; };
  const room = (g: Awaited<ReturnType<typeof load>>['g'], p: Vector3, d: Vector3) => g.phys.clear(p, p.clone().add(d), 0) && !g.phys.overlaps(p);
  it('most ledges can be zipped to and perched on', async () => {
    const { g, edges } = await load(); let tried = 0, ok = 0; const { player: p } = g;
    for (const e of edges) { const at = e.pos.clone().addScaledVector(e.normal, 9); at.y += 1; if (!room(g, at, e.pos.clone().addScaledVector(e.normal, 0.6).sub(at))) continue; tried++; p.spawn(at, Math.atan2(e.normal.x, e.normal.z)); g.look(Math.atan2(e.normal.x, e.normal.z), -0.1); g.step([], 0, 0, 2); g.step(['interact'], 0, 0, 1); g.step([], 0, 0, 80); if (p.state === 'perch') ok++; }
    expect(tried).toBeGreaterThan(10); expect(ok / tried).toBeGreaterThan(0.8);
  });
  it('climbing a facade tops out onto the roof', async () => {
    const { g, edges } = await load(); let tried = 0, ok = 0; const { player: p } = g, bad: string[] = [];
    for (const e of edges) { const at = e.pos.clone().addScaledVector(e.normal, 0.45); at.y -= 5; if (!room(g, at, new Vector3(0, 5, 0))) continue; tried++; const yaw = Math.atan2(e.normal.x, e.normal.z); p.spawn(at, yaw); g.look(yaw, 0.3); g.step(['wall'], 0, 0, 2); let top = false; for (let i = 0; i < 100 && !top; i++) { g.step(['forward', 'sprint'], 0, 1, 1); top = p.grounded && p.pos.y > e.pos.y - 0.6; } if (top) ok++; else bad.push(`${p.state} dy=${(p.pos.y - e.pos.y).toFixed(1)} ${e.pos.toArray().map(Math.round)} log=${g.log.splice(0).slice(-4)}`); }
    expect(tried).toBeGreaterThan(10); expect(ok / tried, bad.join('\n')).toBeGreaterThan(0.8);
  });
});
