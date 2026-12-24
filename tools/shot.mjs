/** Dev utility: node tools/shot.mjs out.jpg "js run in page with g" ... */
import { open } from './browser.mjs';
const { b, p, log } = await open({ w: 1600, h: 900 });
try {
  await p.waitForFunction(() => window.game?.running, null, { timeout: 20000 });
  if (!process.env.MENU) { await p.getByRole('button', { name: 'New game' }).click(); await p.waitForFunction(() => window.game.mode === 'play', null, { timeout: 30000 }); }
  await p.waitForTimeout(1200);
  for (let i = 2; i < process.argv.length; i += 2) { const r = await p.evaluate(async (c) => { const g = window.game; return await (new Function('g', 'wait', `return (async()=>{${c}})()`))(g, (ms) => new Promise((r) => setTimeout(r, ms))); }, process.argv[i + 1]); if (r !== undefined) console.log(JSON.stringify(r)); await p.screenshot({ path: process.argv[i], type: 'jpeg', quality: 82 }); }
} catch (e) { process.exitCode = 1; console.log('ERR', String(e).slice(0, 600)); await p.screenshot({ path: process.argv[2], type: 'jpeg' }).catch(() => {}); }
console.log(log.slice(0, 12).join('\n')); await b.close();
