import { Bone, BufferAttribute, BufferGeometry, Color, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { addLampLight } from '../render/env';

/** Bind pose: T-pose, facing -Z, right hand +X, feet at y=0. Metres. */
export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL'] as const;
export type BoneName = (typeof BONES)[number];
const PARENT: Record<BoneName, BoneName | null> = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', armR: 'chest', foreR: 'armR', handR: 'foreR', armL: 'chest', foreL: 'armL', handL: 'foreL', legR: 'hips', shinR: 'legR', footR: 'shinR', legL: 'hips', shinL: 'legL', footL: 'shinL' };
type V = [number, number, number];
const J: Record<BoneName, V> = {
  hips: [0, 0.98, 0], spine: [0, 1.09, 0.005], chest: [0, 1.25, 0.01], neck: [0, 1.5, 0.015], head: [0, 1.585, 0], armR: [0.185, 1.445, 0.01], foreR: [0.465, 1.445, 0.015], handR: [0.72, 1.445, 0.0], armL: [-0.185, 1.445, 0.01], foreL: [-0.465, 1.445, 0.015], handL: [-0.72, 1.445, 0.0],
  legR: [0.092, 0.93, 0], shinR: [0.1, 0.5, -0.008], footR: [0.102, 0.085, 0.02], legL: [-0.092, 0.93, 0], shinL: [-0.1, 0.5, -0.008], footL: [-0.102, 0.085, 0.02],
};
export const HIP_HEIGHT = J.hips[1];

/** Rounded cone: endpoints with radii, bone weight owner, and blend softness. */
interface Prim { a: V; b: V; ra: number; rb: number; bone: BoneName; k: number }
const mir = (p: V): V => [-p[0], p[1], p[2]];
function bodyPrims(bulk: number): Prim[] {
  const out: Prim[] = [], P = (a: V, b: V, ra: number, rb: number, bone: BoneName, k = 0.03) => out.push({ a, b, ra: ra * bulk, rb: rb * bulk, bone, k }), S = (a: V, b: V, ra: number, rb: number, bone: string, k = 0.025) => { P(a, b, ra, rb, (bone + 'R') as BoneName, k); P(mir(a), mir(b), ra, rb, (bone + 'L') as BoneName, k); };
  P([-0.055, 0.955, 0.005], [0.055, 0.955, 0.005], 0.112, 0.112, 'hips', 0.05); P([0, 1.0, 0], [0, 1.13, 0], 0.112, 0.103, 'spine', 0.05); P([-0.03, 1.1, 0], [0.03, 1.1, 0], 0.1, 0.1, 'spine', 0.05);
  P([-0.07, 1.285, 0.015], [0.07, 1.285, 0.015], 0.115, 0.115, 'chest', 0.06); P([-0.1, 1.385, 0.02], [0.1, 1.385, 0.02], 0.095, 0.095, 'chest', 0.05); P([-0.075, 1.36, -0.058], [0.075, 1.36, -0.058], 0.064, 0.064, 'chest', 0.035); // rib cage, shoulders, pecs
  P([0, 1.45, 0.03], [0, 1.555, 0.005], 0.062, 0.054, 'neck', 0.04); P([0.03, 1.475, 0.035], [0.14, 1.455, 0.02], 0.05, 0.05, 'chest', 0.04); P([-0.03, 1.475, 0.035], [-0.14, 1.455, 0.02], 0.05, 0.05, 'chest', 0.04); // traps
  P([0.05, 1.16, 0.03], [0.085, 1.33, 0.05], 0.055, 0.075, 'chest', 0.05); P([-0.05, 1.16, 0.03], [-0.085, 1.33, 0.05], 0.055, 0.075, 'chest', 0.05); // lats
  S([0.195, 1.45, 0.01], [0.225, 1.44, 0.01], 0.072, 0.066, 'arm', 0.035); S([0.2, 1.445, 0.01], [0.45, 1.445, 0.015], 0.052, 0.042, 'arm'); S([0.29, 1.447, -0.012], [0.38, 1.447, -0.012], 0.041, 0.038, 'arm', 0.02); S([0.27, 1.443, 0.032], [0.37, 1.443, 0.03], 0.038, 0.034, 'arm', 0.02);
  S([0.465, 1.445, 0.015], [0.545, 1.445, 0.01], 0.041, 0.046, 'fore'); S([0.545, 1.445, 0.01], [0.71, 1.445, 0.0], 0.044, 0.028, 'fore');
  S([0.09, 0.91, 0.0], [0.1, 0.72, -0.008], 0.093, 0.077, 'leg', 0.04); S([0.1, 0.72, -0.008], [0.1, 0.52, -0.01], 0.075, 0.053, 'leg'); S([0.072, 0.93, 0.052], [0.08, 0.9, 0.058], 0.078, 0.072, 'leg', 0.05); S([0.118, 0.66, -0.03], [0.112, 0.58, -0.028], 0.042, 0.036, 'leg', 0.03);
  S([0.1, 0.5, -0.012], [0.1, 0.48, -0.012], 0.052, 0.05, 'shin'); S([0.1, 0.46, 0.0], [0.102, 0.12, 0.018], 0.049, 0.034, 'shin'); S([0.108, 0.4, 0.028], [0.106, 0.3, 0.028], 0.044, 0.034, 'shin', 0.03); S([0.09, 0.38, 0.026], [0.092, 0.31, 0.026], 0.038, 0.03, 'shin', 0.03);
  S([0.102, 0.075, 0.045], [0.105, 0.05, -0.09], 0.044, 0.04, 'foot', 0.03); S([0.105, 0.045, -0.09], [0.107, 0.036, -0.165], 0.041, 0.031, 'foot', 0.03); S([0.102, 0.13, 0.02], [0.102, 0.09, 0.02], 0.046, 0.05, 'foot', 0.03);
  return out;
}
function headPrims(): Prim[] {
  const h = (a: V, b: V, ra: number, rb: number, k = 0.03): Prim => ({ a, b, ra, rb, bone: 'head', k });
  return [h([0, 1.7, 0.012], [0, 1.715, 0.0], 0.094, 0.09, 0.04), h([0, 1.665, -0.03], [0, 1.62, -0.044], 0.066, 0.047, 0.04), h([-0.03, 1.625, -0.02], [0.03, 1.625, -0.02], 0.05, 0.05, 0.04), h([0, 1.69, -0.088], [0, 1.66, -0.096], 0.012, 0.013, 0.02), h([0, 1.76, -0.055], [0, 1.795, 0.04], 0.022, 0.02, 0.025), h([0, 1.555, 0.005], [0, 1.62, 0.01], 0.055, 0.058, 0.04)];
}
function handPrims(s: 1 | -1): Prim[] {
  const b = (s > 0 ? 'handR' : 'handL') as BoneName, p = (a: V, c: V, r: number, q: number, k = 0.012): Prim => ({ a: [a[0] * s, a[1], a[2]], b: [c[0] * s, c[1], c[2]], ra: r, rb: q, bone: b, k }), y = 1.445, out = [p([0.7, y, 0], [0.76, y, -0.002], 0.027, 0.026, 0.02), p([0.775, y, -0.022], [0.775, y, 0.022], 0.022, 0.021, 0.02)];
  // Relaxed, slightly curled fingers (palm faces down in bind pose).
  for (let i = 0; i < 4; i++) { const z = -0.033 + i * 0.0215, l = [0.95, 1.05, 1, 0.8][i], x = 0.8; out.push(p([x, y, z], [x + 0.036 * l, y - 0.006, z * 1.05], 0.0118, 0.0108), p([x + 0.036 * l, y - 0.006, z * 1.05], [x + 0.056 * l, y - 0.026, z * 1.02], 0.0106, 0.0098), p([x + 0.056 * l, y - 0.026, z * 1.02], [x + 0.054 * l, y - 0.046, z], 0.0098, 0.009)); }
  out.push(p([0.735, y - 0.008, -0.028], [0.765, y - 0.016, -0.054], 0.0145, 0.0125), p([0.765, y - 0.016, -0.054], [0.795, y - 0.026, -0.056], 0.012, 0.0105)); return out;
}

function sdPrim(p: Prim, x: number, y: number, z: number): number {
  const ax = p.b[0] - p.a[0], ay = p.b[1] - p.a[1], az = p.b[2] - p.a[2], px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2], t = Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az)));
  return Math.hypot(px - ax * t, py - ay * t, pz - az * t) - (p.ra + (p.rb - p.ra) * t);
}
function field(ps: Prim[], x: number, y: number, z: number): number {
  let d = 1;
  for (const p of ps) { const e = sdPrim(p, x, y, z); if (e > d + p.k) continue; const h = Math.max(p.k - Math.abs(d - e), 0) / p.k; d = Math.min(d, e) - h * h * p.k * 0.25; }
  return d;
}

