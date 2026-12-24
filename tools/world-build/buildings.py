"""Building records -> quantised render/collision meshes, sockets and rooftop props.

Vertex layout, 24 bytes (little endian). Lengths are 1/64 m.
  0 i16x3 position (tile-centre relative, y minus Y_OFF)   6 u16 u      along-wall
  8 u16 len   wall-run length      10 u16 base  building ground y (+64 m)
 12 u16 top   wall top y (+64 m)   14 u16 height building height
 16 i8x3 normal                    19 u8  style | flags
 20 u8x3 tint (sRGB)               23 u8  seed
"""
import re
import numpy as np, shapely, mapbox_earcut as earcut
from PIL import ImageColor
from common import *

Q = 64.0; Y_OFF = 200.0; Y_BASE = 64.0
VT = np.dtype([("p", "<i2", 3), ("u", "<u2"), ("len", "<u2"), ("base", "<u2"), ("top", "<u2"), ("h", "<u2"), ("n", "i1", 3), ("style", "u1"), ("c", "u1", 3), ("seed", "u1")])
BRICK, BROWNSTONE, LIMESTONE, GLASS, CONCRETE, HIBRICK, STEEL, SIDING, INDUSTRIAL = range(9)
BLANK, ROOF, TRIM = 16, 32, 48
PALETTE = {
    BRICK: ["#7d4a3b", "#6f4337", "#8a5f4e", "#633a31", "#937060", "#84695a"], BROWNSTONE: ["#6b4636", "#7a5444", "#5e4034", "#836250"],
    LIMESTONE: ["#c9bda4", "#bdb29c", "#d3c9b4", "#b0a48e", "#a99c86"], GLASS: ["#6f8a99", "#5d7887", "#7f98a3", "#4c6470", "#8096a0", "#55707a"],
    CONCRETE: ["#a8a49a", "#b8b4ab", "#8f8c85", "#c4beb2"], HIBRICK: ["#94705c", "#a99480", "#7d574a", "#b5aa98", "#c6c0b4", "#734f43"],
    STEEL: ["#2e3336", "#3a3f42", "#26292c", "#4a4540"], SIDING: ["#c9c5b8", "#a9b3b8", "#b8ab93", "#d8d3c6", "#8d9a94", "#a88f7b"],
    INDUSTRIAL: ["#8d6a55", "#9a9488", "#7c5a49", "#a69c8b"]}
LANDMARK = {"Empire State Building": (LIMESTONE, "#c6bba6"), "Chrysler Building": (LIMESTONE, "#c2c0b8"), "30 Rockefeller Plaza": (LIMESTONE, "#c9bfaa"),
            "One World Trade Center": (GLASS, "#7e98a6"), "MetLife Building": (CONCRETE, "#b5ada0"), "Seagram Building": (STEEL, "#3a2f26")}


def rng_for(b):
    return np.random.default_rng(int(b["bin"] or 0) * 7 + int(abs(b["ring"][0, 0]) * 10))


