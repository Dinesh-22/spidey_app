/**
 * Ground elevation interpolated from building base heights: no elevation model is among the inputs, so this is a declared
 * approximation. Multi-scale normalised convolution, fine where buildings are dense and smooth across parks.
 */
const CELL = 16, X0 = -26000, Z0 = -21000 - 8, N = 3300;
function blur(a: Float32Array, n: number, sigma: number) {
  const r = Math.ceil(sigma * 3), k = new Float32Array(r * 2 + 1); let s = 0; for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma)); for (let i = 0; i < k.length; i++) k[i] /= s;
  const t = new Float32Array(n * n), o = new Float32Array(n * n), row = new Float32Array(n);
  for (let j = 0; j < n; j++) { row.fill(0); let any = false; for (let i = 0; i < n; i++) { const v = a[j * n + i]; if (!v) continue; any = true; for (let q = Math.max(0, i - r), e = Math.min(n - 1, i + r); q <= e; q++) row[q] += v * k[q - i + r]; } if (any) t.set(row, j * n); }
  for (let j = 0; j < n; j++) for (let q = Math.max(0, j - r), e = Math.min(n - 1, j + r); q <= e; q++) { const w = k[q - j + r]; for (let i = 0, u = j * n, v = q * n; i < n; i++) o[v + i] += t[u + i] * w; }
  return o;
}
function shrink(a: Float32Array, f: number) { const m = Math.ceil(N / f), o = new Float32Array(m * m); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) o[Math.floor(j / f) * m + Math.floor(i / f)] += a[j * N + i] / (f * f); return { o, m }; }

export class Terrain {
  private h = new Float32Array(N * N).fill(3);
  /** Base points as x, z, elevation. */
  constructor(p: number[]) {
    const s = new Float32Array(N * N), w = new Float32Array(N * N); for (let i = 0; i < p.length; i += 3) { if (!(p[i + 2] > -3 && p[i + 2] < 130)) continue; const x = Math.floor((p[i] - X0) / CELL), z = Math.floor((p[i + 1] - Z0) / CELL); if (x < 0 || z < 0 || x >= N || z >= N) continue; s[z * N + x] += p[i + 2]; w[z * N + x]++; }
    for (const [sig, f] of [[120, 12], [40, 6], [14, 2], [5, 1], [2, 1]]) {
      const a = shrink(s, f), b = shrink(w, f), S = blur(a.o, a.m, sig / f), W = blur(b.o, b.m, sig / f), k = 0.6 / (2 * Math.PI * sig * sig), m = a.m, h = this.h;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = Math.min(m - 1.001, Math.max(0, (i + 0.5) / f - 0.5)), v = Math.min(m - 1.001, Math.max(0, (j + 0.5) / f - 0.5)), c = Math.floor(u), d = Math.floor(v), e = u - c, g = v - d, o = d * m + c, mix = (q: Float32Array) => (q[o] * (1 - e) + q[o + 1] * e) * (1 - g) + (q[o + m] * (1 - e) + q[o + m + 1] * e) * g, ww = mix(W), t = ww / (ww + k); h[j * N + i] = h[j * N + i] * (1 - t) + (t * mix(S)) / Math.max(ww, 1e-9); }
    }
    for (let i = 0; i < N * N; i++) this.h[i] = Math.max(this.h[i], 1.2);
  }
  at(x: number, z: number) { const u = Math.min(N - 1.001, Math.max(0, (x - X0) / CELL - 0.5)), v = Math.min(N - 1.001, Math.max(0, (z - Z0) / CELL - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * N + i, h = this.h; return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + N] * (1 - a) + h[o + N + 1] * a) * b; }
}
