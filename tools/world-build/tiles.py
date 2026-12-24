"""Stage 4: bake LOD0/1/2 tiles. usage: tiles.py <area> [levels, e.g. 012] [missing]

Container: b'HTL1', u32 header length, JSON header, 8-byte aligned blobs; whole file gzipped.
"""
import gc, glob, gzip, hashlib, io, json, pickle, sys, time
from collections import defaultdict
from multiprocessing import Pool
import numpy as np, shapely
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import distance_transform_edt, zoom
import buildings as B
from common import *
from prep import CELL, NX, NZ, X0, Z0
import bridges

G = {}
STEEL = (112, 122, 130)
PROPS = ["lamp", "signal", "tree", "watertower", "bulkhead", "hvac", "vent", "duct", "antenna", "skylight", "fireescape", "hydrant", "trash", "bench", "car", "mailbox"]


def load(min_h=0, rings=False):
    """`min_h` keeps only tall buildings, `rings` only footprints: both cut memory for stages that need no more."""
    o = pickle.load(open(CACHE / "osm/osm.pkl", "rb")); g = pickle.load(open(CACHE / "graph.pkl", "rb"))
    G["attr"] = o["attr"]; G["h"] = np.load(CACHE / "terrain.npz")["h"]
    from shapely.geometry import LineString
    sea = shapely.box(X0, Z0, X0 + NX * CELL, Z0 + NZ * CELL).difference(o["land"])
    # Split the sea into cells so each tile only touches local vertices.
    cells = [sea.intersection(shapely.box(x, z, x + 2048, z + 2048)) for x in np.arange(-26624, 26624, 2048) for z in np.arange(-22528, 32768, 2048)]
    cells = [c for c in cells if not c.is_empty]; G["seatree"] = shapely.STRtree(cells)
    road = [];
    for d in o["drive"]:
        l = LineString(d["xz"])
        if d["bridge"] and l.length > 40:
            j = G["seatree"].query(l, predicate="intersects")
            if len(j) and sum(l.intersection(cells[k]).length for k in j) > 25: continue   # over open water
        road.append(l.buffer(d["w"] / 2, quad_segs=3))
    G["road"] = shapely.STRtree(road)
    paths = [shapely.Polygon(p) if closed and len(p) > 3 and np.allclose(p[0], p[-1]) else LineString(p).buffer(w / 2, quad_segs=2) for p, w, closed in o["foot"]]
    G["path"] = shapely.STRtree([p if p.is_valid else p.buffer(0) for p in paths])
    G["green"] = shapely.STRtree([g for g, _, _ in o["greens"]]); G["lake"] = shapely.STRtree(o["water"])
    G["wood"] = shapely.STRtree([g for g, k, _ in o["greens"] if k == "wood"] or [shapely.Point(1e9, 0)])
    e = g["edges"]; G["edges"] = e; G["etile"] = defaultdict(list)
    for i, d in enumerate(e):
        p = d["xz"]; m = p[len(p) // 2] if len(p) > 2 else p.mean(0)
        G["etile"][int(m[0] // TILE), int(m[1] // TILE)].append(i)
    G["trees"] = o["nodes"]["tree"]; G["lamps"] = o["nodes"]["street_lamp"]
    G["bt"] = defaultdict(list)
    for f in glob.glob(str(CACHE / "gml/*.pkl")):
        for k, v in pickle.load(open(f, "rb")).items():
            if min_h:
                for b in v: B.measure(b)
                v = [b for b in v if b["h"] >= min_h]
            if rings: v = [dict(ring=np.asarray(b["ring"], np.float32)) for b in v]
            if v: G["bt"][k] += v
    G["bridge"] = bridges.build(o["drive"], sea, height)


def height(x, z):
    """Bilinear terrain elevation; matches the runtime before tile triangulation."""
    fx = np.clip((np.asarray(x) - X0) / CELL - .5, 0, NX - 2); fz = np.clip((np.asarray(z) - Z0) / CELL - .5, 0, NZ - 2)
    i, j = fx.astype(int), fz.astype(int); a, b = fx - i, fz - j; h = G["h"]
    return (h[j, i] * (1 - a) + h[j, i + 1] * a) * (1 - b) + (h[j + 1, i] * (1 - a) + h[j + 1, i + 1] * a) * b


def burn(tree, bx, res, n):
    q = shapely.box(*bx); g = tree.geometries[tree.query(q)]
    if not len(g): return np.zeros((n, n), bool)
    # Row 0 = min z: rasterio wants y descending, so rasterise with z negated via the affine.
    return rasterize([(x, 1) for x in g if not x.is_empty] or [(shapely.Point(1e9, 1e9), 1)], out_shape=(n, n), transform=from_origin(bx[0], bx[1], res, -res), dtype=np.uint8).astype(bool)


def sdf(m, res):
    if m.all(): return np.full(m.shape, 1e3, np.float32)
    if not m.any(): return np.full(m.shape, -1e3, np.float32)
    return ((distance_transform_edt(m) - distance_transform_edt(~m)) * res).astype(np.float32)


def ground(x0, z0, size, px, clamp, manhattan):
    """Signed-distance ground map: R road, G vegetation, B water. Positive inside."""
    tex = size / px; res = tex / 2; pad = int(np.ceil(clamp / res / 4)) * 2 + 4; n = px * 2 + pad * 2
    bx = (x0 - pad * res, z0 - pad * res, x0 + size + pad * res, z0 + size + pad * res)
    road = burn(G["road"], bx, res, n); green = burn(G["green"], bx, res, n); path = burn(G["path"], bx, res, n)
    lake = burn(G["lake"], bx, res, n); sea = burn(G["seatree"], bx, res, n)
    rd = sdf(road, res)
    if not manhattan: green |= rd < -5.5
    green &= ~path & ~road; water = (lake | sea) & ~road; green &= ~water
    out = []
    for d in (rd, sdf(green, res), sdf(water, res)):
        # One texel of true border so bilinear filtering is continuous across tiles.
        c = d[pad - 2:pad + px * 2 + 2, pad - 2:pad + px * 2 + 2]; c = c.reshape(px + 2, 2, px + 2, 2).mean((1, 3))
        out.append(np.clip(np.rint(c / clamp * 127 + 128), 0, 255).astype(np.uint8))
    buf = io.BytesIO(); Image.fromarray(np.stack(out, -1)).save(buf, "WEBP", lossless=True, method=2)
    return buf.getvalue(), rd, green, water, sea, res, pad


def grid(x0, z0, size, n, sea, res, pad):
    """(n+1)^2 heights. Vertices well inside open water sit at sea level (y=0)."""
    s = np.linspace(0, size, n + 1); X, Z = np.meshgrid(x0 + s, z0 + s); h = height(X, Z)
    d = sdf(sea, res); k = np.clip((s / res).astype(int) + pad, 0, len(d) - 1); w = np.clip(d[np.ix_(k, k)] / 6 + .5, 0, 1)
    return (h * (1 - w)).astype("<f4"), d


def tri_height(H, size, x, z):
    """Exact height on the runtime triangulation (diagonal from (0,0) to (1,1))."""
    n = H.shape[0] - 1; fx, fz = np.clip(np.asarray(x) / size * n, 0, n - 1e-6), np.clip(np.asarray(z) / size * n, 0, n - 1e-6)
    i, j = fx.astype(int), fz.astype(int); a, b = fx - i, fz - j; h00, h10, h01, h11 = H[j, i], H[j, i + 1], H[j + 1, i], H[j + 1, i + 1]
    return np.where(a > b, h00 + a * (h10 - h00) + b * (h11 - h10), h00 + b * (h01 - h00) + a * (h11 - h01))


def pack(path, head, blobs):
    off = 0; meta = {}; body = []
    for k, v in blobs.items():
        v = v if isinstance(v, bytes) else v.tobytes(); meta[k] = [off, len(v)]; pad = -len(v) % 8; body.append(v + b"\0" * pad); off += len(v) + pad
    head["blobs"] = meta; j = json.dumps(head, separators=(",", ":")).encode(); j += b" " * (-(len(j) + 8) % 8)
    raw = gzip.compress(b"HTL1" + np.uint32(len(j)).tobytes() + j + b"".join(body), 6, mtime=0)
    path.parent.mkdir(parents=True, exist_ok=True); tmp = path.with_suffix('.tmp'); tmp.write_bytes(raw); tmp.replace(path)   # atomic: a running server never sees half a tile
    return len(raw), hashlib.sha1(raw).hexdigest()[:10]


def along(p, step, start):
    d = np.diff(p, axis=0); L = np.hypot(*d.T); c = np.concatenate([[0], np.cumsum(L)]); s = np.arange(start, c[-1], step)
    i = np.clip(np.searchsorted(c, s, "right") - 1, 0, len(L) - 1); t = d[i] / np.maximum(L[i], 1e-6)[:, None]
    return p[i] + t * (s - c[i])[:, None], t, c[-1]


def streets(tx, tz, r, H, props, free):
    """Lane paint, crosswalks, street furniture and the traffic graph for one tile."""
    x0, z0 = tx * TILE, tz * TILE; Qd = []; kinds = []; edges = []; pts = []
    def quad(c, t, hl, hw, kind):
        s = np.column_stack([-t[:, 1], t[:, 0]]); a, b = t * np.reshape(hl, (-1, 1)), s * np.reshape(hw, (-1, 1))
        Qd.append(np.stack([c - a - b, c - a + b, c + a + b, c + a - b], 1)); kinds.append(np.full(len(c), kind))
    for i in G["etile"].get((tx, tz), []):
        e = G["edges"][i]; p = e["xz"]; w = e["w"]
        if e["bridge"] and height(*p.mean(0)) < 2.5: continue
        L = np.hypot(*np.diff(p, axis=0).T).sum(); a = max(e["c0"], 0) + (4.4 if e["c0"] > 0 else 0); b = max(e["c1"], 0) + (4.4 if e["c1"] > 0 else 0)
        edges.append([e["n0"], e["n1"], round(w, 1), e["lanes"], int(e["oneway"]), {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3}.get(e["cls"], 4), len(pts), len(p), round(max(e["c0"], 0), 1), round(max(e["c1"], 0), 1)])
        pts += [(round(float(q[0] - x0), 2), round(float(q[1] - z0), 2)) for q in p]
        if L < a + b + 6: continue
        surf = e["cls"] not in ("motorway", "trunk"); drive = w - (4.8 if surf else 0); n = max(e["lanes"], 1); lw = drive / n
        c, t, _ = along(p, 9.0, a + 4); keep = np.arange(len(c)) * 9.0 + a + 4 < L - b - 4; c, t = c[keep], t[keep]; s = np.column_stack([-t[:, 1], t[:, 0]])
        if len(c):
            for k in range(1, n):
                o = -drive / 2 + k * lw
                if not e["oneway"] and k == n // 2 and n % 2 == 0: continue
                quad(c + s * o, t, 1.5, .07, 0)
        if not e["oneway"] and n > 1:
            c2, t2, _ = along(p, 4.0, a + 2); keep = np.arange(len(c2)) * 4.0 + a + 2 < L - b - 2; c2, t2 = c2[keep], t2[keep]; s2 = np.column_stack([-t2[:, 1], t2[:, 0]])
            if len(c2):
                for o in (-.16, .16): quad(c2 + s2 * o, t2, 2.0, .06, 1)
        if surf and L > 28:
            for end, cl in ((0, e["c0"]), (1, e["c1"])):
                if cl <= 0: continue
                q = p if end == 0 else p[::-1]; c1, t1, _ = along(q, 1e6, cl + 2.6); 
                if not len(c1): continue
                m = int(w // 1.2); o = (np.arange(m) - (m - 1) / 2) * 1.2; sd = np.array([-t1[0, 1], t1[0, 0]])
                quad(c1 + sd * o[:, None], np.repeat(t1, m, 0), 1.5, .3, 2)
                if end == 1 or not e["oneway"]:
                    quad(c1 + t1 * 2.6 + sd * (0 if e["oneway"] else -w / 4 * (1 if end == 0 else 1)), sd[None], w / 2 if e["oneway"] else w / 4, .22, 2)
                    if w > 8: # mast on the far-right corner, facing the approach
                        g = c1[0] - t1[0] * .2 - sd * (w / 2 + .9)
                        if free(g[None], .3)[0]: props["signal"].append((g[0], None, g[1], np.arctan2(t1[0, 0], t1[0, 1]), w))
        if surf:
            seg = lambda st, s0: (lambda c, t, _: (c[np.arange(len(c)) * st + s0 < L - b - 2], t[np.arange(len(c)) * st + s0 < L - b - 2]))(*along(p, st, s0))
            c, t = seg(28.0, a + 5)
            for j in range(len(c)):
                s = np.array([-t[j, 1], t[j, 0]]) * (1 if j % 2 else -1); g = c[j] + s * (w / 2 + .7)
                if free(g[None], .4)[0]: props["lamp"].append((g[0], None, g[1], np.arctan2(-s[0], -s[1]), 1))
            res = e["cls"] in ("residential", "unclassified", "tertiary"); c, t = seg(9.5, a + 3)
            for sgn in (-1, 1):
                g = c + np.column_stack([-t[:, 1], t[:, 0]]) * sgn * (w / 2 + 1.5); ok = free(g, 1.0) & (r.random(len(g)) < (.5 if res else .28))
                props["tree"] += [(q[0], None, q[1], r.uniform(0, 6.28), r.uniform(.55, .95)) for q in g[ok]]
                g = c + t * 4.6 + np.column_stack([-t[:, 1], t[:, 0]]) * sgn * (w / 2 + .75); ok = free(g, .4); u = r.random(len(g))
                for q, v, tt in zip(g[ok], u[ok], t[ok]):
                    k = "hydrant" if v < .07 else "trash" if v < .2 else "bench" if v < .23 else "mailbox" if v < .26 else None
                    if k: props[k].append((q[0], None, q[1], np.arctan2(tt[0], tt[1]), 1))
            c, t = seg(6.0, a + 7)
            for sgn in (-1, 1):
                if e["cls"] == "primary" and sgn > 0: continue
                g = c + np.column_stack([-t[:, 1], t[:, 0]]) * sgn * (w / 2 - 1.15); ok = r.random(len(g)) < .55
                dr = 1 if e["oneway"] or sgn > 0 else -1
                props["car"] += [(q[0], None, q[1], np.arctan2(tt[0] * dr, tt[1] * dr), float(r.integers(0, 64))) for q, tt in zip(g[ok], t[ok])]
    if Qd:
        P = np.concatenate(Qd).reshape(-1, 2); k = np.repeat(np.concatenate(kinds), 4); v = np.empty((len(P), 4), "<i2")
        y = tri_height(H, TILE, P[:, 0] - x0, P[:, 1] - z0) + .035
        v[:, 0] = np.clip(np.rint((P[:, 0] - x0 - TILE / 2) * B.Q), -32767, 32767); v[:, 1] = np.rint((y - B.Y_OFF) * B.Q); v[:, 2] = np.clip(np.rint((P[:, 1] - z0 - TILE / 2) * B.Q), -32767, 32767); v[:, 3] = k
    else: v = np.empty((0, 4), "<i2")
    return v, edges, np.array(pts, "<f4").reshape(-1, 2)


def is_manhattan(x, z):
    """Manhattan island test used only for style and yard rules: between the two rivers' axes."""
    # Rotated frame: u runs up the island along the avenues (29 deg), v across.
    a = np.radians(29); u = x * np.sin(a) - z * np.cos(a); v = x * np.cos(a) + z * np.sin(a)
    return -1900 < v < (2250 if u < 5200 else 1650) and -7300 < u < 14500


def records(k):
    out = []
    for b in G["bt"].get(k, []):
        B.measure(b); c = b["ring"].mean(0)
        if b["area"] < 6 or b["h"] > 600: continue
        out.append((b, *B.classify(b, G["attr"], is_manhattan(c[0], c[2]))))
    return out


def lod0(t):
    tx, tz = t; x0, z0 = tx * TILE, tz * TILE; cx, cz = x0 + TILE / 2, z0 + TILE / 2; man = is_manhattan(cx, cz); r = np.random.default_rng((tx + 999) * 4001 + tz + 999)
    img, rd, green, water, sea, res, pad = ground(x0, z0, TILE, 512, 8.0, man)
    H, _ = grid(x0, z0, TILE, 32, sea, res, pad); recs = records(t)
    near = [b for i in (-1, 0, 1) for j in (-1, 0, 1) for b in G["bt"].get((tx + i, tz + j), [])]
    polys = [shapely.Polygon(b["ring"][:, 0::2]) for b in near]; polys = [p if p.is_valid else p.buffer(0) for p in polys]; tree = shapely.STRtree(polys)
    own = {id(b): i for i, b in enumerate(near)}; ntop = np.array([max(q[:, 1].max() for q in b["roofs"]) for b in near] or [0])
    def occupied(p, tops, b):
        # A lot-line wall stays windowless when the neighbour hides most of it, or when it is a low-rise party wall.
        o = np.zeros(len(p), bool); i, j = tree.query(shapely.points(p), predicate="within"); g = b["gz"]
        ok = (j != own[id(b)]) & ((ntop[j] - g > .72 * (tops[i] - g)) | (tops[i] - g < 32)); o[i[ok]] = True; return o
    def free(p, d):
        o = np.ones(len(p), bool)
        if len(p): i, _ = tree.query(shapely.points(p), predicate="dwithin", distance=d); o[i] = False
        k = np.clip(((p - [x0, z0]) / res).astype(int) + pad, 0, len(rd) - 1); return o & (rd[k[:, 1], k[:, 0]] < -.2) & ~water[k[:, 1], k[:, 0]]
    M = B.Mesh(cx, cz); sock = []; props = defaultdict(list); chunks = []; ci = 0; signs = []; names = []
    for b, style, tint, br in recs:
        rg = b["ring"]; B.emit(b, M, style, tint, br, float(height(rg[:, 0], rg[:, 2]).min()), occupied, sock, props)
        if M.ni - ci > 4500: chunks.append([ci, M.ni - ci]); ci = M.ni
        if (nm := G["attr"].get(b["bin"], {}).get("name")) and b["h"] > 60: c = rg.mean(0); names.append([nm, round(float(c[0])), round(b["top"]), round(float(c[2]))])
    bridges.emit(G["bridge"], t, M, STEEL); sock += G["bridge"].sock.get(t, [])
    if M.ni > ci: chunks.append([ci, M.ni - ci])
    if np.hypot(cx, cz) < 700:
        # Illuminated original signage on facades facing the Times Square bowtie.
        for b, style, _, br in recs:
            if not len(b["walls"]): continue
            A, C, n, d, ln, ya0, ya1, yb0, yb1, u0, run = B.wall_runs(b["walls"])
            for i in np.nonzero((ln > 7) & (np.minimum(ya0, yb0) < b["gz"] + 1) & (np.minimum(ya1, yb1) - b["gz"] > 12))[0]:
                mid = (A[i] + C[i]) / 2; q = mid + n[i, 0::2] * 9; k = np.clip(((q - [x0, z0]) / res).astype(int) + pad, 0, len(rd) - 1); D = np.hypot(*(mid - [0, 40]))
                if D > 330 or rd[k[1], k[0]] < 0 or br.random() > (1.1 - D / 420): continue
                y = b["gz"] + br.uniform(6, 8); lim = min(ya1[i] - 1, b["gz"] + (52 if D < 200 else 26)); bay = max(1, int(ln[i] // 18))
                while y < lim - 4:
                    hh = min(br.uniform(5, 13), lim - y)
                    for q_ in range(bay):
                        if br.random() < .8:
                            c = A[i] + d[i] * ln[i] * (q_ + .5) / bay + n[i, 0::2] * .35; signs.append((c[0] - cx, y + hh / 2, c[1] - cz, np.arctan2(n[i, 0], n[i, 2]), ln[i] / bay * .9, hh, float(br.integers(256)), D))
                    y += hh + 1.2
    marks, edges, epts = streets(tx, tz, r, H, props, free)
    inside = lambda a: a[(a[:, 0] >= x0) & (a[:, 0] < x0 + TILE) & (a[:, 1] >= z0) & (a[:, 1] < z0 + TILE)]
    osmt = inside(G["trees"]); props["tree"] += [(q[0], None, q[1], r.uniform(0, 6.28), r.uniform(.7, 1.15)) for q in osmt[free(osmt, .5)]] if len(osmt) else []
    # Parkland and yard planting on a jittered grid.
    s = 8.5; gx, gz = np.meshgrid(np.arange(x0 + s / 2, x0 + TILE, s), np.arange(z0 + s / 2, z0 + TILE, s)); p = np.column_stack([gx.ravel(), gz.ravel()]) + r.uniform(-3.6, 3.6, (gx.size, 2)); p = inside(p)
    k = ((p - [x0, z0]) / res).astype(int) + pad; g = green[k[:, 1], k[:, 0]] & free(p, 2.2); park = np.zeros(len(p), bool)
    i, _ = G["green"].query(shapely.points(p), predicate="within"); park[i] = True; f = .5 + .5 * np.sin(p[:, 0] / 41) * np.cos(p[:, 1] / 37)
    ok = g & (r.random(len(p)) < np.where(park, .12 + .62 * f, .16)); props["tree"] += [(q[0], None, q[1], r.uniform(0, 6.28), r.uniform(.8, 1.5)) for q in p[ok]]
    arr = []; table = {}
    for n_, name in enumerate(PROPS):
        a = props.get(name, []);
        if not a: continue
        a = [q for q in a if abs(q[0] - cx) < 500 and abs(q[2] - cz) < 500]; xy = np.array([(q[0] - x0, q[2] - z0) for q in a]).reshape(-1, 2); y = tri_height(H, TILE, xy[:, 0], xy[:, 1]) if len(a) else []
        table[name] = [len(arr), len(a)]; arr += [(q[0] - cx, q[1] if q[1] is not None else yy, q[2] - cz, q[3], q[4]) for q, yy in zip(a, y)]
    v, i = M.out(); S = np.array(sock, np.float64).reshape(-1, 5); Sq = np.empty((len(S), 4), "<i2")
    if len(S):
        Sq[:, 0] = np.rint((S[:, 0] - cx) * B.Q); Sq[:, 1] = np.rint((S[:, 1] - B.Y_OFF) * B.Q); Sq[:, 2] = np.rint((S[:, 2] - cz) * B.Q); Sq[:, 3] = np.rint(S[:, 3] / np.pi * 8000) * 2 + S[:, 4]
    cl = np.where(water, 3, np.where(rd > 0, 1, np.where(green, 2, 0))).astype(np.uint8); m = int(4 / res); cl = cl[pad + m // 2:pad + m // 2 + 64 * m:m, pad + m // 2:pad + m // 2 + 64 * m:m]
    head = dict(v=VERSION, lod=0, tx=tx, tz=tz, size=TILE, grid=32, clamp=8.0, u32=bool(M.n > 65535), chunks=chunks, props=table, edges=edges, names=names, top=float(max([b["top"] for b, *_ in recs], default=5)))
    sz = pack(OUT / f"0/{tx}_{tz}.bin", head, dict(vert=v, idx=i.astype("<u4" if M.n > 65535 else "<u2"), height=H, ground=img, cls=cl.copy(), mark=marks, prop=np.array(arr, "<f4").reshape(-1, 5), sock=Sq, sign=np.array(signs, "<f4").reshape(-1, 8), epts=epts))
    return [tx, tz, sz[0], sz[1], len(recs), len(i) // 3, len(S)]


def far(job):
    """LOD1 (1024 m, all buildings) and LOD2 (4096 m, tall buildings): 16 child ranges each."""
    lod, tx, tz = job; size = FAR * 4 ** (lod - 1); child = size / 4; x0, z0 = tx * size, tz * size; cx, cz = x0 + size / 2, z0 + size / 2; r = np.random.default_rng(tx * 77 + tz + 5000)
    img, rd, green, water, sea, res, pad = ground(x0, z0, size, 512, 32.0 if lod == 1 else 96.0, is_manhattan(cx, cz)); H, _ = grid(x0, z0, size, 64, sea, res, pad)
    M = B.Mesh(cx, cz); Mq = B.Q; ranges = []; trees = []; s = int(child // TILE); n = 0
    B.Q = 32.0 if lod == 1 else 8.0
    try:
        for j in range(4):
            for i in range(4):
                a = M.ni; bx, bz = int(tx * 4 + i) * s, int(tz * 4 + j) * s
                for u in range(s):
                    for w in range(s):
                        bridges.emit(G["bridge"], (bx + u, bz + w), M, STEEL)
                        for b, style, tint, br in records((bx + u, bz + w)):
                            if (lod == 1 and b["h"] < 7 and b["area"] < 60) or (lod == 2 and b["h"] < 48): continue
                            rg = b["ring"]; B.emit_far(b, M, style, tint, br, float(height(rg[:, 0], rg[:, 2]).min())); n += 1
                ranges.append([a, M.ni - a])
    finally: Q_, B.Q = B.Q, Mq
    if lod == 1:
        st = 15.0; gx, gz = np.meshgrid(np.arange(x0 + st / 2, x0 + size, st), np.arange(z0 + st / 2, z0 + size, st)); p = np.column_stack([gx.ravel(), gz.ravel()]) + r.uniform(-6, 6, (gx.size, 2))
        i, _ = G["green"].query(shapely.points(p), predicate="within"); park = np.zeros(len(p), bool); park[i] = True; k = np.clip(((p - [x0, z0]) / res).astype(int) + pad, 0, len(green) - 1)
        f = .5 + .5 * np.sin(p[:, 0] / 41) * np.cos(p[:, 1] / 37); ok = park & green[k[:, 1], k[:, 0]] & (r.random(len(p)) < .25 + .7 * f); p = p[ok]; c = np.clip((p[:, 0] - x0) // child, 0, 3) + 4 * np.clip((p[:, 1] - z0) // child, 0, 3)
        trees = np.column_stack([p[:, 0] - cx, tri_height(H, size, p[:, 0] - x0, p[:, 1] - z0), p[:, 1] - cz, c])
    v, i = M.out(); head = dict(v=VERSION, lod=lod, tx=tx, tz=tz, size=size, q=Q_, grid=64, clamp=32.0 if lod == 1 else 96.0, u32=bool(M.n > 65535), ranges=ranges, top=float(v["top"].max() / 64 - 64) if len(v) else 5)
    sz = pack(OUT / f"{lod}/{tx}_{tz}.bin", head, dict(vert=v, idx=i.astype("<u4" if M.n > 65535 else "<u2"), height=H, ground=img, tree=np.array(trees, "<f4").reshape(-1, 4)))
    return [tx, tz, sz[0], sz[1], n, len(i) // 3, 0]


def finish_up(area, levels):
    """Low-memory completion of an interrupted bake: bakes `levels` in this process, then rebuilds the manifest from the files on disk."""
    a, b, c, d = area_tiles(area)
    for lod in map(int, levels):
        s = 4 ** lod; todo = [(lod, x, z) for x in range(a // s, (c - 1) // s + 1) for z in range(b // s, (d - 1) // s + 1)]
        for k, j in enumerate(todo): far(j); print(f"  LOD{lod} {k + 1}/{len(todo)}", flush=True)
    write_manifest(area, {str(l): sorted(scan(l)) for l in (0, 1, 2)})


def scan(lod):
    for f in (OUT / str(lod)).glob("*.bin"):
        x, z = f.stem.split("_"); raw = f.read_bytes(); yield [int(x), int(z), len(raw), hashlib.sha1(raw).hexdigest()[:10], 0, 0, 0]


def write_manifest(area, levels):
    old = json.loads((OUT / "manifest.json").read_text()) if (OUT / "manifest.json").exists() else {"levels": {}}
    old["levels"].update(levels); old.update(version=VERSION, crs="EPSG:2263 metres", origin=dict(lon=ORIGIN_LONLAT[0], lat=ORIGIN_LONLAT[1], e=E0, n=N0), tile=TILE, area=area, built=time.strftime("%Y-%m-%d"),
        attribution=["Buildings: NYC 3D Building Model, NYC DoITT / OTI (NYC Open Data)", "Roads, land use, attributes: © OpenStreetMap contributors, ODbL 1.0"])
    OUT.mkdir(parents=True, exist_ok=True); tmp = OUT / "manifest.tmp"; tmp.write_text(json.dumps(old, separators=(",", ":"))); tmp.replace(OUT / "manifest.json")


def main():
    area = sys.argv[1] if len(sys.argv) > 1 else "midtown"; levels = sys.argv[2] if len(sys.argv) > 2 else "012"; t0 = time.time(); finish = "finish" in sys.argv; load(48 if levels == "2" else 0); gc.collect(); gc.freeze(); print(f"loaded {time.time() - t0:.0f}s", flush=True)
    a, b, c, d = area_tiles(area); manifest = {}
    if finish: return finish_up(area, levels)
    # Cells with buildings or bridges, a three-cell margin, and every hole they enclose (parks, bays): a gap is a hole the player hangs in.
    from scipy.ndimage import binary_dilation, binary_fill_holes
    want = np.zeros((c - a, d - b), bool)
    for src in (G["bt"], G["bridge"].q):
        for x, z in src:
            if a <= x < c and b <= z < d and src[x, z]: want[x - a, z - b] = True
    want = binary_fill_holes(binary_dilation(want, iterations=3)); jobs = {0: [(int(x) + a, int(z) + b) for x, z in np.argwhere(want)]}; print(f"{len(jobs[0])} of {want.size} cells", flush=True)
    for lod in (1, 2):
        s = 4 ** lod; jobs[lod] = [(lod, x, z) for x in range(a // s - (lod == 1), (c - 1) // s + 1 + (lod == 1)) for z in range(b // s - (lod == 1), (d - 1) // s + 1 + (lod == 1))]
    old = json.loads((OUT / "manifest.json").read_text()) if (OUT / "manifest.json").exists() else {"levels": {}}
    if "missing" in sys.argv:
        for lod in jobs: done = {tuple(q[:2]) for q in old["levels"].get(str(lod), [])}; jobs[lod] = [j for j in jobs[lod] if tuple(j[-2:]) not in done]
        print("missing:", {k: len(v) for k, v in jobs.items()}, flush=True)
    # Forked workers slowly copy the parent's multi-GB heap (reference counts dirty shared pages): keep few and recycle them.
    free = int(next(l for l in open("/proc/meminfo") if l.startswith("MemAvailable")).split()[1]) / 1e6; workers = max(2, min(8, int((free - 2.5) / .2))); print(f"{free:.1f} GB available, {workers} workers", flush=True)
    with Pool(workers, maxtasksperchild=24) as p:
        for lod in map(int, levels):
            t = time.time(); r = []
            for q in p.imap_unordered(lod0 if lod == 0 else far, jobs[lod], chunksize=4):
                r.append(q)
                if len(r) % 1000 == 0: print(f"  LOD{lod} {len(r)}/{len(jobs[lod])} {time.time() - t:.0f}s", flush=True)
            merged = {tuple(q[:2]): q for q in old["levels"].get(str(lod), [])}; merged.update({tuple(q[:2]): q for q in r}); manifest[str(lod)] = sorted(merged.values())
            print(f"LOD{lod}: {len(r)} tiles {sum(q[2] for q in r) / 1e6:.0f} MB, {sum(q[4] for q in r)} buildings, {sum(q[5] for q in r) / 1e6:.2f} M tris, {sum(q[6] for q in r)} sockets, {time.time() - t:.0f}s", flush=True)
    write_manifest(area, manifest)


if __name__ == "__main__":
    main()