interface Buf { pos: number[]; nor: number[]; idx: number[]; si: number[]; sw: number[]; bind: number[] }
/** Naive surface nets over the primitives' bounds; smooth, watertight and quad-dominant. */
function polygonise(ps: Prim[], cell: number, out: Buf, weights: (x: number, y: number, z: number) => [number, number][]) {
  const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of ps) for (const [q, r] of [[p.a, p.ra], [p.b, p.rb]] as const) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i] - r - cell * 2); hi[i] = Math.max(hi[i], q[i] + r + cell * 2); }
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 1), f = new Float32Array(n[0] * n[1] * n[2]).fill(1), at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  // Evaluate only near primitives.
  const near = new Uint8Array(f.length); for (const p of ps) { const r = Math.max(p.ra, p.rb) + p.k + cell * 2, a = [0, 1, 2].map((i) => Math.max(0, Math.floor((Math.min(p.a[i], p.b[i]) - r - lo[i]) / cell))), b = [0, 1, 2].map((i) => Math.min(n[i] - 1, Math.ceil((Math.max(p.a[i], p.b[i]) + r - lo[i]) / cell))); for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) near[at(i, j, k)] = 1; }
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) { const q = at(i, j, k); if (near[q]) f[q] = field(ps, lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell); }
  const vid = new Int32Array(f.length).fill(-1), E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const c: number[] = []; let m = 0; for (let q = 0; q < 8; q++) { const v = f[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; c.push(v); if (v < 0) m |= 1 << q; } if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, w = 0; for (const [a, b] of E) if (c[a] < 0 !== c[b] < 0) { const t = c[a] / (c[a] - c[b]); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; w++; }
    let wx = lo[0] + (i + x / w) * cell, wy = lo[1] + (j + y / w) * cell, wz = lo[2] + (k + z / w) * cell; const e = 0.002; let g: V = [0, 1, 0];
    for (let it = 0; it < 2; it++) { g = [field(ps, wx + e, wy, wz) - field(ps, wx - e, wy, wz), field(ps, wx, wy + e, wz) - field(ps, wx, wy - e, wz), field(ps, wx, wy, wz + e) - field(ps, wx, wy, wz - e)]; const l = Math.hypot(...g) || 1; g = [g[0] / l, g[1] / l, g[2] / l]; const d = field(ps, wx, wy, wz); wx -= g[0] * d; wy -= g[1] * d; wz -= g[2] * d; }
    vid[at(i, j, k)] = out.pos.length / 3; out.pos.push(wx, wy, wz); out.nor.push(...g); const W = weights(wx, wy, wz); for (let q = 0; q < 4; q++) { out.si.push(W[q]?.[0] ?? 0); out.sw.push(W[q]?.[1] ?? 0); }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) out.idx.push(a, c, b, a, d, c); else out.idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const s = f[at(i, j, k)] < 0;
    if (s !== f[at(i + 1, j, k)] < 0) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !s);
    if (s !== f[at(i, j + 1, k)] < 0) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !s);
    if (s !== f[at(i, j, k + 1)] < 0) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !s); }
}

