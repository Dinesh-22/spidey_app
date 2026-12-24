import { CityFiles, type CityIndex } from './gen/files';
import { drawChunk, drawSky } from './gen/overview';
import { detailTile, GROUND_PX, middleTile, skyTile } from './gen/tile';
import { prepare } from './prepare';

export interface TileJob { id: number; lod?: 0 | 1 | 2; x?: number; z?: number; map?: 'c' | 's'; cancel?: boolean }
export interface TileInit { base: string; index: Pick<CityIndex, 'chunks' | 'sky'>; keep?: number }
const post = (m: unknown, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr);
const live = new Set<number>(); let files: CityFiles | null = null;

/** Generates city tiles from packed map data. Work is synchronous once the files are in, so cancelling only helps before that. */
async function run(f: CityFiles, { id, lod, x, z, map }: Required<Omit<TileJob, 'cancel' | 'map'>> & Pick<TileJob, 'map'>) {
  if (map) {
    let image; if (map === 's') image = drawSky(await f.once('s', x, z));
    else { const near: [number, number][] = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if ((i || j) && f.has('c', x + i, z + j)) near.push([x + i, z + j]); const [s, ...around] = await Promise.all([f.load('c', x, z), ...near.map(([a, b]) => f.load('c', a, b))]); image = drawChunk(s, around); }
    post({ id, image }, [image]); return;
  }
  let data;
  if (lod === 0) {
    // Neighbouring files matter only for party walls and planting along the chunk's edge.
    const need = new Map<string, Promise<unknown>>(); for (const j of [z - 1, z, z + 1]) for (const i of [x - 1, x, x + 1]) { const a = Math.floor(i / 4), b = Math.floor(j / 4); if (f.has('c', a, b)) need.set(`${a},${b}`, f.load('c', a, b)); }
    const got = new Map(await Promise.all([...need].map(async ([k, p]) => [k, await p] as const))); if (!live.has(id)) return;
    data = detailTile(x, z, (a, b) => got.get(`${a},${b}`) as ReturnType<CityFiles['get']>);
  } else { const s = await (lod === 1 ? f.load('c', x, z) : f.once('s', x, z)); if (!live.has(id)) return; data = lod === 1 ? middleTile(s) : skyTile(s); }
  const ground = prepare(data), bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(data.ground.buffer as ArrayBuffer), GROUND_PX, GROUND_PX), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  data.ground = new Uint8Array();
  const tr: Transferable[] = [bitmap, data.vert, data.idx.buffer as ArrayBuffer, ground.pos.buffer as ArrayBuffer, ground.nor.buffer as ArrayBuffer, ground.idx.buffer as ArrayBuffer];
  for (const s of data.solid ?? []) tr.push(s.v.buffer as ArrayBuffer, s.i.buffer as ArrayBuffer);
  post({ id, tile: { data, ground, bitmap } }, tr);
}

self.onmessage = async (e: MessageEvent<TileInit | TileJob>) => {
  const m = e.data; if ('index' in m) { files = new CityFiles(m.base, m.index, m.keep); return; }
  if (m.cancel) { live.delete(m.id); return; }
  live.add(m.id);
  try { await run(files!, { id: m.id, lod: m.lod ?? 0, x: m.x!, z: m.z!, map: m.map }); if (!live.has(m.id)) post({ id: m.id, aborted: true }); }
  catch (err) { post({ id: m.id, error: String(err), aborted: !live.has(m.id) }); }
  finally { live.delete(m.id); }
};
