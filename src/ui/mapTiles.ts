import { loadIndex } from '@/game/world/streamer';
import type { TileInit, TileJob } from '@/game/world/tile.worker';

/** Up close the map shows 1,024 m chunks with buildings; beyond this many metres per pixel, 4,096 m skyline cells. */
const FAR = 5, KEEP = 200;
interface MapTiles { worker: Worker; have: Set<string>; image: Map<string, ImageBitmap | null>; jobs: Map<number, string>; next: number }
let tiles: MapTiles | null = null, starting = false;
async function start() {
  if (starting || tiles) return; starting = true;
  try {
    const index = await loadIndex(); if (!starting) return;
    const worker = new Worker(new URL('../game/world/tile.worker.ts', import.meta.url), { type: 'module' }), t: MapTiles = { worker, have: new Set([...index.chunks.map((r) => `c/${r[0]}_${r[1]}`), ...index.sky.map((r) => `s/${r[0]}_${r[1]}`)]), image: new Map(), jobs: new Map(), next: 1 };
    worker.postMessage({ base: '/city', index: { chunks: index.chunks, sky: index.sky }, keep: 40 } satisfies TileInit);
    worker.onmessage = (e: MessageEvent<{ id: number; image?: ImageBitmap }>) => {
      const k = t.jobs.get(e.data.id); t.jobs.delete(e.data.id); if (!k) return;
      // A failed square is forgotten after a pause, so it is asked for again when next in view.
      if (e.data.image) t.image.set(k, e.data.image); else setTimeout(() => t.image.delete(k), 4000);
    };
    tiles = t;
  } catch { /* The map stays blank and the next draw tries again. */ } finally { starting = false; }
}
function image(t: MapTiles, map: 'c' | 's', x: number, z: number) {
  const k = `${map}/${x}_${z}`, i = t.image.get(k); if (i !== undefined) { t.image.delete(k); t.image.set(k, i); return i; }
  if (!t.have.has(k) || t.jobs.size > 12) return null;
  t.image.set(k, null); t.jobs.set(t.next, k); t.worker.postMessage({ id: t.next++, map, x, z } satisfies TileJob);
  if (t.image.size > KEEP) for (const [q, v] of t.image) if (v) { v.close(); t.image.delete(q); break; }
  return null;
}
export function disposeMap() { starting = false; if (!tiles) return; tiles.worker.terminate(); for (const i of tiles.image.values()) i?.close(); tiles = null; }

/** Draws the overview map centred on (cx, cz). `mpp` metres per device pixel; `rot` turns the map clockwise. */
export function drawMap(c: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, mpp: number, rot: number) {
  void start(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#0c1624'; c.fillRect(0, 0, w, h); const s = 1 / mpp, t = tiles; c.translate(w / 2, h / 2); c.rotate(rot); c.scale(s, s); c.translate(-cx, -cz); if (!t) return;
  const r = (Math.hypot(w, h) / 2) * mpp, layer = (kind: 'c' | 's', S: number) => { for (let x = Math.floor((cx - r) / S); x <= (cx + r) / S; x++) for (let z = Math.floor((cz - r) / S); z <= (cz + r) / S; z++) { const i = image(t, kind, x, z); if (i) c.drawImage(i, x * S, z * S, S + 0.6, S + 0.6); } };
  // The coarse layer sits under the fine one, so nothing flashes blank while squares are drawn.
  layer('s', 4096); if (mpp < FAR) layer('c', 1024);
}
