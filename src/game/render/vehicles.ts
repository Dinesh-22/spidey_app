import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, LatheGeometry, MeshStandardMaterial, Vector2, Vector3, Vector4 } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { addLampLight, shared } from './env';
import { box, cyl, merge, part } from './parts';

export type VehicleKind = 'sedan' | 'suv' | 'taxi' | 'van' | 'bus';
export const VEHICLES: readonly VehicleKind[] = ['sedan', 'suv', 'taxi', 'van', 'bus'];
/** Codes in aGlow. Negative values pick a surface; lamps are switched per instance in vehicleMaterial. */
const PAINT = -1, GLASS = -2, HEAD = 10, TAIL = 11, LEFT = 12, RIGHT = 13, SIGN = 14;

/** Metres. Local +Z is forward, +X the driver's side; `top` is the height of the lower body along z, from the tail to the nose. */
interface Shape {
  L: number; W: number; H: number; sill: number; /** Height where the glass starts. */ belt: number; /** Wheel radius and the two axles. */ wheel: number; axles: [number, number];
  top: [number, number][]; /** Glasshouse: rear base, rear top, front top, front base. */ cab: [number, number, number, number]; /** Half width at the belt and at the roof. */ cabin: [number, number]; crown: number;
  /** Side panes as [from, to] along z at mid height. */ panes: [number, number][]; /** Door seams. */ seams: number[]; /** Slope of the nose and tail: how far the top edge sits back from the bumper. */ nose: number; tail: number; /** Front seat position. */ seat: number;
}
const sedan: Shape = { L: 4.7, W: 1.86, H: 1.44, sill: 0.24, belt: 0.93, wheel: 0.335, axles: [1.42, -1.36], top: [[-2.35, 0.94], [-1.6, 0.99], [0.95, 0.95], [1.7, 0.86], [2.35, 0.72]], cab: [-1.82, -0.98, 0.32, 1.16], cabin: [0.83, 0.6], crown: 0.06, panes: [[-1.32, -0.42], [-0.3, 0.72]], seams: [-1.05, -0.36, 0.86], nose: 0.24, tail: 0.12, seat: 0.05 };
const SHAPES: Record<VehicleKind, Shape> = {
  sedan, taxi: { ...sedan, L: 4.75, W: 1.88, H: 1.5, belt: 0.95, wheel: 0.34, cab: [-1.78, -1.05, 0.34, 1.14], cabin: [0.84, 0.63] },
  suv: { L: 4.8, W: 1.96, H: 1.76, sill: 0.33, belt: 1.09, wheel: 0.375, axles: [1.45, -1.42], top: [[-2.4, 1.1], [1.0, 1.1], [1.8, 1.04], [2.4, 0.92]], cab: [-2.3, -2.02, 0.42, 1.1], cabin: [0.885, 0.69], crown: 0.06, panes: [[-1.98, -1.36], [-1.24, -0.34], [-0.22, 0.7]], seams: [-1.12, -0.28, 0.9], nose: 0.16, tail: 0.07, seat: 0.05 },
  van: { L: 5.7, W: 2.05, H: 2.5, sill: 0.34, belt: 1.2, wheel: 0.36, axles: [1.95, -1.65], top: [[-2.85, 1.2], [1.9, 1.2], [2.3, 1.1], [2.85, 0.94]], cab: [-2.8, -2.76, 1.18, 2.02], cabin: [0.955, 0.86], crown: 0.05, panes: [[0.72, 1.56]], seams: [-0.72, 0.62, 1.66], nose: 0.16, tail: 0.02, seat: 0.95 },
  bus: { L: 11.8, W: 2.55, H: 3.1, sill: 0.34, belt: 1.24, wheel: 0.48, axles: [3.3, -3.0], top: [[-5.9, 1.25], [5.9, 1.25]], cab: [-5.84, -5.76, 5.66, 5.86], cabin: [1.24, 1.17], crown: 0.05, panes: [[-4.7, -3.2], [-3.08, -1.58], [-1.46, 0.04], [0.16, 1.66], [1.78, 3.28], [3.4, 4.3], [4.72, 5.6]], seams: [], nose: 0.03, tail: 0.02, seat: 4.75 },
};
/** Rows of the lower body: height fraction, how far in from the widest line, and share of the nose slope. */
const ROWS: [number, number, number][] = [[0, 0.06, 0.16], [0.14, 0.018, 0.02], [0.36, 0.0, 0], [0.62, 0.006, 0.14], [0.82, 0.03, 0.42], [0.95, 0.07, 0.72], [1, 0.13, 1]];

