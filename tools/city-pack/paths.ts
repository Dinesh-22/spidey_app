import path from 'node:path';
export const ROOT = path.resolve(import.meta.dirname, '../..'), RAW = path.join(ROOT, 'data/raw/nyc'), CACHE = path.join(import.meta.dirname, '.cache'), OUT = path.join(ROOT, 'public/city');
/** Build areas as lon/lat boxes: west, south, east, north. */
export const AREAS: Record<string, [number, number, number, number]> = { midtown: [-74.003, 40.744, -73.966, 40.772], manhattan: [-74.022, 40.698, -73.905, 40.882], nyc: [-74.262, 40.495, -73.698, 40.918] };
export const BBOX: [number, number, number, number] = [-74.27, 40.49, -73.68, 40.93];
export const log = (() => { const t0 = performance.now(); return (...a: unknown[]) => console.log(`${((performance.now() - t0) / 1000).toFixed(0).padStart(4)}s`, ...a); })();
