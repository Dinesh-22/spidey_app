import { BoxGeometry, BufferAttribute, type BufferGeometry, CylinderGeometry, DynamicDrawUsage, SphereGeometry, PlaneGeometry, ShaderMaterial, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { humanoidGeometry } from '../animation/humanoid';
import { clothing } from './streetClothes';
import { SIGNAL } from '../world/roads';
import { CAR_SIZE, type Car, type CitySim } from '../world/traffic';
import { addLampLight, shared } from './env';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signalTime } from './signals';
import { carGeometry, CAR_COLORS, TAXI, vehicleMaterial, VEHICLES } from './vehicles';

const WALK_LOD = 24, CAR_LOD = 45, KINDS = VEHICLES.length, m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0), right = new Vector3(1, 0, 0), pitch = new Quaternion();
/** GPU-animated pedestrians: the walk cycle lives in the vertex shader, one draw for everyone. */
function walkerMaterial() {
  const mat = new MeshStandardMaterial({ roughness: 0.85 }); mat.customProgramCacheKey = () => 'walker';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      /* aWalk: gait phase, seed, leg swing in radians, head turn. aAct: see Act in world/walkers.ts. */
      attribute vec4 aWalk;attribute float aAct,aItem;uniform float uTime;varying vec3 vB;flat out float vS,vI;
      void rx(inout vec3 v,float a){float c=cos(a),s=sin(a);v.yz=vec2(c*v.y-s*v.z,s*v.y+c*v.z);}void rz(inout vec3 v,float a){float c=cos(a),s=sin(a);v.xy=vec2(c*v.x-s*v.y,s*v.x+c*v.y);}void ry(inout vec3 v,float a){float c=cos(a),s=sin(a);v.xz=vec2(c*v.x+s*v.z,-s*v.x+c*v.z);}
      /* Nearly linear while the foot is down, so it stays put as the body passes over it. */
      float gait(float ph){float s=sin(ph);return mix(s,asin(clamp(s,-1.,1.))*.63662,.85);}
      void walk(inout vec3 v,inout vec3 n,vec3 b,vec4 k){float ph=k.x,sd=b.x>0.?1.:-1.,ax=abs(b.x),amp=k.z,run=smoothstep(.5,.75,amp),still=1.-smoothstep(.03,.2,amp);
        float phone=step(.5,aAct)*step(aAct,1.5)*step(0.,sd),talk=step(1.5,aAct)*step(aAct,2.5),fright=step(2.5,aAct);
        float hd=smoothstep(1.52,1.6,b.y)*step(ax,.3);if(hd>0.){float nod=phone>.0||(aAct>.5&&aAct<1.5)?-.34:0.;vec3 o=vec3(0.,1.56,.01);v-=o;rx(v,nod*hd);rx(n,nod*hd);ry(v,k.w*hd);ry(n,k.w*hd);v+=o;}
        float arm=smoothstep(.15,.24,ax)*step(1.3,b.y);if(arm>0.){float f=smoothstep(.44,.50,ax),beat=sin(uTime*2.6+k.y*50.+sd)*step(.1,sin(uTime*.6+k.y*30.+sd*1.2));vec3 e=vec3(.465*sd,1.445,.015),w=v,q=n;
          float el=mix(mix(.3+1.1*run,1.95,phone),1.+.55*beat,talk);el=mix(el,2.1,fright*(1.-run))*f*sd;w-=e;ry(w,el);ry(q,el);w+=e;vec3 o=vec3(.185*sd,1.445,.01);w-=o;rz(w,-1.42*sd);rz(q,-1.42*sd);
          float a=-gait(ph)*sd*amp*1.05+phone*.42+talk*(.2+.18*beat)+fright*(1.-run)*.75;rx(w,a);rx(q,a);w+=o;v=mix(v,w,arm);n=normalize(mix(n,q,arm));}
        float leg=1.-smoothstep(.86,.99,b.y);if(leg>0.){float lift=max(0.,cos(ph)*sd)*(1.-still),kn=.05+(.35+amp)*lift*lift,th=amp*gait(ph)*sd+.5*kn;float c=1.-smoothstep(.45,.55,b.y);vec3 o=vec3(.1*sd,.5,-.008);v-=o;rx(v,-kn*c);rx(n,-kn*c);v+=o;o=vec3(.092*sd,.93,0.);v-=o;rx(v,th*leg);rx(n,th*leg);v+=o;}
        /* The hip sinks as the legs open, which keeps the standing foot on the ground. */
        v.y-=.93*(1.-cos(amp*gait(ph)));if(run>0.){float t=(v.y-.95)*.16*run;v.z-=max(t,0.);}}
      float own(float id,float share){return step(fract(sin(aWalk.y*91.7+id*17.3)*4375.85),share);}`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal=normal;vec3 wPos=position;
        /* Things worn on the body move with the trunk or head; things in a hand move with the arm. */
        walk(wPos,objectNormal,aItem>.5&&aItem<5.5?vec3(0.,max(position.y,1.),position.z):position,aWalk);`)
      .replace('#include <begin_vertex>', `
        float seed = aWalk.y, build = fract(seed*13.);
        float coat = step(.51,fract(sin(6.*127.1+seed*311.7)*43758.5453));
        float torso = smoothstep(.76,.94,position.y)*(1.-smoothstep(1.42,1.54,position.y))*(1.-smoothstep(.36,.68,abs(position.x)));
        float hair = smoothstep(1.685,1.76,position.y), belly = smoothstep(.9,1.05,position.y)*(1.-smoothstep(1.15,1.32,position.y))*step(abs(position.x),.3);
        float thickness = .005 + torso*(.012 + .025*coat) + hair*(.004+.014*fract(seed*31.)) + belly*.07*max(0.,build-.55);
        vec3 transformed = wPos + objectNormal*(aItem>.5?0.:thickness);
        float slim = fract(seed*23.); transformed.x *= mix(1.,.86+.2*slim,smoothstep(1.,1.35,position.y)*(1.-smoothstep(1.5,1.56,position.y)));
        transformed.xz *= mix(.9+.2*build,1.,smoothstep(1.5,1.6,position.y));
        if (aItem > .5) {
          bool hat = own(3.,.2) > .5;
          float has = aItem<1.5?own(1.,.24):aItem<2.5?own(2.,.24)*(1.-own(1.,.24)):aItem<3.5?float(hat):aItem<4.5?own(4.,.36):aItem<5.5?own(5.,.2)*(1.-own(4.,.36)):aItem<6.5?step(.5,aAct)*step(aAct,1.5):own(7.,.17)*step(aAct,.5);
          transformed = has > .5 ? transformed : vec3(0.,1.2,0.);
        }
        vB=position; vS=seed; vI=aItem;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;flat in float vS,vI;float hs(float n){return fract(sin(n*127.1+vS*311.7)*43758.5453);}vec3 pal(float k){return k<.2?vec3(.02,.024,.032):k<.36?vec3(.055,.06,.07):k<.5?vec3(.16,.12,.08):k<.62?vec3(.03,.06,.13):k<.74?vec3(.3,.29,.27):k<.84?vec3(.17,.03,.03):k<.93?vec3(.05,.1,.06):vec3(.45,.32,.05);}')
      .replace('#include <color_fragment>', clothing); addLampLight(sh);
  }; return mat;
}
/** Body plus everything anyone might carry, in the bind pose. Each person shows only what their seed owns. */
function personGeometry(detail: number, fine: boolean): BufferGeometry {
  const base = humanoidGeometry(1.04, detail).clone(); for (const k of Object.keys(base.attributes)) if (k !== 'position' && k !== 'normal') base.deleteAttribute(k);
  const parts: BufferGeometry[] = [], put = (g: BufferGeometry, id: number, x = 0, y = 0, z = 0) => { let q = g; if (!base.index && q.index) q = q.toNonIndexed(); q.deleteAttribute('uv'); q.translate(x, y, z); q.setAttribute('aItem', new BufferAttribute(new Float32Array(q.attributes.position.count).fill(id), 1)); parts.push(q); }, blob = (x: number, y: number, z: number) => new SphereGeometry(1, fine ? 12 : 7, fine ? 8 : 5).scale(x, y, z);
  /** A soft box: a sphere pushed out toward its corners. */
  const soft = (x: number, y: number, z: number) => { const g = blob(1, 1, 1), p = g.attributes.position, f = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45; for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i)) * x, f(p.getY(i)) * y, f(p.getZ(i)) * z); g.computeVertexNormals(); return g; };
  put(base, 0); put(soft(0.135, 0.2, 0.075), 1, 0, 1.26, 0.215); if (fine) put(soft(0.1, 0.07, 0.03), 1, 0, 1.17, 0.295); // backpack
  put(soft(0.05, 0.1, 0.13), 2, 0.25, 0.98, 0.02); // shoulder bag
  put(new SphereGeometry(0.108, fine ? 14 : 8, fine ? 6 : 4, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.9, 1.1), 3, 0, 1.715, 0.005); put(new CylinderGeometry(0.075, 0.08, 0.012, fine ? 12 : 6), 3, 0, 1.722, -0.125); // cap
  put(blob(0.098, 0.17, 0.06), 4, 0, 1.6, 0.062); put(blob(0.045, 0.045, 0.045), 5, 0, 1.765, 0.1); // long hair, bun
  put(new BoxGeometry(0.15, 0.012, 0.075), 6, 0.82, 1.425, -0.015); put(soft(0.15, 0.05, 0.12), 7, -0.98, 1.445, 0); // phone, carrier bag
  const g = mergeGeometries(parts); for (const p of parts) p.dispose(); return g;
}

// A single soft contact pass keeps feet and tires grounded even without shadow maps.
function contacts() {
  const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 local;
      void main() {
        local = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 local;
      void main() {
        vec2 d = local*local;
        gl_FragColor = vec4(.003,.005,.01,.58*(1.-smoothstep(.08,1.,dot(d,d))));
      }`,
  });
  const mesh = new InstancedMesh(plane, material, 280);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return mesh;
}

