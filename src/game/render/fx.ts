import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, CustomBlending, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial, TorusGeometry, Vector3, type PerspectiveCamera } from 'three';
import { shared } from './env';

const MAX = 700, c = new Color(), r = () => Math.random() * 2 - 1;
/** One pooled particle draw (sparks, dust, steam, splashes) plus GPU rain. Purely cosmetic: may use Math.random. */
export class Fx {
  readonly root = new Group(); private p = new Float32Array(MAX * 3); private vel = new Float32Array(MAX * 3); private col = new Float32Array(MAX * 4); private sz = new Float32Array(MAX * 2); private life = new Float32Array(MAX); private max = new Float32Array(MAX); private grow = new Float32Array(MAX); private grav = new Float32Array(MAX); private drag = new Float32Array(MAX); private a0 = new Float32Array(MAX); private head = 0; private geo = new BufferGeometry(); private mat: ShaderMaterial; private rain: Mesh<InstancedBufferGeometry, ShaderMaterial>; private steamT = 0; enabled = true;
  constructor() {
    const g = this.geo; g.setAttribute('position', new BufferAttribute(this.p, 3).setUsage(DynamicDrawUsage)); g.setAttribute('aCol', new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage)); g.setAttribute('aSz', new BufferAttribute(this.sz, 2).setUsage(DynamicDrawUsage));
    // Premultiplied output: alpha 0 adds light (sparks), alpha > 0 covers (dust, steam). One blend state for both.
    this.mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, uniforms: { uH: { value: 900 }, uSun: shared.uSunCol, uHor: shared.uHorizon, uNight: shared.uNight, uLamp: shared.uLamp },
      vertexShader: 'attribute vec4 aCol;attribute vec2 aSz;varying vec4 vC;varying float vSoft;uniform float uH;void main(){vC=aCol;vSoft=aSz.y;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(aSz.x*uH*projectionMatrix[1][1]*.5/max(-m.z,.1),420.);if(aCol.a<=0.&&aCol.r<=0.)gl_Position=vec4(2.,2.,2.,1.);}',
      fragmentShader: 'varying vec4 vC;varying float vSoft;uniform vec3 uSun,uHor,uLamp;uniform float uNight;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;if(vSoft>.5){float a=(1.-d*d);a*=a*vC.a;vec3 l=uHor*.42+uSun*.035+uLamp*uNight*.22;gl_FragColor=vec4(vC.rgb*l*a,a);}else{float a=pow(1.-d,1.6);gl_FragColor=vec4(vC.rgb*a*vC.a,0.);}}' });
    const pts = new Points(g, this.mat); pts.frustumCulled = false; pts.renderOrder = 5; this.root.add(pts);
    const ig = new InstancedBufferGeometry(); ig.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); ig.setIndex([0, 1, 2, 0, 2, 3]); const N = 5200, s = new Float32Array(N * 4); for (let i = 0; i < N * 4; i++) s[i] = Math.random(); ig.setAttribute('aS', new InstancedBufferAttribute(s, 4)); ig.instanceCount = N;
    this.rain = new Mesh(ig, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uTime: shared.uTime, uHor: shared.uHorizon, uNight: shared.uNight, uLamp: shared.uLamp, uV: { value: new Vector3() } },
      vertexShader: 'attribute vec4 aS;uniform float uTime;uniform vec3 uV;varying float vA;void main(){const float B=34.;vec3 fall=vec3(1.2,-(17.+aS.w*6.),.6);vec3 p=aS.xyz*B+fall*uTime;p=mod(p-cameraPosition+B*.5,B)-B*.5+cameraPosition;vec3 rel=normalize(fall-uV*.7);float L=.42+aS.w*.3;vec3 v=normalize(cameraPosition-p),s=normalize(cross(rel,v));float d=distance(p,cameraPosition);p+=rel*L*position.y+s*position.x*(.0035+d*.00045);vA=smoothstep(B*.5,B*.3,d)*smoothstep(.6,2.5,d);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
      fragmentShader: 'varying float vA;uniform vec3 uHor,uLamp;uniform float uNight;void main(){gl_FragColor=vec4((uHor*.5+uLamp*uNight*.11)*vA*.42,1.);}' })); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 6; this.root.add(this.rain);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, col: Color, alpha: number, soft: boolean, grow = 0, grav = 0, drag = 0) {
    const i = this.head; this.head = (i + 1) % MAX; this.p.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([col.r, col.g, col.b, alpha], i * 4); this.sz.set([size, soft ? 1 : 0], i * 2); this.life[i] = this.max[i] = life; this.grow[i] = grow; this.grav[i] = grav; this.drag[i] = drag; this.a0[i] = alpha;
  }
  sparks(p: Vector3, k: number, color = '#ffb060') { c.set(color).multiplyScalar(6); for (let i = 0; i < 10 + 20 * k; i++) this.emit(p.x, p.y, p.z, r() * 6 * (0.6 + k), r() * 5 + 2.5, r() * 6 * (0.6 + k), 0.18 + Math.random() * 0.3, 0.05 + Math.random() * 0.05, c, 1, false, -0.08, 12, 1); c.set(color).multiplyScalar(3); this.emit(p.x, p.y, p.z, 0, 0, 0, 0.09, 0.8 + k * 0.7, c, 1, false, 5); }
  /** Small white burst where a web sticks. */
  web(p: Vector3) { c.set('#ffffff'); for (let i = 0; i < 9; i++) this.emit(p.x, p.y, p.z, r() * 2.2, r() * 2.2, r() * 2.2, 0.22, 0.09, c, 0.8, true, 0.5, 2, 5); }
  dust(p: Vector3, k: number, ring = 1) { c.set('#b8ae9e'); const n = Math.round(8 + 14 * k); for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, s = (1.6 + Math.random() * 2) * ring; this.emit(p.x + Math.cos(a) * 0.25, p.y + 0.08, p.z + Math.sin(a) * 0.25, Math.cos(a) * s, 0.35 + Math.random() * 0.7, Math.sin(a) * s, 0.5 + Math.random() * 0.5, 0.3 + 0.3 * k, c, 0.3 * Math.min(1, 0.4 + k), true, 1.3, 0, 3); } }
  puff(p: Vector3) { c.set('#c9c2b4'); this.emit(p.x, p.y, p.z, r() * 0.4, 0.4, r() * 0.4, 0.4, 0.18, c, 0.22, true, 0.9, 0, 2); }
  splash(p: Vector3) { c.set('#cfe4ea'); for (let i = 0; i < 40; i++) this.emit(p.x + r() * 0.4, p.y, p.z + r() * 0.4, r() * 3, 3 + Math.random() * 5, r() * 3, 0.7, 0.14, c, 0.5, true, 0.2, 14, 0.4); }
  /** Street vents near the player. `at` is a stable list so plumes stay put. */
  steam(at: { x: number; y: number; z: number }[], dt: number) { this.steamT += dt; if (this.steamT < 0.11) return; this.steamT = 0; c.set('#e8ecee'); for (const p of at) this.emit(p.x + r() * 0.25, p.y + 0.1, p.z + r() * 0.25, 0.35 + r() * 0.15, 1.5 + Math.random() * 0.5, 0.2 + r() * 0.15, 3.2, 0.7, c, 0.055, true, 0.95, -0.05, 0.25); }
  update(dt: number, cam: PerspectiveCamera, height: number, rain: boolean, vel: Vector3) {
    this.mat.uniforms.uH.value = height; this.rain.visible = rain; (this.rain.material.uniforms.uV.value as Vector3).copy(vel);
    for (let i = 0; i < MAX; i++) { if (this.life[i] <= 0) continue; this.life[i] -= dt; const k = Math.max(0, this.life[i] / this.max[i]), j = i * 3, d = Math.exp(-this.drag[i] * dt); if (k <= 0) { this.col.fill(0, i * 4, i * 4 + 4); continue; } this.vel[j] *= d; this.vel[j + 1] = this.vel[j + 1] * d - this.grav[i] * dt; this.vel[j + 2] *= d; this.p[j] += this.vel[j] * dt; this.p[j + 1] += this.vel[j + 1] * dt; this.p[j + 2] += this.vel[j + 2] * dt; this.sz[i * 2] = Math.max(0.01, this.sz[i * 2] + this.grow[i] * dt); this.col[i * 4 + 3] = this.a0[i] * (this.sz[i * 2 + 1] ? Math.min(k * 1.6, (1 - k) * 8, 1) : k); }
    for (const n of ['position', 'aCol', 'aSz']) this.geo.attributes[n].needsUpdate = true; void cam;
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.rain.geometry.dispose(); this.rain.material.dispose(); }
}

