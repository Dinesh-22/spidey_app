/**
 * Over-water bridges from packed centrelines: decks, parapets, piers and, on long spans, generic towers, cables and hangers.
 * OSM has no deck elevations: clearance is a declared fallback (9 % of the crossing, 8-42 m), resolved by tools/city-pack.
 */
import { Style, type SocketPoint } from './buildings';
import type { Look, Mesh } from './mesh';
import type { Deck, Source } from './pack';

type V = [number, number, number];
const TILE = 256, STEP = 12;
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V, b: V): V => add(a, b, -1), scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k], neg = (a: V) => scale(a, -1);
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V) => scale(a, 1 / Math.max(Math.hypot(...a), 1e-6));
const interp = (v: number, xs: ArrayLike<number>, ys: ArrayLike<number>) => { if (v <= xs[0]) return ys[0]; let i = 1; while (i < xs.length - 1 && xs[i] < v) i++; return v >= xs[xs.length - 1] ? ys[xs.length - 1] : ys[i - 1] + ((ys[i] - ys[i - 1]) * (v - xs[i - 1])) / (xs[i] - xs[i - 1] || 1); };

/** Quads as 15 floats (four corners, normal) plus style, and sockets, bucketed by the 256 m tile holding their centre. */
export class BridgeParts {
  quads = new Map<string, { p: number[]; style: Style[] }>(); sockets = new Map<string, SocketPoint[]>();
  quad(p: V[], n: V, style: Style) {
    const f = cross(sub(p[1], p[0]), sub(p[2], p[0])), q = dot(f, n) < 0 ? [p[3], p[2], p[1], p[0]] : p, u = unit(n), k = `${Math.floor((p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4 / TILE)}_${Math.floor((p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4 / TILE)}`;
    let b = this.quads.get(k); if (!b) this.quads.set(k, (b = { p: [], style: [] })); for (const v of q) b.p.push(...v); b.p.push(...u); b.style.push(style);
  }
  /** Box beam from A to B, half width `hw` along `side`, half height `hh` along `up`. */
  beam(A: V, B: V, side: V, up: V, hw: number, hh: number, ends = false) {
    const s = scale(side, hw), u = scale(up, hh);
    for (const [a, b, n] of [[s, u, side], [neg(s), u, neg(side)], [u, s, up], [neg(u), s, neg(up)]] as [V, V, V][]) this.quad([sub(add(A, a), b), sub(add(B, a), b), add(add(B, a), b), add(add(A, a), b)], n, Style.Trim);
    if (ends) for (const [c, d] of [[A, sub(A, B)], [B, sub(B, A)]] as [V, V][]) this.quad([sub(sub(c, s), u), sub(add(c, s), u), add(add(c, s), u), add(sub(c, s), u)], d, Style.Trim);
  }
  anchor(p: V, side: V, edge: 0 | 1) { const k = `${Math.floor(p[0] / TILE)}_${Math.floor(p[2] / TILE)}`; let l = this.sockets.get(k); if (!l) this.sockets.set(k, (l = [])); l.push([p[0], p[1], p[2], Math.atan2(side[0], side[2]), edge]); }
}

