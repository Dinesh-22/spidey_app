/** Menus, persistence, focus handling, settings and weather/quality switches. */
import { session } from './lib.mjs';
const S = await session('flow', { play: false }), { p, t, until, st } = S, btn = (n) => p.getByRole('button', { name: n, exact: false }).first(), K = p.keyboard;
await t('first run shows no Continue', async () => (await p.getByRole('button', { name: 'Continue' }).count()) === 0);
await t('move previews cycle without starting play', async () => {
  const tick = await st(() => game.clock.tick);
  for (const [index, name] of [[1, 'Web zip'], [2, 'Air trick'], [0, 'Web swing']]) {
    await btn('Next move').click();
    await p.getByText(name, { exact: true }).waitFor();
    if (!(await until((i) => game.hero.previewMove === i, index))) return false;
  }
  await btn('Previous move').click();
  const ok = await st((before) => game.hero.previewMove === 2 && game.mode === 'hold' && game.clock.tick === before, tick);
  await btn('Next move').click();
  return ok;
});
await t('trailer plays from the menu with captions, rests the game, and closes on Escape', async () => { const asked = []; p.on('request', (q) => /\/trailer\/trailer\.mp4/.test(q.url()) && asked.push(q.url())); if (await p.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.includes('/trailer/')))) throw new Error('downloaded before it was opened'); await btn('Watch trailer').click(); const plays = await until(() => { const v = document.querySelector('video'); return v && v.currentTime > 0.5 && v.videoHeight >= 720 && v.textTracks.length === 1 && !game.running; }, null, 10000); await p.keyboard.press('Escape'); return plays && asked.length > 0 && until(() => !document.querySelector('video') && game.running && [...document.querySelectorAll('button')].some((b) => b.textContent === 'Watch trailer')); });
await t('settings open from the menu; preset applies', async () => { await btn('Settings').click(); await btn('Low').click(); const a = await until(() => game.settings.graphics.preset === 'low' && Math.abs(game.pipe.scale - 0.7) < 0.01); await btn('High').click(); return a && until(() => game.settings.graphics.preset === 'high'); });
await t('remap swaps on conflict and says so', async () => { await p.getByRole('tab', { name: 'Controls' }).click(); await p.locator('[data-action=zip]').click(); await K.press('KeyG'); const a = await until(() => game.settings.bindings.zip[0] === 'KeyG' && game.settings.bindings.glide[0] === 'KeyE'); return a && (await p.locator('.note').innerText()).includes('swapped'); });
await t('Esc leaves the panel', async () => { await K.press('Escape'); return until(() => !!document.querySelector('.mark')); });
await t('new game briefs, then starts First Line', async () => { await S.start(); return until(() => game.director.active?.id === 'first-line' && game.player.grounded); });
await t('losing focus drops held input', async () => { await K.down('KeyW'); await until(() => game.player.speed > 3); await st(() => window.dispatchEvent(new Event('blur'))); const r = await until(() => game.player.speed < 0.5); await K.up('KeyW'); return r; });
await t('hidden tab pauses', async () => { await st(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }); return until(() => game.mode === 'hold'); });
await t('simulation is frozen while paused', async () => { const a = await st(() => game.clock.tick); await p.waitForTimeout(300); return (await st(() => game.clock.tick)) === a; });
await t('resume continues', async () => { await btn('Resume').click(); const a = await st(() => game.clock.tick); return until((a) => game.mode === 'play' && game.clock.tick > a + 5, a); });
await t('training steps advance from real play', async () => { await K.down('KeyW'); const a = await until(() => game.director.step >= 1, null, 8000); await K.up('KeyW'); await p.mouse.move(500, 300); await p.mouse.move(900, 330, { steps: 12 }); const b = await until(() => game.director.step >= 2, null, 8000); await K.press('Space'); const c = await until(() => game.director.step >= 3, null, 8000); await K.press('KeyB'); await p.waitForTimeout(400); await K.press('KeyB'); return a && b && c && until(() => game.director.step >= 4); });
for (const [w, h] of [['rain', 21], ['overcast', 12], ['clear', 6.5]]) await t(`${w} at ${h}:00 renders`, async () => { await st(([w, h]) => game.apply({ ...game.settings, weather: w, hour: h }), [w, h]); await p.waitForTimeout(350); return st(() => game.gl.getContext().getError() === 0); });
await t('quitting saves; Continue restores position and progress', async () => {
  await st(() => { game.director.save.xp = 130; game.director.save.done = ['first-line']; game.player.safe.set(-140, 17, 250); }); const pos = await st(() => game.player.safe.toArray()); await st(() => game.onAction('pause')); await btn('Save and quit').click(); await until(() => !!document.querySelector('.mark')); await p.reload(); await S.boot(); const z = await st(() => game.settings.bindings.zip[0]); await btn('Continue').click(); await p.waitForFunction(() => window.game.mode === 'play', null, { timeout: 20000 });
  return z === 'KeyG' && (await st((q) => Math.hypot(game.player.pos.x - q[0], game.player.pos.z - q[2]) < 3 && game.director.save.xp === 130, pos));
});
await t('perks follow the saved level', () => st(() => game.player.maxHealth === 120));
await t('a corrupt save is ignored', async () => { await p.addInitScript(() => localStorage.setItem('halyard.save', '{"version":1,"pos":["x"]}')); await p.reload(); await S.boot(); return (await p.getByRole('button', { name: 'Continue' }).count()) === 0; });
await S.finish();
