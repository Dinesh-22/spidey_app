import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { humanoidGeometry } from '../animation/humanoid';
import type { CitySim } from '../world/traffic';
import { addLampLight } from './env';
import { carGeometry, CAR_COLORS, propMaterial, TAXI } from './props';

const WALK_LOD = 24, m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
/** GPU-animated pedestrians: the walk cycle lives in the vertex shader, one draw for everyone. */
function walkerMaterial() {
  const mat = new MeshStandardMaterial({ roughness: 0.85 }); mat.customProgramCacheKey = () => 'walker';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec2 aWalk;varying vec3 vB;varying float vS;
      void rx(inout vec3 v,float a){float c=cos(a),s=sin(a);v.yz=vec2(c*v.y-s*v.z,s*v.y+c*v.z);}void rz(inout vec3 v,float a){float c=cos(a),s=sin(a);v.xy=vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
      void walk(inout vec3 v,inout vec3 n,vec3 b,float ph){float sd=b.x>0.?1.:-1.,ax=abs(b.x);
        float arm=smoothstep(.15,.24,ax)*step(1.3,b.y);if(arm>0.){float f=smoothstep(.44,.50,ax);vec3 e=vec3(.465*sd,1.445,.015);vec3 w=v,k=n;w-=e;rx(w,0.);float el=.45*f*sd;{float c=cos(el),s=sin(el);w.xz=vec2(c*w.x+s*w.z,-s*w.x+c*w.z);k.xz=vec2(c*k.x+s*k.z,-s*k.x+c*k.z);}w+=e;vec3 o=vec3(.185*sd,1.445,.01);w-=o;rz(w,-1.42*sd);rz(k,-1.42*sd);float a=-sin(ph)*sd*.42;rx(w,a);rx(k,a);w+=o;v=mix(v,w,arm);n=normalize(mix(n,k,arm));}
        float leg=smoothstep(.99,.86,b.y);if(leg>0.){float th=sin(ph)*sd*.46,kn=.12+.95*pow(max(0.,cos(ph)*sd*.5+.5),2.);float c=smoothstep(.55,.45,b.y);vec3 o=vec3(.1*sd,.5,-.008);v-=o;rx(v,-kn*c);rx(n,-kn*c);v+=o;o=vec3(.092*sd,.93,0.);v-=o;rx(v,th*leg);rx(n,th*leg);v+=o;}
        v.y+=abs(cos(ph))*.022-.015;}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normal;vec3 wPos=position;walk(wPos,objectNormal,position,aWalk.x);')
      .replace('#include <begin_vertex>', 'float girth=.94+.16*fract(aWalk.y*13.);float coat=step(.45,fract(aWalk.y*5.3))*smoothstep(.62,.95,position.y)*smoothstep(1.25,1.,position.y)*step(abs(position.x),.3);vec3 transformed=wPos+objectNormal*(.012*girth+.03*coat);vB=position;vS=aWalk.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;varying float vS;float hs(float n){return fract(sin(n*127.1+vS*311.7)*43758.5453);}vec3 pal(float k){return k<.2?vec3(.02,.024,.032):k<.36?vec3(.055,.06,.07):k<.5?vec3(.16,.12,.08):k<.62?vec3(.03,.06,.13):k<.74?vec3(.3,.29,.27):k<.84?vec3(.17,.03,.03):k<.93?vec3(.05,.1,.06):vec3(.45,.32,.05);}')
      .replace('#include <color_fragment>', 'float ax=abs(vB.x);bool arm=ax>.2&&vB.y>1.3;vec3 skin=mix(vec3(.42,.24,.16),vec3(.10,.05,.03),hs(3.)),c=pal(hs(1.));if(!arm&&vB.y<.93)c=pal(hs(2.)*.62)*.9;if(!arm&&vB.y<.09)c=vec3(.02);if(ax>.7||vB.y>1.53)c=skin;if(vB.y>1.70-.05*step(0.,vB.z)-.16*step(.02,vB.z)*step(.5,hs(4.))&&vB.y>1.5&&!(vB.z<-.05&&vB.y<1.735))c=mix(vec3(.012,.01,.008),vec3(.22,.13,.05),hs(5.)*hs(5.));if(!arm&&ax<.045&&vB.z<-.05&&vB.y>1.05&&vB.y<1.5&&hs(6.)>.5)c=vec3(.5,.48,.45);diffuseColor.rgb=c;'); addLampLight(sh);
  }; return mat;
}
export class CrowdView {
  readonly root = new Group(); private cars: InstancedMesh[]; /** Close and distant pedestrians: same shader, a twentieth of the triangles past WALK_LOD. */ private walk: InstancedMesh[]; private data: InstancedBufferAttribute[]; private mat = propMaterial(); private wm = walkerMaterial();
  constructor() {
    this.cars = (['sedan', 'suv', 'taxi', 'van', 'bus'] as const).map((k) => { const x = new InstancedMesh(carGeometry(k), this.mat, 80); x.frustumCulled = false; x.castShadow = x.receiveShadow = true; x.instanceMatrix.setUsage(DynamicDrawUsage); x.setColorAt(0, TAXI); x.count = 0; this.root.add(x); return x; });
    this.data = [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(400), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute); this.walk = [0.42, 0.17].map((detail, i) => { const g = humanoidGeometry(1.04, detail).clone(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); g.deleteAttribute('aBind'); g.setAttribute('aWalk', this.data[i]); const w = new InstancedMesh(g, this.wm, 200); w.frustumCulled = false; w.castShadow = false; w.receiveShadow = true; w.count = 0; this.root.add(w); return w; });
  }
  update(sim: CitySim, a: number, eye: Vector3) {
    const n = [0, 0, 0, 0, 0]; for (const c of sim.cars) { const o = this.cars[c.kind], y = c.pyaw + Math.atan2(Math.sin(c.yaw - c.pyaw), Math.cos(c.yaw - c.pyaw)) * a; if (n[c.kind] >= 80) continue; o.setMatrixAt(n[c.kind], m.compose(p.set(c.px + (c.x - c.px) * a, c.y, c.pz + (c.z - c.pz) * a), q.setFromAxisAngle(up, y), s.setScalar(1))); o.setColorAt(n[c.kind]++, c.kind === 2 ? TAXI : c.kind === 4 ? CAR_COLORS[7] : CAR_COLORS[c.tint]); }
    this.cars.forEach((o, i) => { o.count = n[i]; o.visible = n[i] > 0; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; });
    const k = [0, 0]; for (const w of sim.walkers) { const l = Math.hypot(w.x - eye.x, w.y - eye.y, w.z - eye.z) < WALK_LOD ? 0 : 1; if (k[l] >= 200) continue; this.walk[l].setMatrixAt(k[l], m.compose(p.set(w.x, w.y, w.z), q.setFromAxisAngle(up, w.yaw + Math.PI), s.setScalar(0.92 + w.seed * 0.13))); this.data[l].setXY(k[l]++, w.phase, w.seed); } this.walk.forEach((o, l) => { o.count = k[l]; o.visible = k[l] > 0; o.instanceMatrix.needsUpdate = true; this.data[l].needsUpdate = true; });
  }
  dispose() { for (const o of [...this.cars, ...this.walk]) { o.geometry.dispose(); o.dispose(); } this.mat.dispose(); this.wm.dispose(); }
}
