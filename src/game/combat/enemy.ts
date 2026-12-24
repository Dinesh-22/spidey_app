import { Vector3 } from 'three';
import { Mover } from '../character/mover';
import { BODY, MOVE } from '../config/tunables';
import { newHit, type PhysicsWorld } from '../physics/physics';
import { ENEMIES, type EnemyDef, type EnemyKind } from './data';

export type EnemyState = 'patrol' | 'alert' | 'pursue' | 'circle' | 'windup' | 'strike' | 'recover' | 'stagger' | 'launched' | 'down' | 'return' | 'captured' | 'defeated';
/** What an enemy may know about its world this tick. */
export interface EnemyWorld { target: Vector3; targetVel: Vector3; targetAlive: boolean; mayAttack: boolean; peers: readonly Enemy[]; solid(x: number, z: number): boolean; ground(x: number, z: number): number | null; onStrike(e: Enemy): void }
const DOWN = new Vector3(0, -1, 0), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
let nextId = 1;

/** One adversary. A small explicit state machine over the same swept capsule the player uses. */
export class Enemy {
  readonly id = nextId++; readonly def: EnemyDef; readonly pos = new Vector3(); readonly prev = new Vector3(); readonly vel = new Vector3(); readonly home = new Vector3();
  yaw = 0; prevYaw = 0; state: EnemyState = 'patrol'; t = 0; health: number; stun = 0; cooldown = 1; grounded = false; gait = 0; flash = 0; /** Line shots currently stuck to this body, and seconds until they fall off. */ bound = 0; boundT = 0; /** Seconds since last seen; drives disengagement. */ unseen = 99;
  private goal = new Vector3(); private wait = 0; private blocked = 0; private side: 1 | -1; private dir = new Vector3(); private a = new Vector3(); private b = new Vector3(); private hit = newHit(); private mover: Mover; private look = 0; private sees = false;
  constructor(readonly kind: EnemyKind, at: Vector3, private phys: PhysicsWorld, private rnd: () => number) {
    this.def = ENEMIES[kind]; this.health = this.def.health; this.pos.copy(at); this.prev.copy(at); this.home.copy(at); this.goal.copy(at); this.mover = new Mover(phys); this.side = rnd() > 0.5 ? 1 : -1; this.yaw = this.prevYaw = rnd() * 6.28; this.wait = rnd() * 2;
  }
  get alive() { return this.state !== 'captured' && this.state !== 'defeated'; }
  get hostile() { return this.alive && this.state !== 'patrol' && this.state !== 'return'; }
  get attacking() { return this.state === 'windup' || this.state === 'strike'; }
  get vulnerable() { return this.state === 'stagger' || this.state === 'launched' || this.state === 'down' || this.state === 'recover'; }
  set(s: EnemyState) { this.state = s; this.t = 0; }