function deck({ width, w0, w1, p, y, g }: Deck, out: BridgeParts) {
  const n = y.length, W = w1 - w0, D = Math.min(42, Math.max(8, W * 0.09)), h = width / 2 + 1.2, UP: V = [0, 1, 0], s = new Float64Array(n), C: V[] = [], S: V[] = [], F: V[] = [];
  for (let i = 0; i < n; i++) { if (i) s[i] = s[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); C.push([p[i * 2], y[i], p[i * 2 + 1]]); const a = Math.max(0, i - 1) * 2, b = Math.min(n - 1, i + 1) * 2, t = unit([p[b] - p[a], 0, p[b + 1] - p[a + 1]]); F.push(t); S.push([-t[2], 0, t[0]]); }
  const L = s[n - 1], off = (i: number, k: number, dy = 0): V => [C[i][0] + S[i][0] * k, C[i][1] + dy, C[i][2] + S[i][2] * k];
  for (let i = 0; i < n - 1; i++) {
    const j = i + 1; out.quad([off(i, -h), off(j, -h), off(j, h), off(i, h)], UP, Style.Roof); out.quad([off(i, -h, -1.6), off(j, -h, -1.6), off(j, h, -1.6), off(i, h, -1.6)], [0, -1, 0], Style.Trim);
    for (const q of [1, -1]) { const e = h * q, k = (h - 0.35) * q, nn = scale(S[i], q); out.quad([off(i, e, -1.6), off(j, e, -1.6), off(j, e, 1.1), off(i, e, 1.1)], nn, Style.Trim); out.quad([off(i, k), off(j, k), off(j, k, 1.1), off(i, k, 1.1)], neg(nn), Style.Trim); out.quad([off(i, k, 1.1), off(j, k, 1.1), off(j, e, 1.1), off(i, e, 1.1)], UP, Style.Trim); }
  }
  for (const q of [1, -1]) for (let j = 1; j < n - 1; j += 2) if (y[j] - g[j] > 9) out.anchor(off(j, h * q, -0.6), scale(S[j], q), 1);
  // Piers wherever the deck is high, except under a suspended main span.
  const long = W > 330, m0 = w0 + W * 0.2, m1 = w0 + W * 0.8;
  for (let j = 2; j < n - 2; j += 4) if (y[j] - g[j] > 5 && !(long && s[j] > m0 - 30 && s[j] < m1 + 30)) out.beam([C[j][0], Math.min(g[j], 0) - 3, C[j][2]], off(j, 0, -1.6), S[j], F[j], width * 0.3, 1.3);
  if (!long) return;
  const span = m1 - m0, H = D + Math.max(24, span * 0.1), X = C.map((c) => c[0]), Z = C.map((c) => c[2]), top = (v: number) => interp(v, s, y), base = top((m0 + m1) / 2) - D;
  const sideAt = (v: number): V => unit([interp(v, s, S.map((q) => q[0])), 0, interp(v, s, S.map((q) => q[2]))]);
  for (const v of [m0, m1]) {
    const c: V = [interp(v, s, X), 0, interp(v, s, Z)], sd = sideAt(v), fw: V = [sd[2], 0, -sd[0]];
    for (const q of [1, -1]) { const f = add(c, sd, (h + 2.2) * q), o = scale(sd, q); out.beam(add(f, [0, -4, 0]), add(f, [0, base + H + 2, 0]), sd, fw, 1.9, 2.8, true); out.anchor(add(add(f, o, 1.9), [0, base + H, 0]), o, 0); out.anchor(add(add(f, o, 1.9), [0, base + (D + H) / 2, 0]), o, 1); }
    for (const yy of [base + H - 3, top(v) - 4, base + D + (H - D) * 0.5]) out.beam(add(add(c, sd, -(h + 0.4)), [0, yy, 0]), add(add(c, sd, h + 0.4), [0, yy, 0]), UP, fw, 1.6, 1.6);
  }
  // Main cables: a parabola between the towers, straight back-stays down to the deck.
  const e0 = Math.max(0, m0 - span * 0.45), e1 = Math.min(L, m1 + span * 0.45), m = Math.max(4, Math.floor((e1 - e0) / STEP)) + 1, low = base + D + 3, cab: { x: number; y: number; z: number; dy: number; s: V }[] = [];
  for (let i = 0; i < m; i++) { const v = e0 + ((e1 - e0) * i) / (m - 1), u = (v - (m0 + m1) / 2) / (span / 2), cy = v < m0 ? interp(v, [e0, m0], [top(e0) + 1, base + H]) : v > m1 ? interp(v, [m1, e1], [base + H, top(e1) + 1]) : low + (base + H - low) * u * u; cab.push({ x: interp(v, s, X), y: cy, z: interp(v, s, Z), dy: top(v), s: sideAt(v) }); }
  for (const q of [1, -1]) {
    const pt = (c: (typeof cab)[0], yy = c.y): V => [c.x + c.s[0] * (h + 0.5) * q, yy, c.z + c.s[2] * (h + 0.5) * q]; let k = 0;
    for (let i = 0; i < m; i++) {
      const c = cab[i]; if (i < m - 1) { const a = pt(c), b = pt(cab[i + 1]); out.beam(a, b, c.s, unit(cross(c.s, sub(b, a))), 0.35, 0.35); }
      if (c.y - c.dy > 3) out.beam(pt(c, c.dy), pt(c), c.s, unit(cross(c.s, UP)), 0.09, 0.09);
      if (c.y - c.dy > 6 && k++ % 2 === 0) out.anchor(add(pt(c), c.s, 0.35 * q), scale(c.s, q), 1);
    }
  }
}

const cache = new WeakMap<Source, BridgeParts>();
export function bridgeParts(s: Source) { let b = cache.get(s); if (!b) { b = new BridgeParts(); for (const d of s.decks) deck(d, b); cache.set(s, b); } return b; }

const LOOK: Look = { base: 0, h: 30, tint: [112, 122, 130], seed: 7 };
export function emitBridges(s: Source, key: string, M: Mesh) {
  const b = bridgeParts(s).quads.get(key); if (!b) return;
  for (let i = 0; i < b.style.length; i++) { const q = b.p, o = i * 15; M.quad(q[o], q[o + 1], q[o + 2], q[o + 3], q[o + 4], q[o + 5], q[o + 6], q[o + 7], q[o + 8], q[o + 9], q[o + 10], q[o + 11], q[o + 12], q[o + 13], q[o + 14], 0, 0, 0, Math.max(q[o + 1], q[o + 4], q[o + 7], q[o + 10]), b.style[i], LOOK); }
}
