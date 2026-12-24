import { BufferAttribute, BufferGeometry, Color } from 'three';
import { box, cyl, merge, part } from './parts';

/** Lofted car body from a side profile; -1 paint, -2 glass. */
export function carGeometry(kind: 'sedan' | 'suv' | 'van' | 'taxi' | 'bus', moving = false): BufferGeometry {
  const K = { sedan: [4.7, 1.86, 0.78, 1.44], taxi: [4.75, 1.88, 0.8, 1.5], suv: [4.8, 1.96, 0.96, 1.76], van: [5.7, 2.05, 1.05, 2.5], bus: [11.8, 2.55, 1.1, 3.1] }[kind], [L, W, belt, H] = K, h = L / 2, g0 = kind === 'bus' ? 0.32 : 0.26, P: number[] = [], C: number[] = [], G: number[] = [];
  const roofIn = W * (kind === 'van' || kind === 'bus' ? 0.475 : 0.385);
  const cab = kind === 'bus' ? [-h + 0.02, -h + 0.03, h - 0.12, h - 0.02] : kind === 'van' ? [-h + 0.02, -h + 0.08, h * 0.38, h * 0.72] : kind === 'suv' ? [-h * 0.97, -h * 0.82, h * 0.2, h * 0.52] : [-h * 0.78, -h * 0.45, h * 0.16, h * 0.48], hood = kind === 'van' ? belt + 0.12 : kind === 'bus' ? belt : belt + 0.03;
  const tri = (a: number[], b: number[], c: number[], col: Color, g: number) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { C.push(col.r, col.g, col.b); G.push(g); } }, quad = (a: number[], b: number[], c: number[], d: number[], col: Color, g: number) => { tri(a, b, c, col, g); tri(a, c, d, col, g); };
  const paint = new Color('#ffffff'), glass = new Color('#253846'), dark = new Color('#121314'), w = W / 2, prof: [number, number][] = [[-h, g0], [-h - 0.02, belt * 0.55], [-h + 0.05, belt], [cab[0], belt + 0.02], [cab[3], hood - 0.02], [h - 0.12, belt * 0.88], [h, belt * 0.6], [h - 0.04, g0]];
  for (const s of [1, -1]) { const n = prof.length, o = (z: number, y: number) => [s * w * (y < g0 + 0.05 ? 0.93 : y > belt * 0.8 ? 0.965 : 1), y, z]; for (let i = 1; i < n - 1; i++) { const a = o(...prof[0]), b = o(...prof[i]), c = o(...prof[i + 1]); if (s > 0) tri(a, b, c, paint, -1); else tri(a, c, b, paint, -1); } }
  for (let i = 0; i < prof.length - 1; i++) { const [z0, y0] = prof[i], [z1, y1] = prof[i + 1], k = (y: number) => w * (y < g0 + 0.05 ? 0.93 : y > belt * 0.8 ? 0.965 : 1); quad([k(y0), y0, z0], [-k(y0), y0, z0], [-k(y1), y1, z1], [k(y1), y1, z1], paint, -1); }
  { const b = belt - 0.012, y1 = H - 0.045, W0 = w * 0.955, W1 = roofIn, q = (z: number, y: number, x: number) => [x, y, z]; // greenhouse
    for (const s of [1, -1]) { const a = q(cab[0], b, s * W0), d = q(cab[3], hood, s * W0), c = q(cab[2], y1, s * W1), e = q(cab[1], y1, s * W1); if (s > 0) quad(a, e, c, d, glass, -2); else quad(a, d, c, e, glass, -2); if (kind === 'van') { const x0 = q(cab[0], b, s * (W0 + 0.012)), x1 = q(cab[2] - 0.15, b, s * (W0 + 0.012)), x2 = q(cab[2] - 0.15, y1, s * (W1 + 0.012)), x3 = q(cab[1], y1, s * (W1 + 0.012)); if (s > 0) quad(x0, x3, x2, x1, paint, -1); else quad(x0, x1, x2, x3, paint, -1); } }
    quad(q(cab[2], y1, W1), q(cab[2], y1, -W1), q(cab[3], hood, -W0), q(cab[3], hood, W0), glass, -2); quad(q(cab[0], b, W0), q(cab[0], b, -W0), q(cab[1], y1, -W1), q(cab[1], y1, W1), kind === 'van' ? paint : glass, kind === 'van' ? -1 : -2); quad(q(cab[1], y1, W1), q(cab[1], y1, -W1), q(cab[2], y1, -W1), q(cab[2], y1, W1), paint, -1); }
  // Window surrounds follow the rake of the windscreen and the roof taper.
  const sill = belt - .012, roof = H - .045, halfSill = w * .955;
  const divider = new Color('#11171d');
  for (const side of [-1, 1]) {
    const post = (bottom: number, top: number, width: number, painted = false) => {
      const bottomY = sill + (hood - sill) * (bottom - cab[0]) / (cab[3] - cab[0]);
      const a = [side * (halfSill + .006), bottomY, bottom - width];
      const b = [side * (roofIn + .006), roof, top - width];
      const c = [b[0], roof, top + width], d = [a[0], bottomY, bottom + width];
      quad(a, side > 0 ? b : d, c, side > 0 ? d : b, painted ? paint : divider, painted ? -1 : 0);
    };
    post(cab[0] + .06, cab[1] + .06, .079, true);
    post(cab[3] - .035, cab[2] - .035, .052, true);
    if (kind === 'bus') {
      for (let z = -h + 1.4; z < h; z += 1.65) post(z, z, .065);
    } else if (kind !== 'van') {
      post(-.27, -.36, .064);
      if (kind === 'suv') post(-1.44, -1.48, .045);
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('aGlow', new BufferAttribute(new Float32Array(G), 1)); g.computeVertexNormals(); const parts = [g], wr = kind === 'bus' ? 0.48 : 0.345, wx = w - 0.1, wz = h * (kind === 'bus' ? 0.6 : 0.61);
  for (const s of [1, -1]) for (const z of [wz, -wz]) parts.push(part(cyl(wr, wr, 0.24, 16), '#141414', 0, [s * wx, wr, z], [0, 0, Math.PI / 2]), part(cyl(wr * 0.6, wr * 0.6, 0.26, 10), '#8c9093', 0, [s * wx, wr, z], [0, 0, Math.PI / 2]), part(cyl(wr*.49, wr*.49, .266, 12), '#242831', 0, [s*wx, wr, z], [0,0,Math.PI/2]));
  // Merge trim into the shared vehicle mesh so traffic remains one draw per kind.
  const axles = new Map<BufferGeometry, number>();
  const steel = '#aab3bd', trim = '#15191f';
  parts.push(part(box(roofIn*2+.035,.066,cab[2]-cab[1]+.04), '#ffffff', -1, [0,roof,(cab[1]+cab[2])/2]));
  for (const side of [-1, 1]) {
    for (const z of [wz, -wz]) {
      for (let spoke = 0; spoke < 3; spoke++) {
        const bar = part(box(.012,.042,wr*1.05),steel,0,[side*(wx+.137),wr,z],[spoke*Math.PI/3,0,0]);
        parts.push(bar);
        axles.set(bar, z);
      }
    }
    parts.push(part(box(.036,.058,cab[3]-cab[0]),trim,0,[side*halfSill,belt,(cab[0]+cab[3])/2]));
    parts.push(part(box(.04,.075,L*.48),trim,0,[side*w*.96,g0+.065,0]));
    if (kind !== 'bus') {
      for (const z of kind === 'van' ? [.98] : [-1.04,-.08]) {
        parts.push(part(box(.046,.034,.174),steel,0,[side*w*.986,belt-.103,z]));
      }
    }
    if (kind === 'taxi') {
      parts.push(part(cyl(.144,.144,.016,16),trim,0,[side*w,.564,.28],[0,0,Math.PI/2]));
      for (let i = 0; i < 6; i++) parts.push(part(box(.016,.055,.068),trim,0,[side*w,.55+.055*(i%2),-.15-i*.068]));
    }
    if (kind === 'bus') parts.push(part(box(.042,.29,L-.16),'#1556a3',0,[side*w,.78,0]));
  }
  for (const y of [.34,.39,.44]) parts.push(part(box(W*.68,.012,.012),steel,0,[0,y,h+.018]));
  parts.push(part(box(.4,.13,.03),'#e6d295',0,[0,.43,h+.032]));
  const y = belt * 0.72; for (const s of [1, -1]) { parts.push(part(box(0.42, 0.15, 0.06), '#fff3d8', 6, [s * (w - 0.33), y, h - 0.045]), part(box(0.36, 0.14, 0.06), '#ff2418', 5, [s * (w - 0.27), y + 0.06, -h + 0.0])); if (kind !== 'bus') parts.push(part(box(0.2, 0.13, 0.1), '#ffffff', -1, [s * (w + 0.09), belt + 0.1, cab[3] - 0.32])); }
  parts.push(part(box(W * 0.86, 0.17, 0.07), '#17191b', 0, [0, g0 + 0.14, h - 0.02]), part(box(W * 0.5, 0.15, 0.05), '#1c1e20', 0, [0, y, h - 0.02]), part(box(W * 0.9, 0.16, 0.05), '#17191b', 0, [0, g0 + 0.12, -h - 0.0]), part(box(0.5, 0.13, 0.02), '#cfc9a8', 0, [0, g0 + 0.32, -h - 0.03]), part(box(W * 0.92, 0.02, L * 0.94), dark.getStyle(), 0, [0, g0, 0])); if (kind === 'taxi') parts.push(part(box(0.95, 0.17, 0.26), '#ffe9bb', 1.8, [0, H + 0.05, -0.1]), part(box(1.05, 0.03, 0.34), '#1a1a1a', 0, [0, H - 0.04, -0.1])); if (kind === 'bus') { parts.push(part(box(1.7, 0.26, 0.05), '#ffb347', 6, [0, 2.85, h - 0.03])); }
  if (moving) {
    for (const piece of parts) {
      const axle = new BufferAttribute(new Float32Array(piece.attributes.position.count * 2), 2);
      const z = axles.get(piece);
      if (z !== undefined) for (let i = 0; i < axle.count; i++) axle.setXY(i, wr, z);
      piece.setAttribute('aAxle', axle);
    }
  }
  return merge(parts);
}
/** Silhouette used for parked cars past the detail range. */
export const farCar = () => merge([part(box(1.84, 0.62, 4.7), '#ffffff', -1, [0, 0.6, 0]), part(box(1.6, 0.55, 2.5), '#0b1014', -2, [0, 1.17, -0.35]), part(box(1.88, 0.3, 3.6), '#141414', 0, [0, 0.2, 0])]);
export const CAR_COLORS = ['#d8dadb', '#15171a', '#6f7579', '#2a2d31', '#aeb4b8', '#4a1d1c', '#1c2b45', '#eceae4', '#39424a', '#5d5248'].map((c) => new Color(c)); export const TAXI = new Color('#e8a60c');
