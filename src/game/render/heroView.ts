import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { Animator, clips, type Side } from '../animation/animator';
import { Humanoid, suitMaterial } from '../animation/humanoid';
import type { Player } from '../character/player';
import { BODY, MOVE } from '../config/tunables';

const UP = new Vector3(0, 1, 0), m4 = new Matrix4(), a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
const sat = (x: number) => Math.min(1, Math.max(0, x));

/** Camera-facing strip used for lines and the pennant. */
export class Ribbon {
  readonly mesh: Mesh; private pos: Float32Array; private nor: Float32Array;
  constructor(readonly n: number, color: string, emissive: string, glow: number) {
    const g = new BufferGeometry(); this.pos = new Float32Array(n * 6); this.nor = new Float32Array(n * 6); g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage)); g.setAttribute('normal', new BufferAttribute(this.nor, 3).setUsage(DynamicDrawUsage)); const i: number[] = []; for (let k = 0; k < n - 1; k++) i.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); g.setIndex(i);
    this.mesh = new Mesh(g, new MeshStandardMaterial({ color, emissive, emissiveIntensity: glow, roughness: 0.55, side: DoubleSide })); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  set(pts: Vector3[], cam: Vector3, width: (k: number, dist: number) => number) {
    for (let k = 0; k < this.n; k++) { const p = pts[k]; a.copy(pts[Math.min(k + 1, this.n - 1)]).sub(pts[Math.max(k - 1, 0)]); b.copy(cam).sub(p); const dist = b.length(); c.crossVectors(a, b).normalize().multiplyScalar(width(k / (this.n - 1), dist)); b.multiplyScalar(1 / Math.max(dist, 1e-3)); const o = k * 6; this.pos[o] = p.x + c.x; this.pos[o + 1] = p.y + c.y; this.pos[o + 2] = p.z + c.z; this.pos[o + 3] = p.x - c.x; this.pos[o + 4] = p.y - c.y; this.pos[o + 5] = p.z - c.z; for (let q = 0; q < 6; q += 3) { this.nor[o + q] = b.x; this.nor[o + q + 1] = b.y; this.nor[o + q + 2] = b.z; } }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as MeshStandardMaterial).dispose(); }
}

