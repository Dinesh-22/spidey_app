/** Returns to the same place repeatedly via a distant district; resource counts there must not grow. */
import { session } from './lib.mjs';
const S = await session('leaks', { w: 960, h: 540 }), { t, st } = S;
const rows = await st(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = []; game.director.abandon(true);
  const go = async (x, z) => { game.spawn(x, 150, z, -0.5); const a = performance.now(); while (performance.now() - a < 8000) { await wait(100); if (game.store.isSolid(x, z) && performance.now() - a > 2600) return; } throw new Error(`no solid ground at ${x}, ${z}`); };
  for (let i = 0; i < 9; i++) { await go(-172, 306); const m = game.gl.info.memory; let views = 0; game.tiles.root.traverse((o) => { if (o.isMesh) views++; }); out.push({ i, tex: m.textures, geo: m.geometries, prog: game.gl.info.programs.length, col: game.phys.count, tiles: game.store.tiles.size, views, heap: Math.round(performance.memory.usedJSHeapSize / 1048576) }); await go(1500, -2700); }
  return out;
});
for (const r of rows) console.log(JSON.stringify(r)); const a = rows[3], b = rows.at(-1);
await t('textures stable', () => b.tex <= a.tex + 3); await t('geometries stable', () => b.geo <= a.geo + 6); await t('colliders stable', () => b.col <= a.col * 1.05); await t('tiles stable', () => b.tiles <= a.tiles + 4); await t('programs stable', () => b.prog <= a.prog + 1);
await S.finish();