def classify(b, attr, manhattan):
    """Facade style and tint. OSM tags win; otherwise a deterministic, BIN-seeded guess."""
    r = rng_for(b); a = attr.get(b["bin"], {}); h = b["h"]
    if a.get("name") in LANDMARK:
        s, c = LANDMARK[a["name"]]; return s, ImageColor.getrgb(c), r
    mat = a.get("building:material"); year = int(m[0]) if (m := re.search(r"\d{4}", a.get("start_date", ""))) else None
    kind = a.get("building", "")
    pick = lambda opts, w: int(r.choice(opts, p=np.array(w) / sum(w)))
    if mat == "brick": s = BRICK if h < 28 else HIBRICK
    elif mat == "glass": s = pick([GLASS, STEEL], [8, 2])
    elif mat in ("concrete", "plaster"): s = CONCRETE
    elif mat == "metal": s = STEEL
    elif mat in ("stone", "limestone", "sandstone"): s = LIMESTONE
    elif kind in ("industrial", "warehouse", "garage", "garages"): s = INDUSTRIAL
    elif not manhattan and h < 13: s = pick([SIDING, BRICK], [6, 4]) if b["area"] < 220 else pick([BRICK, INDUSTRIAL], [5, 5])
    elif year and year >= 1985 and h > 45: s = pick([GLASS, STEEL, CONCRETE, HIBRICK], [6, 1, 1.5, 1.5])
    elif year and year < 1940 and h > 28: s = pick([LIMESTONE, HIBRICK], [6, 4])
    elif h < 26: s = pick([BRICK, BROWNSTONE, LIMESTONE, INDUSTRIAL], [6, 1.6, 1.2, .8])
    elif h < 60: s = pick([HIBRICK, LIMESTONE, CONCRETE, GLASS], [4.5, 3.5, 1.2, .8])
    elif h < 120: s = pick([LIMESTONE, HIBRICK, GLASS, CONCRETE, STEEL], [3, 2.2, 2.8, 1, 1])
    else: s = pick([GLASS, LIMESTONE, STEEL, CONCRETE], [5.5, 2, 1.7, .8])
    try: c = ImageColor.getrgb(a["building:colour"].lower())[:3]; c = tuple(int(30 + v * .78) for v in c)
    except Exception: c = ImageColor.getrgb(PALETTE[s][r.integers(len(PALETTE[s]))])
    return s, tuple(int(np.clip(v * r.uniform(.93, 1.07), 0, 255)) for v in c), r


class Mesh:
    def __init__(self, cx, cz):
        self.cx, self.cz = cx, cz; self.v = []; self.i = []; self.n = 0; self.ni = 0

    def add(self, P, idx, normal, u, ln, base, top, h, style, tint, seed):
        """P [k,3] world. Other vertex attributes broadcast."""
        k = len(P); a = np.empty(k, VT)
        q = np.column_stack([P[:, 0] - self.cx, P[:, 1] - Y_OFF, P[:, 2] - self.cz]) * Q
        a["p"] = np.clip(np.rint(q), -32767, 32767); U = lambda x: np.clip(np.rint(np.asarray(x) * 64.0), 0, 65535)   # attributes are 1/64 m at every LOD
        a["u"] = U(u); a["len"] = U(ln); a["base"] = U(base + Y_BASE); a["top"] = U(np.asarray(top) + Y_BASE); a["h"] = U(h)
        a["n"] = np.rint(np.asarray(normal) * 127); a["style"] = style; a["c"] = tint; a["seed"] = seed
        idx = np.asarray(idx, np.uint32); self.v.append(a); self.i.append(idx + self.n); self.n += k; self.ni += len(idx)

    def quads(self, A, B, y0a, y0b, y1a, y1b, normal, u0, u1, **k):
        """Batch of quads; A/B [m,2] left/right ends (viewed from outside)."""
        m = len(A)
        if not m: return
        P = np.empty((m, 4, 3)); P[:, 0, 0::2] = A; P[:, 1, 0::2] = B; P[:, 2, 0::2] = B; P[:, 3, 0::2] = A
        P[:, 0, 1] = y0a; P[:, 1, 1] = y0b; P[:, 2, 1] = y1b; P[:, 3, 1] = y1a
        u = np.stack([u0, u1, u1, u0], 1).ravel() if np.ndim(u0) else 0
        rep = lambda x: np.repeat(x, 4, axis=0) if np.ndim(x) and len(np.atleast_1d(x)) == m else x
        k = {q: rep(np.asarray(v)) if q in ("ln", "top", "style") and np.ndim(v) else v for q, v in k.items()}
        idx = (np.arange(m)[:, None] * 4 + np.array([0, 1, 2, 0, 2, 3])).ravel()
        self.add(P.reshape(-1, 3), idx, np.repeat(normal, 4, axis=0), u, **k)

    def poly(self, P, normal, **k):
        """Planar polygon with arbitrary orientation, wound to face `normal`."""
        ax = np.argmax(np.abs(normal)); q = np.delete(P, ax, 1).astype(np.float64)
        t = np.asarray(earcut.triangulate_float64(q, np.array([len(q)], np.uint32)), np.uint32).reshape(-1, 3)
        if not len(t): return
        f = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]).sum(0)
        if np.dot(f, normal) < 0: t = t[:, ::-1]
        self.add(P, t.ravel(), normal, 0, 0, **k)

    def out(self):
        v = np.concatenate(self.v) if self.v else np.empty(0, VT); i = np.concatenate(self.i) if self.i else np.empty(0, np.uint32)
        return v, i


