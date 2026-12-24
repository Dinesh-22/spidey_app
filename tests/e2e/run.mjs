/** Runs the browser suites against a running production server (npm run preview). At most four at once: more contend for the GPU and skew timing. Args filter by name. */
import { spawn } from 'node:child_process';
const all = [['missions.mjs', 'trial'], ['missions.mjs', 'garment'], ['missions.mjs', 'crosstown'], ['missions.mjs', 'story'], ['missions.mjs', 'training'], ['missions.mjs', 'advanced'], ['journey.mjs', ''], ['controls.mjs', 'air'], ['controls.mjs', 'ground'], ['controls.mjs', 'fight'], ['flow.mjs', ''], ['ui.mjs', '']];
const only = process.argv.slice(2), jobs = all.filter((j) => !only.length || only.some((o) => j.join(' ').includes(o))); let bad = 0;
const one = ([f, PART]) => new Promise((r) => { const c = spawn('node', [new URL(f, import.meta.url).pathname], { env: { ...process.env, PART }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); const k = setTimeout(() => { o += `\nFAIL ${f} ${PART} timed out`; c.kill(); }, 115000); c.on('close', (x) => { clearTimeout(k); console.log(o); if (x !== 0) bad++; r(); }); });
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await one(jobs.shift()); }));
process.exit(bad ? 1 : 0);
