"""Stage 3: city-wide terrain grid and road graph -> .cache/{terrain.npz,graph.pkl}."""
import pickle, glob, time
from collections import defaultdict
import numpy as np
from scipy.ndimage import gaussian_filter
from common import *

CELL = 16.0
X0, Z0, NX, NZ = -26000.0, -21000.0, 3300, 3300


def terrain():
    """Ground elevation interpolated from the CityGML building base heights.

    No DEM is present in the inputs, so this is a documented approximation: a
    multi-scale normalised convolution, fine where buildings are dense and smooth
    across parks.
    """
    P = []
    for f in glob.glob(str(CACHE / "gml/*.pkl")):
        for bs in pickle.load(open(f, "rb")).values():
            for b in bs:
                c = b["ring"].mean(0); P.append((c[0], c[2], b["gz"]))
    P = np.array(P); ok = (P[:, 2] > -3) & (P[:, 2] < 130); P = P[ok]
    ix = np.clip(((P[:, 0] - X0) / CELL).astype(int), 0, NX - 1); iz = np.clip(((P[:, 1] - Z0) / CELL).astype(int), 0, NZ - 1)
    s = np.zeros((NZ, NX), np.float32); w = np.zeros_like(s)
    np.add.at(s, (iz, ix), P[:, 2]); np.add.at(w, (iz, ix), 1)
    h = np.full_like(s, 3.0)
    for sig in (120, 40, 14, 5, 2):
        S, W = gaussian_filter(s, sig, truncate=3), gaussian_filter(w, sig, truncate=3)
        k = 1 / (2 * np.pi * sig * sig); a = W / (W + 0.6 * k)
        h = h * (1 - a) + a * S / np.maximum(W, 1e-9)
    np.savez(CACHE / "terrain.npz", h=np.maximum(h, 1.2).astype(np.float32))
    print("terrain", h.min(), h.max())


def graph():
    """Split drivable ways at shared nodes. Edges own markings, lamps and traffic."""
    o = pickle.load(open(CACHE / "osm/osm.pkl", "rb"))
    ways = [d for d in o["drive"] if d["cls"] != "service"]
    key = lambda p: (round(p[0] * 10), round(p[1] * 10))
    use = defaultdict(int); keys = []
    for d in ways:
        k = [key(p) for p in d["xz"]]; keys.append(k)
        for i, q in enumerate(k): use[q] += 1 if 0 < i < len(k) - 1 else 2 if i in (0, len(k) - 1) else 1
    # 'use' counts incident half-edges loosely; a node is a junction when several ways meet there.
    ways_at = defaultdict(set)
    for i, k in enumerate(keys):
        for q in k: ways_at[q].add(i)
    ids = {}; edges = []; inc = defaultdict(list)
    for d, k in zip(ways, keys):
        a = 0
        for i in range(1, len(k)):
            if i == len(k) - 1 or len(ways_at[k[i]]) > 1:
                pts = d["xz"][a:i + 1]
                if len(pts) >= 2 and np.abs(np.diff(pts, axis=0)).sum() > 0.5:
                    n0, n1 = ids.setdefault(k[a], len(ids)), ids.setdefault(k[i], len(ids))
                    e = {**d, "xz": pts, "n0": n0, "n1": n1}; inc[n0].append(len(edges)); inc[n1].append(len(edges)); edges.append(e)
                a = i
    nodes = {v: (k[0] / 10, k[1] / 10) for k, v in ids.items()}
    def heading(e, n):
        p = edges[e]["xz"]; d = p[1] - p[0] if edges[e]["n0"] == n else p[-2] - p[-1]; return d / (np.hypot(*d) + 1e-9)
    # Clearance at each end: half width of the widest road that actually crosses.
    for i, e in enumerate(edges):
        for n, c in ((e["n0"], "c0"), (e["n1"], "c1")):
            v = heading(i, n); cross = [edges[j]["w"] / 2 for j in inc[n] if j != i and abs(np.dot(v, heading(j, n))) < 0.8]
            e[c] = max(cross) if cross else -1.0
    pickle.dump(dict(edges=edges, nodes=nodes), open(CACHE / "graph.pkl", "wb"), protocol=5)
    print("edges", len(edges), "nodes", len(nodes))


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor
    t = time.time()
    with ProcessPoolExecutor(2) as p:
        for f in [p.submit(terrain), p.submit(graph)]: f.result()
    print(f"{time.time() - t:.0f}s")
