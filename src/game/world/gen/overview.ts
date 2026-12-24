import { GROUND_PX, SKY_CLAMP, skyGround } from './tile';
import type { Line, Source } from './pack';

export const MAP_PX = 512;
const LAND = [30, 36, 45], GREEN = [34, 56, 48], ROAD = [86, 95, 108], WATER = [12, 22, 36], rgb = (c: number[]) => `rgb(${c.join()})`;
const trace = (x: OffscreenCanvasRenderingContext2D, p: Line, close: boolean) => { x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); if (close) x.closePath(); };

/** One city-map square for a 1,024 m chunk, 2 m a pixel. `around` supplies buildings that overhang the edge. */
export function drawChunk(s: Source, around: Source[]): ImageBitmap {
  const c = new OffscreenCanvas(MAP_PX, MAP_PX), x = c.getContext('2d')!, k = MAP_PX / s.size, X = s.x * s.size, Z = s.z * s.size, fill = (rings: Line[]) => { x.beginPath(); for (const r of rings) trace(x, r, true); x.fill('evenodd'); };
  x.fillStyle = rgb(LAND); x.fillRect(0, 0, MAP_PX, MAP_PX); x.setTransform(k, 0, 0, k, -X * k, -Z * k); x.lineCap = x.lineJoin = 'round';
  x.fillStyle = rgb(GREEN); for (const g of s.green) fill(g);
  x.fillStyle = x.strokeStyle = 'rgb(40,47,57)'; for (const p of s.paths) if (p.area) fill([p.p]); else { x.lineWidth = p.w; x.beginPath(); trace(x, p.p, false); x.stroke(); }
  x.fillStyle = 'rgb(52,61,74)'; for (const q of [s, ...around]) for (const t of q.tiles) for (const b of t) if (b.x1 > X && b.x0 < X + s.size && b.z1 > Z && b.z0 < Z + s.size) fill([b.ring]);
  // Water goes under the roads, so quaysides and causeways stay legible.
  x.fillStyle = rgb(WATER); for (const g of s.lake) fill(g); const m = 40; fill([Float64Array.of(X - m, Z - m, X + s.size + m, Z - m, X + s.size + m, Z + s.size + m, X - m, Z + s.size + m), ...s.land]);
  x.strokeStyle = rgb(ROAD); for (const w of s.ways) if (!w.overWater) { x.lineWidth = w.w; x.beginPath(); trace(x, w.p, false); x.stroke(); }
  return c.transferToImageBitmap();
}
/** The same colours for a 4,096 m cell, read back from the skyline ground map. */
export function drawSky(s: Source): ImageBitmap {
  const g = skyGround(s, false), im = new ImageData(MAP_PX, MAP_PX), a = im.data, cover = (v: number) => Math.max(0, Math.min(1, (((v - 128) / 127) * SKY_CLAMP) / 8 + 0.5));
  for (let j = 0, o = 0; j < MAP_PX; j++) for (let i = 0; i < MAP_PX; i++, o += 4) { const q = ((j + 1) * GROUND_PX + i + 1) * 4, r = cover(g[q]), v = cover(g[q + 1]), w = cover(g[q + 2]); for (let c = 0; c < 3; c++) { let p = LAND[c] + (GREEN[c] - LAND[c]) * v; p += (WATER[c] - p) * w; a[o + c] = p + (ROAD[c] - p) * r; } a[o + 3] = 255; }
  const c = new OffscreenCanvas(MAP_PX, MAP_PX); c.getContext('2d')!.putImageData(im, 0, 0); return c.transferToImageBitmap();
}
