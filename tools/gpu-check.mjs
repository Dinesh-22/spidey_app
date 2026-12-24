// Reports which GPU an automated browser actually renders with.
import { chromium } from 'playwright';
const sets = {
  'headless vulkan': { headless: true, channel: 'chrome', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'] },
  'headless gl-egl': { headless: true, channel: 'chrome', args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'] },
};
const env = { ...process.env, __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia', __VK_LAYER_NV_optimus: 'NVIDIA_only' };
for (const [name, o] of Object.entries(sets)) {
  let b;
  try {
    b = await chromium.launch({ ...o, env });
    const p = await b.newPage();
    console.log(name, await p.evaluate(() => {
      const g = document.createElement('canvas').getContext('webgl2');
      const d = g?.getExtension('WEBGL_debug_renderer_info');
      return { r: g && g.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : g.RENDERER), timer: !!g?.getExtension('EXT_disjoint_timer_query_webgl2') };
    }));
  } catch (e) { console.log(name, 'FAIL', String(e).slice(0, 300)); }
  await b?.close();
}