const SEG: [BoneName, V, V][] = BONES.map((b) => { const c = BONES.find((x) => PARENT[x] === b && x !== 'armL' && x !== 'armR' && x !== 'legL' && x !== 'legR'), e: V = c ? J[c] : b === 'head' ? [0, 1.78, 0] : b.startsWith('hand') ? [J[b][0] * 1.22, J[b][1], J[b][2]] : [J[b][0], 0.04, -0.15]; return [b, J[b], e]; });
function skinWeights(x: number, y: number, z: number): [number, number][] {
  const w: [number, number][] = [];
  SEG.forEach(([b, a, c], i) => { const s = b.endsWith('R') ? 1 : b.endsWith('L') && b !== 'chest' ? -1 : 0; if (s && x * s < (b.startsWith('leg') ? -0.012 : 0.02)) return; const d = sdPrim({ a, b: c, ra: 0, rb: 0, bone: b, k: 0 }, x, y, z), k = b === 'chest' || b === 'spine' || b === 'hips' ? 0.8 : 1; w.push([i, 1 / (d * k + 0.012) ** 5]); });
  w.sort((p, q) => q[1] - p[1]); const t = w.slice(0, 4), sum = t.reduce((a, b) => a + b[1], 0); return t.map(([i, v]) => [i, v / sum]);
}

