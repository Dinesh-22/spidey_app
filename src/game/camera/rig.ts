import { PerspectiveCamera, Vector3 } from 'three';
import type { Settings } from '@/shared/settings';
import { CAMERA } from '../config/tunables';
import type { Player } from '../character/player';
import { newHit, type PhysicsWorld } from '../physics/physics';

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
export interface Photo { pos: Vector3; yaw: number; pitch: number; fov: number; roll: number }

/** Third-person rig. Runs on interpolated render poses, never on raw simulation state. */
export class CameraRig {
  readonly cam = new PerspectiveCamera(CAMERA.fov, 1, 0.12, 14000); yaw = 0; pitch = -0.12; readonly aim = new Vector3(0, 0, -1); readonly focus = new Vector3(); photo: Photo | null = null; lock: Vector3 | null = null;
  private dist: number = CAMERA.distance; private roll = 0; private look = new Vector3(); private hit = newHit(); private dir = new Vector3(); private want = new Vector3(); private shake = 0; private shakeT = 0; private lift = 0; private side = CAMERA.shoulder as number; private vel = new Vector3();
  constructor(private phys: PhysicsWorld) { this.cam.rotation.order = 'YXZ'; }

  input(dx: number, dy: number, s: Settings) { const k = 0.0021 * s.sensitivity * (this.cam.fov / 68); const t = this.photo ?? this; t.yaw -= dx * k; t.pitch = Math.min(Math.max(t.pitch - dy * k * (s.invertY ? -1 : 1), CAMERA.minPitch), CAMERA.maxPitch); this.updateAim(); }
  updateAim() { const c = Math.cos(this.pitch); this.aim.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c); }
  impulse(k: number) { this.shake = Math.min(1, this.shake + k); }
  snap(p: Vector3, yaw: number) { this.focus.copy(p); this.yaw = yaw; this.pitch = -0.12; this.dist = CAMERA.distance; this.look.set(0, 0, 0); this.vel.set(0, 0, 0); this.updateAim(); }

  update(p: Player, pos: Vector3, dt: number, s: Settings) {
    const a = s.access, cam = this.cam, calm = a.reducedMotion;
    if (this.photo) { const q = this.photo; cam.position.copy(q.pos); cam.rotation.set(q.pitch, q.yaw, q.roll); if (cam.fov !== q.fov) { cam.fov = q.fov; cam.updateProjectionMatrix(); } cam.updateMatrixWorld(); return; }
    this.vel.lerp(p.vel, 1 - Math.exp(-7 * dt)); const sp = this.vel.length();
    // Focus follows tightly horizontally, a little softer vertically so jumps read as motion.
    const k = CAMERA.followRate + sp * 0.9; this.focus.x = damp(this.focus.x, pos.x, k, dt); this.focus.z = damp(this.focus.z, pos.z, k, dt); this.focus.y = damp(this.focus.y, pos.y, k * 0.8, dt); if (this.focus.distanceTo(pos) > 6) this.focus.copy(pos);
    this.look.lerp(this.dir.copy(this.vel).multiplyScalar(calm ? 0 : CAMERA.lookAhead), 1 - Math.exp(-3 * dt)); const ll = this.look.length(); if (ll > CAMERA.maxLook) this.look.multiplyScalar(CAMERA.maxLook / ll);
    if (this.lock) { this.dir.copy(this.lock).sub(pos); const y = Math.atan2(-this.dir.x, -this.dir.z), dy = Math.atan2(Math.sin(y - this.yaw), Math.cos(y - this.yaw)); if (Math.abs(dy) > 0.35) this.yaw += (dy - Math.sign(dy) * 0.35) * (1 - Math.exp(-3.2 * dt)); this.updateAim(); }
    const airy = p.state === 'swing' || p.state === 'glide' || p.state === 'zip', wall = p.onWall; this.lift = damp(this.lift, p.state === 'perch' ? 0.35 : wall ? 0.3 : 0, 4, dt); this.side = damp(this.side, airy || wall ? 0 : CAMERA.shoulder, 3, dt);
    const D = CAMERA.distance + (airy ? 1.1 : 0) + Math.min(1.6, sp * 0.03) + (this.lock ? 1.2 : 0), c = Math.cos(this.pitch), back = this.dir.set(Math.sin(this.yaw) * c, -Math.sin(this.pitch), Math.cos(this.yaw) * c), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const o = this.want.copy(this.focus).addScaledVector(this.look, 1); o.y += CAMERA.height + this.lift; o.x += rx * this.side; o.z += rz * this.side; if (wall) o.addScaledVector(p.wallNormal, 0.5);
    // Validate the pivot itself first: near walls the offset may be inside geometry.
    const pivot = o.clone(), st = pos.clone(); st.y += 0.45; const off = pivot.clone().sub(st); if (off.lengthSq() > 1e-4 && this.phys.sweepBall(st, off, CAMERA.probe, this.hit)) pivot.copy(st).addScaledVector(off.normalize(), Math.max(0, this.hit.t - 0.04));
    const ray = back.clone().multiplyScalar(D); let t = D; if (this.phys.sweepBall(pivot, ray, CAMERA.probe, this.hit)) t = Math.max(0.35, this.hit.t - 0.05);
    this.dist = t < this.dist ? t : damp(this.dist, t, CAMERA.recover, dt);
    cam.position.copy(pivot).addScaledVector(back, this.dist);
    let bank = 0; if (a.roll && !calm && (airy || p.state === 'wallrun')) { const lat = this.vel.x * rx + this.vel.z * rz; bank = p.state === 'wallrun' ? -(p.wallNormal.x * rx + p.wallNormal.z * rz) * 0.09 : p.rope?.taut ? -Math.max(-1, Math.min(1, lat / 18 + (p.rope.anchor.x - pos.x) * rx * 0.012 + (p.rope.anchor.z - pos.z) * rz * 0.012)) * CAMERA.roll * 0.7 : -Math.max(-1, Math.min(1, lat / 24)) * CAMERA.roll; }
    this.roll = damp(this.roll, bank, 3.5, dt); this.shake = Math.max(0, this.shake - dt * 2.4); this.shakeT += dt * 34; const sh = calm ? 0 : this.shake * this.shake * a.shake * 0.05;
    cam.rotation.set(this.pitch + Math.sin(this.shakeT * 1.3) * sh, this.yaw + Math.sin(this.shakeT) * sh, this.roll + Math.sin(this.shakeT * 0.7) * sh * 0.6);
    const fov = CAMERA.fov + (a.dynamicFov && !calm ? CAMERA.fovSpeed * Math.min(1, Math.max(0, (sp - 10) / 34)) ** 1.2 : 0), nf = damp(cam.fov, fov, 3, dt); if (Math.abs(nf - cam.fov) > 1e-3) { cam.fov = nf; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
}
