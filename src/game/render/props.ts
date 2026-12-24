import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROP_STRIDE } from '../world/format';
import type { Entry } from '../world/streamer';
import { addLampLight, shared } from './env';

/** Vertex colour in linear space plus aGlow: night emission (>0) or paint mask (-1 = takes instance colour). */
export function part(g: BufferGeometry, color: string, glow = 0, at?: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]): BufferGeometry {
  let q = g; if (q.index) q = q.toNonIndexed(); q.deleteAttribute('uv'); if (scale) q.scale(...scale); if (rot) { q.rotateX(rot[0]); q.rotateY(rot[1]); q.rotateZ(rot[2]); } if (at) q.translate(...at);
  const n = q.attributes.position.count, c = new Color(color), a = new Float32Array(n * 3), e = new Float32Array(n).fill(glow); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); q.setAttribute('color', new BufferAttribute(a, 3)); q.setAttribute('aGlow', new BufferAttribute(e, 1)); return q;
}
export const merge = (p: BufferGeometry[]) => { const g = mergeGeometries(p); for (const x of p) x.dispose(); return g; };
const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d), cyl = (a: number, b: number, h: number, n = 10) => new CylinderGeometry(a, b, h, n);

export function propMaterial(rough = 0.7): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0.05 }); m.customProgramCacheKey = () => 'prop';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight; s.uniforms.uWet = shared.uWet;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;varying float vG;varying vec3 vCol0;').replace('#include <color_vertex>', '#include <color_vertex>\nvG=aGlow;vCol0=color;\n#ifdef USE_INSTANCING_COLOR\nif(abs(aGlow+1.)>.1)vColor.xyz=color;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vG;varying vec3 vCol0;uniform float uNight,uWet;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,roughness*.45,uWet*.7);if(vG<-.5)roughnessFactor=.28;if(vG<-1.5)roughnessFactor=.115;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vG<-1.5?.42:vG<-.5?.24:metalness;').replace('#include <emissivemap_fragment>', 'if(vG>0.)totalEmissiveRadiance+=vCol0*vG*mix(vG>4.?.35:.0,1.,uNight);'); addLampLight(s);
  }; return m;
}
/** Alpha-free foliage: many small leaf facets with spherical normals, swaying in the wind. */
function treeGeometry(dense: boolean, seed: number, distant = false): BufferGeometry {
  let s = seed * 7919 + 13; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), parts: BufferGeometry[] = [part(cyl(0.1, 0.19, 3.4, dense ? 7 : distant ? 3 : 5), '#4a3b2f', 0, [0, 1.7, 0])]; const blobs: [Vector3, number][] = [];
  for (let i = 0; i < (dense ? 11 : 6); i++) { const a = i * 2.4 + r(), h = r(), rad = 0.5 + 1.75 * Math.sin((0.18 + h * 0.74) * Math.PI); blobs.push([new Vector3(Math.cos(a) * rad, 3.6 + h * 4.6, Math.sin(a) * rad), 1.15 + r() * 0.7]); if (dense && i < 6) { const g = cyl(0.035, 0.07, 2.6, 4); parts.push(part(g, '#4a3b2f', 0, [Math.cos(a) * 0.75, 4.1, Math.sin(a) * 0.75], [Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65])); } }
  const P: number[] = [], N: number[] = [], C: number[] = [], c = new Color(), mid = new Vector3(0, 5.6, 0), n = new Vector3(), u = new Vector3(), v = new Vector3(), o = new Vector3();
  for (const [p, rr] of blobs) for (let i = 0; i < (dense ? 120 : distant ? 5 : 16); i++) {
    n.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(); o.copy(p).addScaledVector(n, rr * (0.72 + 0.34 * r())); u.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize(); v.crossVectors(n, u).addScaledVector(n, (r() - 0.5) * 1.2).normalize(); const k = (dense ? 0.135 : distant ? 0.98 : 0.55) * (0.7 + r() * 0.7), nn = o.clone().sub(mid).normalize().lerp(n, 0.45).normalize(); if (nn.y < 0) nn.y *= 0.4;
    c.setHSL(0.225 + r() * 0.05, 0.34 + r() * 0.12, 0.085 + r() * 0.07 + Math.max(0, n.y) * 0.05); const q = [o.clone().addScaledVector(u, k), o.clone().addScaledVector(v, k * 0.62), o.clone().addScaledVector(u, -k), o.clone().addScaledVector(v, -k * 0.62)]; for (const j of [0, 1, 2, 0, 2, 3]) { P.push(q[j].x, q[j].y, q[j].z); N.push(nn.x, nn.y, nn.z); C.push(c.r, c.g, c.b); }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('aGlow', new BufferAttribute(new Float32Array(P.length / 3), 1)); return merge([...parts, g]);
}
function treeMaterial() {
  const m = propMaterial(0.85); const base = m.onBeforeCompile; m.side = 2; m.customProgramCacheKey = () => 'tree';
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); s.uniforms.uTime = shared.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat sw=smoothstep(3.,8.,position.y);float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.17;transformed.x+=sw*(sin(uTime*1.1+ph)*.09+sin(uTime*3.7+position.z*2.+ph)*.03);transformed.z+=sw*cos(uTime*.9+ph)*.07;\n#endif'); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.9,1.1,.35)*.05*max(directLight.color.r,0.);'); }; return m;
}
const GEO: Record<string, () => BufferGeometry> = {
  lamp: () => merge([part(cyl(0.075, 0.12, 8, 8), '#3a3f41', 0, [0, 4, 0]), part(cyl(0.17, 0.21, 0.7, 8), '#33383a', 0, [0, 0.35, 0]), part(cyl(0.045, 0.055, 2.3, 6), '#3a3f41', 0, [0, 8.15, 1.05], [Math.PI / 2 - 0.16, 0, 0]), part(box(0.3, 0.13, 0.75), '#4a5052', 0, [0, 8.32, 2.35]), part(box(0.22, 0.03, 0.55), '#ffd9a0', 9, [0, 8.24, 2.35])]),
  signal: () => { const p = [part(cyl(0.09, 0.13, 6, 8), '#59614f', 0, [0, 3, 0]), part(cyl(0.05, 0.07, 6.4, 6), '#59614f', 0, [-3.1, 5.9, 0], [0, 0, Math.PI / 2])]; for (const x of [-3.2, -6]) { p.push(part(box(0.34, 1.02, 0.28), '#b98a1a', 0, [x, 5.55, 0])); ([['#4a0d0a', 0.32, 0], ['#4a3208', 0, 0], ['#35ff9a', -0.32, 6]] as const).forEach(([c, y, g]) => p.push(part(cyl(0.105, 0.105, 0.06, 12), c, g, [x, 5.55 + y, 0.16], [Math.PI / 2, 0, 0]))); } p.push(part(box(0.42, 0.42, 0.14), '#23262a', 0, [0, 2.7, 0.18]), part(box(0.24, 0.26, 0.02), '#ffb060', 5, [0, 2.7, 0.26])); return merge(p); },
  watertower: () => { const p: BufferGeometry[] = [part(cyl(1.7, 1.75, 3.3, 20), '#6b5442', 0, [0, 5.1, 0]), part(new ConeGeometry(1.95, 1.05, 20), '#7a6a58', 0, [0, 7.25, 0]), part(cyl(1.95, 1.95, 0.16, 16), '#33302d', 0, [0, 3.38, 0])]; for (const y of [3.9, 4.6, 5.3, 6, 6.5]) p.push(part(new TorusGeometry(1.755, 0.022, 4, 20), '#2b2826', 0, [0, y, 0], [Math.PI / 2, 0, 0])); for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; p.push(part(box(0.03, 3.28, 0.02), '#4f3d30', 0, [Math.cos(a) * 1.735, 5.1, Math.sin(a) * 1.735], [0, -a, 0])); } for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) p.push(part(box(0.15, 3.4, 0.15), '#2e2c2a', 0, [x, 1.7, z])); for (const s of [-1, 1]) for (const r of [-1, 1]) p.push(part(box(0.06, 3.9, 0.06), '#2e2c2a', 0, [0, 1.75, s * 1.2], [0, 0, r * 0.68]), part(box(0.06, 3.9, 0.06), '#2e2c2a', 0, [s * 1.2, 1.75, 0], [r * 0.68, 0, 0])); return merge(p); },
  bulkhead: () => merge([part(box(3, 2.7, 4), '#8a8278', 0, [0, 1.35, 0]), part(box(3.25, 0.14, 4.25), '#4d4b48', 0, [0, 2.75, 0]), part(box(0.95, 2.05, 0.06), '#3c4448', 0, [0.4, 1.03, 2.02]), part(box(0.24, 0.14, 0.14), '#ffcf8a', 8, [0.4, 2.3, 2.08])]),
  hvac: () => { const p = [part(box(2.2, 1.45, 3), '#9a9d9c', 0, [0, 0.95, 0]), part(box(2.05, 0.24, 2.85), '#55585a', 0, [0, 0.12, 0])]; for (const z of [-0.75, 0.75]) p.push(part(cyl(0.55, 0.55, 0.2, 16), '#4b4e50', 0, [0, 1.76, z]), part(cyl(0.47, 0.47, 0.05, 16), '#1d1f20', 0, [0, 1.85, z])); for (let i = 0; i < 7; i++) p.push(part(box(2.24, 0.05, 2.6), '#73777a', 0, [0, 0.45 + i * 0.17, 0])); return merge(p); },
  vent: () => merge([part(cyl(0.2, 0.22, 0.9, 10), '#8d9192', 0, [0, 0.45, 0]), part(new SphereGeometry(0.33, 10, 6, 0, 6.3, 0, 1.6), '#a5a9a9', 0, [0, 0.86, 0])]),
  duct: () => merge([part(box(0.65, 0.65, 4.2), '#a3a7a7', 0, [0, 0.85, 0]), part(box(0.65, 1.1, 0.65), '#989c9c', 0, [0, 0.5, 2.1]), part(box(0.7, 0.06, 4.24), '#7e8283', 0, [0, 1.0, 0]), part(box(0.1, 0.55, 0.1), '#4b4b4b', 0, [0, 0.27, -1.5])]),
  antenna: () => merge([part(cyl(0.03, 0.05, 5, 5), '#85888a', 0, [0, 2.5, 0]), part(box(1.2, 0.03, 0.03), '#85888a', 0, [0, 4.3, 0]), part(box(0.8, 0.03, 0.03), '#85888a', 0, [0, 3.9, 0]), part(new SphereGeometry(0.06, 6, 5), '#ff2a1a', 9, [0, 5.03, 0])]),
  skylight: () => merge([part(box(1.8, 0.35, 1.2), '#6f7273', 0, [0, 0.18, 0]), part(box(1.6, 0.06, 1), '#ffd9a0', 1.2, [0, 0.38, 0])]),
  fireescape: () => { const p = [part(box(3.6, 0.05, 1.05), '#2b2a2a', 0, [0, 0, 0.55])]; for (const [x, z, w, d] of [[0, 1.05, 3.6, 0.04], [-1.8, 0.55, 0.04, 1.05], [1.8, 0.55, 0.04, 1.05]]) for (const y of [0.5, 0.98]) p.push(part(box(w, 0.045, d), '#2b2a2a', 0, [x, y, z])); for (let i = 0; i <= 12; i++) p.push(part(box(0.022, 0.98, 0.022), '#2b2a2a', 0, [-1.8 + i * 0.3, 0.49, 1.05])); for (const z of [0.28, 0.62]) p.push(part(box(0.05, 4.5, 0.09), '#2b2a2a', 0, [0.2, 1.65, z], [0, 0, -0.75])); for (let i = 0; i < 11; i++) p.push(part(box(0.24, 0.03, 0.36), '#2b2a2a', 0, [-1.3 + i * 0.28, 0.28 + i * 0.3, 0.45])); return merge(p); },
  hydrant: () => merge([part(cyl(0.11, 0.13, 0.55, 8), '#1f2123', 0, [0, 0.3, 0]), part(new SphereGeometry(0.13, 8, 5, 0, 6.3, 0, 1.6), '#b7bab8', 0, [0, 0.57, 0]), part(cyl(0.055, 0.055, 0.42, 6), '#b7bab8', 0, [0, 0.42, 0], [0, 0, Math.PI / 2])]),
  trash: () => merge([part(cyl(0.3, 0.25, 0.85, 12), '#2f3d35', 0, [0, 0.43, 0]), part(new TorusGeometry(0.3, 0.03, 5, 14), '#49584e', 0, [0, 0.86, 0], [Math.PI / 2, 0, 0])]),
  bench: () => merge([part(box(0.45, 0.06, 1.8), '#6b4e35', 0, [0, 0.45, 0]), part(box(0.06, 0.45, 1.8), '#6b4e35', 0, [-0.22, 0.75, 0]), part(box(0.4, 0.42, 0.08), '#2b2c2d', 0, [0, 0.21, 0.7]), part(box(0.4, 0.42, 0.08), '#2b2c2d', 0, [0, 0.21, -0.7])]),
  mailbox: () => merge([part(box(0.5, 0.95, 0.55), '#31475e', 0, [0, 0.72, 0]), part(cyl(0.27, 0.27, 0.5, 12), '#31475e', 0, [0, 1.2, 0], [0, 0, Math.PI / 2]), part(box(0.4, 0.25, 0.45), '#23303e', 0, [0, 0.12, 0])]),
};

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
/** Silhouette-only stand-ins drawn beyond SHADOW_RANGE, where the full models are a few pixels tall. */
const FAR_GEO: Record<string, () => BufferGeometry> = {
  watertower: () => merge([part(cyl(1.7, 1.75, 3.3, 8), '#5f4b3b', 0, [0, 5.1, 0]), part(new ConeGeometry(1.95, 1.05, 8), '#7a6a58', 0, [0, 7.25, 0]), ...[-1.2, 1.2].flatMap((x) => [-1.2, 1.2].map((z) => part(box(0.17, 3.4, 0.17), '#2e2c2a', 0, [x, 1.7, z])))]),
  hvac: () => merge([part(box(2.2, 1.6, 3), '#8b8e8d', 0, [0, 0.9, 0]), ...[-0.75, 0.75].map((z) => part(box(0.95, 0.16, 0.95), '#3a3d3f', 0, [0, 1.78, z]))]),
  fireescape: () => merge([part(box(3.6, 0.05, 1.05), '#2b2a2a', 0, [0, 0, 0.55]), part(box(3.6, 0.06, 0.05), '#2b2a2a', 0, [0, 0.98, 1.05]), part(box(3.6, 0.06, 0.05), '#2b2a2a', 0, [0, 0.5, 1.05]), part(box(0.05, 4.5, 0.4), '#2b2a2a', 0, [0.2, 1.65, 0.45], [0, 0, -0.75])]),
  signal: () => merge([part(cyl(0.09, 0.13, 6, 4), '#59614f', 0, [0, 3, 0]), part(box(6.4, 0.12, 0.12), '#59614f', 0, [-3.1, 5.9, 0]), ...[-3.2, -6].map((x) => part(box(0.34, 1.02, 0.28), '#b98a1a', 0, [x, 5.55, 0]))]),
};
const farCar = () => merge([part(box(1.84, 0.62, 4.7), '#ffffff', -1, [0, 0.6, 0]), part(box(1.6, 0.55, 2.5), '#0b1014', -2, [0, 1.17, -0.35]), part(box(1.88, 0.3, 3.6), '#141414', 0, [0, 0.2, 0])]);
export const CAR_COLORS = ['#d8dadb', '#15171a', '#6f7579', '#2a2d31', '#aeb4b8', '#4a1d1c', '#1c2b45', '#eceae4', '#39424a', '#5d5248'].map((c) => new Color(c)); export const TAXI = new Color('#e8a60c');

