import { decodeTile, gunzip } from './format';
import { prepare } from './prepare';

const ctl = new Map<number, AbortController>();
self.onmessage = async (e: MessageEvent<{ id: number; url?: string; cancel?: boolean }>) => {
  const { id, url, cancel } = e.data;
  if (cancel) { ctl.get(id)?.abort(); return; }
  const ac = new AbortController(); ctl.set(id, ac);
  try {
    const r = await fetch(url!, { signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = await gunzip(await r.arrayBuffer());
    if (ac.signal.aborted) throw new DOMException('aborted', 'AbortError');
    const data = decodeTile(buf), ground = prepare(data);
    const bitmap = await createImageBitmap(new Blob([data.ground as BlobPart], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    data.ground = new Uint8Array();
    const tr: Transferable[] = [bitmap, data.vert, data.idx.buffer as ArrayBuffer, ground.pos.buffer as ArrayBuffer, ground.nor.buffer as ArrayBuffer, ground.idx.buffer as ArrayBuffer];
    for (const s of data.solid ?? []) tr.push(s.v.buffer as ArrayBuffer, s.i.buffer as ArrayBuffer);
    (self as unknown as Worker).postMessage({ id, tile: { data, ground, bitmap } }, tr);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err), aborted: ac.signal.aborted });
  } finally { ctl.delete(id); }
};