type P3 = [number, number, number];
/** Triangles that share welded, smooth normals; each keeps its own surface code. */
class Sheet {
  private p: number[] = []; private code: number[] = []; private col: Color[] = [];
  tri(a: P3, b: P3, c: P3, code: number, col: Color) { if ((a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) || (b[0] === c[0] && b[1] === c[1] && b[2] === c[2]) || (a[0] === c[0] && a[1] === c[1] && a[2] === c[2])) return; this.p.push(...a, ...b, ...c); this.code.push(code); this.col.push(col); }
  quad(a: P3, b: P3, c: P3, d: P3, code: number, col: Color) { this.tri(a, b, c, code, col); this.tri(a, c, d, code, col); }
  /** The quad on the driver's side and its mirror image. */
  both(a: P3, b: P3, c: P3, d: P3, code: number, col: Color) { const m = (v: P3): P3 => [-v[0], v[1], v[2]]; this.quad(a, b, c, d, code, col); this.quad(m(a), m(d), m(c), m(b), code, col); }
  build(): BufferGeometry {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); const w = mergeVertices(g, 2e-3); w.computeVertexNormals(); const f = w.toNonIndexed(), n = this.code.length, c = new Float32Array(n * 9), e = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const q = this.col[i]; c.set([q.r, q.g, q.b], (i * 3 + k) * 3); e[i * 3 + k] = this.code[i]; } f.setAttribute('color', new BufferAttribute(c, 3)); f.setAttribute('aGlow', new BufferAttribute(e, 1)); return f;
  }
}
const WHITE = new Color('#ffffff'), TRIM = new Color('#14171a'), GLASS_TINT = new Color('#253846'), ARCH = 0.065;

function curve(points: [number, number][], z: number): number { let i = 0; while (i < points.length - 2 && z > points[i + 1][0]) i++; const [a, b] = [points[i], points[i + 1]], k = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k) * 0.5 + (b[1] - a[1]) * k * 0.5; }

/** Half outline of the body seen from above, tail centre to nose centre: x, z, and the outward direction. */
function outline(s: Shape, low = false) {
  const h = s.L / 2, w = s.W / 2, big = s.L > 8, rx = big ? 0.2 : w * 0.46, rz = big ? 0.16 : 0.3, o: { x: number; z: number }[] = [], bow = big ? 0.02 : 0.05;
  for (const x of [0, 0.5, 1]) o.push({ x: x * (w - rx), z: -h + bow * x * x * 0.5 }); for (let i = 1; i < 5; i++) { const a = (i / 5) * Math.PI / 2; o.push({ x: w - rx + Math.sin(a) * rx, z: -h + bow * 0.5 + rz - Math.cos(a) * rz }); }
  const zs = new Set<number>([-h + bow * 0.5 + rz, h - bow - rz]), R = s.wheel + ARCH; for (const c of s.axles) for (let i = 0; i <= 8; i++) zs.add(c - Math.cos((i / 8) * Math.PI) * R); for (let i = 1; i < (big ? 9 : 5); i++) { const z = -h + (s.L * i) / (big ? 9 : 5); if (s.axles.every((c) => Math.abs(z - c) > R + 0.1)) zs.add(z); }
  for (const z of [...zs].sort((a, b) => a - b)) if (z >= -h + rz && z <= h - rz) o.push({ x: w * (big ? 1 : 1 - 0.035 * Math.max(0, (Math.abs(z) / h - 0.35) / 0.65) ** 2), z });
  const x1 = o[o.length - 1].x; for (let i = 1; i < 5; i++) { const a = (i / 5) * Math.PI / 2; o.push({ x: x1 - rx + Math.cos(a) * rx, z: h - bow - rz + Math.sin(a) * rz }); } for (const x of [1, 0.5, 0]) o.push({ x: x * (x1 - rx), z: h - bow * x * x });
  // The distant version keeps the corners and the arch ends only.
  return low ? o.filter((_, i) => i === 0 || i === o.length - 1 || i % 4 === 2) : o;
}