const cache = new Map<string, BufferGeometry>();
/** `bulk` thickens the build; armour adds hard shells for adversaries. */
export function humanoidGeometry(bulk = 1, detail = 1): BufferGeometry {
  const key = `${bulk}/${detail}`, c = cache.get(key); if (c) return c;
  const o: Buf = { pos: [], nor: [], idx: [], si: [], sw: [], bind: [] }; polygonise(bodyPrims(bulk), 0.0155 / detail, o, skinWeights); const only = (b: BoneName) => (): [number, number][] => [[BONES.indexOf(b), 1]];
  polygonise(headPrims(), 0.0105 / detail, o, (_x, y) => { const k = Math.min(1, Math.max(0, (y - 1.56) / 0.05)); return [[BONES.indexOf('head'), k], [BONES.indexOf('neck'), 1 - k]]; }); polygonise(handPrims(1), 0.0062 / detail, o, only('handR')); polygonise(handPrims(-1), 0.0062 / detail, o, only('handL'));
  const g = new BufferGeometry(), pos = new Float32Array(o.pos); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('aBind', new BufferAttribute(pos.slice(), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(o.nor), 3)); g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(o.si), 4)); g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(o.sw), 4)); g.setIndex(o.idx); cache.set(key, g); return g;
}
export function disposeHumanoids() { for (const g of cache.values()) g.dispose(); cache.clear(); }

