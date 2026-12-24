/** Small deterministic generator (mulberry32): the same seed gives the same street on every machine. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(n: number) { return Math.floor(this.next() * n); }
  /** Weighted choice from [value, weight] pairs. */
  pick(o: readonly (readonly [number, number])[]) { let t = 0; for (const p of o) t += p[1]; let r = this.next() * t; for (const p of o) if ((r -= p[1]) < 0) return p[0]; return o[o.length - 1][0]; }
}
export const hash2 = (a: number, b: number) => { let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b); h ^= h >>> 15; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 13)) >>> 0; };