  /** Applies damage. Returns whether it was fatal. */
  damage(amount: number, push: Vector3, lift: number, stun: number): boolean {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount); this.flash = 1; this.unseen = 0; const w = 1 / this.def.weight, poised = this.attacking && stun < this.def.poise;
    if (this.health <= 0) { this.vel.copy(push).multiplyScalar(w * 1.3); this.vel.y = Math.max(3.5, lift * 0.6); this.grounded = false; this.set('defeated'); return true; }
    if (poised) return false;
    this.vel.x = push.x * w; this.vel.z = push.z * w; this.stun = stun;
    if (lift > 0) { this.vel.y = lift * (0.45 + 0.55 * w); this.grounded = false; this.set('launched'); } else if (lift < 0) { this.vel.y = lift; this.set('launched'); } else if (!this.grounded) { this.vel.y = Math.max(this.vel.y, 3); this.set('launched'); } else this.set('stagger');
    return false;
  }
  capture() { this.health = 0; this.vel.multiplyScalar(0.2); this.set('captured'); }
  alert() { if (this.state === 'patrol' || this.state === 'return') this.set('alert'); this.unseen = 0; }

  tick(w: EnemyWorld, dt: number) {
    this.prev.copy(this.pos); this.prevYaw = this.yaw; if (!w.solid(this.pos.x, this.pos.z)) return;
    this.t += dt; if (this.boundT > 0 && (this.boundT -= dt) <= 0) this.bound = 0; this.cooldown -= dt; this.flash = Math.max(0, this.flash - dt * 6); const to = this.a.copy(w.target).sub(this.pos), dy = to.y; to.y = 0; const d = to.length(), D = this.def, atk = D.attack;
    // Perception runs at 6 Hz; it is a ray, and nobody notices 160 ms.
    if ((this.look -= dt) <= 0) { this.look = 0.16; this.b.copy(this.pos); this.b.y += 0.6; const near = d < D.sight && Math.abs(dy) < 26, ahead = this.hostile || d < 7 || (to.x * -Math.sin(this.yaw) + to.z * -Math.cos(this.yaw)) / (d || 1) > 0.2; this.sees = w.targetAlive && near && ahead && this.phys.clear(this.b, w.target, 0.4); }
    this.unseen = this.sees ? 0 : this.unseen + dt;
    let speed = 0; const dir = this.dir.set(0, 0, 0); let face = this.yaw;
    const toward = Math.atan2(-to.x, -to.z);
    switch (this.state) {
      case 'patrol': if (this.sees) { this.set('alert'); for (const p of w.peers) if (p !== this && p.pos.distanceTo(this.pos) < 24) p.alert(); break; }
        this.b.copy(this.goal).sub(this.pos).setY(0); if (this.b.length() < 0.8 || this.blocked > 0.6) { this.wait -= dt; if (this.wait <= 0) { this.wait = 1.5 + this.rnd() * 3; this.blocked = 0; const a = this.rnd() * 6.28, r = 2 + this.rnd() * 5; this.goal.set(this.home.x + Math.cos(a) * r, this.home.y, this.home.z + Math.sin(a) * r); } } else { dir.copy(this.b).normalize(); speed = D.walk; } break;
      case 'alert': face = toward; if (this.t > 0.45) this.set('pursue'); break;
      case 'pursue': case 'circle': {
        if (this.unseen > 9 || !w.targetAlive) { this.set('return'); break; } face = toward; const shot = atk.kind === 'shot', want = shot ? D.hold : w.mayAttack ? atk.range * 0.8 : D.hold;
        if (this.cooldown <= 0 && w.mayAttack && this.sees && d < atk.range * (shot ? 1 : 0.95) && (shot || Math.abs(dy) < 1.8)) { this.set('windup'); break; }
        if (d > want + 0.6) { dir.copy(to).multiplyScalar(1 / (d || 1)); speed = d > want + 5 ? D.run : D.run * 0.7; this.state = 'pursue'; }
        else if (d < want - 1.4 && !w.mayAttack) { dir.copy(to).multiplyScalar(-1 / (d || 1)); speed = D.walk * 1.4; }
        else { this.state = 'circle'; dir.set(-to.z, 0, to.x).multiplyScalar(this.side / (d || 1)); speed = D.walk; if (this.rnd() < dt * 0.25) this.side = -this.side as 1 | -1; }
        for (const p of w.peers) if (p !== this && p.alive) { const x = this.pos.x - p.pos.x, z = this.pos.z - p.pos.z, q = Math.hypot(x, z); if (q < 1.9 && q > 1e-3) { dir.x += (x / q) * (1.9 - q) * 1.4; dir.z += (z / q) * (1.9 - q) * 1.4; speed = Math.max(speed, D.walk); } } break;
      }
      case 'windup': if (this.t < atk.windup * 0.72) face = toward; if (atk.kind === 'melee' && d > 1.5 && d < 4) { dir.copy(to).normalize(); speed = 3; } if (this.t >= atk.windup) { this.set('strike'); w.onStrike(this); } break;
      case 'strike': if (this.t >= atk.active) this.set('recover'); break;
      case 'recover': if (this.t >= atk.recover) { this.cooldown = atk.cooldown * (0.8 + this.rnd() * 0.5); this.set('pursue'); } break;
      case 'stagger': if (this.t >= this.stun) { this.cooldown = Math.max(this.cooldown, 0.5); this.set('pursue'); } break;
      case 'launched': if (this.grounded && this.t > 0.12) this.set('down'); break;
      case 'down': if (this.t > 0.75) { this.cooldown = Math.max(this.cooldown, 0.6); this.set('pursue'); } break;
      case 'return': if (this.sees) { this.set('pursue'); break; } this.health = Math.min(D.health, this.health + 12 * dt); this.b.copy(this.home).sub(this.pos).setY(0); if (this.b.length() < 1.2 || this.t > 14) this.set('patrol'); else { dir.copy(this.b).normalize(); speed = D.walk * 1.5; } break;
      default: break;
    }
    this.motion(w, dir, speed * (1 - 0.25 * Math.min(this.bound, 3)), face, dt);
  }

  private motion(w: EnemyWorld, dir: Vector3, speed: number, face: number, dt: number) {
    const v = this.vel, l = dir.length(); if (l > 1) dir.multiplyScalar(1 / l);
    if (speed > 0 && this.grounded) {
      // Never step off a ledge: probe the floor ahead, then try sliding along the edge.
      const probe = (x: number, z: number) => { this.b.set(this.pos.x + x * 0.95, this.pos.y, this.pos.z + z * 0.95); return this.phys.raycast(this.b, DOWN, BODY.feet + 1.1, this.hit); };
      if (!probe(dir.x, dir.z)) { const s = this.side; const x = -dir.z * s, z = dir.x * s; if (probe(x, z)) { dir.x = x; dir.z = z; speed *= 0.6; } else { speed = 0; this.side = -this.side as 1 | -1; } }
    }
    const free = this.state === 'launched' || this.state === 'defeated' || this.state === 'captured', acc = free ? (this.grounded ? 16 : 1.5) : this.state === 'stagger' || this.state === 'down' ? 12 : 30, tx = dir.x * speed, tz = dir.z * speed;
    const dx = tx - v.x, dz = tz - v.z, dl = Math.hypot(dx, dz), k = dl > 0 ? Math.min(1, (acc * dt) / dl) : 0; v.x += dx * k; v.z += dz * k; v.y -= MOVE.gravity * dt;
    const want = Math.hypot(v.x, v.z); this.b.copy(v).multiplyScalar(dt); const vy = v.y, c = this.mover.move(this.pos, this.b, v); this.grounded = c.floor && vy <= 0; if (this.grounded) v.y = Math.max(v.y, -1);
    // Low obstacles (benches, kerb furniture) are hopped; anything taller is walked around.
    if (c.wall && speed > 1) { this.blocked += dt; if (this.blocked > 0.35 && this.grounded && speed > 3) { v.y = 7; this.blocked = 0; this.side = -this.side as 1 | -1; } v.x += -c.normal.z * this.side * 2; v.z += c.normal.x * this.side * 2; } else this.blocked = Math.max(0, this.blocked - dt);
    this.gait += dt * (want > 0.3 ? 1.15 + want * 0.17 : 0); if (!free && this.state !== 'stagger' && this.state !== 'down') { const f = this.state === 'patrol' || this.state === 'return' ? (want > 0.4 ? Math.atan2(-v.x, -v.z) : this.yaw) : face; this.yaw = wrap(this.yaw + wrap(f - this.yaw) * (1 - Math.exp(-9 * dt))); }
    const g = w.ground(this.pos.x, this.pos.z); if (g !== null && this.pos.y < g - 3) { if (this.alive) { this.pos.copy(this.home); this.prev.copy(this.home); v.set(0, 0, 0); this.set('patrol'); } else v.set(0, 0, 0); }
  }
}