/** A lofted body with cut wheel arches, a raked glasshouse, trim and lamps. One mesh, so a kind costs one draw. */
export function carGeometry(kind: VehicleKind, moving = false, low = false): BufferGeometry {
  const s = SHAPES[kind], h = s.L / 2, w = s.W / 2, body = new Sheet(), ring = outline(s, low), rows = low ? [0, 3, 5, 6].map((i) => ROWS[i]) : ROWS, R = s.wheel + ARCH, big = kind === 'bus', parts: BufferGeometry[] = [], axles = new Map<BufferGeometry, number>();
  const sill = (z: number) => { let y = s.sill; if (!low) for (const c of s.axles) { const d = Math.abs(z - c); if (d < R) y = Math.max(y, s.wheel + Math.sqrt(R * R - d * d)); } return y; };
  /** Point on the body: i runs along the outline (fractions allowed), v up from the sill; `out` lifts it off the surface. */
  const at = (i: number, v: number, out = 0): P3 => {
    const a = ring[Math.floor(i)], b = ring[Math.min(ring.length - 1, Math.floor(i) + 1)], f = i - Math.floor(i), x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f; let r = 0; while (r < ROWS.length - 2 && v > ROWS[r + 1][0]) r++; const p = ROWS[r], q = ROWS[r + 1], k = (v - p[0]) / (q[0] - p[0]), inset = p[1] + (q[1] - p[1]) * k, slope = p[2] + (q[2] - p[2]) * k;
    const e = Math.abs(z) / h, end = Math.max(0, (e - 0.8) / 0.2) ** 2, zz = z - Math.sign(z) * end * slope * (z > 0 ? s.nose : s.tail), side = Math.max(0, 1 - Math.max(0, e - 0.9) * 4); const g0 = sill(z), y = g0 + (curve(s.top, z) - g0) * v, nx = Math.min(1, (x / w) ** 3), nz = Math.sign(z) * Math.sqrt(Math.max(0, 1 - nx * nx)) * (e > 0.86 ? 1 : 0); return [Math.max(0, x - inset * (big ? 0.35 : 1) * (0.5 + 0.5 * side) * Math.min(1, x / (w * 0.4))) + out * nx, y, zz + out * nz];
  };
  const n = ring.length, seam = kind === 'suv' || kind === 'van' ? 2 : 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < rows.length - 1; j++) { const v0 = rows[j][0], v1 = rows[j + 1][0], dark = !low && j < (Math.abs(ring[i].z) > h * 0.8 ? seam : 1) && !big; body.both(at(i, v0), at(i, v1), at(i + 1, v1), at(i + 1, v0), dark ? 0 : PAINT, dark ? TRIM : WHITE); }
    // Hood, deck and everything under the cabin: strips from the shoulder to a slightly raised centre line.
    const a = at(i, 1), b = at(i + 1, 1), up = (p: P3, k: number): P3 => [p[0] * k, p[1] + 0.045 * (1 - k * k) * Math.min(1, p[0] / (w * 0.7)), p[2]]; for (const [k0, k1] of low ? [[1, 0]] : [[1, 0.72], [0.72, 0.36], [0.36, 0]]) body.both(up(a, k0), up(a, k1), up(b, k1), up(b, k0), PAINT, WHITE);
  }
  parts.push(body.build(), glasshouse(s, kind, low));
  if (low) { for (const z of s.axles) for (const d of [1, -1]) parts.push(part(cyl(s.wheel, s.wheel, 0.2, 7), '#101112', 0, [d * (w - 0.09), s.wheel, z], [0, 0, Math.PI / 2])); if (kind === 'taxi') parts.push(part(box(0.78, 0.15, 0.2), '#ffedc4', moving ? SIGN : 0, [0, s.H, -0.32])); parts.push(part(box(w * 0.5, 0.14, 0.03), moving ? '#ff0f08' : '#a01510', moving ? TAIL : 0, [w * 0.62, s.top[0][1] - 0.2, -h + 0.03]), part(box(w * 0.5, 0.14, 0.03), moving ? '#ff0f08' : '#a01510', moving ? TAIL : 0, [-w * 0.62, s.top[0][1] - 0.2, -h + 0.03]));
    // Traffic keeps its headlamps at any distance; wheels too far away to read do not turn.
    if (moving) for (const d of [1, -1]) parts.push(part(box(w * 0.42, 0.13, 0.03), '#fff1d6', HEAD, [d * w * 0.62, s.top[s.top.length - 1][1] - 0.18, h - 0.05])); if (moving) for (const p of parts) p.setAttribute('aAxle', new BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2)); return merge(parts); }
  /** A thin skin over part of the body, cut along the same grid lines so it never dips under the curve. */
  const patch = (i0: number, i1: number, v0: number, v1: number, code: number, color: string, out = 0.008, sides: readonly number[] = [1, -1]) => {
    const g = new Sheet(), c = new Color(color), I = [i0, i1], V = [v0, v1]; for (let i = Math.ceil(i0); i < i1; i++) I.push(i); for (const [v] of ROWS) if (v > v0 && v < v1) V.push(v); for (const l of [I, V]) l.sort((x, y) => x - y);
    for (const d of sides) for (let k = 0; k < I.length - 1; k++) for (let j = 0; j < V.length - 1; j++) { const q = (i: number, v: number): P3 => { const p = at(i, v, out); return [p[0] * d, p[1], p[2]]; }, l = [q(I[k], V[j]), q(I[k], V[j + 1]), q(I[k + 1], V[j + 1]), q(I[k + 1], V[j])] as const; if (d > 0) g.quad(...l, code, c); else g.quad(l[0], l[3], l[2], l[1], code, c); } parts.push(g.build());
  };
  const add = (g: BufferGeometry, color: string, code: number, p: P3, r?: P3) => { const q = part(g, color, code, p, r); parts.push(q); return q; }, last = n - 1, tall = kind === 'van' || big;
  // Lamps follow the corners of the body. Indicators sit at their outer edge.
  patch(last - 5.4, last - 1.6, tall ? 0.6 : 0.56, tall ? 0.84 : 0.8, HEAD, '#fff1d6'); patch(last - 6, last - 5.4, tall ? 0.6 : 0.58, 0.8, LEFT, '#ff9a1e', 0.008, [1]); patch(last - 6, last - 5.4, tall ? 0.6 : 0.58, 0.8, RIGHT, '#ff9a1e', 0.008, [-1]);
  patch(1.6, 5.4, tall ? 0.5 : 0.62, tall ? 0.9 : 0.86, TAIL, '#ff0f08'); patch(5.4, 6, 0.62, 0.86, LEFT, '#ff9a1e', 0.008, [1]); patch(5.4, 6, 0.62, 0.86, RIGHT, '#ff9a1e', 0.008, [-1]);
  patch(last - 1.55, last, kind === 'suv' ? 0.42 : 0.5, 0.78, 0, '#0b0d0f', 0.005); patch(last - 3, last, 0.1, 0.3, 0, '#0c0e10', 0.006); for (const v of [0.56, 0.64, 0.72]) patch(last - 1.45, last, v, v + 0.018, 0, '#a9b1b8', 0.014);
  const front = at(last, 0.36)[2], rear = at(0, 0.5)[2], py = at(last, 0.36)[1]; add(box(0.31, 0.155, 0.014), '#d9d3b4', 0, [0, py, front + 0.012]); add(box(0.31, 0.155, 0.014), '#d9d3b4', 0, [0, at(0, tall ? 0.36 : 0.5)[1], rear - 0.012]);
  if (!big) { for (const d of [1, -1]) { const base = at(n >> 1, 0.8)[1]; for (const z of s.seams.slice(1)) add(box(0.03, 0.03, 0.19), '#b9c0c6', 0, [d * (w - 0.012), base, z - 0.2]); const mz = s.cab[3] - (kind === 'van' ? 0.36 : 0.3); add(box(0.2, 0.15, 0.1), '#ffffff', PAINT, [d * (s.cabin[0] + 0.15), s.belt + 0.13, mz], [0, d * 0.16, 0]); add(box(0.16, 0.11, 0.008), '#93a5b0', GLASS, [d * (s.cabin[0] + 0.15), s.belt + 0.13, mz - 0.056], [0, d * 0.16, 0]); } }
  else {
    for (const d of [1, -1]) { add(box(0.012, 0.2, s.L - 1), '#1556a3', 0, [d * (w + 0.002), 1.08, 0]); add(box(0.26, 0.42, 0.12), '#16191c', 0, [d * (w + 0.16), 2.25, h - 0.12]); }
    // Doors are on the curb side.
    for (const z of [4.95, -0.7]) { add(box(0.02, 2.05, 1.2), '#101417', 0, [-w - 0.002, 1.42, z]); for (const k of [-0.29, 0.29]) add(box(0.02, 1.7, 0.48), '#253846', GLASS, [-w - 0.008, 1.46, z + k]); } add(box(1.75, 0.3, 0.03), '#0a0b0c', 0, [0, 2.86, h - 0.03]); add(box(1.5, 0.17, 0.02), '#ffb347', SIGN, [0, 2.86, h - 0.012]); add(box(1.9, 0.22, 3.2), '#dfe2e2', 0, [0, s.H - 0.13, -2.4]);
  }
  if (kind === 'taxi') { add(box(0.36, 0.045, 0.24), '#15181b', 0, [0, s.H - 0.05, -0.32]); add(box(0.78, 0.15, 0.2), '#ffedc4', SIGN, [0, s.H - 0.06 + 0.06, -0.32]); for (const d of [1, -1]) for (let i = 0; i < 12; i++) add(box(0.012, 0.045, 0.09), i % 2 ? '#15181b' : '#f3efe4', 0, [d * (w + 0.0), 0.7 + (i % 2) * 0.0, -0.85 + i * 0.13]); }
  if (kind === 'suv') for (const d of [1, -1]) add(box(0.035, 0.035, 2), '#2a2f33', 0, [d * (s.cabin[1] - 0.05), s.H - 0.045, -0.8]);
  // Underbody, arch liners and wheels.
  add(box(s.W - 0.62, 0.16, s.L - 0.5), '#090a0b', 0, [0, s.sill + 0.06, 0]);
  for (const z of s.axles) for (const d of [1, -1]) {
    const liner = new CylinderGeometry(R, R, 0.34, 10, 1, true, 0, Math.PI), idx = liner.index!; for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, a); } add(liner, '#0a0b0c', 0, [d * (w - 0.27), s.wheel, z], [0, 0, Math.PI / 2]); add(cyl(s.wheel * 0.97, s.wheel * 0.97, 0.02, 12), '#08090a', 0, [d * (w - 0.35), s.wheel, z], [0, 0, Math.PI / 2]);
    for (const g of wheel(s.wheel, d, w - 0.045, z, big)) { parts.push(g); axles.set(g, z); }
  }
  if (moving) for (const p of parts) { const a = new BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2), z = axles.get(p); if (z !== undefined) for (let i = 0; i < a.count; i++) a.setXY(i, s.wheel, z); p.setAttribute('aAxle', a); }
  return merge(parts);
}

