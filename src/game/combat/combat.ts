import { Vector3 } from 'three';
import type { CameraIntent, Player } from '../character/player';
import type { InputFrame } from '../input/buffer';
import { newHit, type PhysicsWorld } from '../physics/physics';
import type { WorldStore } from '../world/store';
import { AIR_CHAIN, COMBAT, GROUND_CHAIN, PLAYER_ATTACKS, type AttackDef, type EnemyKind, type PlayerAttack } from './data';
import { Enemy, type EnemyWorld } from './enemy';
import { WebAimer, type AimKind, type WebAim, type WebGoal } from './webAim';

export type CombatEvent =
  | { type: 'swing' | 'dodge' | 'perfect' | 'tether' | 'tetherMiss' | 'shot' } | { type: 'line'; at: Vector3 } | { type: 'hit'; pos: Vector3; power: number; kill: boolean } | { type: 'slam'; pos: Vector3; radius: number }
  | { type: 'webHit'; pos: Vector3; on: AimKind } | { type: 'webMiss'; why: 'range' | 'none' | 'blocked' }
  | { type: 'capture'; pos: Vector3 } | { type: 'windup'; enemy: Enemy } | { type: 'defeat'; enemy: Enemy };
/** A web in flight, homing on what was highlighted when it was fired. */
export interface Line extends Shot { to: Enemy | null; goal: WebGoal | null; on: AimKind }
/** A web that has landed, kept briefly so the strand can pull tight and let go. */
export interface Strand { pos: Vector3; to: Enemy | null; t: number }
export interface Shot { pos: Vector3; prev: Vector3; vel: Vector3; life: number; damage: number; push: number }
const BUSY = new Set(['vault', 'ledge', 'recover', 'stunned', 'zip', 'swing', 'cling', 'wallrun', 'climb', 'perch', 'slide', 'glide']);

