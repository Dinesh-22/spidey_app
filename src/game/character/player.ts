import { Vector3 } from 'three';
import { BODY, GLIDE, MOVE, PLAYER, SLING, SWING, VAULT, WALL, ZIP } from '../config/tunables';
import type { InputFrame } from '../input/buffer';
import { newHit, type PhysicsWorld } from '../physics/physics';
import { AnchorSelector, type AimContext } from '../traversal/anchors';
import { constrainTarget, constrainVelocity, type Rope } from '../traversal/rope';
import { Surface, type Socket, type WorldStore } from '../world/store';
import { Mover } from './mover';

export type PlayerState =
  | 'ground' | 'sprint' | 'slide' | 'jump' | 'fall' | 'swing' | 'zip' | 'cling' | 'wallrun' | 'climb'
  | 'vault' | 'ledge' | 'glide' | 'perch' | 'land' | 'stunned' | 'recover';
export type PlayerEvent =
  | { type: 'jump' | 'attach' | 'release' | 'zip' | 'wall' | 'walljump' | 'vault' | 'glide' | 'perch' | 'trick' | 'boost' | 'noanchor' | 'recover' | 'splash' | 'dive' | 'denied' | 'transfer' | 'down' | 'sling'; power?: number }
  | { type: 'land'; power: number; hard: boolean } | { type: 'step'; surface: Surface } | { type: 'hurt'; power: number };
export interface CameraIntent { yaw: number; aim: Vector3; eye: Vector3 }

const UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
const approach = (a: number, b: number, d: number) => (a < b ? Math.min(a + d, b) : Math.max(a - d, b));
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const GROUNDED: ReadonlySet<PlayerState> = new Set(['ground', 'sprint', 'slide', 'land', 'perch']);
const WALLED: ReadonlySet<PlayerState> = new Set(['cling', 'wallrun', 'climb']);

/**
 * Authoritative character simulation. One instance, advanced only by fixed ticks. `state` owns the
 * legal behaviour; every positional change goes through swept collision except checkpoint recovery.
 */
export class Player {
  readonly pos = new Vector3(); readonly prev = new Vector3(); readonly vel = new Vector3();
  yaw = 0; prevYaw = 0; state: PlayerState = 'fall'; stateTime = 0; prevState: PlayerState = 'fall';
  readonly groundNormal = new Vector3(0, 1, 0); readonly wallNormal = new Vector3(0, 0, 1);
  /** One push-off from the road is allowed per attach. */
  private skim = false;
  rope: (Rope & { socket: Socket; hand: -1 | 1; key: 'grapple' | 'grapple2' }) | null = null;
  readonly selector: AnchorSelector; readonly mover: Mover;
  health: number = PLAYER.health; maxHealth: number = PLAYER.health; charge = 0; crouched = false; trick = 0; trickKind = 0; boost = 0; groundY = 0; surface: Surface = Surface.Pavement; stepPhase = 0; /** Gait cycles; two footfalls per cycle, in phase with step events. */ gait = 0;
  readonly safe = new Vector3(); safeYaw = 0; autoWall = true; assist = true; invulnerable = 0;
  readonly events: PlayerEvent[] = [];
  /** Combat overlay requests: a velocity burst that suspends normal steering. */
  readonly dash = new Vector3(); dashTime = 0; moveScale = 1; faceYaw: number | null = null;
  readonly zipTo = new Vector3(); private zipNormal = new Vector3(); private zipEdge = false; private zipTile = ''; private zipStall = 0;
  /** Slingshot brace: both anchors and the seconds held. */ sling: { a: Socket; b: Socket; t: number } | null = null; private slingCool = 0; /** A press waits for footing while the key stays down. */ private slingWant = false;
  private jumpBuf = 0; private coyote = 0; private cool = { grapple: 0, zip: 0, wall: 0, boost: 0, glide: 0 }; private blocked = 0; private hand: -1 | 1 = 1;
  private attachY = 0; private tickNo = 0; private wallGrace = 0; private safeTime = 0; private hurtTime = 99; private stun = 0; private charging = false; private cut = false;
  private path = [new Vector3(), new Vector3(), new Vector3()]; private pathTime = 0; private pathDur = 1; private pathExit = new Vector3();
  private hit = newHit(); private t1 = new Vector3(); private t2 = new Vector3(); private t3 = new Vector3(); private fwd = new Vector3(); private right = new Vector3(); private want = new Vector3();
  private ctx: AimContext;
  constructor(private phys: PhysicsWorld, private world: WorldStore) {
    this.selector = new AnchorSelector(world, phys); this.mover = new Mover(phys);
    this.ctx = { pos: this.pos, vel: this.vel, aim: new Vector3(0, 0, -1), eye: new Vector3() };
  }

  get grounded() { return GROUNDED.has(this.state); }
  get onWall() { return WALLED.has(this.state); }
  get airborne() { return !this.grounded && !this.onWall && this.state !== 'vault' && this.state !== 'ledge' && this.state !== 'recover'; }
  get speed() { return this.vel.length(); }

  spawn(p: Vector3, yaw = 0) {
    this.pos.copy(p); this.prev.copy(p); this.vel.set(0, 0, 0); this.yaw = this.prevYaw = yaw; this.dropRope(); this.dropSling(); this.safe.copy(p); this.safeYaw = yaw;
    this.crouched = false; this.health = this.maxHealth; this.dashTime = 0; this.set('fall');
  }
  private set(s: PlayerState) { if (s !== this.state) { this.prevState = this.state; this.state = s; this.stateTime = 0; } }
  private emit(e: PlayerEvent) { this.events.push(e); }

  private dropRope() { if (this.rope) { this.world.pin(this.rope.socket.tile, -1); this.rope = null; } }