/** Tyre, rim and five spokes. `x` is the outer face. */
function wheel(r: number, d: number, x: number, z: number, big: boolean): BufferGeometry[] {
  const t = 0.225, k = r * 0.66, tyre = new LatheGeometry([[k, -t / 2], [r * 0.93, -t / 2], [r, -t * 0.33], [r, t * 0.33], [r * 0.93, t / 2], [k, t / 2 - 0.012]].map(([a, b]) => new Vector2(a, b)), 20), out: BufferGeometry[] = [], flip = d > 0 ? -Math.PI / 2 : Math.PI / 2, c = d * (x - t / 2), face = d * (x - 0.05), steel = big ? '#cfd3d6' : '#a9b0b6';
  out.push(part(tyre, '#101112', 0, [c, r, z], [0, 0, flip]), part(cyl(k, k, 0.02, 18), '#1c2024', 0, [face - d * 0.03, r, z], [0, 0, Math.PI / 2]), part(cyl(k * 0.24, k * 0.24, 0.05, 8), steel, 0, [face, r, z], [0, 0, Math.PI / 2]));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; out.push(part(box(0.026, k * 0.84, k * 0.24), steel, 0, [face, r + Math.cos(a) * k * 0.55, z + Math.sin(a) * k * 0.55], [a, 0, 0])); } const rim = new LatheGeometry([[k * 0.93, 0], [k * 1.03, 0.012]].map(([a, b]) => new Vector2(a, b)), 20); out.push(part(rim, steel, 0, [face + d * 0.028, r, z], [0, 0, flip])); return out;
}

