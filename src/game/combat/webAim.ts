import { Vector3 } from 'three';
import { newHit, type PhysicsWorld } from '../physics/physics';
import type { WorldStore } from '../world/store';
import { COMBAT } from './data';
import type { Enemy } from './enemy';

/** A mission object that a web can stick to: a relay mast, a drone. */
export interface WebGoal { id: string; pos: Vector3; radius: number }
/** `surface` is a plain wall or road; `range` is something real but too far; `none` is open sky. */
export type AimKind = 'enemy' | 'goal' | 'anchor' | 'surface' | 'range' | 'none';
/** What one press of the shoot key would do right now. The highlight and the shot both read this. */
export interface WebAim { kind: AimKind; pos: Vector3; enemy: Enemy | null; goal: WebGoal | null; /** A better target was hidden by something solid. */ blocked: boolean }

const BODY_TOP = 0.75, FAR = 220;

/** Turns the camera reticle into a single target. Exact aim wins, near misses are assisted. */
export class WebAimer {
  readonly out: WebAim = { kind: 'none', pos: new Vector3(), enemy: null, goal: null, blocked: false };
  private held = 0; private seen = new Vector3(); private hit = newHit(); private to = new Vector3(); private p = new Vector3(); private start = new Vector3(); private anchors: { s: number; pos: Vector3 }[] = [];
  constructor(private phys: PhysicsWorld, private world: WorldStore) {}

  /** Angle in radians from the aim ray to the edge of a round target; 0 means the reticle is on it. */
  private miss(eye: Vector3, aim: Vector3, x: number, y: number, z: number, radius: number) {
    const d = this.to.set(x, y, z).sub(eye).length() || 1; return Math.max(0, Math.acos(Math.max(-1, Math.min(1, this.to.dot(aim) / d))) - Math.atan2(radius, d));
  }
  /** Same, for an upright body: the closest height on its axis is compared. */
  private missBody(eye: Vector3, aim: Vector3, e: Enemy) {
    const flat = Math.hypot(aim.x, aim.z), h = Math.hypot(e.pos.x - eye.x, e.pos.z - eye.z), y = flat > 1e-3 ? eye.y + (aim.y / flat) * h : e.pos.y;
    return this.miss(eye, aim, e.pos.x, Math.min(e.pos.y + BODY_TOP, Math.max(e.pos.y - BODY_TOP, y)), e.pos.z, 0.42 * e.def.bulk);
  }
  private sees(from: Vector3, e: Enemy) { return this.phys.clear(from, e.pos, 0.4) || this.phys.clear(from, this.p.copy(e.pos).setY(e.pos.y + 0.6), 0.3); }

  solve(from: Vector3, eye: Vector3, aim: Vector3, enemies: readonly Enemy[], goals: readonly WebGoal[], lock: Enemy | null, exact = true): WebAim {
    const o = this.out, R = COMBAT.lineRange, kind = o.kind, hidden = o.blocked; o.kind = 'none'; o.enemy = null; o.goal = null; o.blocked = false; let best = Infinity, far = Infinity;
    const farPos = this.start; // Reused below once the far candidate has been copied out.
    let farX = 0, farY = 0, farZ = 0;
    const offer = (score: number, d: number, visible: () => boolean, pos: Vector3, set: () => void) => {
      if (score > COMBAT.aimAssist) return;
      if (d > R) { if (score < far && score < COMBAT.aimExact && d < R * 2.5 && visible()) { far = score; farX = pos.x; farY = pos.y; farZ = pos.z; } return; }
      if (score >= best) return; if (!visible()) { if (score < COMBAT.aimExact) o.blocked = true; return; } best = score; o.enemy = null; o.goal = null; set(); o.pos.copy(pos);
    };
    for (const e of enemies) if (e.alive) offer(this.missBody(eye, aim, e), e.pos.distanceTo(from), () => this.sees(from, e), e.pos, () => { o.kind = 'enemy'; o.enemy = e; });
    for (const g of goals) offer(this.miss(eye, aim, g.pos.x, g.pos.y, g.pos.z, g.radius), g.pos.distanceTo(from), () => this.phys.clear(from, g.pos, g.radius + 0.3), g.pos, () => { o.kind = 'goal'; o.goal = g; });
    // A locked target is kept unless the reticle is squarely on something else.
    if (lock?.alive && lock.pos.distanceTo(from) <= R && best > 0 && this.sees(from, lock)) { best = 0; o.kind = 'enemy'; o.enemy = lock; o.goal = null; o.pos.copy(lock.pos); }
    // With no enemy or mission object near the reticle and nothing being fired, the mark on the scenery is refreshed 20 times a second, or at once on a quick pan.
    if (best === Infinity && !exact && kind !== 'enemy' && kind !== 'goal' && aim.dot(this.seen) > 0.9988 && ++this.held < 3) { o.kind = kind; o.blocked = hidden; return o; } this.held = 0; this.seen.copy(aim);
    if (best > COMBAT.anchorBias) {
      const list = this.anchors, cone = Math.sin(COMBAT.anchorAssist); list.length = 0;
      this.world.sockets(from, R, (_t, _i, x, y, z) => {
        // Thousands of sockets are in range and a handful are near the reticle, so drop the rest before any trigonometry.
        const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, along = dx * aim.x + dy * aim.y + dz * aim.z, d2 = dx * dx + dy * dy + dz * dz; if (along <= 0 && d2 > 1) return; if (d2 > 1 && d2 - along * along > (Math.sqrt(d2) * cone + 0.31) ** 2) return;
        const s = this.miss(eye, aim, x, y, z, 0.3) + COMBAT.anchorBias; if (s < best && s < COMBAT.anchorBias + COMBAT.anchorAssist) list.push({ s, pos: new Vector3(x, y, z) }); });
      list.sort((a, b) => a.s - b.s);
      for (const a of list.slice(0, 3)) { this.p.copy(from).sub(a.pos).normalize().multiplyScalar(0.3).add(a.pos); if (!this.phys.clear(from, this.p, 0.1)) continue; best = a.s; o.kind = 'anchor'; o.enemy = null; o.goal = null; o.pos.copy(a.pos); break; }
    }
    if (best < Infinity) return o;
    if (far < Infinity) { o.kind = 'range'; o.pos.set(farX, farY, farZ); return o; }
    // Nothing special there: a plain surface, measured from beside the player so nothing behind them counts.
    farPos.copy(eye).addScaledVector(aim, Math.max(0, this.to.copy(from).sub(eye).dot(aim)));
    if (!this.phys.raycast(farPos, aim, FAR, this.hit)) return o; o.pos.copy(this.hit.point);
    const d = o.pos.distanceTo(from); if (d > R) { o.kind = 'range'; return o; }
    o.kind = 'surface'; this.to.copy(o.pos).sub(from).normalize(); if (this.phys.raycast(from, this.to, d - 0.2, this.hit)) { o.pos.copy(this.hit.point); o.blocked = true; } return o;
  }
}
