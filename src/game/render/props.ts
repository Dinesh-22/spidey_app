import { BufferAttribute, BufferGeometry, Color, ConeGeometry, DynamicDrawUsage, IcosahedronGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { PROP_STRIDE } from '../world/format';
import type { Entry } from '../world/streamer';
import { shared } from './env';
import { box, cyl, merge, part, propMaterial } from './parts';
import { farSignal, signalCode, signalGeometry, signalMaterial } from './signals';
import { CAR_COLORS, carGeometry, parkedKind, TAXI, vehicleMaterial, VEHICLES } from './vehicles';

/** Crown outlines: broad spreading, and upright oval. */
const CROWN = [{ y: 3.5, h: 4.4, r: 1.75, blob: 1.38 }, { y: 3.1, h: 5.6, r: 1.2, blob: 1.2 }];
/** Alpha-free foliage: fine leaf facets over a dark inner mass, so crowns read as volume instead of loose confetti. */
function treeGeometry(dense: boolean, seed: number, distant = false): BufferGeometry {
  let s = seed * 7919 + 13; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), k0 = CROWN[seed % 2], parts: BufferGeometry[] = [part(cyl(0.09, 0.19, 3.6, dense ? 7 : distant ? 3 : 5), '#43372d', 0, [0, 1.8, 0])], blobs: [Vector3, number][] = [];
  for (let i = 0; i < (dense ? 13 : 7); i++) {
    const a = i * 2.4 + r(), h = (i + 0.5) / (dense ? 13 : 7), rad = k0.r * Math.sin((0.2 + h * 0.74) * Math.PI) * (0.75 + 0.35 * r()); blobs.push([new Vector3(Math.cos(a) * rad, k0.y + h * k0.h, Math.sin(a) * rad), k0.blob * (0.8 + r() * 0.45)]);
    if (dense && i < 7) parts.push(part(cyl(0.03, 0.065, 2.4, 4), '#43372d', 0, [Math.cos(a) * 0.65, 3.9, Math.sin(a) * 0.65], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]));
  }
  const P: number[] = [], N: number[] = [], C: number[] = [], c = new Color(), mid = new Vector3(0, k0.y + k0.h * 0.45, 0), n = new Vector3(), u = new Vector3(), v = new Vector3(), o = new Vector3();
  for (const [p, rr] of blobs) {
    if (!distant) {
      const g = new IcosahedronGeometry(rr * 0.8, dense ? 1 : 0), q = g.attributes.position; // Shaded core: darker towards the inside and underneath.
      for (let i = 0; i < q.count; i++) { o.fromBufferAttribute(q, i); const w = 1 + 0.16 * Math.sin(o.x * 5 + p.y) * Math.cos(o.z * 5 + p.x); o.multiplyScalar(w); n.copy(o).normalize(); o.add(p); P.push(o.x, o.y, o.z); N.push(n.x, n.y, n.z); c.setHSL(0.25, 0.4, 0.058 + 0.028 * Math.max(0, n.y)); C.push(c.r, c.g, c.b); } g.dispose();
    }
    for (let i = 0; i < (dense ? 105 : distant ? 5 : 20); i++) {
      n.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(); o.copy(p).addScaledVector(n, rr * (0.8 + 0.28 * r())); u.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize(); v.crossVectors(n, u).addScaledVector(n, (r() - 0.5) * 0.9).normalize(); const k = (dense ? 0.17 : distant ? 0.98 : 0.42) * (0.7 + r() * 0.6), nn = o.clone().sub(mid).normalize().lerp(n, 0.55).normalize(); if (nn.y < 0) nn.y *= 0.4;
      c.setHSL(0.23 + r() * 0.045, 0.36 + r() * 0.12, 0.062 + r() * 0.045 + Math.max(0, n.y) * 0.045); const q = [o.clone().addScaledVector(u, k), o.clone().addScaledVector(v, k * 0.62), o.clone().addScaledVector(u, -k), o.clone().addScaledVector(v, -k * 0.62)]; for (const j of [0, 1, 2, 0, 2, 3]) { P.push(q[j].x, q[j].y, q[j].z); N.push(nn.x, nn.y, nn.z); C.push(c.r, c.g, c.b); }
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('aGlow', new BufferAttribute(new Float32Array(P.length / 3), 1)); return merge([...parts, g]);
}
/** Overlapping leaf cells painted on the crown: xy tilts the normal per leaf, z is its tone, dark in the gaps. Fades to flat before it can shimmer. */
const LEAVES = /* glsl */ `varying vec3 vLeaf;
vec3 lh3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
vec3 leaves(vec3 p){float w=length(fwidth(p))*6.5,k=1.-smoothstep(.35,1.1,w);if(k<=0.)return vec3(0.);p*=6.5;vec3 c=floor(p-.5),id=vec3(0.);float d=9.;
 for(int i=0;i<8;i++){vec3 o=c+vec3(i&1,(i>>1)&1,(i>>2)&1),h=lh3(o),v=p-o-.2-.6*h;v+=v.yzx*(h.zxy-.5)*1.7;float q=dot(v,v);if(q<d){d=q;id=h;}}
 return vec3(id.xy-.5,mix(.6*(id.z-.45),-.5,smoothstep(.12,.5,d)))*k;}`;
function treeMaterial() {
  const m = propMaterial(0.85); const base = m.onBeforeCompile; m.side = 2; m.customProgramCacheKey = () => 'tree';
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); s.uniforms.uTime = shared.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;varying vec3 vLeaf;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvLeaf=position;').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat sw=smoothstep(3.,8.,position.y);float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.17;transformed.x+=sw*(sin(uTime*1.1+ph)*.09+sin(uTime*3.7+position.z*2.+ph)*.03);transformed.z+=sw*cos(uTime*.9+ph)*.07;\nfloat sp=fract(sin(dot(floor(instanceMatrix[3].xz),vec2(12.99,78.23)))*43758.5);if(position.y>2.6)vColor.xyz*=mix(mix(vec3(.80,.95,.80),vec3(1.30,1.12,.72),step(.38,sp)),vec3(1.0,1.18,.98),step(.72,sp))*(.85+.3*fract(sp*17.));\n#endif'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${LEAVES}`).replace('#include <color_fragment>', '#include <color_fragment>\nvec3 lf=vLeaf.y>2.6?leaves(vLeaf):vec3(0.);diffuseColor.rgb*=1.+lf.z;').replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal+vec3(lf.xy,0.)*.75);vec3 nonPerturbedNormal=normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.9,1.1,.35)*.05*max(directLight.color.r,0.);'); }; return m;
}
const GEO: Record<string, () => BufferGeometry> = {
  lamp: () => merge([part(cyl(0.075, 0.12, 8, 8), '#3a3f41', 0, [0, 4, 0]), part(cyl(0.17, 0.21, 0.7, 8), '#33383a', 0, [0, 0.35, 0]), part(cyl(0.045, 0.055, 2.3, 6), '#3a3f41', 0, [0, 8.15, 1.05], [Math.PI / 2 - 0.16, 0, 0]), part(box(0.3, 0.13, 0.75), '#4a5052', 0, [0, 8.32, 2.35]), part(box(0.22, 0.03, 0.55), '#ffd9a0', 9, [0, 8.24, 2.35])]),
  signal: signalGeometry,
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
  shelter: () => { const f = '#2b3034', p = [part(box(4.1, 0.1, 1.45), f, 0, [0, 2.5, 0.05]), part(box(3.9, 0.02, 1.25), '#fff1d6', 2.6, [0, 2.44, 0.05]), part(box(4, 1.9, 0.03), '#6f8790', -2, [0, 1.3, -0.5]), part(box(4, 0.06, 0.06), f, 0, [0, 0.34, -0.5]), part(box(4, 0.06, 0.06), f, 0, [0, 1.35, -0.5]), part(box(2.2, 0.06, 0.38), '#7a5a3c', 0, [-0.6, 0.47, -0.26]), part(box(0.14, 2.15, 1.15), f, 0, [1.95, 1.2, 0.02])]; for (const x of [-1.98, 0, 1.98]) p.push(part(box(0.08, 2.5, 0.08), f, 0, [x, 1.25, -0.5])); for (const x of [-1.5, 0.3]) p.push(part(box(0.06, 0.46, 0.32), f, 0, [x, 0.23, -0.26])); for (const s of [-1, 1]) p.push(part(box(0.02, 1.7, 0.92), s > 0 ? '#e6552f' : '#2f8fae', 1.5, [1.95 + s * 0.08, 1.25, 0.02]), part(box(0.022, 0.3, 0.6), '#f4efe2', 1.7, [1.95 + s * 0.085, 1.55, 0.02])); return merge(p); },
  newsbox: () => { const p: BufferGeometry[] = []; [['#b3271f', -0.55], ['#1f5fa8', 0], ['#d8a51c', 0.55]].forEach(([c, x]) => { p.push(part(box(0.46, 0.8, 0.42), c as string, 0, [x as number, 0.72, 0]), part(box(0.38, 0.3, 0.02), '#d9d6cb', 0, [x as number, 0.86, -0.215]), part(box(0.38, 0.14, 0.02), '#22262a', 0, [x as number, 0.5, -0.215]), part(box(0.34, 0.32, 0.3), '#2b2e31', 0, [x as number, 0.16, 0])); }); return merge(p); },
  rack: () => { const p: BufferGeometry[] = []; for (const z of [-0.9, 0, 0.9]) p.push(part(new TorusGeometry(0.3, 0.027, 6, 14, Math.PI), '#7d858a', 0, [0, 0.6, 0], [0, Math.PI / 2, 0]).translate(z, 0, 0), ...[-0.3, 0.3].map((y) => part(cyl(0.027, 0.027, 0.6, 6), '#7d858a', 0, [z, 0.3, y]))); for (const [x, c] of [[-0.78, '#1d6b52'], [0.14, '#a63022']] as const) { for (const z of [-0.5, 0.52]) p.push(part(new TorusGeometry(0.32, 0.024, 5, 20), '#17191b', 0, [x, 0.34, z], [0, 0, 0]).translate(-x, 0, -z).rotateY(Math.PI / 2).translate(x, 0, z)); for (const [y, z, l, a] of [[0.62, 0, 0.66, 0], [0.48, 0.03, 0.62, 0.72], [0.5, -0.28, 0.5, -0.85]]) p.push(part(box(0.034, 0.034, l), c, 0, [x, y, z], [a, 0, 0])); p.push(part(box(0.1, 0.05, 0.22), '#15171a', 0, [x, 0.86, -0.2]), part(box(0.46, 0.03, 0.03), '#4c5257', 0, [x, 0.95, 0.38]), part(cyl(0.018, 0.018, 0.62, 5), '#4c5257', 0, [x, 0.65, 0.44], [0.22, 0, 0])); } return merge(p); },
  planter: () => { const p = [part(box(1.5, 0.5, 0.62), '#8b8780', 0, [0, 0.25, 0]), part(box(1.58, 0.07, 0.7), '#a19c93', 0, [0, 0.5, 0]), part(box(1.38, 0.04, 0.5), '#2d231b', 0, [0, 0.53, 0])]; for (let i = 0; i < 9; i++) { const x = -0.6 + i * 0.15, h = 0.17 + 0.09 * ((i * 7) % 4) / 3; p.push(part(new SphereGeometry(h, 6, 4), ['#26401c', '#33512a', '#3d5a22'][i % 3], 0, [x, 0.56 + h * 0.7, ((i * 5) % 3 - 1) * 0.12])); if (i % 2) p.push(part(new SphereGeometry(0.055, 5, 3), i % 4 === 1 ? '#c94f6d' : '#e0b84a', 0, [x + 0.05, 0.62 + h * 1.6, ((i * 5) % 3 - 1) * 0.12])); } return merge(p); },
  barrier: () => { const p: BufferGeometry[] = [part(box(1.9, 0.06, 0.06), '#c4c6c4', 0, [0, 0.5, 0])]; for (let i = 0; i < 8; i++) p.push(part(box(0.2375, 0.24, 0.05), i % 2 ? '#e8e6df' : '#d8541a', 0, [-0.83 + i * 0.2375, 0.88, 0])); for (const x of [-0.75, 0.75]) for (const s of [-1, 1]) p.push(part(box(0.06, 1.12, 0.05), '#d8d6cd', 0, [x, 0.54, s * 0.19], [s * -0.34, 0, 0])); for (const x of [-0.75, 0.75]) p.push(part(cyl(0.08, 0.08, 0.13, 8), '#ff9a2e', 7, [x, 1.1, 0])); for (const [x, z] of [[-1.4, 0.1], [1.45, -0.1]]) p.push(part(box(0.4, 0.04, 0.4), '#1c1d1f', 0, [x, 0.02, z]), part(cyl(0.035, 0.15, 0.68, 10), '#dd5215', 0, [x, 0.38, z]), part(cyl(0.077, 0.108, 0.18, 10), '#efede6', 0, [x, 0.42, z])); return merge(p); },
  awning: () => { const p: BufferGeometry[] = [], w = 4.5, n = 10, a = Math.atan2(0.62, 1.05), l = Math.hypot(0.62, 1.05); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * (w / n), paint = i % 2 === 0; p.push(part(box(w / n, 0.03, l), paint ? '#ffffff' : '#cfc9ba', paint ? -1 : 0, [0, 0, 0], [a, 0, 0]).translate(x, -0.31, 0.53), part(box(w / n, 0.2, 0.02), paint ? '#ffffff' : '#cfc9ba', paint ? -1 : 0, [x, -0.71, 1.05])); } for (const s of [-1, 1]) p.push(part(cyl(0.015, 0.015, 1.05, 4), '#34383b', 0, [s * (w / 2 - 0.05), -0.62, 0.53], [Math.PI / 2, 0, 0])); return merge(p); },
  balcony: () => { const p = [part(box(2.7, 0.14, 1), '#8f8b83', 0, [0, 0, 0.5]), part(box(2.7, 0.05, 0.05), '#33383b', 0, [0, 1.05, 0.97]), part(box(2.62, 0.78, 0.02), '#5b7078', -2, [0, 0.58, 0.97])]; for (const s of [-1, 1]) p.push(part(box(0.05, 0.05, 0.95), '#33383b', 0, [s * 1.32, 1.05, 0.5]), part(box(0.05, 1, 0.05), '#33383b', 0, [s * 1.32, 0.55, 0.97]), part(box(0.02, 0.78, 0.9), '#5b7078', -2, [s * 1.32, 0.58, 0.5])); return merge(p); },
  fan: () => { const p = [part(box(1.05, 0.7, 1.05), '#a4a7a5', 0, [0, 0.45, 0]), part(box(1.2, 0.1, 1.2), '#4c4f50', 0, [0, 0.05, 0]), part(cyl(0.42, 0.46, 0.18, 14), '#7f8485', 0, [0, 0.88, 0]), part(cyl(0.36, 0.36, 0.02, 14), '#191b1c', 0, [0, 0.975, 0])]; for (let i = 0; i < 3; i++) p.push(part(box(0.7, 0.02, 0.1), '#5e6365', 0, [0, 0.99, 0], [0, (i * Math.PI) / 3, 0])); for (let i = 0; i < 4; i++) p.push(part(box(1.07, 0.03, 0.8), '#6f7473', 0, [0, 0.25 + i * 0.13, 0])); return merge(p); },
  pipes: () => { const p: BufferGeometry[] = []; for (const [x, c, r] of [[-0.22, '#8e9393', 0.07], [0, '#a8763a', 0.045], [0.2, '#787d7f', 0.09]] as const) p.push(part(cyl(r, r, 3.8, 8), c, 0, [x, 0.3, 0], [Math.PI / 2, 0, 0]), part(cyl(r, r, 0.36, 8), c, 0, [x, 0.15, 1.88]), part(cyl(r * 1.35, r * 1.35, 0.08, 8), '#4a4e50', 0, [x, 0.3, -0.4], [Math.PI / 2, 0, 0])); for (const z of [-1.4, 0.2, 1.5]) p.push(part(box(0.7, 0.18, 0.14), '#5b4a38', 0, [0, 0.09, z])); return merge(p); },
  hatch: () => merge([part(box(1.15, 0.4, 1.3), '#6d7173', 0, [0, 0.2, 0]), part(box(1.3, 0.07, 1.42), '#8e9394', 0, [0, 0.45, 0.02], [-0.03, 0, 0]), part(box(0.28, 0.05, 0.06), '#2a2c2e', 0, [0, 0.52, 0.55]), part(cyl(0.02, 0.02, 1, 5), '#c8a21d', 0, [0.6, 0.9, -0.6]), part(cyl(0.02, 0.02, 1, 5), '#c8a21d', 0, [-0.6, 0.9, -0.6]), part(box(1.2, 0.04, 0.04), '#c8a21d', 0, [0, 1.38, -0.6])]),
  mailbox: () => merge([part(box(0.5, 0.95, 0.55), '#31475e', 0, [0, 0.72, 0]), part(cyl(0.27, 0.27, 0.5, 12), '#31475e', 0, [0, 1.2, 0], [0, 0, Math.PI / 2]), part(box(0.4, 0.25, 0.45), '#23303e', 0, [0, 0.12, 0])]),
};

/** Silhouette-only stand-ins drawn beyond SHADOW_RANGE, where the full models are a few pixels tall. */
const FAR_GEO: Record<string, () => BufferGeometry> = {
  watertower: () => merge([part(cyl(1.7, 1.75, 3.3, 8), '#5f4b3b', 0, [0, 5.1, 0]), part(new ConeGeometry(1.95, 1.05, 8), '#7a6a58', 0, [0, 7.25, 0]), ...[-1.2, 1.2].flatMap((x) => [-1.2, 1.2].map((z) => part(box(0.17, 3.4, 0.17), '#2e2c2a', 0, [x, 1.7, z])))]),
  hvac: () => merge([part(box(2.2, 1.6, 3), '#8b8e8d', 0, [0, 0.9, 0]), ...[-0.75, 0.75].map((z) => part(box(0.95, 0.16, 0.95), '#3a3d3f', 0, [0, 1.78, z]))]),
  fireescape: () => merge([part(box(3.6, 0.05, 1.05), '#2b2a2a', 0, [0, 0, 0.55]), part(box(3.6, 0.06, 0.05), '#2b2a2a', 0, [0, 0.98, 1.05]), part(box(3.6, 0.06, 0.05), '#2b2a2a', 0, [0, 0.5, 1.05]), part(box(0.05, 4.5, 0.4), '#2b2a2a', 0, [0.2, 1.65, 0.45], [0, 0, -0.75])]),
  signal: farSignal,
};

/** `near` instances come first in the buffer; only those are submitted to the shadow cascades. */
interface Pool { mesh: InstancedMesh; cap: number; range: number; near: number; /** Takes every instance beyond SHADOW_RANGE. */ far?: Pool }
const SHADOW_RANGE = 170, CAR_LOD = 60, SPECK = 130, NO_SHADOW = new Set(['vent', 'duct', 'antenna', 'skylight', 'awning', 'balcony', 'fan', 'pipes', 'hatch', 'shelter']);
/** Small fittings that Low draws to half the distance. */
const CLUTTER = new Set(['newsbox', 'rack', 'planter', 'barrier', 'awning', 'balcony', 'fan', 'pipes', 'hatch']);
const RANGE: Record<string, [number, number]> = { lamp: [420, 1400], signal: [420, 700], watertower: [1000, 900], bulkhead: [700, 2600], hvac: [520, 3600], vent: [260, 3000], duct: [420, 1800], antenna: [380, 1600], skylight: [300, 1600], fireescape: [380, 1600], hydrant: [170, 220], trash: [190, 320], bench: [170, 160], mailbox: [190, 160], shelter: [260, 160], newsbox: [150, 220], rack: [150, 240], planter: [170, 300], barrier: [180, 120], awning: [150, 500], balcony: [260, 1200], fan: [150, 700], pipes: [150, 500], hatch: [150, 400] };
/** Awning cloth. The generator picks one by adding whole turns to the yaw, which keeps both bays of a shop alike. */
const CLOTH = ['#7c1f22', '#1d4a34', '#1f3556', '#8a5a1e', '#2a2c30', '#5d2347', '#0f5a63'].map((c) => new Color(c));
const m4 = new Matrix4(), q4 = new Quaternion(), up = new Vector3(0, 1, 0), v3 = new Vector3(), s3 = new Vector3();

/** One shape for every parked car too far away to tell apart. */
const speck = () => merge([part(box(1.84, 0.62, 4.7), '#ffffff', -1, [0, 0.6, 0]), part(box(1.6, 0.55, 2.5), '#0b1014', -2, [0, 1.17, -0.35]), part(box(1.88, 0.3, 3.6), '#141414', 0, [0, 0.2, 0])]);

/** City furniture. One instanced pool per type, refilled in slices as the player moves. */
export class Props {
  readonly root = new Group(); private pools = new Map<string, Pool>(); private mat = propMaterial(); private signal = signalMaterial(); private paint = VEHICLES.slice(0, 4).map((k) => vehicleMaterial(k, false)); private leaf = treeMaterial(); private cars: Pool[] = []; private treeNear: Pool[] = []; private treeFar: Pool; private treeDist: Pool; private carFar: Pool[]; private carSpeck: Pool; private jobs: (() => void)[] = []; private at = new Vector3(1e9, 0, 0); private ver = -1; density = 1;
  constructor() {
    const pool = (g: BufferGeometry, mat: MeshStandardMaterial, cap: number, range: number, shadow = true) => { const m = new InstancedMesh(g, mat, cap); m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; this.root.add(m); const o: Pool = { mesh: m, cap, range, near: 0 }; let all = 0; m.onBeforeShadow = () => { all = m.count; m.count = Math.min(all, o.near); }; m.onAfterShadow = () => { m.count = all; }; return o; };
    for (const [k, [range, cap]] of Object.entries(RANGE)) this.pools.set(k, pool(GEO[k](), k === 'signal' ? this.signal : this.mat, cap, range, range > 180 && !NO_SHADOW.has(k))); for (const [k, g] of Object.entries(FAR_GEO)) this.pools.get(k)!.far = pool(g(), k === 'signal' ? this.signal : this.mat, RANGE[k][1], RANGE[k][0], false);
    this.pools.get('awning')!.mesh.setColorAt(0, CLOTH[0]);
    this.carFar = VEHICLES.slice(0, 4).map((k) => { const p = pool(carGeometry(k, false, true), this.mat, 900, 330, false); p.mesh.setColorAt(0, TAXI); return p; }); this.carSpeck = pool(speck(), this.mat, 1600, 330, false); this.carSpeck.mesh.setColorAt(0, TAXI);
    { const o = this.pools.get('signal')!; for (const q of [o, o.far!]) q.mesh.setColorAt(0, signalCode(0)); }
    for (const [i, k] of VEHICLES.slice(0, 4).entries()) { const p = pool(carGeometry(k), this.paint[i], 700, 330); p.mesh.setColorAt(0, TAXI); this.cars.push(p); } for (const i of [1, 2]) this.treeNear.push(pool(treeGeometry(true, i), this.leaf, 260, 75, false)); this.treeFar = pool(treeGeometry(false, 3), this.leaf, 2500, 950, true); this.treeDist = pool(treeGeometry(false, 4, true), this.leaf, 9000, 950, false);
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
    for (const pass of [0, 1]) { this.each(k, o.range * (CLUTTER.has(k) ? Math.min(1, this.density * 1.1) : 1), c, list, (x, y, z, r, s, d) => { if (d < SHADOW_RANGE !== (pass === 0)) return; const z1 = k === 'signal' ? 1 : s; if (k === 'signal') { const t = pass && q ? q : o, i = pass && q ? m : n; if (i < t.cap) t.mesh.setColorAt(i, signalCode(s)); } if (pass && q) { if (m < q.cap) this.put(q, m++, x, y, z, r, z1); } else if (n < o.cap) { if (k === 'awning') o.mesh.setColorAt(n, CLOTH[Math.max(0, Math.floor((r + Math.PI) / (2 * Math.PI))) % CLOTH.length]); this.put(o, n++, x, y, z, r, z1); } }); if (!pass) near = n; }
    this.done(o, n, near); if (q) this.done(q, m, 0);
  }
  private fillCars(c: Vector3, list: Entry[]) {
    const n = [0, 0, 0, 0], m = [0, 0, 0, 0], far = this.carSpeck; let f = 0;
    this.each('car', 330, c, list, (x, y, z, r, s, d) => {
      const t = parkedKind(s), col = t === 2 ? TAXI : CAR_COLORS[(s * 7) % 10 | 0]; if (d > SPECK) { if (f < far.cap) { this.put(far, f, x, y, z, r, 1); far.mesh.setColorAt(f++, col); } return; } const near = d < CAR_LOD, o = (near ? this.cars : this.carFar)[t], k = near ? n : m; if (k[t] < o.cap) { this.put(o, k[t], x, y, z, r, 1); o.mesh.setColorAt(k[t]++, col); }
    }); this.cars.forEach((o, i) => this.done(o, n[i])); this.carFar.forEach((o, i) => this.done(o, m[i], 0)); this.done(far, f, 0);
  }
  private fillTrees(c: Vector3, list: Entry[]) {
    const n = [0, 0]; let f = 0, g = 0, i = 0;
    this.each('tree', 950, c, list, (x, y, z, r, s, d) => { i++; if (d < 75 && n[i & 1] < 260) this.put(this.treeNear[i & 1], n[i & 1]++, x, y - 0.1, z, r, s); else if (d < SHADOW_RANGE && f < this.treeFar.cap) this.put(this.treeFar, f++, x, y - 0.1, z, r, s); else if (g < this.treeDist.cap && (d < 350 || (i * 0.618) % 1 < this.density)) this.put(this.treeDist, g++, x, y - 0.1, z, r, s); });
    this.treeNear.forEach((o, k) => this.done(o, n[k])); this.done(this.treeFar, f); this.done(this.treeDist, g, 0);
  }
  dispose() { for (const o of [...[...this.pools.values()].flatMap((x) => (x.far ? [x, x.far] : [x])), ...this.cars, ...this.carFar, this.carSpeck, ...this.treeNear, this.treeFar, this.treeDist]) { o.mesh.geometry.dispose(); o.mesh.dispose(); } this.mat.dispose(); this.signal.dispose(); for (const m of this.paint) m.dispose(); this.leaf.dispose(); }
}
