"""Stage 2: CityGML LoD2 -> per-tile building records in .cache/gml.

Each building: dict(bin, gz, ring, roofs[[k,3]], walls[n,4,3]) in world metres,
bucketed by the tile holding its footprint centroid.
"""
import mmap, pickle, re, sys, time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from common import *

TOK = re.compile(rb"<bldg:(Ground|Roof|Wall)Surface |<gml:posList>([^<]*)<")
BIN = re.compile(rb'name="BIN">\s*<gen:value>(\d+)')
HEAD = b"<bldg:Building "


def parse(b):
    kind = None; roofs = []; walls = []; ring = None
    for m in TOK.finditer(b):
        if m[1]: kind = m[1]; continue
        a = np.fromstring(m[2], sep=" ")
        if a.size < 12 or a.size % 3 or not np.isfinite(a).all(): continue
        a = a.reshape(-1, 3)[:-1] * FT
        p = np.empty_like(a); p[:, 0] = a[:, 0] - E0; p[:, 1] = a[:, 2]; p[:, 2] = -(a[:, 1] - N0)
        if kind == b"Wall":
            if len(p) == 4: walls.append(p)
        elif kind == b"Roof": roofs.append(p.astype(np.float32))
        elif ring is None or len(p) > len(ring): ring = p
    if ring is None or not roofs: return None
    m = BIN.search(b)
    return dict(bin=m[1].decode() if m else "", gz=float(np.median(ring[:, 1])), ring=ring.astype(np.float32),
                roofs=roofs, walls=np.array(walls, np.float32).reshape(-1, 4, 3))


def chunk(job):
    da, lo, hi, idx = job
    path = RAW / f"DA_WISE_GMLs/DA{da}_3D_Buildings_Merged.gml"
    out = defaultdict(list); bad = 0
    with open(path, "rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
        s = m.find(HEAD, lo)
        while s != -1 and s < hi:
            e = m.find(HEAD, s + 10); b = m[s:e if e != -1 else len(m)]
            r = parse(b)
            if r is None: bad += 1
            else:
                c = r["ring"].mean(0)
                out[int(np.floor(c[0] / TILE)), int(np.floor(c[2] / TILE))].append(r)
            s = e
    d = CACHE / "gml"; d.mkdir(parents=True, exist_ok=True)
    with open(d / f"da{da}_{idx}.pkl", "wb") as f: pickle.dump(dict(out), f, protocol=5)
    return sum(map(len, out.values())), bad


def main(das):
    jobs = []
    for da in das:
        n = (RAW / f"DA_WISE_GMLs/DA{da}_3D_Buildings_Merged.gml").stat().st_size; k = max(1, n // 90_000_000); st = n // k + 1
        jobs += [(da, i * st, (i + 1) * st, i) for i in range(k)]
    t = time.time()
    with ProcessPoolExecutor(12) as p: r = list(p.map(chunk, jobs))
    print("buildings", sum(a for a, _ in r), "rejected", sum(b for _, b in r), f"{time.time() - t:.0f}s")


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]] or range(1, 21))