def newell(P):
    q = np.roll(P, -1, 0); n = np.array([((P[:, 1] - q[:, 1]) * (P[:, 2] + q[:, 2])).sum(), ((P[:, 2] - q[:, 2]) * (P[:, 0] + q[:, 0])).sum(), ((P[:, 0] - q[:, 0]) * (P[:, 1] + q[:, 1])).sum()])
    return n / (np.linalg.norm(n) + 1e-12)


def measure(b):
    b["top"] = float(max(r[:, 1].max() for r in b["roofs"])); b["h"] = max(b["top"] - b["gz"], 2.5)
    x, z = b["ring"][:, 0], b["ring"][:, 2]; b["area"] = abs(np.dot(x, np.roll(z, -1)) - np.dot(z, np.roll(x, -1))) / 2


def wall_runs(W):
    """Order each wall left->right as seen from outside and chain coplanar neighbours."""
    n = np.cross(W[:, 1] - W[:, 0], W[:, 3] - W[:, 0]); L = np.linalg.norm(n, axis=1); ok = L > 0.02
    W, n = W[ok], n[ok] / L[ok][:, None]
    d = np.column_stack([n[:, 2], -n[:, 0]])                       # up x n
    hz = np.hypot(*d.T); ok = hz > 0.5; W, n, d = W[ok], n[ok], d[ok] / hz[ok][:, None]
    s = np.einsum("nki,ni->nk", W[:, :, 0::2], d); m = s.mean(1, keepdims=True); right = s > m
    m_ = lambda mask, f, fill: f(np.where(mask, W[:, :, 1], fill), axis=1)
    ya0, ya1 = m_(~right, np.min, 1e9), m_(~right, np.max, -1e9); yb0, yb1 = m_(right, np.min, 1e9), m_(right, np.max, -1e9)
    r = np.arange(len(W)); A = W[r, s.argmin(1)][:, 0::2]; B = W[r, s.argmax(1)][:, 0::2]
    ln = np.hypot(*(B - A).T); ok = (ln > 0.05) & (ya1 - ya0 + yb1 - yb0 > 0.1)
    A, B, n, d, ln, ya0, ya1, yb0, yb1 = (v[ok] for v in (A, B, n, d, ln, ya0, ya1, yb0, yb1)); N = len(A)
    ka = [(round(float(a[0]) * 20), round(float(a[1]) * 20), round(float(t) * 5)) for a, t in zip(A, ya1)]
    kb = [(round(float(a[0]) * 20), round(float(a[1]) * 20), round(float(t) * 5)) for a, t in zip(B, yb1)]
    start = {k: i for i, k in enumerate(ka)}; nxt = [-1] * N; has = [False] * N
    for i in range(N):
        j = start.get(kb[i], -1)
        if j >= 0 and j != i and not has[j] and d[i] @ d[j] > 0.998: nxt[i] = j; has[j] = True
    u0 = np.zeros(N); run = ln.copy()
    for i in range(N):
        if has[i]: continue
        c = [i]
        while nxt[c[-1]] >= 0 and len(c) < N: c.append(nxt[c[-1]])
        t = 0.0
        for j in c: u0[j] = t; t += ln[j]
        run[c] = t
    return A, B, n, d, ln, ya0, ya1, yb0, yb1, u0, run


