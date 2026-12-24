import { type BufferGeometry, Color, MeshStandardMaterial } from 'three';
import { SIGNAL } from '../world/roads';
import { addLampLight, shared } from './env';
import { box, cyl, merge, part } from './parts';

/** Lamp ids stored in aGlow. */
const RED = 20, AMBER = 21, GREEN = 22, WALK = 23, STOP = 24;
/** Simulation clock within one signal cycle. Set from the traffic simulation, so lamps and cars always agree and both stop on pause. */
export const signalTime = { value: 0 };
export const signalCode = (code: number) => new Color(code, 0, 0);

const lamps: [string, number, number][] = [['#ff2a1a', 0.32, RED], ['#ffb01f', 0, AMBER], ['#2dff9a', -0.32, GREEN]];
/** Mast at the curb, arm over the road toward local -X. Vehicle heads face local +Z, the pedestrian head faces across the road. */
export function signalGeometry(): BufferGeometry {
  const p = [part(cyl(0.09, 0.13, 6, 8), '#59614f', 0, [0, 3, 0]), part(cyl(0.2, 0.24, 0.3, 8), '#4c5344', 0, [0, 0.15, 0]), part(cyl(0.05, 0.07, 6.4, 6), '#59614f', 0, [-3.1, 5.9, 0], [0, 0, Math.PI / 2])];
  for (const x of [-3.2, -6]) { p.push(part(box(0.34, 1.02, 0.24), '#b98a1a', 0, [x, 5.55, 0]), part(box(0.5, 1.18, 0.02), '#15181a', 0, [x, 5.55, 0.1])); for (const [c, y, id] of lamps) p.push(part(cyl(0.12, 0.12, 0.05, 14), c, id, [x, 5.55 + y, 0.13], [Math.PI / 2, 0, 0]), part(box(0.27, 0.02, 0.2), '#15181a', 0, [x, 5.55 + y + 0.135, 0.2])); }
  p.push(part(box(0.16, 0.46, 0.44), '#1d2124', 0, [-0.2, 2.7, 0])); const f = (y: number, z: number, h: number, w: number, c: string, id: number, tilt = 0) => p.push(part(box(0.02, h, w), c, id, [-0.29, y, z], [tilt, 0, 0]));
  // A walking figure and a raised hand, each lit on its own.
  f(2.83, 0.1, 0.05, 0.05, '#f4f7ff', WALK); f(2.73, 0.1, 0.13, 0.05, '#f4f7ff', WALK, 0.12); f(2.61, 0.13, 0.13, 0.03, '#f4f7ff', WALK, 0.4); f(2.61, 0.07, 0.13, 0.03, '#f4f7ff', WALK, -0.4); f(2.67, -0.1, 0.13, 0.13, '#ff7a1c', STOP); for (let i = 0; i < 4; i++) f(2.78, -0.15 + i * 0.034, 0.11, 0.024, '#ff7a1c', STOP); return merge(p);
}
export const farSignal = () => merge([part(cyl(0.09, 0.13, 6, 4), '#59614f', 0, [0, 3, 0]), part(box(6.4, 0.12, 0.12), '#59614f', 0, [-3.1, 5.9, 0]), ...[-3.2, -6].flatMap((x) => [part(box(0.42, 1.1, 0.24), '#4a3d1c', 0, [x, 5.55, 0]), ...lamps.map(([c, y, id]) => part(box(0.22, 0.22, 0.03), c, id, [x, 5.55 + y, 0.13]))])]);

export function signalMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }), n = (v: number) => v.toFixed(4); m.customProgramCacheKey = () => 'signal';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight; s.uniforms.uSignal = signalTime;
    // The instance colour carries SIGNAL.code; phase() here mirrors RoadGraph.phase.
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;flat out float vL,vP;uniform float uSignal;').replace('#include <color_vertex>', `#include <color_vertex>
      vL=aGlow;vP=0.;
      #ifdef USE_INSTANCING_COLOR
      vColor.xyz=color;float k=instanceColor.r+.5,av=step(5.,k);vP=mod(uSignal/${n(SIGNAL.half)}+floor(k-av*5.)*.07+1.-av,2.);
      #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat in float vL,vP;uniform float uNight;').replace('#include <emissivemap_fragment>', `if(vL>19.){float on=vL<20.5?step(${n(SIGNAL.amber)},vP):vL<21.5?step(${n(SIGNAL.green)},vP)*step(vP,${n(SIGNAL.amber)}):vL<22.5?step(vP,${n(SIGNAL.green)}):0.;
      float walk=step(${n(SIGNAL.amber)},vP)*step(vP,1.4),flashing=step(1.4,vP)*step(vP,1.88);if(vL>22.5)on=vL<23.5?walk:(1.-walk)*(1.-flashing*step(.5,fract(vP*${n(SIGNAL.half)})));
      vec3 c=vColor.rgb;diffuseColor.rgb=c*.07;totalEmissiveRadiance+=c*on*mix(3.6,5.,uNight);}`); addLampLight(s);
  }; return m;
}