export type SuitKind = 0 | 1 | 2 | 3;
/** 0 hero; 1 grunt, 2 heavy, 3 striker adversary suits. Patterns are functions of bind-space position. */
export function suitMaterial(kind: SuitKind): MeshStandardMaterial & { userData: { glow: { value: number }; flash: { value: number } } } {
  const m = new MeshStandardMaterial({ roughness: 1, metalness: 1 }) as MeshStandardMaterial & { userData: { glow: { value: number }; flash: { value: number } } }; m.userData = { glow: { value: 1 }, flash: { value: 0 } }; m.defines = { ...m.defines, KIND: kind }; m.customProgramCacheKey = () => `suit${kind}`;
  const c = (h: string) => { const k = new Color(h); return `vec3(${k.r.toFixed(4)},${k.g.toFixed(4)},${k.b.toFixed(4)})`; };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = m.userData.glow; s.uniforms.uFlash = m.userData.flash;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aBind;varying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=aBind;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vB;uniform float uGlow,uFlash;float gR,gM;vec3 gE;float gH;
      float ln(float d,float w){float a=fwidth(d);return 1.-smoothstep(w-a,w+a,abs(d));}float st(float e,float x){float a=fwidth(x)*.8+1e-4;return smoothstep(e-a,e+a,x);}`)
      .replace('#include <color_fragment>', `vec3 b=vB;float ax=abs(b.x);vec3 base,acc,bone=${c('#d9d2c0')},glow=${c('#8ff0ff')};gE=vec3(0.);gM=0.;gR=.62;gH=0.;
      bool arm=ax>.2&&b.y>1.36&&b.y<1.54;float wv=sin(b.x*1500.)*sin(b.y*1500.)*.5+sin(b.z*1500.)*sin(b.y*1500.)*.5;wv*=1.-smoothstep(.0002,.0012,fwidth(b.y)+fwidth(b.x));
      #if KIND==0
        /* Halyard rigger suit: deep teal shell, ivory yoke over the line shoulder, amber harness and bracers. */
        base=${c('#0f3a3c')};acc=${c('#f0a21e')};gR=.34;gM=.38; /* satin performance fabric: broad highlights follow the body */ vec3 ink=${c('#0a1517')},ivory=${c('#e6dfcc')};vec3 c=base*(1.+.35*wv);bool torso=!arm&&b.y>.99&&b.y<1.56;
        if(!arm){float side=st(.082,ax)*st(.56,b.y)*(1.-st(1.40,b.y));c=mix(c,ink,side*.9);} /* flex panels down the flanks */
        if(torso){float edge=1.335-.36*b.x+.035*cos(b.x*14.);float yk=st(edge,b.y);c=mix(c,ivory*(1.+.12*wv),yk);gR=mix(gR,.5,yk);gM*=1.-yk;c=mix(c,ink,ln(b.y-edge,.006));c=mix(c,acc,ln(b.y-edge+.018,.007));
          float rib=ln(fract((b.y-1.03)/.052)-.5,.035)*(1.-st(.075,ax))*(1.-st(1.25,b.y));c=mix(c,ink,rib*.7);}
        if(torso&&b.z<0.){vec2 e=vec2(b.x,b.y-1.345);float bar=max(ln(e.y-.018-.25*abs(e.x),.0075)*(1.-st(.052,abs(e.x))),0.),post=ln(abs(e.x)-.013,.006)*(1.-st(.022,abs(e.y+.006))),foot=ln(e.y+.03,.006)*(1.-st(.030,abs(e.x)));float em=max(bar,max(post,foot));c=mix(c,ink,em);gR=mix(gR,.3,em);} /* cleat emblem */
        if(torso&&b.z>0.){float sp=ln(ax-.03-.10*max(b.y-1.2,0.),.006)*(1.-st(1.40,b.y));c=mix(c,acc,sp);} /* twin back lines */
        if(!arm){float w=ln(b.y-1.012,.019);c=mix(c,acc,w);float bk=w*ln(ax,.022)*(b.z<0.?1.:0.);c=mix(c,ivory,bk);gM=mix(gM,.8,bk);gR=mix(gR,.3,bk);float th=ln(b.y-.735+.5*(ax-.1),.012)*(b.x>0.?1.:0.);c=mix(c,acc,th);}
        if(arm){float yk=b.x>0.?1.-st(.335,ax):1.-st(.225,ax);c=mix(c,ivory,yk);c=mix(c,acc,ln(ax-(b.x>0.?.345:.235),.008));float g=st(.515,ax)*(1.-st(.700,ax));c=mix(c,ink,g);float sp=ln(fract((ax-.515)/.0617+.12*sin(atan(b.z,b.y-1.445)))-.5,.17)*g;c=mix(c,acc,sp);gR=mix(gR,.4,g);gE+=glow*ln(ax-.692,.004)*uGlow*1.6;c=mix(c,ink*1.6,st(.715,ax));}
        if(!arm&&b.y<.44){float top=.35+.05*cos(atan(b.z,ax-.1)+3.14);float bt=1.-st(top,b.y);c=mix(c,ink,bt);c=mix(c,acc,ln(b.y-top,.008));float sh=bt*(b.z<0.?1.:0.)*(1.-st(.022,abs(ax-.102)))*st(.12,b.y);c=mix(c,ivory,sh);c=mix(c,acc,1.-st(.030,b.y));gR=mix(gR,.45,bt);}
        if(!arm&&b.y>.44&&b.y<.56&&b.z<-.02){float k=1.-st(.034,length(vec2(ax-.1,(b.y-.495)*.8)));c=mix(c,ivory*.8,k);gR=mix(gR,.4,k);}
        if(b.y>1.555&&!arm){c=mix(base,ink,.35)*(1.+.3*wv);float f=-b.z;c=mix(c,ink,(1.-st(1.645,b.y))*st(.0,f));float vis=st(.012,f)*(1.-st(.021+.010*smoothstep(.01,.07,ax),abs(b.y-1.693-.22*max(ax-.02,0.))));float rim=st(.012,f)*(1.-st(.027+.010*smoothstep(.01,.07,ax),abs(b.y-1.693-.22*max(ax-.02,0.))));c=mix(c,acc,rim);c=mix(c,${c('#05080c')},vis);gR=mix(gR,.08,vis);gE+=glow*vis*(.5+.5*smoothstep(.0,.02,.02-abs(b.y-1.693)))*uGlow*.9;float cr=ln(ax-.028,.006)*st(1.73,b.y);c=mix(c,ivory,cr);}
        base=c;
      #else
        base=KIND==1?${c('#3b3f38')}:KIND==2?${c('#4b2e2a')}:${c('#2b2f45')};acc=KIND==1?${c('#c9b23a')}:KIND==2?${c('#d9d4c8')}:${c('#c33bd6')};glow=KIND==1?${c('#ffd24a')}:KIND==2?${c('#ff5a36')}:${c('#e879ff')};vec3 c=base*(1.+.3*wv);
        float pl=arm?st(.23,ax)*(1.-st(.43,ax))+st(.5,ax)*(1.-st(.7,ax)):(b.y>1.17?1.-st(1.5,b.y):0.)+(b.y<.44?1.:0.)+(1.-st(.055,abs(b.y-.5)))*step(b.z,-.02);pl=clamp(pl,0.,1.);c=mix(c,vec3(.10,.105,.11),pl);gM=pl*.75;gR=mix(.8,.42,pl);
        c=mix(c,acc,ln(arm?ax-.36:b.y-1.33,.014)*pl);float ch=1.-smoothstep(.016,.02,length(b.xy-vec2(0.,1.40)));if(b.z<-.02){gE+=glow*ch*uGlow*2.;}
        if(b.y>1.555&&!arm){c=vec3(.09);gM=.8;gR=.35;float ey=st(.02,-b.z)*ln(b.y-1.69,.011);gE+=glow*ey*uGlow*2.4;}base=c;
      #endif
      gE+=uFlash*vec3(1.,.9,.75)*1.5;diffuseColor.rgb=base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gM;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gE;'); addLampLight(s);
  }; return m;
}

export class Humanoid {
  readonly mesh: SkinnedMesh; readonly bones = {} as Record<BoneName, Bone>; readonly skeleton: Skeleton;
  constructor(readonly material: MeshStandardMaterial, bulk = 1, detail = 1) {
    const list = BONES.map((n) => { const b = new Bone(); b.name = n; this.bones[n] = b; const p = PARENT[n]; b.position.set(...J[n]); if (p) { b.position.sub(new Vector3(...J[p])); this.bones[p].add(b); } return b; });
    this.mesh = new SkinnedMesh(humanoidGeometry(bulk, detail), material); this.mesh.add(this.bones.hips); this.mesh.updateMatrixWorld(true); this.skeleton = new Skeleton(list); this.mesh.bind(this.skeleton); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
  dispose() { this.skeleton.dispose(); this.material.dispose(); }
}
export const Q_ID = new Quaternion();
