import type { Line } from './pack';

/**
 * Signed distance raster, positive inside, clamped to +-clamp. Exact outside a union of shapes and near every edge;
 * deep inside overlaps it is a lower bound, which is all the ground shader and placement rules need.
 */
export class Field {
  readonly d: Float32Array;
  /** (x0, z0) is the centre of texel 0. */
  constructor(readonly x0: number, readonly z0: number, readonly n: number, readonly tex: number, readonly clamp: number) { this.d = new Float32Array(n * n).fill(-clamp); }

  /** Union with a round-capped polyline of the given half width. */
  stroke(p: Line, hw: number) {
    const { x0, z0, n, tex, clamp, d } = this, r = hw + clamp;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k] - x0, az = p[k + 1] - z0, bx = p[k + 2] - x0, bz = p[k + 3] - z0, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9, l = Math.sqrt(l2);
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - r) / tex)), j1 = Math.min(n - 1, Math.floor((Math.max(az, bz) + r) / tex)), i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - r) / tex)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) + r) / tex));
      for (let j = j0; j <= j1; j++) {
        const pz = j * tex - az;
        // Only the part of the row inside the slab around the segment can be within reach.
        let a = i0, b = i1; if (Math.abs(dz) > 1e-6) { const m = (dx * pz) / dz, h = (r * l) / Math.abs(dz); a = Math.max(a, Math.ceil((ax + m - h) / tex)); b = Math.min(b, Math.floor((ax + m + h) / tex)); }
        for (let i = a; i <= b; i++) { const px = i * tex - ax, t = Math.min(1, Math.max(0, (px * dx + pz * dz) / l2)), ex = px - dx * t, ez = pz - dz * t, v = hw - Math.sqrt(ex * ex + ez * ez), o = j * n + i; if (v > d[o]) d[o] = v > clamp ? clamp : v; }
      }
    }
  }

  /** Union with an even-odd polygon made of any number of rings. */
  polygon(rings: Line[], invert = false) {
    const { x0, z0, n, tex, clamp, d } = this; let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const r of rings) for (let k = 0; k < r.length; k += 2) { bx0 = Math.min(bx0, r[k]); bx1 = Math.max(bx1, r[k]); bz0 = Math.min(bz0, r[k + 1]); bz1 = Math.max(bz1, r[k + 1]); }
    const all = invert, i0 = all ? 0 : Math.max(0, Math.ceil((bx0 - clamp - x0) / tex)), i1 = all ? n - 1 : Math.min(n - 1, Math.floor((bx1 + clamp - x0) / tex)), j0 = all ? 0 : Math.max(0, Math.ceil((bz0 - clamp - z0) / tex)), j1 = all ? n - 1 : Math.min(n - 1, Math.floor((bz1 + clamp - z0) / tex));
    if (i0 > i1 || j0 > j1) return;
    const w = i1 - i0 + 1, h = j1 - j0 + 1, q = new Float32Array(w * h).fill(clamp * clamp), X: number[][] = Array.from({ length: h }, () => []);
    for (const r of rings) for (let k = 0, m = r.length - 2; k < r.length; m = k, k += 2) {
      const ax = r[m] - x0, az = r[m + 1] - z0, bx = r[k] - x0, bz = r[k + 1] - z0, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; if (l2 < 1e-9) continue;
      if (dz) for (let j = Math.max(j0, Math.ceil(Math.min(az, bz) / tex)), e = Math.min(j1, Math.ceil(Math.max(az, bz) / tex) - 1); j <= e; j++) X[j - j0].push(ax + (dx * (j * tex - az)) / dz);
      const a0 = Math.max(i0, Math.ceil((Math.min(ax, bx) - clamp) / tex)), a1 = Math.min(i1, Math.floor((Math.max(ax, bx) + clamp) / tex)); if (a0 > a1) continue; const l = Math.sqrt(l2);
      for (let j = Math.max(j0, Math.ceil((Math.min(az, bz) - clamp) / tex)), e = Math.min(j1, Math.floor((Math.max(az, bz) + clamp) / tex)); j <= e; j++) {
        const pz = j * tex - az; let a = a0, b = a1; if (Math.abs(dz) > 1e-6) { const c = (dx * pz) / dz, s = (clamp * l) / Math.abs(dz); a = Math.max(a, Math.ceil((ax + c - s) / tex)); b = Math.min(b, Math.floor((ax + c + s) / tex)); }
        for (let i = a, o = (j - j0) * w + a - i0; i <= b; i++, o++) { const px = i * tex - ax, t = Math.min(1, Math.max(0, (px * dx + pz * dz) / l2)), ex = px - dx * t, ez = pz - dz * t, v = ex * ex + ez * ez; if (v < q[o]) q[o] = v; }
      }
    }
    for (let j = 0; j < h; j++) {
      const c = X[j].sort((a, b) => a - b); let k = 0, inside = invert;
      for (let i = 0; i < w; i++) { const px = (i + i0) * tex; while (k < c.length && c[k] <= px) { inside = !inside; k++; } const s = Math.sqrt(q[j * w + i]), v = inside ? s : -s, o = (j + j0) * n + i + i0; if (v > d[o]) d[o] = v; }
    }
  }

  /** Nearest texel. */
  at(x: number, z: number) { const c = (v: number) => Math.min(this.n - 1, Math.max(0, Math.round(v / this.tex))); return this.d[c(z - this.z0) * this.n + c(x - this.x0)]; }
  smooth(x: number, z: number) {
    const m = this.n - 1.001, fx = Math.min(m, Math.max(0, (x - this.x0) / this.tex)), fz = Math.min(m, Math.max(0, (z - this.z0) / this.tex)), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * this.n + i, d = this.d;
    return (d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + this.n] * (1 - a) + d[o + this.n + 1] * a) * b;
  }
}

/** Even-odd containment; `p` is a ring of x, z pairs. */
export function contains(p: Line, x: number, z: number) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }
/** Distance from a point to a ring's outline. */
export function edgeDistance(p: Line, x: number, z: number) { let m = Infinity; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = Math.min(1, Math.max(0, ((x - p[j]) * dx + (z - p[j + 1]) * dz) / (dx * dx + dz * dz || 1e-9))), ex = x - p[j] - dx * t, ez = z - p[j + 1] - dz * t, v = ex * ex + ez * ez; if (v < m) m = v; } return Math.sqrt(m); }
