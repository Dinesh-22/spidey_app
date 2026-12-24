import { DynamicDrawUsage, PlaneGeometry, ShaderMaterial, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { humanoidGeometry } from '../animation/humanoid';
import { clothing } from './streetClothes';
import { CAR_SIZE, type Car, type CitySim } from '../world/traffic';
import { addLampLight } from './env';
import { propMaterial } from './parts';
import { carGeometry, CAR_COLORS, TAXI } from './vehicles';

const WALK_LOD = 24, m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
/** GPU-animated pedestrians: the walk cycle lives in the vertex shader, one draw for everyone. */
function walkerMaterial() {
  const mat = new MeshStandardMaterial({ roughness: 0.85 }); mat.customProgramCacheKey = () => 'walker';
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec2 aWalk;varying vec3 vB;flat out float vS;
      void rx(inout vec3 v,float a){float c=cos(a),s=sin(a);v.yz=vec2(c*v.y-s*v.z,s*v.y+c*v.z);}void rz(inout vec3 v,float a){float c=cos(a),s=sin(a);v.xy=vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
      void walk(inout vec3 v,inout vec3 n,vec3 b,float ph){float sd=b.x>0.?1.:-1.,ax=abs(b.x);
        float arm=smoothstep(.15,.24,ax)*step(1.3,b.y);if(arm>0.){float f=smoothstep(.44,.50,ax);vec3 e=vec3(.465*sd,1.445,.015);vec3 w=v,k=n;w-=e;rx(w,0.);float el=.32*f*sd;{float c=cos(el),s=sin(el);w.xz=vec2(c*w.x+s*w.z,-s*w.x+c*w.z);k.xz=vec2(c*k.x+s*k.z,-s*k.x+c*k.z);}w+=e;vec3 o=vec3(.185*sd,1.445,.01);w-=o;rz(w,-1.42*sd);rz(k,-1.42*sd);float a=-sin(ph)*sd*.42;rx(w,a);rx(k,a);w+=o;v=mix(v,w,arm);n=normalize(mix(n,k,arm));}
        float leg=1.-smoothstep(.86,.99,b.y);if(leg>0.){float lift=max(0.,cos(ph)*sd),kn=.09+.72*lift*lift,th=.41*sin(ph)*sd+.5*kn;float c=1.-smoothstep(.45,.55,b.y);vec3 o=vec3(.1*sd,.5,-.008);v-=o;rx(v,-kn*c);rx(n,-kn*c);v+=o;o=vec3(.092*sd,.93,0.);v-=o;rx(v,th*leg);rx(n,th*leg);v+=o;}
        v.y+=abs(cos(ph))*.042-.037;}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normal;vec3 wPos=position;walk(wPos,objectNormal,position,aWalk.x);')
      .replace('#include <begin_vertex>', `
        float seed = aWalk.y;
        float coat = step(.51,fract(sin(6.*127.1+seed*311.7)*43758.5453));
        float torso = smoothstep(.76,.94,position.y)*(1.-smoothstep(1.42,1.54,position.y))*(1.-smoothstep(.36,.68,abs(position.x)));
        float hair = smoothstep(1.685,1.76,position.y);
        float thickness = .005 + torso*(.012 + .025*coat) + hair*(.004+.014*fract(seed*31.));
        vec3 transformed = wPos + objectNormal*thickness;
        transformed.xz *= .88+.25*fract(seed*13.);
        vB=position; vS=seed;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;flat in float vS;float hs(float n){return fract(sin(n*127.1+vS*311.7)*43758.5453);}vec3 pal(float k){return k<.2?vec3(.02,.024,.032):k<.36?vec3(.055,.06,.07):k<.5?vec3(.16,.12,.08):k<.62?vec3(.03,.06,.13):k<.74?vec3(.3,.29,.27):k<.84?vec3(.17,.03,.03):k<.93?vec3(.05,.1,.06):vec3(.45,.32,.05);}')
      .replace('#include <color_fragment>', clothing); addLampLight(sh);
  }; return mat;
}
function trafficMaterial() {
  const material = propMaterial(), compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'traffic';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aAxle; attribute float aTravel;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aAxle.x > 0.) {
          float angle = aTravel / aAxle.x;
          float c = cos(angle), s = sin(angle);
          transformed.yz = aAxle + mat2(c,s,-s,c)*(position.yz-aAxle);
        }`);
  };
  return material;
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
  readonly root = new Group(); private cars: InstancedMesh[]; /** Close and distant pedestrians: same shader, a twentieth of the triangles past WALK_LOD. */ private walk: InstancedMesh[]; private data: InstancedBufferAttribute[]; private mat = trafficMaterial(); private wm = walkerMaterial();
  constructor() {
    this.root.add(this.shadows);
    this.cars = (['sedan', 'suv', 'taxi', 'van', 'bus'] as const).map((k) => { const x = new InstancedMesh(carGeometry(k, true), this.mat, 80);
      x.geometry.setAttribute('aTravel', new InstancedBufferAttribute(new Float32Array(80),1).setUsage(DynamicDrawUsage));
       x.frustumCulled = false; x.castShadow = x.receiveShadow = true; x.instanceMatrix.setUsage(DynamicDrawUsage); x.setColorAt(0, TAXI); x.count = 0; this.root.add(x); return x; });
    this.data = [0, 1].map(() => new InstancedBufferAttribute(new Float32Array(400), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute); this.walk = [0.58, 0.19].map((detail, i) => { const g = humanoidGeometry(1.04, detail).clone(); g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight'); g.deleteAttribute('aBind'); g.setAttribute('aWalk', this.data[i]); const w = new InstancedMesh(g, this.wm, 200); w.frustumCulled = false; w.castShadow = false; w.receiveShadow = true; w.count = 0; this.root.add(w); return w; });
  }
  update(sim: CitySim, a: number, eye: Vector3) {
    let count = 0;
    const contact = (width: number, length: number) => {
      if (count >= this.shadows.instanceMatrix.count || p.distanceToSquared(eye) > 10000) return;
      p.y += .035;
      this.shadows.setMatrixAt(count++, m.compose(p, q, s.set(width, 1, length)));
    };
    const n = [0, 0, 0, 0, 0];
    for (const car of sim.cars) {
      const { kind } = car, mesh = this.cars[kind], index = n[kind];
      if (index >= mesh.instanceMatrix.count) continue;
      const delta = car.yaw - car.pyaw;
      const yaw = car.pyaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * a;
      p.set(car.px + (car.x - car.px) * a, car.y, car.pz + (car.z - car.pz) * a);
      mesh.setMatrixAt(index, m.compose(p, q.setFromAxisAngle(up, yaw), s.setScalar(1)));
      mesh.setColorAt(index, kind === 2 ? TAXI : CAR_COLORS[kind === 4 ? 7 : car.tint]);
      // Accumulate actual travel across junctions. Wheels stop while waiting at lights.
      const wheel = this.travel.get(car) ?? { x: p.x, z: p.z, distance: 0 };
      wheel.distance += Math.hypot(p.x - wheel.x, p.z - wheel.z);
      wheel.x = p.x;
      wheel.z = p.z;
      this.travel.set(car, wheel);
      mesh.geometry.attributes.aTravel.setX(index, wheel.distance);
      n[kind]++;
      contact(CAR_SIZE[kind][1] * 1.28, CAR_SIZE[kind][0] * 1.13);
    }
    this.cars.forEach((mesh, i) => {
      mesh.count = n[i];
      mesh.visible = n[i] > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aTravel.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    const k = [0, 0];
    for (const w of sim.walkers) {
      p.set(w.x, w.y, w.z);
      const l = p.distanceToSquared(eye) < WALK_LOD * WALK_LOD ? 0 : 1;
      if (k[l] >= this.walk[l].instanceMatrix.count) continue;
      this.walk[l].setMatrixAt(k[l], m.compose(p, q.setFromAxisAngle(up, w.yaw + Math.PI), s.setScalar(.90 + w.seed * .16)));
      this.data[l].setXY(k[l]++, w.phase, w.seed);
      contact(.36, .53);
    }
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.walk.forEach((o, l) => { o.count = k[l]; o.visible = k[l] > 0; o.instanceMatrix.needsUpdate = true; this.data[l].needsUpdate = true; });
  }
  dispose() { for (const o of [...this.cars, ...this.walk]) { o.geometry.dispose(); o.dispose(); } this.shadows.geometry.dispose(); this.shadows.material.dispose(); this.shadows.dispose(); this.mat.dispose(); this.wm.dispose(); }
}
