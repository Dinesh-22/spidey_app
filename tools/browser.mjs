/** Shared launcher: headless Chrome. Uses the discrete GPU unless GPU=integrated, which is what a desktop browser gets on a PRIME on-demand laptop. */
import { chromium } from 'playwright';
const integrated = process.env.GPU === 'integrated';
export async function open({ w = 1920, h = 1080, url = process.env.URL ?? 'http://localhost:3111/', uncapped = false } = {}) {
  const b = await chromium.launch({ headless: true, channel: 'chrome', args: [...(integrated ? ['--use-angle=gl-egl'] : ['--use-angle=vulkan', '--enable-features=Vulkan']), '--ignore-gpu-blocklist', '--enable-gpu', '--enable-precise-memory-info', '--autoplay-policy=no-user-gesture-required', ...(uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])], env: integrated ? process.env : { ...process.env, __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', __VK_LAYER_NV_optimus: 'NVIDIA_only' } });
  const p = await b.newPage({ viewport: { width: w, height: h } }); const log = []; p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(`${m.type()}: ${m.text().slice(0, 1200)}`); }); p.on('pageerror', (e) => log.push(`pageerror: ${e.stack?.slice(0, 1500)}`)); await p.goto(url); return { b, p, log };
}