/** Player offence/defence and the adversary roster. Runs before the player tick so its velocity requests apply the same frame. */
export class Combat {
  enemies: Enemy[] = []; shots: Shot[] = []; readonly events: CombatEvent[] = []; lock: Enemy | null = null; /** Best un-locked candidate, for the HUD. */ soft: Enemy | null = null;
  attack: { def: AttackDef; t: number; hits: Set<number>; target: Enemy | null } | null = null; combo = 0; comboHits = 0; private comboT = 0; private buffered: { a: 'attack' | 'launcher'; t: number } | null = null;
  dodge = 0; private dodgeCool = 0; tetherCool = 0; tether: { to: Enemy; t: number } | null = null; hitStop = 0; defeated = 0; captured = 0; damageScale = 1; fastTether = false;
  /** The player's line shots in flight. */ lines: Line[] = []; strands: Strand[] = []; private lineCool = 0; private lineWant = 0; private lineHand = 1;
  /** Mission objects a web can stick to, set by the director. */ goals: readonly WebGoal[] = []; onGoal?: (id: string) => void; private aimer: WebAimer; private chest = new Vector3(); /** Share of enemy damage that reaches the player; eased after a knockdown. */ damageTaken = 1;
  /** Danger sense: 0 calm .. 1 imminent, and where it is coming from. */ sense = 0; readonly senseFrom = new Vector3(); /** Seconds of slowed time left after a perfect dodge. */ focus = 0;
  private seed = 987654; private a = new Vector3(); private b = new Vector3(); private hit = newHit(); private ew: EnemyWorld; private p!: Player;
  constructor(private phys: PhysicsWorld, private world: WorldStore) {
    this.aimer = new WebAimer(phys, world);
    this.ew = { target: new Vector3(), targetVel: new Vector3(), targetAlive: true, mayAttack: false, peers: this.enemies, solid: (x, z) => world.isSolid(x, z), ground: (x, z) => world.ground(x, z), onStrike: (e) => this.enemyStrike(e) };
  }
  rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; };
  spawn(kind: EnemyKind, at: Vector3) { const e = new Enemy(kind, at, this.phys, this.rnd); this.enemies.push(e); return e; }
  clear() { this.enemies = []; this.shots = []; this.lines = []; this.strands = []; this.sense = this.focus = 0; this.lock = this.soft = null; this.attack = null; this.tether = null; }
  /** What the shoot key would hit now. */
  get aim(): WebAim { return this.aimer.out; }
  get engaged() { return this.enemies.some((e) => e.hostile); }

  tick(inp: InputFrame, p: Player, cam: CameraIntent, dt: number) {
    this.p = p; this.dodgeCool -= dt; this.tetherCool -= dt; this.dodge = Math.max(0, this.dodge - dt); if ((this.comboT -= dt) <= 0 && !this.attack) { this.combo = 0; this.comboHits = 0; } if (this.buffered && (this.buffered.t -= dt) <= 0) this.buffered = null;
    this.targeting(inp, p, cam);
    if (inp.pressed('attack')) this.buffered = { a: 'attack', t: COMBAT.buffer }; if (inp.pressed('launcher')) this.buffered = { a: 'launcher', t: COMBAT.buffer };
    if (inp.pressed('dodge')) this.tryDodge(p, inp, cam); if (inp.pressed('tether')) this.tryTether(p); this.lineCool -= dt; this.lineWant = inp.pressed('shoot') ? COMBAT.shotBuffer : this.lineWant - dt; this.aimer.solve(this.chest.copy(p.pos).setY(p.pos.y + 0.45), cam.eye, cam.aim, this.enemies, this.goals, this.lock, this.lineWant > 0); if (this.lineWant > 0) this.shootLine(p, cam);
    const at = this.attack; if (at && (BUSY.has(p.state) || p.state === 'jump' && p.stateTime < 0.02)) this.endAttack(p);
    if (this.buffered && this.canAct(p)) { const a = this.buffered.a; this.buffered = null; this.begin(a, p, cam); }
    if (this.attack) this.advance(p, dt);
    if (this.tether) { const q = this.tether; q.t += dt; if (q.t > 0.45) this.tether = null; }
    const w = this.ew; w.peers = this.enemies; w.target.copy(p.pos); w.targetVel.copy(p.vel); w.targetAlive = p.state !== 'recover'; let busy = 0; for (const e of this.enemies) if (e.attacking) busy++;
    for (const e of this.enemies) { const was = e.state; w.mayAttack = busy < COMBAT.maxAttackers || e.attacking; e.tick(w, dt); if (e.state === 'windup' && was !== 'windup') { busy++; this.events.push({ type: 'windup', enemy: e }); } }
    this.enemies = this.enemies.filter((e) => e.alive || e.t < 7); this.tickShots(p, dt); this.tickLines(dt); this.danger(p);
  }

  private targeting(inp: InputFrame, p: Player, cam: CameraIntent) {
    if (this.lock && (!this.lock.alive || this.lock.pos.distanceTo(p.pos) > COMBAT.lockRange * 1.25)) this.lock = this.lock.alive ? null : this.nearest(p, COMBAT.lockRange, null);
    this.soft = this.lock ?? this.pick(p, cam, COMBAT.tetherRange);
    if (!inp.pressed('lock')) return; const l = this.enemies.filter((e) => e.alive && e.pos.distanceTo(p.pos) < COMBAT.lockRange).sort((x, y) => this.angle(x, p, cam) - this.angle(y, p, cam)); if (!l.length) { this.lock = null; return; }
    if (!this.lock) this.lock = this.pick(p, cam, COMBAT.lockRange) ?? l[0]; else { const i = l.indexOf(this.lock); this.lock = i + 1 < l.length ? l[i + 1] : null; }
  }
  private angle(e: Enemy, p: Player, cam: CameraIntent) { const y = Math.atan2(-(e.pos.x - p.pos.x), -(e.pos.z - p.pos.z)); return Math.atan2(Math.sin(y - cam.yaw), Math.cos(y - cam.yaw)); }
  private pick(p: Player, cam: CameraIntent, r: number) { let best: Enemy | null = null, bs = 1e9; for (const e of this.enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(p.pos), a = Math.abs(this.angle(e, p, cam)); if (d > r || a > COMBAT.softCone) continue; const s = d * (1 + a * 0.9); if (s < bs) { bs = s; best = e; } } return best; }
  private nearest(p: Player, r: number, not: Enemy | null) { let best: Enemy | null = null, bs = r; for (const e of this.enemies) { const d = e.pos.distanceTo(p.pos); if (e.alive && e !== not && d < bs) { bs = d; best = e; } } return best; }

  private canAct(p: Player) { const a = this.attack; if (BUSY.has(p.state) || this.dodge > 0.05) return false; return !a || a.t > a.def.windup + a.def.active + a.def.recover * a.def.cancel; }
  private begin(kind: 'attack' | 'launcher', p: Player, cam: CameraIntent) {
    const air = !p.grounded; let id: PlayerAttack; if (kind === 'launcher') id = air ? 'slam' : 'launcher'; else { const c = air ? AIR_CHAIN : GROUND_CHAIN; id = c[this.combo % c.length]; } const def = PLAYER_ATTACKS[id];
    const want = (this.lock && this.lock.pos.distanceTo(p.pos) < def.reach + 1 ? this.lock : null) ?? this.pick(p, cam, def.reach) ?? this.nearest(p, 2.6, null); this.combo = kind === 'launcher' && !air ? 0 : this.combo + 1; this.comboT = COMBAT.comboWindow + def.windup + def.active + def.recover;
    this.attack = { def, t: 0, hits: new Set(), target: want }; this.events.push({ type: 'swing' }); p.faceYaw = want ? Math.atan2(-(want.pos.x - p.pos.x), -(want.pos.z - p.pos.z)) : p.grounded ? cam.yaw : p.yaw; p.moveScale = 0.25;
    if (want) { // Close the gap within the windup, stopping at arm's length so bodies never overlap.
      const to = this.a.copy(want.pos).sub(p.pos); if (!air) to.y = 0; const d = to.length(), gap = Math.max(0, d - 1.15), sp = Math.min(def.lunge, gap / (def.windup + def.active * 0.4)); if (gap > 0.1) { p.dash.copy(to).multiplyScalar(sp / d); p.dashTime = Math.min(def.windup + def.active * 0.4, gap / Math.max(sp, 1)); } else if (air) { p.dash.set(0, 1, 0); p.dashTime = 0.05; }
    } else if (!air) { p.dash.set(-Math.sin(p.faceYaw), 0, -Math.cos(p.faceYaw)).multiplyScalar(4); p.dashTime = 0.1; }
  }
  private advance(p: Player, dt: number) {
    const a = this.attack!, d = a.def; a.t += dt; if (a.target?.alive) p.faceYaw = Math.atan2(-(a.target.pos.x - p.pos.x), -(a.target.pos.z - p.pos.z));
    if (a.t >= d.windup && a.t < d.windup + d.active) this.sweep(p, a); if (a.t >= d.windup + d.active + d.recover) this.endAttack(p);
  }
  private endAttack(p: Player) { this.attack = null; p.faceYaw = null; p.moveScale = 1; }
  private sweep(p: Player, a: NonNullable<Combat['attack']>) {
    const d = a.def, fy = p.faceYaw ?? p.yaw, fx = -Math.sin(fy), fz = -Math.cos(fy);
    for (const e of this.enemies) {
      if (!e.alive || a.hits.has(e.id)) continue; const x = e.pos.x - p.pos.x, z = e.pos.z - p.pos.z, h = Math.hypot(x, z); if (h > d.range + (e.def.bulk - 1) * 0.6 || Math.abs(e.pos.y - p.pos.y) > COMBAT.heightReach) continue; if (h > 0.5 && (x * fx + z * fz) / h < Math.cos(d.arc)) continue; if (!this.phys.clear(p.pos, e.pos, 0.3)) continue;
      a.hits.add(e.id); const kill = e.damage(d.damage * this.damageScale, this.b.set(fx * d.push, 0, fz * d.push), d.lift, d.stun); this.comboHits++; this.comboT = Math.max(this.comboT, 1.2); this.hitStop = Math.max(this.hitStop, COMBAT.hitStop * (d.damage > 18 || kill ? 1.7 : 1));
      this.events.push({ type: 'hit', pos: e.pos.clone().lerp(p.pos, 0.35).setY((e.pos.y + p.pos.y) / 2 + 0.35), power: d.damage / 24, kill }); if (kill) this.onDown(e); if (!p.grounded && d.lift >= 0) p.vel.y = Math.max(p.vel.y, 4.4); // Hang with a juggled target.
    }
  }
  private onDown(e: Enemy) { this.defeated++; this.events.push({ type: 'defeat', enemy: e }); if (this.lock === e) this.lock = this.nearest(this.p, 14, e); }

  private tryDodge(p: Player, inp: InputFrame, cam: CameraIntent) {
    if (this.dodgeCool > 0 || BUSY.has(p.state)) return; this.endAttack(p); const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), m = Math.hypot(inp.moveX, inp.moveY); const dir = this.a; if (m > 0.2) dir.set(fx * inp.moveY - fz * inp.moveX, 0, fz * inp.moveY + fx * inp.moveX).normalize(); else dir.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    p.dash.copy(dir).multiplyScalar(COMBAT.dodgeSpeed); p.dashTime = COMBAT.dodgeTime * 0.7; this.dodge = COMBAT.dodgeTime; this.dodgeCool = COMBAT.dodgeTime + COMBAT.dodgeCooldown; p.invulnerable = Math.max(p.invulnerable, COMBAT.dodgeInvuln); this.events.push({ type: 'dodge' });
    for (const e of this.enemies) if (e.state === 'windup' && e.def.attack.windup - e.t < COMBAT.perfectWindow && e.pos.distanceTo(p.pos) < e.def.attack.range + 1.5) { this.events.push({ type: 'perfect' }); this.focus = COMBAT.focusTime; e.cooldown = 1; e.stun = 1; e.set('stagger'); this.dodgeCool = 0.1; break; }
  }
  /** Weakened or off-balance targets are wrapped and out of the fight; fresh ones are yanked closer. */
  private tryTether(p: Player) {
    if (this.tetherCool > 0 || BUSY.has(p.state) && p.state !== 'perch') return; const e = this.lock ?? this.soft; if (!e || e.pos.distanceTo(p.pos) > COMBAT.tetherRange || !this.phys.clear(p.pos, e.pos, 0.5)) { this.events.push({ type: 'tetherMiss' }); return; }
    this.tetherCool = COMBAT.tetherCooldown * (this.fastTether ? 0.6 : 1); this.tether = { to: e, t: 0 }; this.events.push({ type: 'tether' }); p.faceYaw = null; p.yaw = Math.atan2(-(e.pos.x - p.pos.x), -(e.pos.z - p.pos.z));
    if (e.health <= e.def.health * COMBAT.captureHealth || (e.vulnerable && e.def.weight < 1.5)) this.subdue(e);
    else { const k = this.a.copy(p.pos).sub(e.pos); const d = k.length(); // Launch speed that lands the target ~1.8 m short: a 0.33 s hop, then 12 m/s^2 of sliding friction.
      const v = 12 * (Math.sqrt(0.109 + Math.max(0, d - 1.8) / 6) - 0.33); k.setY(0).normalize().multiplyScalar(v * e.def.weight * (e.def.weight < 1.5 ? 1 : 0.4)); e.damage(3, k, e.def.weight < 1.5 ? 3.5 : 0, 0.85); }
  }

  /** One press, one web, at whatever is highlighted. Works from any state with a free hand, including mid-swing. */
  /** Takes an enemy out of the fight, wrapped up and counted. */
  subdue(e: Enemy) { e.capture(); this.captured++; this.events.push({ type: 'capture', pos: e.pos.clone() }); this.onDown(e); }
  private shootLine(p: Player, cam: CameraIntent) {
    if (this.lineCool > 0 || p.state === 'recover' || p.state === 'stunned' || p.state === 'vault' || p.state === 'ledge') return;
    this.lineWant = 0; this.lineCool = COMBAT.lineCooldown; this.lineHand = p.rope ? -p.rope.hand : 1; const A = this.aim, miss = A.kind === 'range' || A.kind === 'none';
    const from = this.chest.clone(); from.x += Math.cos(cam.yaw) * 0.25 * this.lineHand; from.z -= Math.sin(cam.yaw) * 0.25 * this.lineHand; const dir = A.kind === 'none' ? cam.aim.clone() : A.pos.clone().sub(from).normalize();
    if ((A.enemy || A.goal) && p.grounded && !this.attack) p.yaw = Math.atan2(-dir.x, -dir.z);
    this.lines.push({ pos: from, prev: from.clone(), vel: dir.multiplyScalar(COMBAT.lineSpeed), /* A miss is spent before it reaches what was marked too far. */ life: COMBAT.lineRange / COMBAT.lineSpeed + (miss ? -0.03 : 0.1), damage: COMBAT.lineDamage, push: 0, to: A.enemy, goal: A.goal, on: A.kind });
    this.events.push({ type: 'line', at: A.kind === 'none' ? from.clone().addScaledVector(cam.aim, 20) : A.pos.clone() }); if (miss) this.events.push({ type: 'webMiss', why: A.kind === 'range' ? 'range' : 'none' });
  }
  private stick(s: Line, at: Vector3, to: Enemy | null, on: AimKind) { s.life = 0; this.strands.push({ pos: at.clone(), to, t: 0 }); if (this.strands.length > 6) this.strands.shift(); this.events.push({ type: 'webHit', pos: at.clone(), on }); }
  private tickLines(dt: number) {
    for (const s of this.strands) s.t += dt; if (this.strands.some((s) => s.t > COMBAT.strandTime)) this.strands = this.strands.filter((s) => s.t <= COMBAT.strandTime);
    for (const s of this.lines) {
      s.prev.copy(s.pos); s.life -= dt; const chase = s.to?.alive ? s.to.pos : s.goal?.pos; if (chase) s.vel.copy(chase).sub(s.pos).normalize().multiplyScalar(COMBAT.lineSpeed); const step = this.a.copy(s.vel).multiplyScalar(dt), len = step.length();
      if (s.goal && s.goal.pos.distanceTo(s.pos) <= len + s.goal.radius) { this.stick(s, s.goal.pos, null, 'goal'); this.onGoal?.(s.goal.id); continue; }
      // Closest approach along this tick's segment, so fast shots cannot skip a body; walls in between win.
      let hit: Enemy | null = null, ht = Infinity; for (const e of this.enemies) { if (!e.alive) continue; this.b.copy(e.pos).sub(s.pos); const t = Math.min(len, Math.max(0, this.b.dot(step) / (len || 1))); this.b.addScaledVector(step, -t / (len || 1)); if (Math.hypot(this.b.x, this.b.z) < 0.5 * e.def.bulk && Math.abs(this.b.y) < 1 && t < ht) { ht = t; hit = e; } }
      if (this.phys.sweepBall(s.pos, step, 0.06, this.hit) && this.hit.t < ht) { if (s.to || s.goal) this.events.push({ type: 'webMiss', why: 'blocked' }); this.stick(s, this.b.copy(s.pos).addScaledVector(step, this.hit.t / (len || 1)), null, s.on === 'anchor' ? 'anchor' : 'surface'); continue; }
      s.pos.add(step); if (!hit) continue; this.stick(s, hit.pos, hit, 'enemy'); hit.bound++; hit.boundT = COMBAT.bindTime; const need = hit.def.weight < 1.5 ? COMBAT.bindHits : COMBAT.bindHits * 2;
      if (hit.bound >= need) this.subdue(hit);
      else { const dead = hit.damage(s.damage * this.damageScale, this.b.copy(s.vel).setY(0).normalize().multiplyScalar(1.5), 0, 0.45); this.events.push({ type: 'hit', pos: hit.pos.clone(), power: 0.15, kill: dead }); if (dead) this.onDown(hit); }
    }
    if (this.lines.some((s) => s.life <= 0)) this.lines = this.lines.filter((s) => s.life > 0);
  }
  private danger(p: Player) {
    let k = 0; const mark = (at: Vector3, v: number) => { if (v > k) { k = v; this.senseFrom.copy(at); } };
    for (const e of this.enemies) if (e.state === 'windup' && e.pos.distanceTo(p.pos) < Math.min(COMBAT.senseRange, e.def.attack.range + 3)) mark(e.pos, 0.4 + 0.6 * Math.min(1, e.t / e.def.attack.windup));
    for (const s of this.shots) { const d = this.b.copy(p.pos).sub(s.pos), l = d.length(); if (l < 26 && d.dot(s.vel) / (l * s.vel.length() || 1) > 0.95) mark(s.pos, 1); }
    this.sense = k;
  }

  private enemyStrike(e: Enemy) {
    const a = e.def.attack, p = this.p, to = this.a.copy(p.pos).sub(e.pos), d = to.length();
    if (a.kind === 'shot') { const from = e.pos.clone(); from.y += 0.5; const lead = Math.min(0.5, d / 34) * 0.6, dir = p.pos.clone().addScaledVector(p.vel, lead).sub(from).normalize(); from.addScaledVector(dir, 0.6); this.shots.push({ pos: from, prev: from.clone(), vel: dir.multiplyScalar(26), life: 2.2, damage: a.damage, push: a.push }); this.events.push({ type: 'shot' }); return; }
    if (a.kind === 'slam') { const c = e.pos.clone(); c.x -= Math.sin(e.yaw) * 1.3; c.z -= Math.cos(e.yaw) * 1.3; c.y -= 0.85; this.events.push({ type: 'slam', pos: c, radius: a.radius }); const h = Math.hypot(p.pos.x - c.x, p.pos.z - c.z); if (h < a.radius && Math.abs(p.pos.y - 0.85 - c.y) < 1) this.strikePlayer(a.damage, to, a.push, a.stun); return; }
    to.y = 0; const h = to.length(); if (d < a.range + 0.35 && (h < 0.6 || (to.x * -Math.sin(e.yaw) + to.z * -Math.cos(e.yaw)) / h > 0.45) && this.phys.clear(e.pos, p.pos, 0.3)) this.strikePlayer(a.damage, to, a.push, a.stun);
  }
  private strikePlayer(dmg: number, dir: Vector3, push: number, stun: number) { const n = this.b.copy(dir).setY(0).normalize().multiplyScalar(push); n.y = 2; if (this.p.hurt(dmg * this.damageTaken, n, stun)) { this.endAttack(this.p); this.combo = 0; this.comboHits = 0; } }
  private tickShots(p: Player, dt: number) {
    for (const s of this.shots) { s.prev.copy(s.pos); s.life -= dt; const step = this.a.copy(s.vel).multiplyScalar(dt); if (this.phys.sweepBall(s.pos, step, 0.12, this.hit)) { s.life = 0; this.events.push({ type: 'hit', pos: s.pos.clone(), power: 0.2, kill: false }); continue; } s.pos.add(step); if (Math.hypot(s.pos.x - p.pos.x, s.pos.z - p.pos.z) < 0.55 && Math.abs(s.pos.y - p.pos.y) < 1.05) { if (p.invulnerable <= 0) { this.strikePlayer(s.damage, s.vel, s.push, 0.2); this.events.push({ type: 'hit', pos: s.pos.clone(), power: 0.5, kill: false }); s.life = 0; } } }
    if (this.shots.some((s) => s.life <= 0)) this.shots = this.shots.filter((s) => s.life > 0);
  }
}