/** Glass, pillars and roof. Side panes lean with the windscreen, so pillars follow its rake. */
function glasshouse(s: Shape, kind: VehicleKind, low = false): BufferGeometry {
  const g = new Sheet(), [b0, t0, t1, b1] = s.cab, [W0, W1] = s.cabin, y0 = s.belt - 0.03, y1 = s.H - s.crown, tall = kind === 'van' || kind === 'bus', bulge = tall ? 0.012 : 0.03;
  const V = low ? [0, 0.88, 1] : tall ? [0, kind === 'bus' ? 0.06 : 0.1, 0.4, kind === 'bus' ? 0.72 : 0.66, 0.92, 1] : [0, 0.1, 0.45, 0.86, 1], pane = low ? [0, 1] : [1, 3], base = (z: number) => Math.max(y0, curve(s.top, z) - 0.03), mid = (z: number) => (z - (b0 + t0) / 2) / ((b1 + t1) / 2 - (b0 + t0) / 2);
  const side = (a: number, v: number): P3 => { const zb = b0 + (b1 - b0) * a, zt = t0 + (t1 - t0) * a, yb = a === 0 || a === 1 ? base(zb) : y0; return [W0 + (W1 - W0) * v + Math.sin(v * Math.PI) * bulge, yb + (y1 - yb) * v, zb + (zt - zb) * v]; };
  const cuts = low ? [0, 1] : [...new Set([0, ...s.panes.flat().map(mid), 1])].sort((a, b) => a - b), isPane = (a: number, b: number) => { if (low) return kind !== 'van'; const m = (a + b) / 2; return s.panes.some(([p, q]) => m > mid(p) && m < mid(q)); };
  for (let i = 0; i < cuts.length - 1; i++) for (let j = 0; j < V.length - 1; j++) { const a = cuts[i], b = cuts[i + 1], glass = j >= pane[0] && j < pane[1] && isPane(a, b), post = !glass && j >= pane[0] && j < pane[1] && kind !== 'van' && i > 0 && i < cuts.length - 2; g.both(side(a, V[j]), side(a, V[j + 1]), side(b, V[j + 1]), side(b, V[j]), glass ? GLASS : post ? 0 : PAINT, glass ? GLASS_TINT : post ? TRIM : WHITE); }
  const U = low ? [0, 1] : [0, 0.45, 0.88, 1], ends = [{ zb: b1, zt: t1, d: 1, bow: tall ? 0.05 : 0.13, glass: true }, { zb: b0, zt: t0, d: -1, bow: tall ? 0.01 : 0.1, glass: kind !== 'van' }];
  for (const e of ends) { const f = (u: number, v: number): P3 => { const x = side(e.d > 0 ? 1 : 0, v)[0] * u, k = (1 - u * u) * e.bow, yb = base(e.zb); return [x, yb + (y1 - yb) * v + (1 - u * u) * s.crown * v * 0.8, e.zb + (e.zt - e.zb) * v + e.d * k]; }; for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < V.length - 1; j++) { const glass = low ? e.glass && j === 0 : e.glass && i < 2 && j >= (tall ? 1 : 0) && j < (tall ? 4 : 3) && !(kind === 'bus' && e.d < 0 && j < 2), q = [f(U[i], V[j]), f(U[i], V[j + 1]), f(U[i + 1], V[j + 1]), f(U[i + 1], V[j])] as const, c = glass ? GLASS : PAINT, col = glass ? GLASS_TINT : WHITE; if (e.d < 0) g.both(q[0], q[1], q[2], q[3], c, col); else g.both(q[0], q[3], q[2], q[1], c, col); } }
  const roof = (u: number, k: number): P3 => { const z = t0 + (t1 - t0) * k, b = (1 - u * u); return [W1 * u, y1 + b * s.crown * (0.8 + 0.2 * Math.sin(k * Math.PI)), z + (k === 0 ? -b * ends[1].bow : k === 1 ? b * ends[0].bow : 0)]; }, K = low ? [0, 1] : kind === 'bus' ? [0, 0.04, 0.5, 0.96, 1] : [0, 0.12, 0.5, 0.88, 1];
  for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < K.length - 1; j++) g.both(roof(U[i], K[j]), roof(U[i], K[j + 1]), roof(U[i + 1], K[j + 1]), roof(U[i + 1], K[j]), PAINT, WHITE);
  return g.build();
}

