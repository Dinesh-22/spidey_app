import { AdditiveBlending, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3, type PerspectiveCamera } from 'three';
import { Animator, clips } from '../animation/animator';
import { Humanoid, humanoidGeometry, suitMaterial } from '../animation/humanoid';
import type { Combat } from '../combat/combat';
import { COMBAT, type EnemyKind } from '../combat/data';
import type { Enemy } from '../combat/enemy';
import { BODY } from '../config/tunables';
import { Ribbon } from './heroView';

const UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), v = new Vector3(), q = new Quaternion();
interface Actor { h: Humanoid; anim: Animator; kind: EnemyKind; of: Enemy | null; wraps: Group; ring: Mesh; ringMat: ShaderMaterial; feet: Vector3; face: Quaternion }

/** Pooled bodies for adversaries: skeletons are reused, never rebuilt mid-fight. */
export class EnemyView {
  readonly root = new Group(); private pool: Actor[] = []; private wrapMat = new MeshStandardMaterial({ color: '#f1ead8', emissive: '#ff7a35', emissiveIntensity: 0.35, roughness: 0.5 }); private wrapGeo = [0.3, 0.29, 0.25].map((r) => new TorusGeometry(r, 0.018, 5, 22)); private disc = new CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  private shotGeo = new SphereGeometry(0.13, 10, 8); private shotMat = new MeshBasicMaterial({ color: '#f29bff' }); private shots: Mesh[] = []; private lineMat = new MeshBasicMaterial({ color: '#ffffff' }); /** Shots in flight and just landed. */ private strands = Array.from({ length: 6 }, () => new Ribbon(14, '#ffffff', '#e4eeff', 0.5)); private lineGeo = new SphereGeometry(0.05, 6, 5).scale(1, 1, 9); private lines: Mesh[] = []; private rope = new Ribbon(14, '#f1ead8', '#ff7a35', 0.35); private pts = Array.from({ length: 14 }, () => new Vector3()); private t = 0;
  constructor() { this.shotMat.color.multiplyScalar(5); this.root.add(this.rope.mesh, ...this.strands.map((r) => r.mesh)); for (let i = 0; i < 6; i++) { const m = new Mesh(this.shotGeo, this.shotMat); m.visible = false; this.shots.push(m); this.root.add(m); } for (let i = 0; i < 8; i++) { const m = new Mesh(this.lineGeo, this.lineMat); m.visible = false; this.lines.push(m); this.root.add(m); } }
  /** Builds the sculpted meshes ahead of the first encounter. */
  static prebuild() { humanoidGeometry(1, 0.7); humanoidGeometry(1.26, 0.7); humanoidGeometry(0.94, 0.7); }

