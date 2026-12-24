"""Authors time-trial gate lines along real streets. Output: src/game/missions/routes.json.
Each gate is [x, z, height above street, yaw] in world metres/radians; heights follow measured swing arcs (median 31 m, p25 20 m over the street)."""
import heapq, json, math, os, pickle
import numpy as np
from common import lonlat_to_xz
HERE = os.path.dirname(os.path.abspath(__file__)); G = pickle.load(open(os.path.join(HERE, ".cache/graph.pkl"), "rb"))
E = [e for e in G["edges"] if np.abs(e["xz"]).max() < 1450]; adj, at = {}, {}
for i, e in enumerate(E):
    L = float(np.linalg.norm(np.diff(e["xz"], axis=0), axis=1).sum()); wide = e["w"] >= 14
    for a, b, s in ((e["n0"], e["n1"], 1), (e["n1"], e["n0"], -1)): adj.setdefault(a, []).append((b, L * (1 if wide else 2.2), i, s))
    at[e["n0"]] = e["xz"][0]; at[e["n1"]] = e["xz"][-1]
ids = np.array(list(at)); P = np.array([at[i] for i in ids])
def node(lon, lat):
    p = np.array(lonlat_to_xz(lon, lat)).reshape(-1)[:2]; return int(ids[np.argmin(((P - p) ** 2).sum(1))])
def path(a, b):
    D, Q, prev = {a: 0}, [(0, a)], {}
    while Q:
        d, u = heapq.heappop(Q)
        if u == b: break
        if d > D[u]: continue
        for v, w, i, s in adj[u]:
            if d + w < D.get(v, 1e18): D[v] = d + w; prev[v] = (u, i, s); heapq.heappush(Q, (d + w, v))
    out = []
    while b != a: u, i, s = prev[b]; out.append(E[i]["xz"][::s]); b = u
    return np.concatenate(out[::-1])
ROUTES = {"avenue": [(-73.9900, 40.7524), (-73.9818, 40.7636)], "crosstown": [(-73.9838, 40.7557), (-73.9780, 40.7638), (-73.9826, 40.7657)], "garment": [(-73.9858, 40.7625), (-73.9930, 40.7527), (-73.9878, 40.7505)]}
res = {}
for k, pts in ROUTES.items():
    n = [node(*p) for p in pts]; line = np.concatenate([path(a, b) for a, b in zip(n, n[1:])]); line = line[np.r_[True, np.linalg.norm(np.diff(line, axis=0), axis=1) > .5]]
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]; N = int(s[-1] // 92); q = np.linspace(70, s[-1] - 10, N); f = lambda d: np.array([np.interp(d, s, line[:, 0]), np.interp(d, s, line[:, 1])]); gates = []
    for i, d in enumerate(q): t = f(min(d + 12, s[-1])) - f(d - 12); p = f(d); gates.append([round(float(p[0]), 1), round(float(p[1]), 1), [26, 32, 24, 30][i % 4], round(math.atan2(-t[0], -t[1]), 3)])
    b = f(0); t = f(30) - b; res[k] = {"start": [round(float(b[0]), 1), round(float(b[1]), 1), round(math.atan2(-t[0], -t[1]), 3)], "length": round(float(s[-1])), "gates": gates}; print(k, round(s[-1]), "m", len(gates), "gates")
json.dump(res, open(os.path.join(HERE, "../../src/game/missions/routes.json"), "w"), separators=(",", ":"))
