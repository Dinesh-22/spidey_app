/** Minimal harness over Playwright: real input events, real GPU, assertions against live simulation state. */
import { open } from '../../tools/browser.mjs';
export async function session(name, { play = true, w = 1280, h = 720 } = {}) {
  const { b, p, log } = await open({ w, h }); const results = []; let failed = 0;
  const until = (f, arg, ms = 4000) => p.waitForFunction(f, arg, { timeout: ms, polling: 16 }).then(() => true, () => false);
  const t = async (label, f) => { const s = Date.now(); let err; try { const r = await f(); if (r === false) err = 'expectation not met'; } catch (e) { err = String(e.message ?? e).split('\n')[0]; } if (err) failed++; results.push(`${err ? 'FAIL' : 'ok  '} ${label}${err ? `: ${err}` : ''} (${Date.now() - s} ms)`); };
  const boot = async () => { await p.waitForFunction(() => window.game?.running, null, { timeout: 25000 }); };
  const start = async () => { await p.getByRole('button', { name: 'New game' }).click(); const again = p.getByRole('button', { name: 'Start a new game' }); if (await again.isVisible().catch(() => false)) await again.click(); await p.getByRole('button', { name: 'Start mission' }).click({ timeout: 25000 }); await p.waitForFunction(() => window.game.mode === 'play', null, { timeout: 25000 }); };
  await boot(); if (play) { await start(); await until(() => game.player.state === 'ground'); }
  const finish = async () => { const errs = log.filter((l) => /^(error|pageerror)/.test(l)); if (errs.length) { failed++; results.push(`FAIL console errors: ${errs.slice(0, 3).join(' | ').slice(0, 500)}`); } console.log(`\n${name}\n  ${results.join('\n  ')}`); await b.close(); process.exitCode = failed ? 1 : 0; };
  return { b, p, t, until, boot, start, finish, results, st: (f, a) => p.evaluate(f, a) };
}