/** `near` instances come first in the buffer; only those are submitted to the shadow cascades. */
interface Pool { mesh: InstancedMesh; cap: number; range: number; near: number; /** Takes every instance beyond SHADOW_RANGE. */ far?: Pool }
const SHADOW_RANGE = 170, CAR_LOD = 110, NO_SHADOW = new Set(['vent', 'duct', 'antenna', 'skylight']);
const RANGE: Record<string, [number, number]> = { lamp: [420, 1400], signal: [420, 700], watertower: [1000, 900], bulkhead: [700, 2600], hvac: [520, 3600], vent: [260, 3000], duct: [420, 1800], antenna: [380, 1600], skylight: [300, 1600], fireescape: [380, 1600], hydrant: [170, 220], trash: [190, 320], bench: [170, 160], mailbox: [190, 160] };
const m4 = new Matrix4(), q4 = new Quaternion(), up = new Vector3(0, 1, 0), v3 = new Vector3(), s3 = new Vector3();

/** City furniture. One instanced pool per type, refilled in slices as the player moves. */
export class Props {
  readonly root = new Group(); private pools = new Map<string, Pool>(); private mat = propMaterial(); private leaf = treeMaterial(); private cars: Pool[] = []; private treeNear: Pool[] = []; private treeFar: Pool; private treeDist: Pool; private carFar: Pool; private jobs: (() => void)[] = []; private at = new Vector3(1e9, 0, 0); private ver = -1; density = 1;
  constructor() {
    const pool = (g: BufferGeometry, mat: MeshStandardMaterial, cap: number, range: number, shadow = true) => { const m = new InstancedMesh(g, mat, cap); m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; this.root.add(m); const o: Pool = { mesh: m, cap, range, near: 0 }; let all = 0; m.onBeforeShadow = () => { all = m.count; m.count = Math.min(all, o.near); }; m.onAfterShadow = () => { m.count = all; }; return o; };
    for (const [k, [range, cap]] of Object.entries(RANGE)) this.pools.set(k, pool(GEO[k](), this.mat, cap, range, range > 180 && !NO_SHADOW.has(k))); for (const [k, g] of Object.entries(FAR_GEO)) this.pools.get(k)!.far = pool(g(), this.mat, RANGE[k][1], RANGE[k][0], false);
    this.carFar = pool(farCar(), this.mat, 1600, 330, false); this.carFar.mesh.setColorAt(0, TAXI);
    for (const k of ['sedan', 'suv', 'taxi', 'van'] as const) { const p = pool(carGeometry(k), this.mat, 700, 330); p.mesh.setColorAt(0, TAXI); this.cars.push(p); } for (const i of [1, 2]) this.treeNear.push(pool(treeGeometry(true, i), this.leaf, 260, 75, false)); this.treeFar = pool(treeGeometry(false, 3), this.leaf, 2500, 950, true); this.treeDist = pool(treeGeometry(false, 4, true), this.leaf, 9000, 950, false);
  }
  /** Call every frame; does nothing unless tiles changed or the player moved far enough. */
  update(p: Vector3, version: number, tiles: () => Iterable<Entry>) {
    if (!this.jobs.length && (version !== this.ver || this.at.distanceToSquared(p) > 22 * 22)) { this.ver = version; this.at.copy(p); const c = p.clone(), list = [...tiles()]; for (const [k, o] of this.pools) this.jobs.push(() => this.fill(k, o, c, list)); this.jobs.push(() => this.fillCars(c, list), () => this.fillTrees(c, list)); }
    this.jobs.shift()?.(); this.jobs.shift()?.();
  }
  private each(kind: string, range: number, c: Vector3, list: Entry[], f: (x: number, y: number, z: number, r: number, s: number, d: number) => void) {
    for (const e of list) { const d = e.tile?.data, r = d?.head.props?.[kind]; if (!d || !r || Math.abs(d.cx - c.x) > range + 200 || Math.abs(d.cz - c.z) > range + 200) continue; const p = d.prop!; for (let i = r[0]; i < r[0] + r[1]; i++) { const o = i * PROP_STRIDE, x = p[o] + d.cx, z = p[o + 2] + d.cz, k = Math.hypot(x - c.x, z - c.z); if (k < range) f(x, p[o + 1], z, p[o + 3], p[o + 4], k); } }
  }
  private put(o: Pool, n: number, x: number, y: number, z: number, r: number, s: number) { o.mesh.setMatrixAt(n, m4.compose(v3.set(x, y, z), q4.setFromAxisAngle(up, r), s3.setScalar(s))); }
  private done(o: Pool, n: number, near = n) { o.near = near; o.mesh.count = n; o.mesh.visible = n > 0; o.mesh.instanceMatrix.clearUpdateRanges(); o.mesh.instanceMatrix.addUpdateRange(0, n * 16); o.mesh.instanceMatrix.needsUpdate = true; if (o.mesh.instanceColor) o.mesh.instanceColor.needsUpdate = true; }
  private fill(k: string, o: Pool, c: Vector3, list: Entry[]) {
    let n = 0, near = 0, m = 0; const q = o.far;
    for (const pass of [0, 1]) { this.each(k, o.range, c, list, (x, y, z, r, s, d) => { if (d < SHADOW_RANGE !== (pass === 0)) return; const z1 = k === 'signal' ? 1 : s; if (pass && q) { if (m < q.cap) this.put(q, m++, x, y, z, r, z1); } else if (n < o.cap) this.put(o, n++, x, y, z, r, z1); }); if (!pass) near = n; }
    this.done(o, n, near); if (q) this.done(q, m, 0);
  }
  private fillCars(c: Vector3, list: Entry[]) {
    const n = [0, 0, 0, 0]; let m = 0; const f = this.carFar;
    this.each('car', 330, c, list, (x, y, z, r, s, d) => {
      const t = s % 11 < 5 ? 0 : s % 11 < 8 ? 1 : s % 11 < 9 ? 2 : 3, col = t === 2 ? TAXI : CAR_COLORS[(s * 7) % 10 | 0], o = d < CAR_LOD ? this.cars[t] : f; if (o === f) { if (m < f.cap) { this.put(f, m, x, y, z, r, 1); f.mesh.setColorAt(m++, col); } }
      else if (n[t] < o.cap) { this.put(o, n[t], x, y, z, r, 1); o.mesh.setColorAt(n[t]++, col); }
    }); this.cars.forEach((o, i) => this.done(o, n[i])); this.done(f, m, 0);
  }
  private fillTrees(c: Vector3, list: Entry[]) {
    const n = [0, 0]; let f = 0, g = 0, i = 0;
    this.each('tree', 950, c, list, (x, y, z, r, s, d) => { i++; if (d < 75 && n[i & 1] < 260) this.put(this.treeNear[i & 1], n[i & 1]++, x, y - 0.1, z, r, s); else if (d < SHADOW_RANGE && f < this.treeFar.cap) this.put(this.treeFar, f++, x, y - 0.1, z, r, s); else if (g < this.treeDist.cap && (d < 350 || (i * 0.618) % 1 < this.density)) this.put(this.treeDist, g++, x, y - 0.1, z, r, s); });
    this.treeNear.forEach((o, k) => this.done(o, n[k])); this.done(this.treeFar, f); this.done(this.treeDist, g, 0);
  }
  dispose() { for (const o of [...[...this.pools.values()].flatMap((x) => (x.far ? [x, x.far] : [x])), ...this.cars, this.carFar, ...this.treeNear, this.treeFar, this.treeDist]) { o.mesh.geometry.dispose(); o.mesh.dispose(); } this.mat.dispose(); this.leaf.dispose(); }
}