export class CrowdView {
  private shadows = contacts();
  private travel = new WeakMap<Car, { x: number; z: number; distance: number }>();
  readonly root = new Group(); private cars: InstancedMesh[]; /** Close and distant pedestrians: same shader, a twentieth of the triangles past WALK_LOD. */ private walk: InstancedMesh[]; private data: InstancedBufferAttribute[]; private act: InstancedBufferAttribute[]; private paint = VEHICLES.map((k) => vehicleMaterial(k, true)); private wm = walkerMaterial();
  constructor() {
    this.root.add(this.shadows);
    /* The first five meshes are detailed, the next five are the same kinds from afar. */
    this.cars = [...VEHICLES, ...VEHICLES].map((k, i) => { const far = i >= KINDS, x = new InstancedMesh(carGeometry(k, true, far), this.paint[i % KINDS], 80);
      x.geometry.setAttribute('aState', new InstancedBufferAttribute(new Float32Array(320), 4).setUsage(DynamicDrawUsage));
       x.frustumCulled = false; x.castShadow = !far; x.receiveShadow = true; x.instanceMatrix.setUsage(DynamicDrawUsage); x.setColorAt(0, TAXI); x.count = 0; this.root.add(x); return x; });
    const per = (n: number) => [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(200 * n), n).setUsage(DynamicDrawUsage) as InstancedBufferAttribute); this.data = per(4); this.act = per(1); this.walk = [0.58, 0.19].map((detail, i) => { const g = personGeometry(detail, i === 0); g.setAttribute('aWalk', this.data[i]); g.setAttribute('aAct', this.act[i]); const w = new InstancedMesh(g, this.wm, 200); w.frustumCulled = false; w.castShadow = false; w.receiveShadow = true; w.count = 0; this.root.add(w); return w; });
  }
  update(sim: CitySim, a: number, eye: Vector3) {
    signalTime.value = sim.time % (SIGNAL.half * 2);
    let count = 0;
    const contact = (width: number, length: number) => {
      if (count >= this.shadows.instanceMatrix.count || p.distanceToSquared(eye) > 10000) return;
      p.y += .035;
      this.shadows.setMatrixAt(count++, m.compose(p, q, s.set(width, 1, length)));
    };
    const n = this.cars.map(() => 0);
    for (const car of sim.cars) {
      const { kind } = car, slot = kind + ((car.x - eye.x) ** 2 + (car.z - eye.z) ** 2 > CAR_LOD * CAR_LOD ? KINDS : 0), mesh = this.cars[slot], index = n[slot];
      if (index >= mesh.instanceMatrix.count) continue;
      const delta = car.yaw - car.pyaw;
      const yaw = car.pyaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * a;
      p.set(car.px + (car.x - car.px) * a, car.py + (car.y - car.py) * a, car.pz + (car.z - car.pz) * a);
      mesh.setMatrixAt(index, m.compose(p, q.setFromAxisAngle(up, yaw).multiply(pitch.setFromAxisAngle(right, -car.pitch)), s.setScalar(1)));
      mesh.setColorAt(index, kind === 2 ? TAXI : CAR_COLORS[kind === 4 ? 7 : car.tint]);
      // Accumulate actual travel across junctions. Wheels stop while waiting at lights.
      const wheel = this.travel.get(car) ?? { x: p.x, z: p.z, distance: 0 };
      wheel.distance += Math.hypot(p.x - wheel.x, p.z - wheel.z);
      wheel.x = p.x;
      wheel.z = p.z;
      this.travel.set(car, wheel);
      mesh.geometry.attributes.aState.setXYZW(index, wheel.distance, car.brake ? 1 : 0, car.signal, (car.id * 0.618) % 1);
      n[slot]++;
      contact(CAR_SIZE[kind][1] * 1.28, CAR_SIZE[kind][0] * 1.13);
    }
    this.cars.forEach((mesh, i) => {
      mesh.count = n[i];
      mesh.visible = n[i] > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aState.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    const k = [0, 0];
    for (const w of sim.walkers) {
      const turn = w.yaw - w.pyaw; p.set(w.px + (w.x - w.px) * a, w.py + (w.y - w.py) * a, w.pz + (w.z - w.pz) * a);
      const l = p.distanceToSquared(eye) < WALK_LOD * WALK_LOD ? 0 : 1;
      if (k[l] >= this.walk[l].instanceMatrix.count) continue;
      this.walk[l].setMatrixAt(k[l], m.compose(p, q.setFromAxisAngle(up, w.pyaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * a + Math.PI), s.setScalar(w.size)));
      this.act[l].setX(k[l], w.act); this.data[l].setXYZW(k[l]++, w.phase, w.seed, w.amp, w.look);
      contact(.36, .53);
    }
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.walk.forEach((o, l) => { o.count = k[l]; o.visible = k[l] > 0; o.instanceMatrix.needsUpdate = true; this.data[l].needsUpdate = this.act[l].needsUpdate = true; });
  }
  dispose() { for (const o of [...this.cars, ...this.walk]) { o.geometry.dispose(); o.dispose(); } this.shadows.geometry.dispose(); this.shadows.material.dispose(); this.shadows.dispose(); for (const x of this.paint) x.dispose(); this.wm.dispose(); }
}