def emit(b, M, style, tint, r, ground_min, occupied, sockets, props):
    """Full-detail building. `occupied(xz, tops)` is true where a taller-than-most-of-the-wall neighbour covers the point."""
    seed = int(r.integers(256)); com = dict(base=b["gz"], h=b["h"], tint=tint, seed=seed)
    flat = {}
    for P in b["roofs"]:
        n = newell(P); n = n if n[1] >= 0 else -n
        if n[1] < 0.05: continue
        M.poly(P, n, top=float(P[:, 1].max()), style=ROOF + (0 if n[1] > .97 else 1 if style in (SIDING, BRICK) else 2), **com)
        if n[1] > .995: flat.setdefault(round(float(P[:, 1].mean()) * 5), []).append(P)
    if not len(b["walls"]): return
    A, B, n, d, ln, ya0, ya1, yb0, yb1, u0, run = wall_runs(b["walls"])
    if not len(A): return
    mid = (A + B) / 2; n2 = n[:, 0::2]
    party = occupied(mid + n2 * 0.9, np.minimum(ya1, yb1), b); st = np.where(party, style | BLANK, style)
    is_flat = np.array([abs(a - c) < .05 and (round(float(a) * 5) in flat or round(float(a) * 5) + 1 in flat or round(float(a) * 5) - 1 in flat) for a, c in zip(ya1, yb1)])
    par = is_flat & (b["h"] > 7) & (ln > .3) & (style != SIDING); ph = .55 if style in (GLASS, STEEL) else .95
    t1a, t1b = ya1 + par * ph, yb1 + par * ph
    # Ground-level walls are extended below grade so they never float above interpolated terrain.
    low = np.minimum(ya0, yb0) < b["gz"] + .6
    M.quads(A, B, np.where(low, np.minimum(ya0, ground_min - 1.5), ya0), np.where(low, np.minimum(yb0, ground_min - 1.5), yb0), t1a, t1b, n, u0, u0 + ln, ln=run, top=np.maximum(t1a, t1b), style=st, **com)
    if par.any():
        a, c, nn, t = A[par], B[par], n[par], t1a[par]; o = n2[par] * .3; k = dict(ln=0, style=TRIM, **com)
        M.quads(c - o, a - o, t - ph, t - ph, t, t, -nn, 0, 0, top=t, **k)
        M.quads(a, c, t, t, t, t, np.tile([0, 1., 0], (len(a), 1)), 0, 0, top=t, **k)
        M.v[-1]["p"].reshape(-1, 4, 3)[:, 2:, 0::2] -= np.rint(o * Q).astype(np.int16)[:, None]
    # Projecting cornice on older street-facing walls.
    co = par & ~party & (run > 4) & (style in (BRICK, BROWNSTONE, LIMESTONE)) & (t1a - b["gz"] < 45)
    if co.any():
        a, c, nn, t = A[co], B[co], n[co], t1a[co]; o = n2[co] * .45; k = dict(ln=0, style=TRIM + 1, top=t, **com); up = np.tile([0, 1., 0], (len(a), 1))
        M.quads(a + o, c + o, t - .7, t - .7, t - .05, t - .05, nn, 0, 0, **k)
        for y, s, w in ((t - .05, 1, 1), (t - .7, -1, 0)):
            M.quads(a + (o if w else 0), c + (o if w else 0), y, y, y, y, up * s, 0, 0, **k)
            q = M.v[-1]["p"].reshape(-1, 4, 3); q[:, 2:, 0::2] += (np.rint(o * Q).astype(np.int16) * (-1 if w else 1))[:, None]
    # Grapple sockets: only exposed, wide, sufficiently high walls. Kind 0 = roof edge, 1 = facade.
    ang = np.arctan2(n2[:, 0], n2[:, 1])
    for i in np.nonzero(~party & (ln > 2.5) & (np.minimum(ya1, yb1) - b["gz"] > 7))[0]:
        k = max(1, int(ln[i] // 9)); top = min(t1a[i], t1b[i]); ys = [top - .4]
        y = top - 14
        while y > max(ya0[i] + 2, b["gz"] + 11) and len(ys) < 24: ys.append(y); y -= 14
        for j in range(k):
            q = A[i] + (B[i] - A[i]) * ((j + .5) / k)
            for m, y in enumerate(ys): sockets.append((q[0], y, q[1], ang[i], 0 if m == 0 else 1))
    # Fire escapes on walk-ups.
    if style == BRICK and 11 < b["h"] < 27 and r.random() < .55:
        c = np.nonzero(~party & low & (ln > 5))[0]
        if len(c):
            i = c[np.argmax(ln[c])]; q = A[i] + (B[i] - A[i]) * .5
            for f in range(1, int((ya1[i] - b["gz"] - 4.4) // 3.3) + 1): props["fireescape"].append((q[0], b["gz"] + 4.4 + (f - 1) * 3.3, q[1], ang[i], 1))
    # Rooftop equipment on flat roofs.
    for lst in flat.values():
        for P in lst:
            g = shapely.Polygon(P[:, 0::2])
            if g.area < 45 or not g.is_valid: continue
            ins = g.buffer(-2.6)
            if ins.is_empty: continue
            y = float(P[:, 1].mean()); x0, z0, x1, z1 = ins.bounds; k = int(min(2 + g.area / 130, 9)); used = []
            want = []
            if style in (BRICK, HIBRICK, LIMESTONE, INDUSTRIAL) and 16 < y - b["gz"] < 110 and g.area > 90 and r.random() < .5: want.append("watertower")
            if g.area > 70: want.append("bulkhead")
            want += [str(r.choice(["hvac", "hvac", "vent", "vent", "duct", "antenna", "skylight"])) for _ in range(k)]
            for w in want:
                rad = {"watertower": 2.6, "bulkhead": 2.4, "hvac": 1.8, "duct": 2.0}.get(w, .8)
                for _ in range(6):
                    p = np.array([r.uniform(x0, x1), r.uniform(z0, z1)])
                    if shapely.contains_xy(ins, *p) and all(np.hypot(*(p - q)) > rad + s for q, s in used):
                        used.append((p, rad)); i = int(np.argmax(ln)); props[w].append((p[0], y, p[1], ang[i], r.uniform(.85, 1.2))); break


def emit_far(b, M, style, tint, r, ground_min):
    """Silhouette version: setbacks preserved for tall buildings, single prism otherwise."""
    com = dict(base=b["gz"], h=b["h"], tint=tint, seed=int(r.integers(256)))
    if b["h"] < 40:
        ar = np.array([max(abs(shapely.Polygon(P[:, 0::2]).area), .1) for P in b["roofs"]]); parts = [(b["ring"], float(np.average([P[:, 1].mean() for P in b["roofs"]], weights=ar)))]
    else: parts = [(P, float(P[:, 1].mean())) for P in b["roofs"] if shapely.Polygon(P[:, 0::2]).area > .06 * b["area"]]
    for P, y in parts:
        g = shapely.Polygon(P[:, 0::2]).simplify(1.6)
        if g.is_empty or not g.is_valid or g.geom_type != "Polygon" or g.area < 8: continue
        c = np.array(shapely.geometry.polygon.orient(g, 1).exterior.coords)[:-1]
        if len(c) < 3: continue
        M.poly(np.column_stack([c[:, 0], np.full(len(c), y), c[:, 1]]), np.array([0, 1., 0]), top=y, style=ROOF, **com)
        # Positive area in (x,z) means the ring runs clockwise seen from +Y; reverse for outward walls.
        a, e = np.roll(c, -1, 0), c; dv = e - a; ln = np.hypot(*dv.T); ok = ln > .05; a, e, dv, ln = a[ok], e[ok], dv[ok], ln[ok]; dv = dv / ln[:, None]
        nn = np.column_stack([-dv[:, 1], np.zeros(len(a)), dv[:, 0]]); z = np.zeros(len(a))
        M.quads(a, e, z + ground_min - 2, z + ground_min - 2, z + y, z + y, nn, z, ln, ln=ln, top=z + y, style=np.full(len(a), style), **com)