/** Reflects simulation state; never writes to it. */
export class HeroView {
  readonly root = new Group(); readonly body = new Humanoid(suitMaterial(0), 1, 1.15); readonly anim = new Animator(this.body); private facing = new Quaternion(); private want = new Quaternion(); private feet = new Vector3();
  private line = new Ribbon(20, '#f1ead8', '#ff7a35', 0.35); private loose = new Ribbon(20, '#f1ead8', '#ff7a35', 0.2); private tail = new Ribbon(11, '#e6dfcc', '#f0a21e', 0.03); private pts = Array.from({ length: 20 }, () => new Vector3()); private loosePts = Array.from({ length: 20 }, () => new Vector3()); private looseT = 0; private hadRope = false; private hand = new Vector3(); private anchor = new Vector3();
  private cloth = Array.from({ length: 11 }, () => ({ p: new Vector3(), q: new Vector3() })); private clothReady = false; private wing: Mesh; private wingOpen = 0; private landT = 9; private landHard = false; private spin = 0; private t = 0; private zipShot = 0; private snapNext = true;
  /** Combat overlay: strike index, normalised time and active point, or null. */
  strike: { n: number; k: number; a: number } | null = null; throwT = 9; guard = 0; dodge = 0; /** Danger sense brightens the visor and cuffs. */ sense = 0; private brace = [0, 1].map(() => new Ribbon(2, '#f1ead8', '#ffb347', 0.35));
  constructor() {
    this.root.add(...this.brace.map((r) => r.mesh), this.body.mesh, this.line.mesh, this.loose.mesh, this.tail.mesh); this.tail.mesh.visible = true; this.tail.mesh.castShadow = true;
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(10 * 3), 3).setUsage(DynamicDrawUsage)); g.setAttribute('normal', new BufferAttribute(new Float32Array(10 * 3), 3).setUsage(DynamicDrawUsage)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 5, 7, 6, 6, 7, 8, 7, 9, 8]);
    this.wing = new Mesh(g, new MeshStandardMaterial({ color: '#d98f16', emissive: '#f0a21e', emissiveIntensity: 0.06, roughness: 0.7, side: DoubleSide })); this.wing.frustumCulled = false; this.wing.visible = false; this.wing.castShadow = true; this.root.add(this.wing);
  }
  onLand(power: number, hard: boolean) { if (power > 6) { this.landT = 0; this.landHard = hard; } }
  snap() { this.snapNext = true; this.clothReady = false; }

  private basis(up: Vector3, fwd: Vector3) { c.copy(fwd).addScaledVector(up, -fwd.dot(up)).normalize(); d.crossVectors(c, up).normalize(); m4.makeBasis(d, up, b.copy(c).negate()); return this.want.setFromRotationMatrix(m4); }

  update(p: Player, pos: Vector3, yaw: number, dt: number, cam: PerspectiveCamera) {
    this.t += dt; const T = this.anim.target.reset(), v = p.vel, hs = Math.hypot(v.x, v.z), st = p.state, t = this.t; this.landT += dt; this.throwT += dt; let rate = 16, face = 14;
    this.want.setFromAxisAngle(UP, yaw); this.feet.copy(pos); this.feet.y -= p.crouched ? BODY.crouchHalfSeg + BODY.radius : BODY.feet; const fwd = a.set(-Math.sin(yaw), 0, -Math.cos(yaw)).clone();
    const S: Side = p.rope ? (p.rope.hand > 0 ? 'R' : 'L') : 'R';
    switch (st) {
      case 'ground': case 'sprint': case 'land':
        if (p.sling) { clips.charge(T, sat(p.sling.t), t); T.reach.R = p.sling.a.pos; T.reach.L = p.sling.b.pos; } else if (p.charge > 0.05) clips.charge(T, sat(p.charge / MOVE.chargeMax), t); else if (p.crouched) clips.crouch(T, p.gait, hs); else if (hs > 0.35) { clips.gait(T, p.gait, hs); rate = 26; } else if (this.guard > 0) clips.guard(T, t); else clips.idle(T, t);
        if (this.landT < (this.landHard ? 0.5 : 0.24)) { const k = this.landT / (this.landHard ? 0.5 : 0.24); if (hs < 3 || this.landHard) clips.land(T, k, this.landHard); else T.hip.y -= 0.16 * (1 - k); rate = 24; } break;
      case 'slide': clips.slide(T); break;
      case 'jump': clips.rise(T, v.y, p.gait % 1 > 0.5 ? 1 : -1); break;
      case 'swing': { const r = p.rope!; const k = Math.max(-1, Math.min(1, (v.y / Math.max(p.speed, 6)) * 1.5)); clips.swing(T, k, S, t, p.speed); a.copy(r.anchor).sub(pos).normalize(); a.lerp(UP, r.taut ? 0.35 : 0.7).normalize(); if (hs > 2) fwd.set(v.x, 0, v.z).normalize(); this.basis(a.clone(), fwd); rate = 9; face = 9; break; }
      case 'zip': clips.zip(T, t); T.reach.R = p.zipTo; T.reach.L = p.zipTo; rate = 20; break;
      case 'cling': case 'climb': clips[st === 'cling' ? 'cling' : 'climb'](T, st === 'cling' ? t : p.gait * 0.7, 1); this.feet.addScaledVector(p.wallNormal, -0.06); this.want.setFromAxisAngle(UP, Math.atan2(p.wallNormal.x, p.wallNormal.z)); break;
      case 'wallrun': { const n = p.wallNormal, up = sat((Math.abs(v.y) - hs * 0.6) / 5); clips.wallUp(T, p.gait, p.speed); rate = 24; a.copy(UP).lerp(n, 0.42 + 0.5 * up).normalize(); this.basis(a.clone(), b.copy(v).normalize().clone()); this.feet.copy(pos).addScaledVector(n, -BODY.radius).addScaledVector(UP, -BODY.feet * (1 - up) * 0.72); break; }
      case 'vault': clips.vault(T, p.stateTime / 0.34, 1); rate = 22; break;
      case 'ledge': clips.ledge(T, p.stateTime / 0.4); rate = 22; break;
      case 'glide': { const bank = Math.max(-1, Math.min(1, ((yaw - p.prevYaw) / (1 / 60)) * -0.55)); clips.glide(T, t, bank, sat((-v.y - 4) / 14)); this.feet.y += 0.0; rate = 8; break; }
      case 'perch': clips.perch(T, t); break;
      case 'stunned': clips.hurt(T, t); break;
      default: { if (v.y < -30 && p.stateTime > 0.25) clips.dive(T, t); else if (v.y > 1.5) clips.rise(T, v.y, 1); else clips.fall(T, t, v.y); rate = 8; }
    }
    if (this.throwT < 0.4) clips.throw(T, this.throwT / 0.4);
    if (this.strike) { clips.strike(T, this.strike.n, this.strike.k, this.strike.a); rate = 34; }
    if (this.dodge > 0) { const k = 1 - this.dodge; clips.crouch(T, 0, 0); T.hip.y = -0.5; T.root.setFromAxisAngle(a.set(1, 0, 0), -Math.PI * 2 * k); rate = 40; }
    // Tricks are additive whole-body spins; they never touch the capsule.
    if (p.trick > 0) { const k = 1 - p.trick / 0.85, ez = k * k * (3 - 2 * k), ax = [[1, 0, 0, -1], [1, 0, 0, 1], [0.35, 0.2, 1, 1], [0.1, 1, 0.25, 1]][p.trickKind]; a.set(ax[0], ax[1], ax[2]).normalize(); this.spin = ez * Math.PI * 2 * ax[3]; T.root.multiply(new Quaternion().setFromAxisAngle(a, this.spin)); T.leg('R', 96, 112, 6, 20); T.leg('L', 88, 106, 6, 20); T.torso(30); T.head(18); T.arm('R', 62, 20, 92); T.arm('L', 58, 20, 96); rate = 22; }
    if (this.snapNext) { this.facing.copy(this.want); this.snapNext = false; } else this.facing.slerp(this.want, 1 - Math.exp(-face * dt));
    this.anim.rate = rate; if (p.rope) T.reach[S] = p.rope.anchor; this.anim.apply(this.feet, this.facing, dt);
    this.body.mesh.visible = cam.position.distanceTo(pos) > 0.75;
    (this.body.material as ReturnType<typeof suitMaterial>).userData.glow.value = 1 + this.sense * (2.2 + Math.sin(this.t * 24)); this.braces(p, cam); this.ropes(p, S, dt, cam); this.pennant(p, dt, cam); this.wings(st === 'glide', dt);
  }

  private braces(p: Player, cam: PerspectiveCamera) {
    this.brace.forEach((r, i) => { r.mesh.visible = !!p.sling; if (!p.sling) return; this.anim.handPos(i ? 'L' : 'R', this.pts[0]); this.pts[1].copy((i ? p.sling.b : p.sling.a).pos); r.set(this.pts, cam.position, (_k, d) => Math.max(0.011, d * 0.00075)); });
  }
  private ropes(p: Player, s: Side, dt: number, cam: PerspectiveCamera) {
    const zip = p.state === 'zip', on = p.rope !== null || zip, w = (_k: number, dist: number) => Math.max(0.011, dist * 0.00075); this.zipShot = zip ? this.zipShot + dt : 0;
    if (on) {
      this.anim.handPos(s, this.hand); this.anchor.copy(p.rope ? p.rope.anchor : p.zipTo); const shot = sat((p.rope ? p.stateTime : this.zipShot) / 0.09), L = this.hand.distanceTo(this.anchor), slack = p.rope && !p.rope.taut ? Math.min(2.2, Math.max(0, p.rope.length - L) * 0.35 + 0.35) : 0;
      for (let i = 0; i < 20; i++) { const k = (i / 19) * shot, q = this.pts[i]; q.lerpVectors(this.hand, this.anchor, k); q.y -= Math.sin((i / 19) * Math.PI) * slack; if (shot < 1) { const wob = Math.sin(i * 1.3 + this.t * 60) * 0.12 * (1 - shot); q.x += wob; q.y += wob; } }
      this.line.set(this.pts, cam.position, w); this.line.mesh.visible = true;
    } else { this.line.mesh.visible = false; if (this.hadRope) { this.looseT = 0.45; this.pts.forEach((q, i) => this.loosePts[i].copy(q)); } }
    this.hadRope = on;
    if (this.looseT > 0) { this.looseT -= dt; const k = 1 - this.looseT / 0.45; this.loosePts.forEach((q, i) => { q.y -= (2 + 9 * k) * dt * (1 - i / 22); q.lerp(this.loosePts[19], dt * 3.5); }); this.loose.set(this.loosePts, cam.position, (x, y) => w(x, y) * (1 - k)); }
    this.loose.mesh.visible = this.looseT > 0;
  }

  /** Verlet strip: a signal pennant that trails from the collar. */
  private pennant(p: Player, dt: number, cam: PerspectiveCamera) {
    const n = this.cloth.length, seg = 0.066, root = this.body.bones.neck.localToWorld(a.set(0.03, -0.02, 0.075)).clone(), back = this.body.bones.chest.localToWorld(b.set(0.02, 0, 0.6)).clone().sub(this.body.bones.chest.getWorldPosition(new Vector3())).normalize(); const step = Math.min(dt, 1 / 30);
    if (!this.clothReady) { this.cloth.forEach((k, i) => { k.p.copy(root).addScaledVector(back, i * seg * 0.3); k.p.y -= i * seg; k.q.copy(k.p); }); this.clothReady = true; }
    for (let i = 1; i < n; i++) { const k = this.cloth[i], g = Math.sin(this.t * 9 + i * 0.9) * (0.6 + p.speed * 0.32); c.copy(k.p).sub(k.q).multiplyScalar(0.955); k.q.copy(k.p); k.p.add(c); k.p.y -= 9 * step * step; k.p.addScaledVector(p.vel, -1.9 * step * step * (1 + i * 0.05)); k.p.x += Math.cos(this.facingYaw(p)) * g * step * step * 2.4; k.p.z -= Math.sin(this.facingYaw(p)) * g * step * step * 2.4; k.p.y += g * step * step * 0.8; }
    this.cloth[0].p.copy(root); this.cloth[0].q.copy(root); const ch = this.body.bones.chest.getWorldPosition(d).clone(), hip = this.body.bones.hips.getWorldPosition(new Vector3());
    for (let it = 0; it < 5; it++) for (let i = 1; i < n; i++) { const x = this.cloth[i - 1].p, y = this.cloth[i].p; c.copy(y).sub(x); const l = c.length() || 1e-6, e = (l - seg) / l; if (i === 1) y.addScaledVector(c, -e); else { x.addScaledVector(c, e * 0.5); y.addScaledVector(c, -e * 0.5); } for (const [o, r] of [[ch, 0.19], [hip, 0.17]] as const) { c.copy(y).sub(o); const q = c.length(); if (q < r) y.addScaledVector(c, (r - q) / (q || 1)); } if (i === 1) this.cloth[0].p.copy(root); }
    this.tail.set(this.cloth.map((k) => k.p), cam.position, (k) => 0.034 + 0.018 * Math.sin(k * 2.6)); this.tail.mesh.visible = this.body.mesh.visible;
  }
  private facingYaw(p: Player) { return p.yaw; }

  private wings(open: boolean, dt: number) {
    this.wingOpen += ((open ? 1 : 0) - this.wingOpen) * (1 - Math.exp(-9 * dt)); this.wing.visible = this.wingOpen > 0.04 && this.body.mesh.visible; if (!this.wing.visible) return; const pos = this.wing.geometry.attributes.position as BufferAttribute, B = this.body.bones, o = this.wingOpen; let i = 0;
    for (const [s, k] of [['R', 1], ['L', -1]] as const) { const q = [B[`fore${s}`].localToWorld(new Vector3(k * 0.24, 0, 0.02)), B[`arm${s}`].localToWorld(new Vector3(k * 0.06, -0.03, 0.03)), B[`shin${s}`].localToWorld(new Vector3(k * 0.02, -0.28, 0.03)), B.spine.localToWorld(new Vector3(k * 0.11, 0, 0.03)), B[`leg${s}`].localToWorld(new Vector3(k * 0.03, -0.1, 0.02))]; const mid = q[3]; [q[0], q[1], q[2], q[3], q[4]].forEach((x) => { x.lerp(mid, 1 - o); pos.setXYZ(i++, x.x, x.y, x.z); }); }
    pos.needsUpdate = true; this.wing.geometry.computeVertexNormals();
  }
  dispose() { this.body.dispose(); for (const r of this.brace) r.dispose(); this.line.dispose(); this.loose.dispose(); this.tail.dispose(); this.wing.geometry.dispose(); (this.wing.material as MeshStandardMaterial).dispose(); }
}