/**
 * Paint, tinted glass with a cabin behind it, and switched lamps. The cabin is traced in the pixel shader (seats, a dashboard,
 * the driver of a moving car), so windows have depth without a transparent pass.
 */
export function vehicleMaterial(kind: VehicleKind, moving: boolean): MeshStandardMaterial {
  const s = SHAPES[kind], m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }), cab = { value: new Vector4(s.cabin[0] - 0.03, s.belt - 0.25, s.H - 0.06, s.seat) }, ext = { value: new Vector3(s.cab[0], s.cab[3], kind === 'bus' ? 2 : kind === 'van' ? 1 : 0) }, seams = { value: new Vector4(...[0, 1, 2].map((i) => s.seams[i] ?? 99), s.sill + 0.1) };
  m.customProgramCacheKey = () => (moving ? 'vehicle-moving' : 'vehicle');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNight: shared.uNight, uWet: shared.uWet, uTime: shared.uTime, uHorizon: shared.uHorizon, uCab: cab, uExt: ext, uSeams: seams });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aGlow;varying float vG;varying vec3 vCol0,vO,vE;${moving ? 'attribute vec2 aAxle;attribute vec4 aState;flat out vec4 vState;' : ''}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
      vG=aGlow;vCol0=color;
      #ifdef USE_INSTANCING_COLOR
      if(abs(aGlow+1.)>.1)vColor.xyz=color;
      #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${moving ? 'vState=aState;if(aAxle.x>0.){float a=aState.x/aAxle.x,c=cos(a),s=sin(a);transformed.yz=aAxle+mat2(c,s,-s,c)*(position.yz-aAxle);}' : ''}
      vO=position;
      #ifdef USE_INSTANCING
      vE=(cameraPosition-instanceMatrix[3].xyz)*mat3(instanceMatrix);
      #else
      vE=cameraPosition;
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vG;varying vec3 vCol0,vO,vE;uniform float uNight,uWet,uTime;uniform vec3 uExt,uHorizon;uniform vec4 uCab,uSeams;${moving ? 'flat in vec4 vState;' : ''}
      void slab(vec3 o,vec3 i,vec3 c,vec3 h,vec3 col,inout float t,inout vec3 r){vec3 n=i*(c-o),k=abs(i)*h,a=n-k,b=n+k;float t0=max(max(a.x,a.y),a.z),t1=min(min(b.x,b.y),b.z);if(t0<t1&&t1>0.&&max(t0,0.)<t){t=max(t0,0.);vec3 q=(o+t/i-c)/h;r=col*(.55+.45*clamp(q.y,0.,1.));}}
      void ball(vec3 o,vec3 d,vec3 c,vec3 s,vec3 col,inout float t,inout vec3 r){vec3 p=(o-c)/s,e=d/s;float a=dot(e,e),b=dot(p,e),q=b*b-a*(dot(p,p)-1.);if(q>0.){float k=(-b-sqrt(q))/a;if(k>0.&&k<t){t=k;r=col*(.6+.4*(p.y+e.y*k));}}}
      vec3 cabin(vec3 o,vec3 d){vec3 i=1./(d+vec3(1e-5));float t=20.;vec3 r=mix(uHorizon*.16,vec3(.012),.35);
        // Inside faces: floor, roof lining, then whichever wall the ray leaves by.
        float f=(d.y<0.?uCab.y-o.y:uCab.z-o.y)*i.y;vec3 side=vec3((d.x>0.?uCab.x:-uCab.x)-o.x,0.,(d.z>0.?uExt.y:uExt.x)-o.z)*i;float wall=min(side.x>0.?side.x:99.,side.z>0.?side.z:99.);if(f>0.&&f<wall){t=f;r=vec3(d.y<0.?.012:.05);}else{t=wall;if(o.y+d.y*wall<uCab.y+.25)r=vec3(.018);}
        float back=uCab.w,y=uCab.y;vec3 seat=vec3(.05,.047,.045);
        if(uExt.z<1.5){for(float k=-1.;k<2.;k+=2.){slab(o,i,vec3(k*.38,y+.27,back-.22),vec3(.23,.33,.07),seat,t,r);slab(o,i,vec3(k*.38,y+.68,back-.25),vec3(.12,.08,.05),seat*1.2,t,r);}
          slab(o,i,vec3(0.,y+.2,uExt.y-.45),vec3(uCab.x,.1,.24),vec3(.02),t,r);
          if(uExt.z<.5)slab(o,i,vec3(0.,y+.24,back-1.1),vec3(uCab.x*.9,.33,.09),seat*.9,t,r);else slab(o,i,vec3(0.,y+.8,back-.55),vec3(uCab.x,1.,.03),vec3(.03),t,r);}
        else{for(float k=0.;k<7.;k++)for(float q=-1.;q<2.;q+=2.)slab(o,i,vec3(q*.75,y+.3,-4.4+k*1.3),vec3(.42,.38,.06),vec3(.02,.05,.11),t,r);slab(o,i,vec3(.55,y+.35,back-.3),vec3(.25,.45,.06),seat,t,r);}
        ${moving ? `float px=uExt.z>1.5?.55:.38;vec3 cl=mix(vec3(fract(vState.w*7.3)),fract(vState.w*vec3(7.3,3.1,5.7)),.35)*.13+.015;ball(o,d,vec3(px,y+.3,back),vec3(.23,.36,.15),cl,t,r);ball(o,d,vec3(px,y+.72,back+.03),vec3(.085,.12,.1),mix(vec3(.09,.045,.026),vec3(.42,.25,.16),fract(vState.w*11.)),t,r);
        if(uExt.z>1.5)for(float k=0.;k<5.;k++){float a=fract(vState.w*13.+k*.37);if(a<.55){float x=(fract(a*17.)<.5?-1.:1.)*.75;ball(o,d,vec3(x,y+.42,-4.2+k*1.3),vec3(.22,.34,.15),fract(a*vec3(23.,41.,31.))*.13+.02,t,r);ball(o,d,vec3(x,y+.82,-4.2+k*1.3),vec3(.085,.12,.1),mix(vec3(.09,.045,.026),vec3(.42,.25,.16),fract(a*29.)),t,r);}}` : ''}
        return r;}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      bool paint=vG<-.5&&vG>-1.5,glass=vG<-1.5;float lampOn=0.;
      if(glass)diffuseColor.rgb=cabin(vO,normalize(vO-vE));
      if(paint){float aa=fwidth(vO.z)+.002,seam=0.;vec3 dz=abs(vO.zzz-uSeams.xyz);seam=1.-smoothstep(.004,.004+aa,min(dz.x,min(dz.y,dz.z)));seam*=step(uSeams.w,vO.y)*step(.6,abs(vO.x));diffuseColor.rgb*=1.-.72*seam;diffuseColor.rgb*=.72+.28*smoothstep(.2,.75,vO.y);}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,roughness*.5,uWet*.7);if(paint)roughnessFactor=.27;if(glass)roughnessFactor=.07;if(vG>9.)roughnessFactor=.2;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=paint?.22:metalness;')
      .replace('#include <emissivemap_fragment>', `if(vG>9.){
        ${moving ? 'float blink=step(.5,fract(uTime*1.45+vState.w));lampOn=vG<10.5?mix(.5,6.,uNight):vG<11.5?mix(.12,.8,uNight)+vState.y*1.4:vG<12.5?step(vState.z,-.5)*blink*4.5:vG<13.5?step(.5,vState.z)*blink*4.5:mix(.35,2.2,uNight);if(vG>11.5&&vG<13.5)diffuseColor.rgb*=.5;' : 'lampOn=0.;'}
        diffuseColor.rgb*=${moving ? '.55' : '.34'};totalEmissiveRadiance+=vCol0*lampOn;}`); addLampLight(sh);
  }; return m;
}
export const CAR_COLORS = ['#d8dadb', '#15171a', '#6f7579', '#2a2d31', '#aeb4b8', '#4a1d1c', '#1c2b45', '#eceae4', '#39424a', '#5d5248'].map((c) => new Color(c)); export const TAXI = new Color('#e8a60c');
/** Model of a parked car from its stored number; the collider in world/store.ts uses the same rule. */
export { parkedKind } from '../world/traffic';