  private take(e: Enemy): Actor {
    let a = this.pool.find((x) => !x.of && x.kind === e.kind);
    if (!a) {
      const h = new Humanoid(suitMaterial(e.def.suit), e.def.bulk, 0.7), wraps = new Group(); [1.32, 1.12, 0.62].forEach((y, i) => { const m = new Mesh(this.wrapGeo[i], this.wrapMat); m.position.y = y; m.rotation.x = Math.PI / 2 + (i - 1) * 0.18; m.scale.set(e.def.bulk, e.def.bulk, 2.6); wraps.add(m); });
      const ringMat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uK: { value: 0 }, uC: { value: new Vector3(1, 0.25, 0.1) } }, vertexShader: 'varying vec2 p;void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 p;uniform float uK;uniform vec3 uC;void main(){float r=length(p),a=fwidth(r);float e=1.-smoothstep(.02,.02+a,abs(r-.97));float f=(1.-smoothstep(uK-a,uK+a,r))*.35;float s=step(.5,fract(atan(p.y,p.x)*3.82))*.4+.6;gl_FragColor=vec4(uC*2.6*(e*s+f),1.);}' });
      const ring = new Mesh(this.disc, ringMat); ring.visible = false; a = { h, anim: new Animator(h), kind: e.kind, of: null, wraps, ring, ringMat, feet: new Vector3(), face: new Quaternion() }; this.root.add(h.mesh, ring); this.pool.push(a);
    }
    a.of = e; a.h.mesh.visible = true; a.face.setFromAxisAngle(UP, e.yaw); return a;
  }
  update(c: Combat, alpha: number, dt: number, cam: PerspectiveCamera, hand: Vector3) {
    this.t += dt; for (const a of this.pool) if (a.of && !c.enemies.includes(a.of)) { a.of = null; a.h.mesh.visible = a.ring.visible = false; a.wraps.removeFromParent(); }
    for (const e of c.enemies) this.pose(this.pool.find((a) => a.of === e) ?? this.take(e), e, alpha, dt);
    this.shots.forEach((m, i) => { const s = c.shots[i]; m.visible = !!s; if (s) m.position.lerpVectors(s.prev, s.pos, alpha); });
    this.lines.forEach((m, i) => { const s = c.lines[i]; m.visible = !!s; if (s) { m.position.lerpVectors(s.prev, s.pos, alpha); m.lookAt(v.copy(m.position).add(s.vel)); } });
    this.drawStrands(c, alpha, cam, hand); const th = c.tether; this.rope.mesh.visible = !!th; if (th) { const shot = Math.min(1, th.t / 0.08), fade = 1 - Math.max(0, (th.t - 0.28) / 0.17); v.lerpVectors(th.to.prev, th.to.pos, alpha); v.y += 0.3; this.pts.forEach((p, i) => { const k = (i / 13) * shot; p.lerpVectors(hand, v, k); p.y += Math.sin(i * 1.7 + th.t * 50) * 0.09 * (1 - shot); }); this.rope.set(this.pts, cam.position, (_k, d) => Math.max(0.013, d * 0.0009) * fade); }
  }
  /** A thin line from the wrist: whips out in flight, pulls tight on impact, then sags and thins away. */
  private drawStrands(c: Combat, alpha: number, cam: PerspectiveCamera, hand: Vector3) {
    this.strands.forEach((r, i) => {
      const f = c.lines[i], s = f ? null : c.strands[i - c.lines.length]; r.mesh.visible = !!(f || s); if (!f && !s) return; const k = s ? s.t / COMBAT.strandTime : 0, slack = s ? Math.max(0, k - 0.45) * 2.4 : 0, whip = f ? 0.07 : Math.max(0, 0.05 - k * 0.25);
      if (f) v.lerpVectors(f.prev, f.pos, alpha); else if (s!.to) { v.lerpVectors(s!.to.prev, s!.to.pos, alpha); v.y += 0.25; } else v.copy(s!.pos);
      this.pts.forEach((p, j) => { const u = j / 13, mid = Math.sin(u * Math.PI); p.lerpVectors(hand, v, u); p.y += Math.sin(j * 1.7 + this.t * 55) * whip * mid - slack * mid; }); r.set(this.pts, cam.position, (_u, d) => Math.max(0.009, d * 0.0008) * (1 - Math.max(0, k - 0.45) / 0.55));
    });
  }
  private pose(a: Actor, e: Enemy, alpha: number, dt: number) {
    const T = a.anim.target.reset(), t = this.t + e.id * 1.7, hs = Math.hypot(e.vel.x, e.vel.z), atk = e.def.attack; let rate = 14; a.feet.lerpVectors(e.prev, e.pos, alpha); a.feet.y -= BODY.feet; const mat = a.h.material as ReturnType<typeof suitMaterial>; mat.userData.flash.value = e.flash * 0.7; mat.userData.glow.value = e.alive ? (e.state === 'windup' ? 1 + 5 * (e.t / atk.windup) : e.hostile ? 1.4 : 0.7) : Math.max(0, 0.6 - e.t);
    switch (e.state) {
      case 'windup': case 'strike': case 'recover': { const total = atk.windup + atk.active + atk.recover, k = (e.state === 'windup' ? e.t : e.state === 'strike' ? atk.windup + e.t : atk.windup + atk.active + e.t) / total, at = (atk.windup + atk.active * 0.5) / total; if (e.kind === 'striker') { const u = Math.min(1, k / at); clips.guard(T, t); T.arm('R', 30 + 58 * u, 14, 100 - 94 * u); T.torso(8, 24 * u); } else clips.strike(T, atk.anim, Math.min(1, k), at); rate = 26; break; }
      case 'stagger': clips.hurt(T, t); rate = 24; break;
      case 'launched': clips.fall(T, t, e.vel.y - 4); T.root.setFromAxisAngle(X, Math.min(1.25, e.t * 3.2)); rate = 16; break;
      case 'down': case 'defeated': case 'captured': { const bound = e.state === 'captured'; T.leg('R', bound ? 8 : 26, bound ? 14 : 48, 2, 24); T.leg('L', bound ? 6 : 4, bound ? 12 : 18, bound ? 2 : 14, 24); T.torso(-6, e.id % 2 ? 9 : -9); T.head(-8, 24); T.arm('R', bound ? 4 : -20, bound ? 2 : 62, bound ? 14 : 28); T.arm('L', bound ? 4 : -10, bound ? 2 : 38, bound ? 14 : 60); const up = e.state === 'down' ? Math.max(0, (e.t - 0.45) / 0.3) : 0; T.root.setFromAxisAngle(X, 1.5 * (1 - Math.min(1, up))); T.hip.y = -0.8 * (1 - Math.min(1, up)); rate = 12; break; }
      case 'alert': clips.guard(T, t); T.head(-6); break;
      default: if (hs > 0.4) { clips.gait(T, e.gait, hs); rate = 24; if (e.hostile) { T.arm('R', 34, 22, 96); T.arm('L', 48, 18, 84); } } else if (e.hostile) clips.guard(T, t); else clips.idle(T, t);
    }
    a.face.slerp(q.setFromAxisAngle(UP, e.yaw), 1 - Math.exp(-16 * dt)); a.anim.rate = rate; a.h.mesh.scale.setScalar(e.def.bulk > 1.1 ? 1.1 : 1); if (!e.alive && e.t > 6) a.feet.y -= (e.t - 6) * 1.2; a.anim.apply(a.feet, a.face, dt);
    if (e.state === 'captured' || e.bound > 0) { if (a.wraps.parent !== a.h.bones.hips) { a.h.bones.hips.add(a.wraps); a.wraps.position.y = -0.95; } a.wraps.children.forEach((w, i) => { w.visible = e.state === 'captured' || i < e.bound; }); a.wraps.scale.setScalar(e.state === 'captured' ? Math.min(1, 0.3 + e.t * 7) : 1); } else a.wraps.removeFromParent();
    const slam = e.state === 'windup' && atk.kind === 'slam'; a.ring.visible = slam; if (slam) { a.ring.position.set(a.feet.x - Math.sin(e.yaw) * 1.3, a.feet.y + 0.05, a.feet.z - Math.cos(e.yaw) * 1.3); a.ring.scale.setScalar(atk.radius); a.ringMat.uniforms.uK.value = e.t / atk.windup; }
  }
  dispose() { for (const a of this.pool) { a.h.dispose(); a.ringMat.dispose(); } this.wrapMat.dispose(); for (const g of this.wrapGeo) g.dispose(); this.disc.dispose(); this.shotGeo.dispose(); this.shotMat.dispose(); this.lineGeo.dispose(); this.lineMat.dispose(); this.rope.dispose(); for (const r of this.strands) r.dispose(); }
}
