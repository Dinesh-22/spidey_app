import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { Animator, clips } from '../animation/animator';
import { Humanoid } from '../animation/humanoid';
import type { Director, Person } from '../missions/director';
import { merge } from './parts';

const UP = new Vector3(0, 1, 0), KEEP = 70;
/** Site clothes painted by body position, so workers read as workers without a texture. */
function workerMaterial() {
  const m = new MeshStandardMaterial({ roughness: 0.85 }), g = (h: string) => { const c = new Color(h); return `vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)})`; };
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aBind;varying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB=aBind;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <color_fragment>', `float ax=abs(vB.x);vec3 k=${g('#2c3a52')};if(vB.y>.98)k=${g('#ff7a1f')};if(vB.y>.98&&(abs(vB.y-1.2)<.025||abs(vB.y-1.34)<.02||(ax>.07&&ax<.11&&vB.y<1.5)))k=${g('#e9f0d0')};if(ax>.2&&vB.y>1.3)k=ax>.68?${g('#b98362')}:${g('#ff7a1f')};if(vB.y>1.53&&ax<.2)k=vB.y>1.72?${g('#f4c526')}:${g('#b98362')};if(vB.y<.1)k=${g('#1d1a18')};diffuseColor.rgb=k;`);
  }; m.customProgramCacheKey = () => 'worker'; return m;
}
interface Actor { h: Humanoid; anim: Animator; of: Person | null; face: Quaternion }

/** Things a mission puts in the world: the relay and its mast, the courier drone, people to free. */
export class ObjectiveView {
  readonly root = new Group(); private people: Actor[] = []; private relay = new Group(); private drone = new Group(); private rotors: Mesh[] = []; private geo: BufferGeometry[] = []; private t = 0;
  private dark = new MeshStandardMaterial({ color: '#232a36', roughness: 0.5, metalness: 0.6 }); private lit = new MeshStandardMaterial({ color: '#2a0d3a', emissive: '#c13cff', emissiveIntensity: 2 }); private red = new MeshStandardMaterial({ color: '#3a0a12', emissive: '#ff4661', emissiveIntensity: 2 });
  constructor() {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z), rod = (r: number, h: number, x: number, y: number, z: number) => new CylinderGeometry(r, r, h, 10).translate(x, y, z), add = (g: Group, l: BufferGeometry[], m: MeshStandardMaterial) => { const q = merge(l); this.geo.push(q); const o = new Mesh(q, m); o.castShadow = true; g.add(o); return o; };
    add(this.relay, [box(1.1, 1.2, 0.8, 0, 0.6, 0), box(1.3, 0.12, 1, 0, 0.06, 0), rod(0.05, 2, 0, 2.2, 0), box(0.9, 0.05, 0.05, 0, 2.6, 0), box(0.05, 0.05, 0.9, 0, 2.9, 0)], this.dark); add(this.relay, [box(0.7, 0.08, 0.02, 0, 0.9, 0.41), box(0.7, 0.08, 0.02, 0, 0.7, 0.41), rod(0.12, 0.18, 0, 3.25, 0)], this.lit);
    const arms = [[1, 1], [1, -1], [-1, 1], [-1, -1]]; add(this.drone, [box(0.8, 0.26, 0.8, 0, 0, 0), box(0.5, 0.34, 0.5, 0, -0.26, 0), ...arms.map(([x, z]) => box(0.9, 0.07, 0.07, 0, 0, 0).rotateY(-Math.atan2(z, x)).translate(x * 0.55, 0.05, z * 0.55))], this.dark); add(this.drone, [box(0.3, 0.08, 0.03, 0, 0, 0.41), box(0.3, 0.08, 0.03, 0, 0, -0.41)], this.red);
    for (const [x, z] of arms) { const r = add(this.drone, [box(0.95, 0.015, 0.08, 0, 0, 0)], this.dark); r.position.set(x * 0.85, 0.16, z * 0.85); this.rotors.push(r); }
    this.relay.visible = this.drone.visible = false; this.root.add(this.relay, this.drone);
  }
  update(d: Director, alpha: number, dt: number, cam: PerspectiveCamera) {
    this.t += dt; this.relay.visible = !!d.relay; if (d.relay) this.relay.position.copy(d.relay);
    const q = d.drone; this.drone.visible = !!q; if (q) { this.drone.position.lerpVectors(q.prev, q.pos, alpha); this.drone.rotation.set(Math.sin(this.t * 40) * 0.25 * q.hurt, this.t * 0.5, 0.12 + Math.sin(this.t * 33) * 0.25 * q.hurt); this.rotors.forEach((r, i) => { r.rotation.y = this.t * 38 + i; }); }
    // A freed worker stays on the roof after the objective moves on, until the player leaves.
    for (const a of this.people) if (a.of && !d.people.includes(a.of) && (!d.active || !a.of.safe || a.of.pos.distanceTo(cam.position) > KEEP)) { a.of = null; a.h.mesh.visible = false; }
    for (const s of d.people) if (!this.people.some((a) => a.of === s)) { let a = this.people.find((x) => !x.of); if (!a) { const h = new Humanoid(workerMaterial(), 1, 0.7); a = { h, anim: new Animator(h), of: null, face: new Quaternion() }; this.people.push(a); this.root.add(h.mesh); } a.of = s; a.h.mesh.visible = true; }
    this.people.forEach((a, i) => { const s = a.of; if (!s) return; const T = a.anim.target.reset(); if (s.safe) clips.idle(T, this.t + i); else { clips.crouch(T, 0, 0); T.torso(24 + Math.sin(this.t * 3 + i) * 3, 0); T.arm('R', -28, 6, 40); T.arm('L', -28, 6, 40); } a.anim.rate = 7; a.anim.apply(s.pos, a.face.setFromAxisAngle(UP, s.yaw), dt); });
  }
  dispose() { for (const a of this.people) a.h.dispose(); for (const g of this.geo) g.dispose(); this.dark.dispose(); this.lit.dispose(); this.red.dispose(); }
}
