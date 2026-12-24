interface Meta { size: number; px: number; tiles: [number, number][] }
let meta: Meta | null = null, asked = false; const have = new Set<string>(), images = new Map<string, HTMLImageElement>();
async function init() { if (asked) return; asked = true; try { const r = await fetch('/world/map/map.json'); if (!r.ok) return; meta = (await r.json()) as Meta; for (const t of meta.tiles) have.add(t.join('_')); } catch { asked = false; } }
/** Draws the overview map centred on (cx, cz). `mpp` metres per device pixel; `rot` turns the map clockwise. */
export function drawMap(c: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, mpp: number, rot: number) {
  void init(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#0c1624'; c.fillRect(0, 0, w, h); const s = 1 / mpp; c.translate(w / 2, h / 2); c.rotate(rot); c.scale(s, s); c.translate(-cx, -cz); if (!meta) return; const S = meta.size, r = (Math.hypot(w, h) / 2) * mpp;
  for (let x = Math.floor((cx - r) / S); x <= (cx + r) / S; x++) for (let z = Math.floor((cz - r) / S); z <= (cz + r) / S; z++) { const k = `${x}_${z}`; if (!have.has(k)) continue; let i = images.get(k); if (!i) { i = new Image(); i.src = `/world/map/${k}.webp`; images.set(k, i); if (images.size > 160) images.delete(images.keys().next().value!); } if (i.complete && i.naturalWidth) c.drawImage(i, x * S, z * S, S + 0.6, S + 0.6); }
}