export interface Marker { pos: Vector3; kind: 'beacon' | 'side' | 'waypoint' | 'gate' | 'gateNext' | 'relay' | 'drone' | 'person'; radius: number; yaw?: number; dim?: boolean }
const NEAR = 24, COLOR: Record<Marker['kind'], string> = { beacon: '#ff4661', side: '#6fd6ff', waypoint: '#e8f1ff', gate: '#ff8a3c', gateNext: '#6fd6ff', relay: '#c13cff', drone: '#ff4661', person: '#ffc24a' };
/** World-space objective markers: light columns, race gates and relays. */
export class Markers {
  readonly root = new Group(); private col = new CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0); private ring = new TorusGeometry(1, 0.035, 8, 48); private spot = new TorusGeometry(1, 0.012, 6, 64); private pool: Mesh[] = [];
  private make() { const m = new Mesh(this.col, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uC: { value: new Color('#ff8a3c') }, uTime: shared.uTime, uRing: { value: 0 }, uA: { value: 1 } }, vertexShader: 'varying vec3 vP;varying vec3 vN,vV;void main(){vP=position;vec4 m=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vV=-m.xyz;gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec3 vP,vN,vV;uniform vec3 uC;uniform float uTime,uRing,uA;void main(){float f=abs(dot(normalize(vN),normalize(vV)));float a=uRing>.5?1.8*(.75+.25*sin(uTime*4.+atan(vP.y,vP.x)*6.)):pow(1.-vP.y,2.2)*(.25+.75*f)*(.55+.18*sin(vP.y*30.-uTime*2.4));gl_FragColor=vec4(uC*a*uA*1.2,1.);}' })); m.frustumCulled = false; m.renderOrder = 4; this.root.add(m); this.pool.push(m); return m; }
  update(list: readonly Marker[], cam: PerspectiveCamera) {
    list.forEach((k, i) => {
      const m = (this.pool[i] ?? this.make()) as Mesh<BufferGeometry, ShaderMaterial>, u = m.material.uniforms, gate = k.kind === 'gate' || k.kind === 'gateNext', far = Math.hypot(cam.position.x - k.pos.x, cam.position.z - k.pos.z);
      // Up close a column would cover the player, so it thins out and a ring on the ground takes over.
      const small = k.kind === 'person' || k.kind === 'drone', flat = !gate && (small || far < NEAR); m.visible = k.kind !== 'drone'; m.geometry = gate ? this.ring : flat ? this.spot : this.col; m.position.copy(k.pos); u.uRing.value = gate || flat ? 1 : 0;
      (u.uC.value as Color).set(COLOR[k.kind]); u.uA.value = (k.dim ? 0.35 : 1) * (gate ? 1 : flat ? 0.8 : Math.min(1.7, (far - NEAR) / 45 + 0.05)); m.rotation.set(0, 0, 0);
      if (gate) { m.scale.set(k.radius, k.radius * 1.76, k.radius); m.rotation.y = k.yaw ?? 0; } else if (flat) { m.scale.setScalar(k.radius); m.rotation.x = Math.PI / 2; m.position.y += 0.08; } else m.scale.set(k.radius, 160, k.radius);
    });
    for (let i = list.length; i < this.pool.length; i++) this.pool[i].visible = false;
  }
  dispose() { this.col.dispose(); this.ring.dispose(); this.spot.dispose(); for (const m of this.pool) (m.material as ShaderMaterial).dispose(); }
}