  private dropSling() { if (this.sling) { this.world.pin(this.sling.a.tile, -1); this.world.pin(this.sling.b.tile, -1); this.sling = null; } }
  /** Loads and fires the slingshot. Returns true while the player is braced. */
  private slingshot(inp: InputFrame, dt: number): boolean {
    this.slingCool = Math.max(0, this.slingCool - dt); const s = this.sling, footed = this.state === 'ground' || this.state === 'sprint' || this.state === 'perch';
    if (!s) {
      this.slingWant = inp.held('sling') && (this.slingWant || inp.pressed('sling')); if (!this.slingWant || !footed || this.slingCool > 0) return false; this.slingWant = false;
      // One line to each side of the street when it offers them; any two anchors otherwise.
      const pick = (side: number, not?: string) => this.selector.pick(this.ctx, side, not, true, true) ?? this.selector.pick(this.ctx, side, not), a = pick(1), b = a && pick(-1, a.id); if (!a || !b) { this.emit({ type: 'noanchor' }); return false; }
      this.world.pin(a.tile, 1); this.world.pin(b.tile, 1); this.sling = { a, b, t: 0 }; this.emit({ type: 'attach' }); return true;
    }
    if (!footed || !this.world.alive(s.a) || !this.world.alive(s.b) || inp.pressed('crouch') || inp.pressed('grapple') || inp.pressed('zip')) { this.dropSling(); return false; }
    s.t += dt; if (inp.held('sling')) return true;
    const k = clamp((s.t - SLING.minCharge) / (SLING.maxCharge - SLING.minCharge), 0, 1), ready = s.t >= SLING.minCharge; this.dropSling(); this.slingCool = SLING.cooldown; if (!ready) return false;
    // Always leaves upwards, so a level reticle still clears the street.
    const aim = this.t1.copy(this.ctx.aim), h = Math.hypot(aim.x, aim.z) || 1, pitch = Math.max(Math.asin(clamp(aim.y, -1, 1)), SLING.minPitch), sp = SLING.minSpeed + (SLING.maxSpeed - SLING.minSpeed) * k;
    this.unCrouch(); this.crouched = false; this.charging = false; this.charge = 0; this.jumpBuf = 0; this.pos.y += 0.05; this.vel.set((aim.x / h) * Math.cos(pitch) * sp, Math.sin(pitch) * sp, (aim.z / h) * Math.cos(pitch) * sp); this.yaw = Math.atan2(-aim.x, -aim.z); this.set('jump'); this.cut = true; this.emit({ type: 'sling', power: k }); return false;
  }

  hurt(dmg: number, push: Vector3, stun = 0.35) {
    if (this.invulnerable > 0 || this.state === 'recover') return false;
    this.health = Math.max(0, this.health - dmg); this.hurtTime = 0; this.emit({ type: 'hurt', power: dmg });
    if (this.health <= 0) { this.emit({ type: 'down' }); this.recover(); return true; }
    this.vel.add(push); this.invulnerable = 0.45;
    if (stun > 0 && !this.rope) { this.stun = stun; this.set('stunned'); }
    return true;
  }

  /** The only teleport in the game: back to the last validated standing position. */
  recover() { if (this.state === 'recover') return; this.dropRope(); this.dropSling(); this.set('recover'); this.vel.set(0, 0, 0); this.emit({ type: 'recover' }); }

  tick(inp: InputFrame, cam: CameraIntent, dt: number) {
    this.prev.copy(this.pos); this.prevYaw = this.yaw; this.stateTime += dt; this.tickNo++;
    for (const k in this.cool) { const c = this.cool as Record<string, number>; c[k] = Math.max(0, c[k] - dt); }
    this.jumpBuf = inp.pressed('jump') ? MOVE.buffer : this.jumpBuf - dt; this.coyote -= dt; this.invulnerable = Math.max(0, this.invulnerable - dt); this.dashTime = Math.max(0, this.dashTime - dt); this.boost = Math.max(0, this.boost - dt);
    this.hurtTime += dt; if (this.hurtTime > PLAYER.regenDelay) this.health = Math.min(this.maxHealth, this.health + PLAYER.regen * dt);
    this.fwd.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); this.right.set(-this.fwd.z, 0, this.fwd.x);
    this.want.copy(this.fwd).multiplyScalar(inp.moveY).addScaledVector(this.right, inp.moveX);
    this.ctx.aim.copy(cam.aim); this.ctx.eye.copy(cam.eye);

    if (this.state === 'recover') {
      // Move first even if the spot is not resident: streaming follows the player, who is held still until it is solid.
      if (this.stateTime > 0.45) { this.checkSafe(); const h = Math.max(this.health, 60); this.spawn(this.t1.copy(this.safe), this.safeYaw); this.health = h; this.invulnerable = 1.5; }
      return;
    }
    if (this.rope && !this.world.alive(this.rope.socket)) this.release(false);
    if (!this.world.isSolid(this.pos.x, this.pos.z)) { this.vel.set(0, 0, 0); if (this.stateTime > 6) this.recover(); return; }
    if (inp.pressed('recover')) { this.recover(); return; }
    if ((this.tickNo % 3 === 0 || inp.pressed('grapple') || inp.pressed('grapple2') || inp.pressed('zip') || inp.pressed('interact')) && !this.crouchLocked()) {
      this.selector.current = this.selector.pick(this.ctx, -this.hand as -1 | 1, this.rope?.socket.id); this.selector.pickZip(this.ctx);
    }
    this.groundY = this.phys.raycast(this.pos, DOWN, 260, this.hit) ? this.hit.point.y : this.world.ground(this.pos.x, this.pos.z) ?? 0;

