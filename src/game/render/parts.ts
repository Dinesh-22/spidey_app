import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, MeshStandardMaterial, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addLampLight, shared } from './env';

/** Vertex colour in linear space plus aGlow: night emission (>0) or paint mask (-1 = takes instance colour). */
export function part(g: BufferGeometry, color: string, glow = 0, at?: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]): BufferGeometry {
  let q = g; if (q.index) q = q.toNonIndexed(); q.deleteAttribute('uv'); if (scale) q.scale(...scale); if (rot) { q.rotateX(rot[0]); q.rotateY(rot[1]); q.rotateZ(rot[2]); } if (at) q.translate(...at);
  const n = q.attributes.position.count, c = new Color(color), a = new Float32Array(n * 3), e = new Float32Array(n).fill(glow); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); q.setAttribute('color', new BufferAttribute(a, 3)); q.setAttribute('aGlow', new BufferAttribute(e, 1)); return q;
}
export const merge = (p: BufferGeometry[]) => { const g = mergeGeometries(p); for (const x of p) x.dispose(); return g; };
export const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d), cyl = (a: number, b: number, h: number, n = 10) => new CylinderGeometry(a, b, h, n);

export function propMaterial(rough = 0.7): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0.05 }); m.customProgramCacheKey = () => 'prop';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight; s.uniforms.uWet = shared.uWet;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;varying float vG;varying vec3 vCol0;').replace('#include <color_vertex>', '#include <color_vertex>\nvG=aGlow;vCol0=color;\n#ifdef USE_INSTANCING_COLOR\nif(abs(aGlow+1.)>.1)vColor.xyz=color;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vG;varying vec3 vCol0;uniform float uNight,uWet;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,roughness*.45,uWet*.7);if(vG<-.5)roughnessFactor=.28;if(vG<-1.5)roughnessFactor=.115;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vG<-1.5?.42:vG<-.5?.24:metalness;').replace('#include <emissivemap_fragment>', 'if(vG>0.)totalEmissiveRadiance+=vCol0*vG*mix(vG>4.?.35:.0,1.,uNight);'); addLampLight(s);
  }; return m;
}
