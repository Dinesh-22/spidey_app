"""Over-water bridges from OSM centrelines: decks, parapets and, on long spans, original towers, cables and hangers.

OSM has no deck elevations. Clearance is a declared fallback: 9 % of the water crossing, clamped to 8-42 m, reached at
no more than about 5 % grade from the terrain at both ends. Tower and cable shapes are generic, not models of real bridges.
"""
from collections import defaultdict
import numpy as np, shapely
from shapely.geometry import LineString
from shapely.ops import linemerge
from common import TILE

STEP, TRIM, ROOF = 12.0, 48, 32


def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)


class Out:
    def __init__(self): self.q = defaultdict(list); self.sock = defaultdict(list)

    def quad(self, P, n, style):
        """P [m,4,3], n [m,3]; winding is fixed to face n. Pieces go to the tile holding their centre."""
        f = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); flip = (f * n).sum(1) < 0; P = P.copy(); P[flip] = P[flip][:, ::-1]
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6); t = np.floor(P.mean(1)[:, [0, 2]] / TILE).astype(int)
        for k in np.unique(t, axis=0): m = (t == k).all(1); self.q[tuple(int(v) for v in k)].append((P[m], n[m], style))

    def beam(self, A, B, side, up, hw, hh, style=TRIM, ends=False):
        """Box beams from A to B [m,3] with half width hw along `side` and half height hh along `up`."""
        s, u = side * hw, up * hh
        for a, b, n in ((s, u, side), (-s, u, -side), (u, s, up), (-u, s, -up)): self.quad(np.stack([A + a - b, B + a - b, B + a + b, A + a + b], 1), n, style)
        if ends:
            for C, d in ((A, A - B), (B, B - A)): self.quad(np.stack([C - s - u, C + s - u, C + s + u, C - s + u], 1), d, style)

    def anchor(self, p, side, edge=0):
        for q, s in zip(p, side): self.sock[int(q[0] // TILE), int(q[2] // TILE)].append((q[0], q[1], q[2], float(np.arctan2(s[0], s[2])), edge))


def one(line, width, sea, height, out):
    L = line.length; n = max(2, int(np.ceil(L / STEP)) + 1); s = np.linspace(0, L, n); c = np.array([line.interpolate(v).coords[0] for v in s]); wet = shapely.intersects_xy(sea, c[:, 0], c[:, 1])
    if wet.sum() * STEP < 40: return False
    k = np.nonzero(wet)[0]; w0, w1 = s[k[0]], s[k[-1]]; W = w1 - w0; D = float(np.clip(W * .09, 8, 42)); R = min(D / .05, L * .42); g = height(c[:, 0], c[:, 1])
    a = max(0, w0 - R); b = min(L, w1 + R); y = np.interp(s, [0, L], [g[0], g[-1]]) + D * np.minimum(smooth((s - a) / R), smooth((b - s) / R)); y = np.where(wet, y, np.maximum(y, g + .05))
    C = np.column_stack([c[:, 0], y, c[:, 1]]); t = np.gradient(c, axis=0); t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6); S = np.column_stack([-t[:, 1], np.zeros(n), t[:, 0]]); up = np.tile([0, 1., 0], (n - 1, 1)); h = width / 2 + 1.2
    A, B, sa, sb = C[:-1], C[1:], S[:-1], S[1:]; dn = np.array([0, -1.6, 0])
    out.quad(np.stack([A - sa * h, B - sb * h, B + sb * h, A + sa * h], 1), up, ROOF); out.quad(np.stack([A - sa * h, B - sb * h, B + sb * h, A + sa * h], 1) + dn, -up, TRIM)
    for g_ in (1, -1):
        e0, e1 = A + sa * h * g_, B + sb * h * g_; i0, i1 = A + sa * (h - .35) * g_, B + sb * (h - .35) * g_; r = np.array([0, 1.1, 0]); nn = sa * g_
        out.quad(np.stack([e0 + dn, e1 + dn, e1 + r, e0 + r], 1), nn, TRIM); out.quad(np.stack([i0, i1, i1 + r, i0 + r], 1), -nn, TRIM); out.quad(np.stack([i0 + r, i1 + r, e1 + r, e0 + r], 1), up, TRIM)
        j = np.arange(1, n - 1, 2); j = j[y[j] - g[j] > 9]; out.anchor(C[j] + S[j] * h * g_ + [0, -.6, 0], S[j] * g_, 1)
    # Piers wherever the deck is high, except the main span of a suspension bridge.
    long = W > 330; m0, m1 = w0 + W * .2, w0 + W * .8
    j = np.arange(2, n - 2, 4); j = j[(y[j] - g[j] > 5) & ~(long & (s[j] > m0 - 30) & (s[j] < m1 + 30))]
    if len(j): out.beam(np.column_stack([c[j, 0], np.minimum(g[j], 0) - 3, c[j, 1]]), C[j] + [0, -1.6, 0], S[j], np.column_stack([t[j, 0], np.zeros(len(j)), t[j, 1]]), width * .3, 1.3)
    if not long: return True
    span = m1 - m0; H = D + max(24, span * .1); top = lambda v: np.interp(v, s, y); at = lambda v: (np.array([np.interp(v, s, c[:, 0]), 0, np.interp(v, s, c[:, 1])]), S[int(np.argmin(abs(s - v)))])
    base = float(np.interp((m0 + m1) / 2, s, y)) - D
    for v in (m0, m1):
        p, sd = at(v); fw = np.array([[sd[2], 0, -sd[0]]]); sd = sd[None]
        for g_ in (1, -1): q = p + sd * (h + 2.2) * g_; out.beam(q + [0, -4, 0], q + [0, base + H + 2, 0], sd, fw, 1.9, 2.8, ends=True); out.anchor(q + sd * 1.9 * g_ + [0, base + H, 0], sd * g_, 0); out.anchor(q + sd * 1.9 * g_ + [0, base + (D + H) / 2, 0], sd * g_, 1)
        for yy in (base + H - 3, top(v) - 4, base + D + (H - D) * .5): out.beam(p + sd * -(h + .4) + [0, yy, 0], p + sd * (h + .4) + [0, yy, 0], np.array([[0, 1., 0]]), fw, 1.6, 1.6)
    # Main cables: parabola between towers, straight back-stays to the deck.
    e0, e1 = max(0, m0 - span * .45), min(L, m1 + span * .45); v = np.linspace(e0, e1, max(4, int((e1 - e0) / STEP)) + 1); mid = (v >= m0) & (v <= m1); u = (v - (m0 + m1) / 2) / (span / 2); lowy = base + D + 3
    cy = np.where(mid, lowy + (base + H - lowy) * u * u, np.where(v < m0, np.interp(v, [e0, m0], [top(e0) + 1, base + H]), np.interp(v, [m1, e1], [base + H, top(e1) + 1])))
    cx = np.column_stack([np.interp(v, s, c[:, 0]), cy, np.interp(v, s, c[:, 1])]); ss = np.column_stack([np.interp(v, s, S[:, i]) for i in range(3)])
    for g_ in (1, -1):
        q = cx + ss * (h + .5) * g_; d = q[1:] - q[:-1]; nu = np.cross(ss[:-1], d); nu /= np.maximum(np.linalg.norm(nu, axis=1, keepdims=True), 1e-6); out.beam(q[:-1], q[1:], ss[:-1], nu, .35, .35)
        dy = top(v); w = np.nonzero(cy - dy > 3)[0]
        if len(w): lo = q[w].copy(); lo[:, 1] = dy[w]; out.beam(lo, q[w], ss[w], np.cross(ss[w], np.tile([0, 1., 0], (len(w), 1))), .09, .09)
        w = np.nonzero(cy - dy > 6)[0][::2]; out.anchor(q[w] + ss[w] * .35 * g_, ss[w] * g_, 1)
    return True


def build(drive, sea, height):
    groups = defaultdict(list)
    for i, d in enumerate(drive):
        if d["bridge"] and "Lower Level" not in d["name"]: groups[d["name"] or f"?{i}"].append(d)
    out = Out(); shapely.prepare(sea); count = 0
    for name, ds in groups.items():
        ls = [LineString(d["xz"]) for d in ds]
        if not any(l.intersects(sea) for l in ls): continue
        m = linemerge(ls) if len(ls) > 1 else ls[0]; w = float(np.median([d["w"] for d in ds]))
        for l in ([m] if m.geom_type == "LineString" else m.geoms): count += one(l, w, sea, height, out)
    print(f"bridges: {count} decks, {sum(len(q[0]) for v in out.q.values() for q in v)} quads, {sum(map(len, out.sock.values()))} sockets", flush=True); return out


def emit(out, key, M, tint):
    """Adds this tile's bridge pieces to a building mesh."""
    for P, n, style in out.q.get(key, []):
        m = len(P); idx = (np.arange(m)[:, None] * 4 + np.array([0, 1, 2, 0, 2, 3])).ravel(); top = np.repeat(P[:, :, 1].max(1), 4)
        M.add(P.reshape(-1, 3), idx, np.repeat(n, 4, axis=0), 0, 0, base=0.0, top=top, h=30.0, style=style, tint=tint, seed=7)