    if (this.stun > 0) { this.stun -= dt; if (this.stun <= 0 && this.state === 'stunned') this.set('fall'); }
    const braced = this.slingshot(inp, dt); if (braced) { this.vel.x *= 0.7; this.vel.z *= 0.7; this.want.set(0, 0, 0); this.jumpBuf = 0; }
    if (!braced && this.actions(inp)) { /* a traversal action changed state this tick */ }
    switch (this.state) {
      case 'ground': case 'sprint': case 'slide': case 'land': this.ground(inp, dt); break;
      case 'perch': this.perch(inp); break;
      case 'swing': this.swing(inp, dt); break;
      case 'zip': this.zip(inp, dt); break;
      case 'cling': case 'wallrun': case 'climb': this.wall(inp, dt); break;
      case 'vault': case 'ledge': this.follow(dt); break;
      case 'glide': this.glide(inp, dt); break;
      default: this.air(inp, dt);
    }
    if (this.trick > 0) this.trick = this.airborne ? Math.max(0, this.trick - dt) : 0;
    this.boundary(dt);
    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.vel.x + this.vel.y + this.vel.z)) { this.pos.copy(this.prev); this.vel.set(0, 0, 0); this.recover(); }
  }
  /** Displaced by a moving vehicle: swept, so it can never push through a wall; velocity into the vehicle is removed. */
  shove(x: number, z: number) {
    const d = Math.hypot(x, z); if (d < 1e-5) return; const nx = x / d, nz = z / d, into = this.vel.x * nx + this.vel.z * nz; if (into < 0) { this.vel.x -= nx * into; this.vel.z -= nz * into; }
    this.mover.move(this.pos, this.t3.set(x, 0, z), this.vel, this.crouched);
  }
  private crouchLocked() { return this.state === 'vault' || this.state === 'ledge'; }

  /** True where a body can be put back with room to move before the waterline. */
  private dry(x: number, z: number, margin = 6): boolean {
    if (this.world.surface(x, z) === Surface.Water) return false;
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; if (this.world.surface(x + Math.cos(a) * margin, z + Math.sin(a) * margin) === Surface.Water) return false; }
    return true;
  }
  /** A safe spot over or beside water would recover forever: walk outwards to the nearest dry, free ground. */
  private checkSafe() {
    const { x, z } = this.safe; if (!this.world.isSolid(x, z) || this.dry(x, z)) return;
    for (let r = 8; r <= 320; r += 8) for (let i = 0, n = Math.max(8, Math.round(r / 5)); i < n; i++) {
      const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (!this.world.isSolid(px, pz) || !this.dry(px, pz)) continue;
      const p = this.t2.set(px, this.world.ground(px, pz)! + BODY.feet + 0.15, pz); if (!this.phys.overlaps(p)) { this.safe.copy(p); return; }
    }
  }

  /** Streaming and world-edge safety. */
  private boundary(dt: number) {
    const l = this.world.ground(this.pos.x, this.pos.z), feet = this.pos.y - BODY.feet;
    if (l !== null && feet < l - 3) return this.recover();
    this.surface = this.world.surface(this.pos.x, this.pos.z);
    if (this.surface === Surface.Water && l !== null && feet < l + 0.35 && this.world.tileAt(this.pos.x, this.pos.z)) { this.emit({ type: 'splash' }); return this.recover(); }
    const nx = this.pos.x + this.vel.x * 0.6, nz = this.pos.z + this.vel.z * 0.6;
    if (!this.world.isSolid(nx, nz)) { const k = Math.exp(-6 * dt); this.vel.x *= k; this.vel.z *= k; }
    const sp = this.vel.length(); if (sp > MOVE.hardCap) this.vel.multiplyScalar(MOVE.hardCap / sp);
  }

  /** Context actions by priority: explicit release > attach/zip > locomotion > tricks. */
  private actions(inp: InputFrame): boolean {
    if (this.state === 'vault' || this.state === 'ledge' || this.state === 'stunned') return false;
    if (this.state !== 'swing' && this.state !== 'zip') {
      const p1 = inp.pressed('grapple'), p2 = inp.pressed('grapple2');
      if ((p1 || p2 || ((inp.held('grapple') || inp.held('grapple2')) && this.airborne)) && this.cool.grapple === 0) {
        if (this.attach(p2 || (!inp.held('grapple') && inp.held('grapple2')) ? 'grapple2' : 'grapple')) return true;
        if (p1 || p2) this.emit({ type: 'noanchor' });
      }
    }
    if (inp.pressed('zip') && this.cool.zip === 0 && this.startZip()) return true;
    if (inp.pressed('zip')) this.emit({ type: 'denied' });
    if (inp.pressed('interact') && this.state !== 'perch') { const z = this.selector.zip; if (z?.edge && z.stand.distanceTo(this.pos) < 25 && this.startZip()) return true; }
    if (inp.pressed('trick') && this.airborne && this.trick === 0) { this.trick = 0.85; this.trickKind = (this.trickKind + 1) % 4; this.emit({ type: 'trick' }); }
    return false;
  }

  private attach(key: 'grapple' | 'grapple2'): boolean {
    const s = this.selector.pick(this.ctx, -this.hand as -1 | 1, this.rope?.socket.id);
    if (!s) return false;
    const old = this.rope; this.world.pin(s.tile, 1);
    const lat = (s.pos.x - this.pos.x) * this.right.x + (s.pos.z - this.pos.z) * this.right.z;
    this.hand = Math.abs(lat) > 1 ? (lat > 0 ? 1 : -1) : (-this.hand as -1 | 1);
    // New line first, then the old one lets go: velocity is continuous through a transfer.
    this.rope = { socket: s, anchor: s.pos, length: s.pos.distanceTo(this.pos), taut: false, tension: 0, hand: this.hand, key };
    if (old) { this.world.pin(old.socket.tile, -1); this.emit({ type: 'transfer' }); }
    const wasLow = this.grounded || (this.airborne && this.pos.y - this.groundY < SWING.lowHeight); if (this.grounded) this.pos.y += 0.05;
    if (wasLow) this.vel.y = Math.max(this.vel.y, SWING.lowKick);
    else if (this.onWall) this.vel.addScaledVector(this.wallNormal, 5);
    this.blocked = 0; this.crouched = false; this.selector.current = null; this.attachY = this.pos.y; this.skim = true; this.set('swing'); this.stateTime = 0; this.emit({ type: 'attach' });
    return true;
  }
  private release(jump: boolean) {
    this.dropRope(); this.cool.grapple = SWING.reattach; this.set('fall');
    if (this.assist && this.vel.y > -4) this.vel.y += SWING.releaseUp;
    if (jump) { this.vel.y += SWING.jumpUp; const h = Math.hypot(this.vel.x, this.vel.z); if (h > 1 && h < SWING.softCap) { this.vel.x += (this.vel.x / h) * SWING.jumpForward; this.vel.z += (this.vel.z / h) * SWING.jumpForward; } this.jumpBuf = 0; }
    this.emit({ type: 'release', power: this.speed });
  }

  private swing(inp: InputFrame, dt: number) {
    const r = this.rope!, v = this.vel;
    if (inp.pressed('jump')) { this.release(true); return this.air(inp, dt); }
    if (!inp.held(r.key) || !this.world.alive(r.socket)) { this.release(false); return this.air(inp, dt); }
    const other = r.key === 'grapple' ? 'grapple2' : 'grapple';
    if (inp.pressed(other) && !this.attach(other)) this.emit({ type: 'noanchor' });
    const rope = this.rope!;
    this.t1.copy(this.pos); this.t1.y += 0.6; this.t2.copy(rope.anchor).addScaledVector(rope.socket.normal, 0.25);
    this.blocked = this.phys.clear(this.t1, this.t2, 0.3) ? 0 : this.blocked + dt;
    if (this.blocked > SWING.blockedTime) { this.release(false); return this.air(inp, dt); }

    // Reel towards a length whose lowest point clears whatever is below.
    const d = rope.anchor.distanceTo(this.pos), floor = Math.max(this.groundY, this.world.ground(rope.anchor.x, rope.anchor.z) ?? 0);
    const low = Math.max(floor + SWING.clearance + BODY.feet, this.attachY - SWING.dipMin - (this.attachY - floor) * SWING.dipScale);
    const target = clamp(rope.anchor.y - low, SWING.minLength, SWING.maxDist), ramp = Math.min(1, this.stateTime / SWING.tensionRamp);
    // Take up slack while the anchor is still ahead so the line is already taut entering the arc.
    if (rope.length > d && (rope.anchor.y - this.pos.y < d * SWING.takeUp || d > target)) rope.length = d;
    const before = rope.length; if (rope.length > target) rope.length = Math.max(target, rope.length - (this.pos.y - floor < SWING.lowHeight ? SWING.lowReel : SWING.reelRate * ramp) * dt);

    v.y -= MOVE.gravity * dt;
    const n = this.t1.copy(this.pos).sub(rope.anchor).normalize(), sp = v.length();
    const wl = this.want.length();
    if (wl > 0.1) {
      // Heading control: rotate horizontal velocity towards intent with bounded lateral acceleration.
      // Rotation adds no energy, and it counters the sideways pull of a facade anchor.
      const hs = Math.hypot(v.x, v.z), off = hs > 3 ? wrap(Math.atan2(this.want.x, this.want.z) - Math.atan2(v.x, v.z)) : 0;
      if (hs > 3 && Math.abs(off) < 2) { const w = clamp(off * 7, -SWING.turnAccel / hs, SWING.turnAccel / hs) * wl * dt, cs = Math.cos(w), sn = Math.sin(w), x = v.x; v.x = x * cs + v.z * sn; v.z = v.z * cs - x * sn; }
      const a = this.t2.copy(this.want); a.addScaledVector(n, -a.dot(n)); const along = sp > 1 ? a.dot(v) / sp : 1;
      if (sp < SWING.softCap || along < 0) v.addScaledVector(a, SWING.pump * dt);
    }
    if (inp.pressed('sprint') && this.cool.boost === 0) { this.boost = SWING.boostTime; this.cool.boost = SWING.boostCooldown; this.emit({ type: 'boost' }); }
    if (this.boost > 0 && sp > 1 && sp < SWING.softCap) v.multiplyScalar(1 + (SWING.boost * dt) / sp);
    v.multiplyScalar(1 / (1 + SWING.drag * sp * dt)); if (sp > SWING.softCap) v.multiplyScalar(1 - Math.min(0.5, SWING.softCapDrag * dt * (sp / SWING.softCap - 1) * 4));
    if (sp > SWING.hardCap) v.multiplyScalar(SWING.hardCap / sp);
    constrainVelocity(rope, this.pos, v, dt, (before - rope.length) / dt);
    this.t3.copy(this.pos).addScaledVector(v, dt); constrainTarget(rope, this.t3, v); this.t3.sub(this.pos);
    const impactV = this.t2.copy(v), c = this.mover.move(this.pos, this.t3, v);
    if (c.floor && this.skim && Math.hypot(v.x, v.z) > SWING.skimSpeed) { this.skim = false; v.y = Math.max(v.y, SWING.skimKick); }
    else if (c.floor && this.stateTime > 0.15) { this.dropRope(); this.cool.grapple = 0.2; return this.land(-impactV.y); }
    if (c.wall && this.tryWall(c.normal, inp, impactV)) return;
    this.face(Math.hypot(v.x, v.z) > 3 ? Math.atan2(-v.x, -v.z) : this.yaw, dt, 8);
  }

  private startZip(): boolean {
    const z = this.selector.zip; if (!z || !this.world.isSolid(z.point.x, z.point.z)) return false;
    this.dropRope(); this.zipTo.copy(z.stand); this.zipNormal.copy(z.normal); this.zipEdge = z.edge; this.zipTile = z.tile; this.zipStall = 0; this.jumpBuf = 0; this.crouched = false;
    if (this.grounded) { this.pos.y += 0.05; this.vel.y = Math.max(this.vel.y, 4); }
    this.set('zip'); this.stateTime = 0; this.emit({ type: 'zip' }); return true;
  }
  private zip(inp: InputFrame, dt: number) {
    const v = this.vel, to = this.t1.copy(this.zipTo).sub(this.pos), d = to.length();
    if (!this.world.tiles.get(this.zipTile)?.solid || inp.pressed('grapple') || inp.pressed('crouch')) { this.cool.zip = ZIP.cooldown; this.set('fall'); return this.air(inp, dt); }
    const launch = this.jumpBuf > 0 || inp.held('jump');
    if (d < ZIP.arrive || (this.zipEdge && d < 3 && this.pos.y > this.zipTo.y - 0.3)) {
      this.cool.zip = ZIP.cooldown;
      if (launch && this.zipNormal.y < 0.7 && this.zipEdge) {
        // Bounce off the edge along travel direction: chainable zip launch.
        const h = Math.hypot(this.fwd.x, this.fwd.z); v.set((this.fwd.x / h) * ZIP.launchFwd, ZIP.launchUp, (this.fwd.z / h) * ZIP.launchFwd); this.jumpBuf = 0; this.set('jump'); this.cut = true; this.emit({ type: 'jump', power: 1.4 }); return;
      }
      if (this.zipEdge) return this.startPath('ledge', this.t2.copy(this.pos).setY(Math.max(this.pos.y, this.zipTo.y + 0.15)), this.zipTo, 0.22, this.t3.set(0, 0, 0), true);
      if (this.zipNormal.y > 0.6) { v.multiplyScalar(0.25); this.set('fall'); return this.air(inp, dt); }
      this.wallNormal.copy(this.zipNormal); v.set(0, 0, 0); this.wallGrace = 0; this.set('cling'); this.emit({ type: 'wall' }); return;
    }
    // Aim over the lip first so the body never scrapes through the facade below the edge.
    if (this.zipEdge) { const over = Math.hypot(to.x, to.z); if (over > 1) { to.y += Math.min(1.5, over * 0.12); to.addScaledVector(this.zipNormal, 0.5); } else { to.x *= 0.15; to.z *= 0.15; to.y = Math.max(to.y, 0.4) + 0.4; } }
    to.normalize(); const sp = Math.min(ZIP.speed, 9 + Math.sqrt(2 * 60 * Math.max(0, d - ZIP.arrive)));
    this.t2.copy(to).multiplyScalar(sp).sub(v); const dv = this.t2.length(), mx = ZIP.accel * dt; if (dv > mx) this.t2.multiplyScalar(mx / dv); v.add(this.t2);
    this.t3.copy(v).multiplyScalar(dt); const want = this.t3.length(), c = this.mover.move(this.pos, this.t3, v);
    this.zipStall = c.travelled < want * 0.25 ? this.zipStall + dt : 0;
    if (this.zipStall > ZIP.stall || this.stateTime > 4.5) { this.cool.zip = ZIP.cooldown; if (c.wall && this.tryWall(c.normal, inp, v, true)) return; this.set('fall'); }
    this.face(Math.atan2(-to.x, -to.z), dt, 14);
  }

  private perch(inp: InputFrame) {
    this.vel.set(0, 0, 0); this.crouched = true;
    if (this.jumpBuf > 0) { this.crouched = false; this.jumpBuf = 0; this.unCrouch(); const f = this.want.lengthSq() > 0.05 ? this.want : this.fwd; this.vel.set(f.x * 9, 11, f.z * 9); this.set('jump'); this.cut = true; this.emit({ type: 'jump', power: 1.2 }); return; }
    if (this.want.lengthSq() > 0.1 || inp.pressed('crouch') || inp.pressed('interact')) { if (this.unCrouch()) this.set('ground'); }
    if (!this.phys.sweep(this.pos, this.t1.set(0, -0.4, 0), this.hit, true)) { this.unCrouch(); this.set('fall'); }
  }
  /** Capsule centre sits lower when crouched so the feet stay planted. */
  private crouchDown() { if (!this.crouched) { this.crouched = true; this.pos.y -= BODY.halfSeg - BODY.crouchHalfSeg; } }
  private unCrouch(): boolean {
    if (!this.crouched) return true;
    this.t1.copy(this.pos); this.t1.y += BODY.halfSeg - BODY.crouchHalfSeg + 0.01;
    if (this.phys.overlaps(this.t1)) return false;
    this.pos.copy(this.t1); this.crouched = false; return true;
  }

  private face(yaw: number, dt: number, rate: number) { this.yaw = wrap(this.yaw + wrap(yaw - this.yaw) * (1 - Math.exp(-rate * dt))); }

  private ground(inp: InputFrame, dt: number) {
    const v = this.vel, w = this.want, mag = Math.min(1, w.length()), hs = Math.hypot(v.x, v.z), sprint = inp.held('sprint') && mag > 0.2 && this.dashTime === 0;
    // Support check.
    const down = this.state === 'land' ? 0.5 : MOVE.snap;
    if (!this.phys.sweep(this.pos, this.t1.set(0, -down, 0), this.hit, this.crouched) || this.hit.normal.y < MOVE.slopeCos) {
      this.unCrouch(); this.coyote = MOVE.coyote; this.charging = false; this.charge = 0; this.set('fall'); return this.air(inp, dt);
    }
    this.pos.y -= Math.max(0, this.hit.t - BODY.skin); this.groundNormal.copy(this.hit.normal); if (v.y < 0) v.y = 0;
    this.trackSafe(dt);

    // Slide and crouch.
    if (inp.pressed('crouch') && hs > MOVE.slideMin && this.state !== 'slide') { this.crouchDown(); this.set('slide'); const k = (hs + MOVE.slideBoost) / hs; v.x *= k; v.z *= k; }
    if (this.state === 'slide' && (!inp.held('crouch') || hs < MOVE.slideExit)) this.set('ground');
    if (this.state !== 'slide') { if (inp.held('crouch')) this.crouchDown(); else this.unCrouch(); }

    // Moving: jump on press. Near standstill or crouched: jump on release so holding can charge.
    const chargeable = hs < 4 || inp.held('crouch');
    if (this.jumpBuf > 0 && !this.charging) { if (!chargeable) return this.jump(MOVE.jump, inp, dt); this.charging = true; this.charge = 0; this.jumpBuf = 0; }
    if (this.charging) {
      this.charge += dt;
      if (!inp.held('jump')) {
        const c = clamp((this.charge - MOVE.chargeMin) / (MOVE.chargeMax - MOVE.chargeMin), 0, 1); this.charging = false; this.charge = 0;
        return this.jump(c > 0 ? MOVE.jump + (MOVE.chargedJump - MOVE.jump) * c : MOVE.jump, inp, dt);
      }
    }

    if (this.state === 'slide') { const k = Math.max(0, hs - MOVE.slideFriction * dt) / Math.max(hs, 1e-3); v.x *= k; v.z *= k; v.x += (w.x * 6 + this.groundNormal.x * 14) * dt; v.z += (w.z * 6 + this.groundNormal.z * 14) * dt; }
    else if (this.dashTime > 0) { v.x = this.dash.x; v.z = this.dash.z; }
    else {
      const land = this.state === 'land', top = (this.crouched ? MOVE.crouch : land ? MOVE.walk : this.charging ? MOVE.walk : sprint ? MOVE.sprint : MOVE.run) * this.moveScale;
      if (land && this.stateTime > MOVE.hardLandTime) this.set('ground');
      const tx = w.x * top, tz = w.z * top, dx = tx - v.x, dz = tz - v.z, dl = Math.hypot(dx, dz);
      // Momentum above the target speed bleeds off gently instead of snapping.
      const rate = mag > 0.05 ? (hs > top + 0.5 && w.x * v.x + w.z * v.z > 0 ? 14 : MOVE.accel) : hs > MOVE.sprint ? 22 : MOVE.decel;
      const k = dl > 0 ? Math.min(1, (rate * dt) / dl) : 0; v.x += dx * k; v.z += dz * k;
      if (!land) this.set(sprint && hs > MOVE.run ? 'sprint' : 'ground');
    }
    // Follow the slope.
    this.t3.set(v.x, 0, v.z); const n = this.groundNormal; this.t3.y = -(n.x * v.x + n.z * v.z) / n.y; this.t3.multiplyScalar(dt);
    const sx = v.x, sz = v.z, c = this.mover.move(this.pos, this.t3, v, this.crouched); v.y = 0;
    if (c.wall && hs > 0.5) {
      if (this.stepUp(sx, sz, dt)) { v.x = sx; v.z = sz; }
      else if (mag > 0.3 && !this.crouched && (sprint || hs > 5 || this.jumpBuf > 0) && this.tryVault(c.normal, sx, sz)) return;
      else if (sprint && this.autoWall && w.dot(c.normal) < -0.6 && this.tryWall(c.normal, inp, this.t1.set(sx, 5, sz))) return;
    }
    const nh = Math.hypot(v.x, v.z);
    if (this.faceYaw !== null) this.face(this.faceYaw, dt, 22); else if (nh > 0.4) this.face(Math.atan2(-v.x, -v.z), dt, MOVE.turnRate);
    if (this.state !== 'slide' && nh > 0.8) { { const s = dt * (1.15 + nh * 0.17); this.stepPhase += s; this.gait += s; } if (this.stepPhase >= 0.5) { this.stepPhase -= 0.5; this.emit({ type: 'step', surface: this.pos.y - BODY.feet - (this.world.ground(this.pos.x, this.pos.z) ?? 0) > 1.5 ? Surface.Pavement : this.surface }); } }
  }
  private trackSafe(dt: number) {
    this.safeTime += dt;
    if (this.safeTime > 0.6 && this.dry(this.pos.x, this.pos.z) && this.groundNormal.y > 0.9 && !this.crouched) { this.safeTime = 0; this.safe.copy(this.pos); this.safe.y += 0.05; this.safeYaw = this.yaw; }
  }
  private jump(power: number, inp: InputFrame, dt: number) {
    this.unCrouch(); this.charging = false; this.charge = 0; this.jumpBuf = 0; this.coyote = 0; this.vel.y = power; this.cut = power > MOVE.jump + 0.1; this.pos.y += 0.03;
    this.set('jump'); this.emit({ type: 'jump', power: power / MOVE.jump }); this.air(inp, dt);
  }
  private stepUp(vx: number, vz: number, dt: number): boolean {
    const p = this.t1.copy(this.pos), h = Math.hypot(vx, vz) || 1, f = Math.max(0.12, h * dt);
    if (this.phys.sweep(p, this.t2.set(0, MOVE.step, 0), this.hit, this.crouched)) return false; p.y += MOVE.step;
    if (this.phys.sweep(p, this.t2.set((vx / h) * f, 0, (vz / h) * f), this.hit, this.crouched)) return false; p.x += (vx / h) * f; p.z += (vz / h) * f;
    if (!this.phys.sweep(p, this.t2.set(0, -MOVE.step, 0), this.hit, this.crouched) || this.hit.normal.y < MOVE.slopeCos || this.hit.t > MOVE.step - 0.03) return false;
    p.y -= this.hit.t - BODY.skin; this.pos.copy(p); return true;
  }

  private land(impact: number) {
    this.crouched = false; this.set('ground'); this.coyote = 0; this.boost = 0; const hard = impact > MOVE.hardLand;
    if (impact > 3) this.emit({ type: 'land', power: impact, hard });
    if (hard) { const roll = Math.hypot(this.vel.x, this.vel.z) > 6; if (roll) { this.crouchDown(); this.set('slide'); } else { this.set('land'); this.vel.x *= 0.3; this.vel.z *= 0.3; } }
    this.vel.y = 0;
  }

  private air(inp: InputFrame, dt: number): void {
    const v = this.vel, w = this.want;
    if (this.coyote > 0 && this.jumpBuf > 0) return this.jump(MOVE.jump, inp, dt);
    if (inp.pressed('glide') && this.pos.y - this.groundY > 4 && this.cool.glide === 0) { this.set('glide'); this.emit({ type: 'glide' }); return this.glide(inp, dt); }
    if (this.state === 'jump' && !this.cut && inp.released('jump') && v.y > 0) { v.y *= MOVE.jumpCut; this.cut = true; }
    if (this.state === 'jump' && v.y < 0) this.set('fall');
    const locked = this.state === 'stunned', dive = inp.held('crouch') && !locked, brake = inp.held('brake') && !locked;
    v.y -= MOVE.gravity * (v.y < 0 ? MOVE.fallGravityScale : 1) * dt;
    if (this.dashTime > 0) { v.copy(this.dash); }
    else if (!locked) {
      const hs = Math.hypot(v.x, v.z), lim = Math.max(hs, MOVE.airSpeedRef); v.x += w.x * MOVE.airAccel * dt; v.z += w.z * MOVE.airAccel * dt;
      const h2 = Math.hypot(v.x, v.z); if (h2 > lim) { v.x *= lim / h2; v.z *= lim / h2; }
      if (dive) { v.y -= MOVE.diveAccel * dt; if (this.stateTime > 0 && inp.pressed('crouch')) this.emit({ type: 'dive' }); }
      if (brake) { const k = Math.exp(-(MOVE.brake / 14) * dt); v.x *= k; v.z *= k; if (v.y < -14) v.y = approach(v.y, -14, MOVE.brake * 2 * dt); }
    }
    const term = dive ? MOVE.terminal : MOVE.terminal * 0.8; if (v.y < -term) v.y = approach(v.y, -term, 40 * dt);
    this.t2.copy(v); const c = this.mover.move(this.pos, this.t3.copy(v).multiplyScalar(dt), v);
    if (c.floor && this.t2.y <= 0.5) return this.land(-this.t2.y);
    if (c.wall && !locked) { if (this.tryLedge(c.normal, w)) return; if (this.tryWall(c.normal, inp, this.t2)) return; }
    else if (inp.pressed('wall') && this.cool.wall === 0) this.reachWall(inp);
    const nh = Math.hypot(v.x, v.z);
    if (this.faceYaw !== null) this.face(this.faceYaw, dt, 22); else if (nh > 2) this.face(Math.atan2(-v.x, -v.z), dt, 7);
  }

  /** C pressed near, but not touching, a wall. */
  private reachWall(inp: InputFrame) {
    for (const d of [this.fwd, this.t1.copy(this.right), this.t2.copy(this.right).negate(), this.t3.copy(this.fwd).negate()]) {
      const dir = new Vector3().copy(d).multiplyScalar(1.6);
      if (this.phys.sweep(this.pos, dir, this.hit) && this.isWall(this.hit.normal)) { const n = this.hit.normal.clone(); this.pos.addScaledVector(dir.normalize(), Math.max(0, this.hit.t - BODY.skin * 2)); if (this.tryWall(n, inp, this.vel.clone(), true)) return; }
    }
    this.emit({ type: 'denied' });
  }
  private isWall(n: Vector3) { return n.y > WALL.minNormalY && n.y < WALL.maxNormalY; }

  /** Attach when asked (C) or when flowing into a wall at speed with intent. Tangential momentum is kept. */
  private tryWall(n: Vector3, inp: InputFrame, inVel: Vector3, force = false): boolean {
    if (this.cool.wall > 0 && !force) return false;
    if (!this.isWall(n)) return false;
    const into = -inVel.dot(n), ask = force || inp.held('wall'), flow = this.autoWall && inVel.length() > WALL.autoSpeed && (into > 4 || (into > 0.5 && this.want.dot(n) < -0.2));
    if (!ask && !flow) return false;
    // Require real surface at chest and hip, not just an edge or a railing.
    for (const y of [0.5, -0.45]) { this.t1.copy(this.pos); this.t1.y += y; if (!this.phys.raycast(this.t1, new Vector3(-n.x, 0, -n.z).normalize(), BODY.radius + 0.4, this.hit)) return false; }
    this.dropRope(); this.wallNormal.copy(n); this.wallGrace = 0; const sp = inVel.length(), v = this.vel;
    v.copy(inVel).addScaledVector(n, into);
    // A head-on hit converts part of the approach into upward run.
    if (inp.held('sprint') || flow) v.y += Math.max(0, into) * 0.45;
    const l = v.length(), cap = Math.max(WALL.run, Math.min(sp, 22)); if (l > cap) v.multiplyScalar(cap / l);
    this.trick = 0; this.jumpBuf = 0; this.set(l > 4 ? 'wallrun' : 'cling'); this.emit({ type: 'wall', power: into }); return true;
  }

  private wall(inp: InputFrame, dt: number) {
    const v = this.vel, n = this.wallNormal;
    if (inp.pressed('wall') || (inp.pressed('crouch') && this.stateTime > 0.1)) { v.addScaledVector(n, 3); this.cool.wall = WALL.reattach * 2; this.set('fall'); return this.air(inp, dt); }
    if (this.jumpBuf > 0) {
      this.jumpBuf = 0; const t = this.t1.copy(this.want); t.addScaledVector(n, -Math.min(0, t.dot(n)));
      v.multiplyScalar(0.75).addScaledVector(n, WALL.jumpOut).addScaledVector(t, 4); v.y = Math.max(v.y, 0) * 0.6 + WALL.jumpUp;
      this.cool.wall = WALL.reattach; this.set('jump'); this.cut = true; this.emit({ type: 'walljump' }); return this.air(inp, dt);
    }
    // Probe for support; smooth the normal so seams and corners do not flicker.
    if (this.phys.sweep(this.pos, this.t1.copy(n).multiplyScalar(-WALL.reach), this.hit) && this.isWall(this.hit.normal)) {
      this.wallGrace = 0; const gap = this.hit.t - BODY.skin * 2; if (n.dot(this.hit.normal) > 0.5) n.lerp(this.hit.normal, 0.35).normalize(); else n.copy(this.hit.normal);
      if (gap > 0) this.pos.addScaledVector(n, -Math.min(gap, 6 * dt));
    } else {
      if (v.y > 0.5 && this.topOut()) return;
      if (this.wrapCorner()) return;
      this.wallGrace += dt; if (this.wallGrace > WALL.grace) { this.cool.wall = 0.1; this.set('fall'); return this.air(inp, dt); }
    }
    const sprint = inp.held('sprint'), up = this.t1.copy(UP).addScaledVector(n, -n.y).normalize(), side = this.t2.crossVectors(up, n);
    // Facing the wall: W climbs. Looking along it: W runs forwards. Blend between.
    const facing = -(this.fwd.x * n.x + this.fwd.z * n.z), k = clamp((Math.abs(facing) - 0.25) / 0.4, 0, 1), fs = this.fwd.dot(side), rs = this.right.dot(side);
    const along = inp.moveY * (1 - k) * Math.sign(fs || 1) + inp.moveX * (Math.abs(rs) > 0.3 ? Math.sign(rs) : 0), rise = inp.moveY * k + (sprint && k < 1 && inp.moveY > 0 ? (1 - k) * 0.12 : 0) + (k < 0.5 ? this.ctx.aim.y * inp.moveY * 0.7 : 0);
    const l = Math.hypot(along, rise), top = sprint ? WALL.run : Math.abs(along) > Math.abs(rise) ? WALL.crawl * 1.5 : WALL.climb, m = l > 1 ? 1 / l : 1;
    const target = this.t3.copy(side).multiplyScalar(along * m * top).addScaledVector(up, rise * m * top), cur = v.length();
    v.addScaledVector(n, -v.dot(n)); target.sub(v); const dl = target.length(), rate = cur > top + 1 ? 16 : WALL.accel; if (dl > rate * dt) target.multiplyScalar((rate * dt) / dl); v.add(target);
    const sp = v.length(); this.set(sp < 0.4 ? 'cling' : sprint || sp > WALL.climb + 1.5 ? 'wallrun' : 'climb');
    const c = this.mover.move(this.pos, this.t3.copy(v).multiplyScalar(dt), v);
    if (c.floor && v.y <= 0.1) { this.cool.wall = 0.2; return this.land(0); }
    if (c.wall && this.isWall(c.normal) && c.normal.dot(n) < 0.5) n.copy(c.normal);              // inside corner
    const yaw = sp > 1.5 && Math.abs(along) > 0.3 ? Math.atan2(-v.x, -v.z) : Math.atan2(n.x, n.z); this.face(yaw, dt, 12);
    if (sp > 1) { { const s = dt * (1 + sp * 0.16); this.stepPhase += s; this.gait += s; } if (this.stepPhase >= 0.5) { this.stepPhase -= 0.5; this.emit({ type: 'step', surface: Surface.Pavement }); } }
  }
  /** Climbed past the top: pull up onto the roof if there is standable space. */
  private topOut(): boolean {
    const n = this.wallNormal, lip = this.standBeyond(n, 1.0, 2.6); if (lip === null) return false;
    const stand = this.t2, over = this.t3.copy(this.pos).setY(Math.max(this.pos.y, lip + BODY.feet + 0.05)), sp = Math.min(Math.max(this.vel.y, 4), 11);
    this.startPath('ledge', over, stand, clamp(1.9 / sp, 0.16, 0.45), new Vector3(-n.x, 0, -n.z).multiplyScalar(sp * 0.75), false); return true;
  }
  /**
   * Finds standing room past an edge into t2 and returns the height of the lip to clear. Real roofs
   * have a thin parapet with the deck lower behind it, so look past the parapet first, then on top of it.
   */
  private standBeyond(n: Vector3, up: number, reach: number): number | null {
    let lip = -Infinity; const p = this.t1;
    for (const d of [0.47, 0.62]) { p.copy(this.pos).addScaledVector(n, -d); p.y += up; if (this.phys.raycast(p, DOWN, reach, this.hit) && this.hit.normal.y > 0.7) lip = Math.max(lip, this.hit.point.y); }
    if (lip === -Infinity) return null;
    for (const d of [1.15, 0.47, 0.75]) {
      p.copy(this.pos).addScaledVector(n, -d); p.y += up; if (!this.phys.raycast(p, DOWN, reach + 0.6, this.hit) || this.hit.normal.y < 0.7) continue;
      const s = this.t2.copy(this.hit.point); s.y += BODY.feet + 0.04; if (!this.phys.overlaps(s)) return lip;
    }
    return null;
  }
  /** Outside corner: look back towards the building from just past the edge. */
  private wrapCorner(): boolean {
    const n = this.wallNormal, v = this.vel, h = Math.hypot(v.x, v.z); if (h < 0.5) return false;
    const dx = v.x / h, dz = v.z / h, p = this.t1.set(this.pos.x + dx * 0.55 - n.x * 0.75, this.pos.y, this.pos.z + dz * 0.55 - n.z * 0.75);
    if (!this.phys.raycast(p, this.t2.set(-dx, 0, -dz), 1.6, this.hit) || !this.isWall(this.hit.normal)) return false;
    const m = this.hit.normal.clone(), to = this.hit.point.clone().addScaledVector(m, BODY.radius + BODY.skin * 2);
    if (this.phys.overlaps(to)) return false;
    const exit = new Vector3(-n.x, 0, -n.z).multiplyScalar(h).setY(v.y); this.wallNormal.copy(m);
    this.startPath('vault', this.t3.copy(this.pos).addScaledVector(this.t2.set(dx, 0, dz), 0.45), to, 0.12, exit, false); this.wallAfter = true; return true;
  }
  private wallAfter = false;

  private tryLedge(n: Vector3, w: Vector3): boolean {
    if (!this.isWall(n) || this.vel.y > 6 || (w.dot(n) > -0.2 && this.vel.dot(n) > -1)) return false;
    // Nothing solid may stand above the lip at reach height.
    const y = this.pos.y + BODY.feet + VAULT.ledgeReach; if (this.phys.raycast(this.t2.copy(this.pos).setY(y), this.t3.copy(n).negate().setY(0).normalize(), BODY.radius + 0.4, this.hit)) return false;
    const lip = this.standBeyond(n, BODY.feet + VAULT.ledgeReach, 1.5); if (lip === null || lip + BODY.feet - this.pos.y < 0.1) return false;
    this.startPath('ledge', this.t3.copy(this.pos).setY(lip + BODY.feet + 0.08), this.t2, VAULT.mantleTime, new Vector3(-n.x * 3, 0, -n.z * 3), false); return true;
  }
  private tryVault(n: Vector3, vx: number, vz: number): boolean {
    const h = Math.hypot(vx, vz), dx = vx / h, dz = vz / h; if (dx * n.x + dz * n.z > -0.35 || Math.abs(n.y) > 0.5) return false;
    const feet = this.pos.y - BODY.feet, p = this.t1.set(this.pos.x + dx * VAULT.probe, feet + VAULT.maxH + 0.3, this.pos.z + dz * VAULT.probe);
    if (!this.phys.clear(this.pos.clone().setY(p.y), p, 0) || !this.phys.raycast(p, DOWN, VAULT.maxH + 0.3, this.hit)) return false;
    const top = this.hit.point.y, height = top - feet; if (height < VAULT.minH || height > VAULT.maxH) return false;
    // Prefer clearing the obstacle; otherwise finish standing on it.
    const over = new Vector3(this.pos.x + dx * 0.55, top + BODY.feet + 0.1, this.pos.z + dz * 0.55), far = new Vector3(this.pos.x + dx * 1.7, top + BODY.feet + 0.06, this.pos.z + dz * 1.7);
    if (this.phys.overlaps(over) || this.phys.overlaps(far)) return false;
    this.startPath('vault', over, far, VAULT.time, new Vector3(dx * Math.max(h, 6), 0, dz * Math.max(h, 6)), false); this.emit({ type: 'vault' }); return true;
  }
  private perchAfter = false;
  /** Authored move driven through swept collision, never by assigning positions. */
  private startPath(s: 'vault' | 'ledge', via: Vector3, to: Vector3, dur: number, exit: Vector3, perch: boolean) {
    this.path[0].copy(this.pos); this.path[1].copy(via); this.path[2].copy(to); this.pathDur = dur; this.pathTime = 0; this.pathExit.copy(exit); this.perchAfter = perch; this.wallAfter = false; this.trick = 0; this.set(s); this.stateTime = 0;
  }
  private follow(dt: number) {
    this.pathTime += dt; const k = Math.min(1, this.pathTime / this.pathDur), [a, b, c] = this.path, t = this.t1;
    if (k < 0.5) t.lerpVectors(a, b, k * 2); else t.lerpVectors(b, c, k * 2 - 1);
    this.t2.copy(t).sub(this.pos); this.vel.copy(this.t2).multiplyScalar(1 / dt); this.t3.copy(this.vel); const cr = this.perchAfter; this.mover.move(this.pos, this.t2, this.t3, cr);
    const off = this.pos.distanceTo(t);
    if (off > 0.55 || (k >= 1 && off > 0.3)) { this.vel.copy(this.pathExit).multiplyScalar(0.3); this.set('fall'); return; }
    if (k < 1) return;
    this.vel.copy(this.pathExit);
    if (this.wallAfter) { this.wallAfter = false; this.wallGrace = 0; this.set('wallrun'); }
    else if (this.perchAfter) { this.crouched = true; this.vel.set(0, 0, 0); this.yaw = Math.atan2(-this.zipNormal.x, -this.zipNormal.z); this.set('perch'); this.emit({ type: 'perch' }); }
    else this.set(this.state === 'vault' ? 'fall' : 'ground');
  }

  /** Energy-bounded glide: speed comes from height; pulling up trades it back with losses. */
  private glide(inp: InputFrame, dt: number): void {
    const v = this.vel;
    if ((inp.pressed('glide') && this.stateTime > 0.05) || inp.pressed('jump') || inp.pressed('crouch')) { this.cool.glide = 0.3; this.set('fall'); return this.air(inp, dt); }
    const open = Math.min(1, this.stateTime / GLIDE.deploy); let h = Math.hypot(v.x, v.z), yaw = h > 1 ? Math.atan2(-v.x, -v.z) : this.yaw;
    yaw = wrap(yaw + clamp(wrap(Math.atan2(-this.fwd.x, -this.fwd.z) - yaw), -1, 1) * GLIDE.turn * dt * 1.4 - inp.moveX * GLIDE.turn * 0.8 * dt);
    const pitch = clamp(-this.ctx.aim.y * 1.1 + inp.moveY * 0.35, -0.5, 1), sinkT = pitch > 0 ? GLIDE.sink + pitch * GLIDE.dive : GLIDE.sink + pitch * GLIDE.lift * clamp((h - GLIDE.minSpeed) / 10, 0, 1.3);
    const sink = -v.y, ns = approach(sink, sinkT, 26 * open * dt);
    // Work done by gravity above the trim sink rate feeds forward speed; climbing costs more than it returns.
    const gain = (ns - GLIDE.sink) * 0.62; h = clamp(h + (gain * (gain < 0 ? 1.5 : 1) + (h < GLIDE.minSpeed ? 7 : 0) - GLIDE.drag * Math.max(0, h - GLIDE.minSpeed) * h * 0.35) * open * dt, 0, Math.max(GLIDE.maxSpeed, h));
    if (inp.held('brake')) h = Math.max(6, h - 14 * dt);
    v.set(-Math.sin(yaw) * h, -ns, -Math.cos(yaw) * h); this.t2.copy(v);
    const c = this.mover.move(this.pos, this.t3.copy(v).multiplyScalar(dt), v);
    if (c.floor) return this.land(this.t2.y < 0 ? Math.min(-this.t2.y, MOVE.hardLand - 1) : 0);
    if (c.wall && c.impact > 2) { if (this.tryWall(c.normal, inp, this.t2)) return; this.set('fall'); }
    this.face(yaw, dt, 10);
  }
}
