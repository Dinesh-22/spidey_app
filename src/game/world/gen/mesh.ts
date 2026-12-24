import { STRIDE, Y_BASE, Y_OFF } from '../format';

/** Attributes shared by every vertex of one building. Metres; `tint` is sRGB 0-255. */
export interface Look { base: number; h: number; tint: readonly [number, number, number]; seed: number }
const u16 = (v: number) => (v <= 0 ? 0 : v >= 65535 ? 65535 : Math.round(v)), i16 = (v: number) => (v <= -32767 ? -32767 : v >= 32767 ? 32767 : Math.round(v));

/**
 * Growable quantised mesh, 24 bytes a vertex (bound by render/facade.ts). Lengths are 1/64 m; positions 1/q m.
 *  0 i16x3 position (tile-centre relative, y minus Y_OFF)   6 u16 u     along-wall      8 u16 wall-run length
 * 10 u16 base  12 u16 wall top  14 u16 building height     16 i8x3 normal  19 u8 style  20 u8x3 tint  23 u8 seed
 */
export class Mesh {
  n = 0; ni = 0; maxTop = -Infinity;
  private buf = new ArrayBuffer(STRIDE * 4096); private s = new Int16Array(this.buf); private u = new Uint16Array(this.buf); private b = new Uint8Array(this.buf); private c = new Int8Array(this.buf); private idx = new Uint32Array(8192);
  constructor(readonly cx: number, readonly cz: number, readonly q: number) {}

  private room(v: number, i: number) {
    if ((this.n + v) * STRIDE > this.buf.byteLength) { const a = new ArrayBuffer(Math.max(this.buf.byteLength * 2, (this.n + v) * STRIDE)); new Uint8Array(a).set(this.b); this.buf = a; this.s = new Int16Array(a); this.u = new Uint16Array(a); this.b = new Uint8Array(a); this.c = new Int8Array(a); }
    if (this.ni + i > this.idx.length) { const a = new Uint32Array(Math.max(this.idx.length * 2, this.ni + i)); a.set(this.idx); this.idx = a; }
  }
  private vert(x: number, y: number, z: number, u: number, len: number, top: number, nx: number, ny: number, nz: number, style: number, k: Look) {
    const { s, b, c, q } = this, w = this.n * 12, o = this.n * 24; this.n++;
    s[w] = i16((x - this.cx) * q); s[w + 1] = i16((y - Y_OFF) * q); s[w + 2] = i16((z - this.cz) * q); const a = this.u;
    a[w + 3] = u16(u * 64); a[w + 4] = u16(len * 64); a[w + 5] = u16((k.base + Y_BASE) * 64); a[w + 6] = u16((top + Y_BASE) * 64); a[w + 7] = u16(k.h * 64);
    c[o + 16] = Math.round(nx * 127); c[o + 17] = Math.round(ny * 127); c[o + 18] = Math.round(nz * 127); b[o + 19] = style; b[o + 20] = k.tint[0]; b[o + 21] = k.tint[1]; b[o + 22] = k.tint[2]; b[o + 23] = k.seed;
    if (top > this.maxTop) this.maxTop = top;
  }
  /** Quad through four corners given counter-clockwise as seen from the normal's side. */
  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, u0: number, u1: number, len: number, top: number, style: number, k: Look) {
    this.room(4, 6); const n = this.n, i = this.idx, o = this.ni;
    this.vert(ax, ay, az, u0, len, top, nx, ny, nz, style, k); this.vert(bx, by, bz, u1, len, top, nx, ny, nz, style, k); this.vert(cx, cy, cz, u1, len, top, nx, ny, nz, style, k); this.vert(dx, dy, dz, u0, len, top, nx, ny, nz, style, k);
    i[o] = n; i[o + 1] = n + 1; i[o + 2] = n + 2; i[o + 3] = n; i[o + 4] = n + 2; i[o + 5] = n + 3; this.ni += 6;
  }
  /** Vertical wall from A to B, left to right as seen from outside. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, nx: number, nz: number, u0: number, u1: number, len: number, top: number, style: number, k: Look) {
    this.quad(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az, nx, 0, nz, u0, u1, len, top, style, k);
  }
  /** Horizontal polygon facing up. `tri` indexes the ring's vertices. */
  flat(p: ArrayLike<number>, y: number, tri: number[], style: number, k: Look) {
    if (!tri.length) return; this.room(p.length / 2, tri.length); const n = this.n; let up = 0;
    for (let t = 0; t < tri.length; t += 3) { const a = tri[t] * 2, b = tri[t + 1] * 2, c = tri[t + 2] * 2; up += (p[b + 1] - p[a + 1]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 1] - p[a + 1]); }
    for (let i = 0; i < p.length; i += 2) this.vert(p[i], y, p[i + 1], 0, 0, y, 0, 1, 0, style, k);
    for (let t = 0; t < tri.length; t += 3) { this.idx[this.ni++] = n + tri[t]; this.idx[this.ni++] = n + tri[t + (up < 0 ? 2 : 1)]; this.idx[this.ni++] = n + tri[t + (up < 0 ? 1 : 2)]; }
  }
  finish() { return { vert: this.buf.slice(0, this.n * STRIDE), idx: this.n > 65535 ? this.idx.slice(0, this.ni) : Uint16Array.from(this.idx.subarray(0, this.ni)), u32: this.n > 65535 }; }
}
