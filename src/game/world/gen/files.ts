import { decodePack, readSource, type Source } from './pack';

export type FileRow = [x: number, z: number, hash: string, bytes: number, tiles?: number];
/** `chunks` are 1,024 m files whose last field is a 16-bit mask of playable 256 m tiles; `sky` are 4,096 m files. */
export interface CityIndex { version: number; built: string; attribution: string[]; chunks: FileRow[]; sky: FileRow[] }
export type FileKind = 'c' | 's';

export async function gunzip(b: ArrayBuffer): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

/** Decoded city files with least-recently-used eviction. Each worker keeps its own; the browser's HTTP cache is shared. */
export class CityFiles {
  private hash = new Map<string, string>(); private open = new Map<string, Promise<Source>>(); private ready = new Map<string, Source>();
  constructor(private base: string, index: Pick<CityIndex, 'chunks' | 'sky'>, private keep = 14) { for (const [x, z, h] of index.chunks) this.hash.set(`c/${x}_${z}`, h); for (const [x, z, h] of index.sky) this.hash.set(`s/${x}_${z}`, h); }
  has(kind: FileKind, x: number, z: number) { return this.hash.has(`${kind}/${x}_${z}`); }
  /** Already decoded file, without touching the network. */
  get(kind: FileKind, x: number, z: number) { return this.ready.get(`${kind}/${x}_${z}`); }
  load(kind: FileKind, x: number, z: number): Promise<Source> {
    const k = `${kind}/${x}_${z}`; let p = this.open.get(k); if (p) { this.open.delete(k); this.open.set(k, p); return p; }
    p = this.read(k).then((s) => { if (this.open.has(k)) this.ready.set(k, s); return s; }, (e) => { this.open.delete(k); throw e; }); this.open.set(k, p);
    for (const old of this.open.keys()) { if (this.open.size <= this.keep) break; if (old !== k) { this.open.delete(old); this.ready.delete(old); } }
    return p;
  }
  /** Reads a file that nothing else will ask for again. */
  once(kind: FileKind, x: number, z: number) { return this.read(`${kind}/${x}_${z}`); }
  private async read(k: string) { const r = await fetch(`${this.base}/${k}.bin?h=${this.hash.get(k)}`); if (!r.ok) throw new Error(`HTTP ${r.status} for ${k}`); return readSource(decodePack(await gunzip(await r.arrayBuffer()))); }
}
