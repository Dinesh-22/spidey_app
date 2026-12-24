/** Prints the GPU in use and frame cost at a fixed viewpoint for each graphics variation. GPU=integrated tests the iGPU. */
import { session } from '../tests/e2e/lib.mjs';
const S = await session('gpu bench', { w: Number(process.env.W ?? 1920), h: Number(process.env.H ?? 1080) });
const r = await S.st(async () => {
  const g = game, gl = g.gl.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), out = { gpu: gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER), timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') };
  g.director.abandon(true); g.spawn(-172, 60, 306, -0.5);
  const base = { ...g.settings.graphics, preset: 'high', dynamic: false, scale: 1, shadows: 4096, ao: true, bloom: true, msaa: 4, crowd: 1, foliage: 1, blur: true };
  const sets = { high: {}, 'no msaa': { msaa: 0 }, 'no ao': { ao: false }, 'no shadows': { shadows: 0 }, 'shadows 1024': { shadows: 1024 }, 'half scale': { scale: 0.5 }, low: { scale: 0.7, shadows: 1024, ao: false, bloom: false, msaa: 0, crowd: 0.3, foliage: 0.45, blur: false }, 'low, no shadows, 0.5': { scale: 0.5, shadows: 0, ao: false, bloom: false, msaa: 0, crowd: 0.3, foliage: 0.45, blur: false } };
  for (const [k, v] of Object.entries(sets)) {
    g.apply({ ...g.settings, graphics: { ...base, ...v } }); g.tele.gpu = null; const f = []; let last = 0; const t0 = performance.now();
    await new Promise((d) => { const t = (n) => { if (last && performance.now() - t0 > 1500) f.push(n - last); last = n; if (performance.now() - t0 < 5000) requestAnimationFrame(t); else d(); }; requestAnimationFrame(t); });
    f.sort((a, b) => a - b); out[k] = { fps: +(1000 * f.length / f.reduce((a, b) => a + b, 0)).toFixed(1), p95: +f[Math.floor(f.length * .95)].toFixed(1), gpu: g.tele.gpu && +g.tele.gpu.toFixed(1), cpu: +g.tele.cpu.toFixed(1), sim: +g.tele.sim.toFixed(1), calls: g.gl.info.render.calls, trisM: +(g.gl.info.render.triangles / 1e6).toFixed(2) };
  } return out;
});
console.table(Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'object'))); console.log(r.gpu, '| timer query:', r.timer); await S.finish();
