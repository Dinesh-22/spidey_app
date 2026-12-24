"""Stage 5: overview map tiles for the city map and minimap. usage: map.py <area> [resume]
1024 m tiles at 2 m/px (512 px, lossy WebP): public/world/map/x_z.webp plus map.json listing them."""
import json, sys
import numpy as np, shapely
from PIL import Image
import tiles as T
from common import *
PX, SIZE = 512, 1024.0

def one(t):
    tx, tz = t; x0, z0 = tx * SIZE, tz * SIZE; n = PX * 2; res = SIZE / n; bx = (x0, z0, x0 + SIZE, z0 + SIZE)
    road, green, path, lake, sea = (T.burn(T.G[k], bx, res, n) for k in ("road", "green", "path", "lake", "seatree")); f = int(SIZE // TILE); b = []
    for i in range(-1, f + 1):
        for j in range(-1, f + 1): b += [shapely.Polygon(q["ring"][:, [0, 2]]) for q in T.G["bt"].get((tx * f + i, tz * f + j), []) if len(q["ring"]) > 3]
    house = T.burn(shapely.STRtree(b or [shapely.Point(1e9, 0)]), bx, res, n); im = np.empty((n, n, 3), np.float32); im[:] = (30, 36, 45)
    for m, c in ((green, (34, 56, 48)), (path & ~house, (40, 47, 57)), (house, (52, 61, 74)), (road, (86, 95, 108)), ((lake | sea) & ~road, (12, 22, 36))): im[m] = c
    im = im.reshape(PX, 2, PX, 2, 3).mean((1, 3)); p = OUT / "map" / f"{tx}_{tz}.webp"; p.parent.mkdir(parents=True, exist_ok=True); tmp = p.with_suffix(".tmp"); Image.fromarray(im.astype(np.uint8)).save(tmp, "WEBP", quality=82, method=4); tmp.replace(p); return [tx, tz]

def good(t):
    """Already drawn and decodable: lets an interrupted run resume."""
    try:
        with Image.open(OUT / "map" / f"{t[0]}_{t[1]}.webp") as im: im.load(); return im.size == (PX, PX)
    except OSError: return False

if __name__ == "__main__":
    a, b, c, d = area_tiles(sys.argv[1]); f = int(SIZE // TILE); T.load(rings=True); todo = [(x, z) for x in range(a // f, -(-c // f)) for z in range(b // f, -(-d // f))]
    out = [list(t) for t in todo if "resume" in sys.argv and good(t)]; done = {tuple(t) for t in out}; rest = [t for t in todo if t not in done]; print(f"{len(out)} kept, {len(rest)} to draw", flush=True)
    for k, t in enumerate(rest):
        out.append(one(t))
        if k % 100 == 99: print(k + 1, flush=True)
    (OUT / "map/map.json").write_text(json.dumps({"size": SIZE, "px": PX, "tiles": out}, separators=(",", ":"))); print(len(out), "map tiles")
