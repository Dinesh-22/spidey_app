import { Vector3 } from 'three';
import type { Player } from '../character/player';
import type { Combat } from '../combat/combat';
import type { EnemyKind } from '../combat/data';
import type { Enemy } from '../combat/enemy';
import type { WebGoal } from '../combat/webAim';
import type { InputFrame } from '../input/buffer';
import { newHit, type PhysicsWorld } from '../physics/physics';
import type { Marker } from '../render/fx';
import { RoadGraph } from '../world/roads';
import { Surface, type WorldStore } from '../world/store';
import { CAMPAIGN, LEVELS, missionById, MISSIONS, routes, type Feat, type Mission, type Objective, type Spot } from './data';
import { nextStory, unlocked, type SaveData, type Track } from './save';

/** `offer`, `complete` and `failed` open a panel; the rest are passing feedback. */
export type DirectorEvent = { type: 'start' | 'step' | 'gate' | 'complete' | 'fail' | 'level' | 'wave' | 'incident' | 'cleared' | 'freed' | 'offer' | 'failed'; text?: string };
export type Status = 'locked' | 'available' | 'active' | 'completed' | 'failed';
export interface ObjectiveView { mission: string; text: string; hint: string; progress: string; timer: number | null; countdown: boolean }
/** The one place the player is being guided to, whatever chose it. */
export interface Destination { x: number; z: number; roof: boolean; label: string; mission: Mission | null; /** World position once known. */ pos: Vector3 | null }
export interface Result { id: string; title: string; text: string; time: number; xp: number; perks: string[]; first: boolean; next: string | null; finale: boolean; /** Reason the attempt ended, when it was not a success. */ failed: string | null; step: number }
export interface Person { pos: Vector3; yaw: number; hold: number; safe: boolean; t: number }
export interface Drone { pos: Vector3; prev: Vector3; hits: number; hurt: number }

const DOWN = new Vector3(0, -1, 0), GATE_R = 8.5, /** Gates are tall ovals: swing arcs vary far more in height than in line. */ GATE_H = 15;
const HOLD = { relay: 1.6, person: 0.9 }, REACH = { relay: 4, person: 3 }, /** Each knockdown on an objective lets this share of damage through, down to a floor. */ EASE = 0.7, EASE_MIN = 0.35, /** Metres below its post at which an enemy has fallen off the site. */ FALLEN = 6;

/** Missions, trials, street incidents and progression. Advances on simulation ticks. */
export class Director {
  active: Mission | null = null; step = 0; markers: Marker[] = []; readonly events: DirectorEvent[] = []; line = ''; lineT = 0; near: Mission | null = null; /** Mission whose briefing was asked for. */ offer: Mission | null = null; result: Result | null = null; timer = 0; /** Seconds left on a timed objective, or null. */ timeLeft: number | null = null;
  people: Person[] = []; drone: Drone | null = null; relay: Vector3 | null = null;
  private count = 0; private wave = 0; private spawned = false; private gate = 0; private hold = 0; private hits = 0; private elapsed = 0; private spots = new Map<string, Vector3>(); private brawl: Vector3 | null = null; private hit = newHit(); private a = new Vector3(); private goal: WebGoal = { id: '', pos: new Vector3(), radius: 1 };
  private incident: { at: Vector3; live: boolean } | null = null; private incidentT = 35; private last = new Vector3(); private seed = 4242;
  constructor(private phys: PhysicsWorld, private world: WorldStore, private combat: Combat, private graph: RoadGraph, public save: SaveData) { combat.onGoal = () => { this.hits++; if (this.drone) { this.drone.hits++; this.drone.hurt = 1; } }; }
  /** Where a street crew is waiting, if any. */
  get incidentAt(): Vector3 | null { return this.incident?.at ?? null; }
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  get level() { let l = 1; while (l < LEVELS.length && this.save.xp >= LEVELS[l].xp) l++; return l; }
  get objective(): Objective | null { return this.active?.steps[this.step] ?? null; }
  /** Applies level perks to the player and combat systems. */
  perks(p: Player) { const l = this.level; p.maxHealth = 100 + (l >= 2 ? 20 : 0) + (l >= 5 ? 30 : 0); this.combat.damageScale = 1 + (l >= 3 ? 0.15 : 0) + (l >= 6 ? 0.2 : 0); this.combat.fastTether = l >= 4; }

  // --- Campaign state -----------------------------------------------------------------------------------------------
  available(m: Mission) { return unlocked(m.id, this.save.done); }
  /** Next required story mission, or null once the campaign is finished. */
  next(): Mission | null { return missionById(nextStory(this.save.done)); }
  status(id: string): Status { if (this.active?.id === id) return 'active'; if (this.result?.failed && this.result.id === id) return 'failed'; return this.save.done.includes(id) ? 'completed' : unlocked(id, this.save.done) ? 'available' : 'locked'; }
  /** Chooses the destination. A locked or unknown mission is refused. */
  track(t: Track): boolean { if (typeof t === 'string' && !unlocked(t, this.save.done)) return false; this.save.track = t; return true; }
  /** Where the player is being sent: the running objective first, then whatever is tracked. */
  destination(): Destination | null {
    const o = this.objective; if (this.active) { if (!o || o.type === 'feat') return null; const k = this.markers[0]; if (o.type === 'race') return k ? { x: k.pos.x, z: k.pos.z, roof: false, label: o.text, mission: this.active, pos: k.pos } : null; if (k) return { x: k.pos.x, z: k.pos.z, roof: !!o.at.roof, label: o.text, mission: this.active, pos: k.pos }; return o.type === 'defeat' && this.spawned ? null : this.place(o.at, o.text, this.active); }
    const t = this.save.track; if (!t) return null; if (typeof t === 'object') return this.place(t, 'Waypoint', null); const m = missionById(t); return m && this.place(m.start, m.title, m);
  }
  private place(s: Spot, label: string, mission: Mission | null): Destination { return { x: s.x, z: s.z, roof: !!s.roof, label, mission, pos: this.resolve(s) }; }

  start(id: string, p: Player, step = 0): boolean {
    const m = missionById(id); if (!m || !this.available(m)) return false; this.reset(); this.incident = null; this.active = m; this.step = step - 1; this.elapsed = 0; this.result = this.offer = null; this.save.track = m.id; this.events.push({ type: 'start', text: m.title }); this.advance(p); return true;
  }
  /** Switches to another save, leaving nothing behind from the last session. */
  open(save: SaveData) { this.abandon(true); this.incident = null; this.result = this.offer = null; this.near = null; this.line = ''; this.save = save; }
  /** Resumes a failed attempt at the objective where it ended. */
  retry(p: Player) { const r = this.result; return !!r?.failed && this.start(r.id, p, r.step); }
  restart(p: Player) { const id = this.active?.id ?? this.result?.id; return !!id && this.start(id, p); }
  abandon(quiet = false) { if (!this.active) return; this.active = null; this.reset(); if (!quiet) this.events.push({ type: 'fail', text: 'Mission abandoned' }); }
  /** Clears everything that belongs to one attempt and nothing else. */
  private reset() { this.lineT = 0; this.combat.clear(); this.combat.goals = []; this.combat.damageTaken = 1; this.clearStep(); this.markers.length = 0; }
  private clearStep() { this.count = this.wave = this.gate = this.hold = this.hits = this.timer = 0; this.spawned = false; this.timeLeft = null; this.people = []; this.drone = null; this.relay = null; this.brawl = null; this.combat.goals = []; }
  private say(s: string | undefined) { if (s) { this.line = s; this.lineT = 6; } }
  private advance(p: Player) {
    this.step++; this.clearStep(); this.combat.damageTaken = 1; this.last.copy(p.pos); const m = this.active!; if (this.step >= m.steps.length) return this.complete(p); this.say(m.steps[this.step].line); if (this.step) this.events.push({ type: 'step' });
  }
  private complete(p: Player) {
    const m = this.active!, first = !this.save.done.includes(m.id), was = this.level; this.active = null; this.reset(); if (first) { this.save.done.push(m.id); this.gain(m.xp, p, true); }
    const next = nextStory(this.save.done), t = this.save.track; if (!t || t === m.id) this.save.track = next; // Something chosen along the way is kept. this.say(m.outro);
    this.result = { id: m.id, title: m.title, text: this.trialText ?? m.outro, time: this.elapsed, xp: first ? m.xp : 0, perks: LEVELS.slice(was, this.level).map((l) => l.perk), first, next, finale: first && m.id === CAMPAIGN[CAMPAIGN.length - 1], failed: null, step: 0 }; this.trialText = null; this.events.push({ type: 'complete', text: m.title });
  }
  private trialText: string | null = null;
  private fail(why: string) {
    const m = this.active!; this.active = null; const step = this.step; this.reset(); this.result = { id: m.id, title: m.title, text: why, time: this.elapsed, xp: 0, perks: [], first: false, next: m.id, finale: false, failed: why, step }; this.events.push({ type: 'failed', text: why });
  }
  private gain(xp: number, p: Player, quiet = false) { const l = this.level; this.save.xp += xp; if (this.level > l) { this.perks(p); if (!quiet) this.events.push({ type: 'level', text: LEVELS[this.level - 1].perk }); } }
  /** Player went down: restart the current objective, a little gentler each time. */
  onDown() { if (!this.active) { this.incident = null; this.combat.clear(); return; } const k = Math.max(EASE_MIN, this.combat.damageTaken * EASE); this.combat.clear(); this.clearStep(); this.combat.damageTaken = k; this.events.push({ type: 'fail', text: 'Back to the last checkpoint' }); }

  feat(f: Feat, n = 1) { const o = this.objective; if (o?.type === 'feat' && o.feat === f) this.count += n; if (f === 'defeat') this.save.stats.defeated += n; }
  /** World position of a spot once its colliders exist. */
  resolve(s: Spot): Vector3 | null {
    const k = `${s.x},${s.z},${s.roof ? 1 : 0}`, c = this.spots.get(k); if (c) return c; if (!this.world.isSolid(s.x, s.z)) return null; let y = this.world.ground(s.x, s.z) ?? 0; if (s.roof && this.phys.raycast(this.a.set(s.x, 480, s.z), DOWN, 500, this.hit)) y = this.hit.point.y; const v = new Vector3(s.x, y, s.z); this.spots.set(k, v); return v;
  }
  private approx(s: Spot, p: Player) { return this.resolve(s) ?? new Vector3(s.x, p.pos.y, s.z); }

  // --- Placement ----------------------------------------------------------------------------------------------------
  /** Standing room on the same level near `at`, in sight of it. */
  private room(at: Vector3, i: number, n: number, near: number): Vector3 | null {
    for (let t = 0; t < 14; t++) { const a = (i / n) * 6.283 + t * 0.7, r = near + ((t * 1.3) % 6), q = this.a.set(at.x + Math.cos(a) * r, at.y + 3, at.z + Math.sin(a) * r); if (!this.phys.raycast(q, DOWN, 6, this.hit) || Math.abs(this.hit.point.y - at.y) > 1.2 || this.hit.normal.y < 0.8) continue; const s = this.hit.point.clone(); s.y += 0.95; if (!this.phys.overlaps(s) && this.phys.clear(at.clone().setY(at.y + 1), s, 0.3)) return s; } return null;
  }
  /** Returns how many were placed. Zero means the site is not ready, and must never count as a cleared wave. */
  private spawnWave(kinds: EnemyKind[], at: Vector3): number { if (!this.world.isSolid(at.x, at.z)) return 0; let n = 0; kinds.forEach((k, i) => { const s = this.room(at, i, kinds.length, 5); if (s) { this.combat.spawn(k, s); n++; } }); return n; }

  // --- Simulation ---------------------------------------------------------------------------------------------------
  tick(p: Player, inp: InputFrame, dt: number) {
    const s = this.save.stats, moved = Math.min(3, Math.hypot(p.pos.x - this.last.x, p.pos.z - this.last.z)); s.distance += moved; s.time += dt; this.lineT = Math.max(0, this.lineT - dt); this.markers.length = 0; this.near = null; if (p.grounded) { this.feat('move', moved); if (p.state === 'sprint') this.feat('sprint', moved); } this.last.copy(p.pos);
    if (!this.active) return this.roam(p, inp, dt); this.elapsed += dt; const o = this.objective!;
    switch (o.type) {
      case 'feat': if (this.count >= o.count || (o.feat === 'land' && p.grounded)) this.advance(p); break;
      case 'goto': { const t = this.approx(o.at, p); this.beacon(t); if (this.resolve(o.at) && Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < o.radius && (o.anyHeight || Math.abs(p.pos.y - t.y) < 12)) this.advance(p); break; }
      case 'defeat': this.fight(o, p); break;
      case 'web': { const t = this.site(o.at, p); if (!t) break; this.relay = t; this.aimGoal('relay', this.a.copy(t).setY(t.y + 2.6), 1); if (this.hits) this.advance(p); break; }
      case 'drone': this.chase(o, p, dt); break;
      case 'rescue': this.rescue(o, p, inp, dt); break;
      case 'relay': { const t = this.approx(o.at, p); this.relay = this.resolve(o.at); this.markers.push({ pos: t, kind: 'relay', radius: 1.1 }); const on = Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < REACH.relay && Math.abs(p.pos.y - t.y) < 2.5 && inp.held('interact'); this.hold = on ? this.hold + dt : Math.max(0, this.hold - dt * 2); if (this.hold > HOLD.relay) this.advance(p); break; }
      case 'race': this.race(o, p, dt); break;
    }
  }
  private beacon(pos: Vector3) { this.markers.push({ pos, kind: 'beacon', radius: 2.2 }); }
  /** Marks a place and returns it once the player is close enough for things to happen there. */
  private site(s: Spot, p: Player, r = 70): Vector3 | null { const t = this.resolve(s); this.beacon(t ?? this.approx(s, p)); return t && p.pos.distanceTo(t) < r ? t : null; }
  private aimGoal(id: string, pos: Vector3, radius: number) { this.goal.id = id; this.goal.pos.copy(pos); this.goal.radius = radius; this.combat.goals = [this.goal]; }

  private fight(o: Extract<Objective, { type: 'defeat' }>, p: Player) {
    const foes = this.combat.enemies; if (this.active!.steps.some((q) => (q.type === 'web' || q.type === 'relay') && q.at.x === o.at.x && q.at.z === o.at.z)) this.relay = this.resolve(o.at);
    if (!this.spawned) { // A street brawl happens where the player stands; a roof fight at the site.
      const street = !o.at.roof; if (street && !this.brawl && p.grounded && Math.hypot(p.pos.x - o.at.x, p.pos.z - o.at.z) < 70) this.brawl = p.pos.clone().setY(p.pos.y - 0.875);
      const at = street ? this.brawl : this.site(o.at, p); if (street) this.markers.push({ pos: this.approx(o.at, p), kind: 'beacon', radius: 1.5, dim: true }); if (!at) return;
      this.spawned = this.spawnWave(o.waves[this.wave], at) > 0; if (!this.spawned && street) this.brawl = null; if (this.spawned) { if (street || this.wave) foes.forEach((e) => e.alert()); this.events.push({ type: 'wave' }); } return;
    }
    // Nobody has to be hunted down: whoever lands on a lower roof is out of the fight, and the nearest one left is marked when out of reach.
    let left: Enemy | null = null; for (const e of foes) { if (!e.alive) continue; if (e.grounded && e.pos.y < e.home.y - FALLEN) { this.combat.subdue(e); continue; } if (!left || e.pos.distanceTo(p.pos) < left.pos.distanceTo(p.pos)) left = e; }
    if (left) { if (left.pos.distanceTo(p.pos) > 25) this.beacon(left.pos.clone().setY(left.pos.y - 0.95)); return; }
    if (++this.wave >= o.waves.length) this.advance(p); else this.spawned = false;
  }
  private chase(o: Extract<Objective, { type: 'drone' }>, p: Player, dt: number) {
    const t = this.resolve(o.at); if (!t || p.pos.distanceTo(t) > 120) { this.beacon(t ?? this.approx(o.at, p)); this.drone = null; this.combat.goals = []; return; }
    // A slow, steady circle: easy to lead and always coming back.
    this.timer += dt; const a = this.timer * 0.35, d = (this.drone ??= { pos: new Vector3(), prev: new Vector3(), hits: this.hits, hurt: 0 }), fresh = d.pos.lengthSq() === 0; d.prev.copy(d.pos); d.pos.set(t.x + Math.cos(a) * 13, t.y + 6 + Math.sin(this.timer * 1.1) * 0.8, t.z + Math.sin(a) * 13); if (fresh) d.prev.copy(d.pos); d.hurt = Math.max(0, d.hurt - dt * 2);
    this.markers.push({ pos: d.pos, kind: 'drone', radius: 1 }); this.aimGoal('drone', d.pos, 1.1); if (this.hits >= o.hits) this.advance(p);
  }
  private rescue(o: Extract<Objective, { type: 'rescue' }>, p: Player, inp: InputFrame, dt: number) {
    const t = this.resolve(o.at); if (!this.people.length) {
      if (!t || p.pos.distanceTo(t) > 70) { this.beacon(t ?? this.approx(o.at, p)); return; } for (let i = 0; i < o.people; i++) { const s = this.room(t, i, o.people, 6); if (s) this.people.push({ pos: s.setY(s.y - 0.95), yaw: Math.atan2(s.x - t.x, s.z - t.z), hold: 0, safe: false, t: 0 }); }
      if (!this.people.length) { this.beacon(t); return; } this.timeLeft = o.seconds;
    }
    this.timeLeft! -= dt; let near: Person | null = null, nd = Infinity; for (const q of this.people) { if (q.safe) { q.t += dt; continue; } const d = q.pos.distanceTo(p.pos); if (d < nd) { nd = d; near = q; } }
    if (!near) return this.advance(p); this.markers.push({ pos: near.pos, kind: 'person', radius: 0.8 }); for (const q of this.people) if (!q.safe && q !== near) this.markers.push({ pos: q.pos, kind: 'person', radius: 0.8, dim: true });
    near.hold = nd < REACH.person && inp.held('interact') ? near.hold + dt : 0; if (near.hold > HOLD.person) { near.safe = true; this.events.push({ type: 'freed', text: 'Freed' }); } if (this.timeLeft! <= 0) this.fail('Time ran out before everyone was free.');
  }
  private race(o: Extract<Objective, { type: 'race' }>, p: Player, dt: number) {
    const g = routes[o.route].gates; const pos = (i: number) => new Vector3(g[i][0], (this.world.ground(g[i][0], g[i][1]) ?? p.pos.y - g[i][2]) + g[i][2], g[i][1]);
    if (this.gate > 0) this.timer += dt; for (let i = this.gate; i < Math.min(g.length, this.gate + 3); i++) this.markers.push({ pos: pos(i), kind: i === this.gate ? 'gate' : 'gateNext', radius: GATE_R, yaw: g[i][3], dim: i > this.gate + 1 });
    const q = this.markers[0].pos, v = this.a.copy(p.pos).sub(p.prev), l = v.length(), k = l > 0 ? Math.min(1, Math.max(0, q.clone().sub(p.prev).dot(v) / (l * l))) : 0, near = p.prev.clone().addScaledVector(v, k); // Closest approach within the tick: fast passes still count.
    if (Math.hypot(near.x - q.x, near.z - q.z) >= GATE_R + 1 || Math.abs(near.y - q.y) >= GATE_H + 1) return; this.gate++; this.events.push({ type: 'gate' }); if (this.gate < g.length) return;
    const id = this.active!.id, b = this.save.best[id], t = this.timer, best = !b || t < b; if (best) this.save.best[id] = t; this.trialText = `${t.toFixed(2)} s: ${['Gold', 'Silver', 'Bronze'][o.medals.findIndex((x) => t <= x)] ?? 'Finished'}${best ? ', personal best' : ''}`; this.advance(p);
  }

  private roam(p: Player, inp: InputFrame, dt: number) {
    const dest = this.destination(), mine = dest?.mission; if (dest) { const pos = dest.pos ?? new Vector3(dest.x, p.pos.y, dest.z); if (!mine && Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) < 9) this.save.track = null; else this.markers.push({ pos, kind: mine?.kind === 'trial' || mine?.kind === 'training' ? 'side' : mine ? 'beacon' : 'waypoint', radius: 2 }); }
    for (const m of MISSIONS) { if (!this.available(m) || (this.save.done.includes(m.id) && m.kind !== 'trial' && m !== mine)) continue; const d = Math.hypot(m.start.x - p.pos.x, m.start.z - p.pos.z); if (d > 900) continue; const t = this.approx(m.start, p); if (m !== mine) this.markers.push({ pos: t, kind: m.kind === 'story' ? 'beacon' : 'side', radius: 1.1, dim: true }); if (d < 7 && Math.abs(p.pos.y - t.y) < 6 && (!this.near || m === mine)) this.near = m; }
    if (this.near && inp.pressed('interact')) { this.offer = this.near; this.events.push({ type: 'offer' }); return; } this.incidents(p, dt);
  }
  private incidents(p: Player, dt: number) {
    const q = this.incident;
    if (!q) { if (!this.save.done.includes('first-line') || (this.incidentT -= dt) > 0) return; this.incidentT = 6; const l = [...this.graph.roads.values()]; for (let i = 0; i < 12 && l.length; i++) { const r = l[Math.floor(this.rnd() * l.length)]; if (r.len < 40 || r.cls === 0) continue; const c = RoadGraph.at(r, r.len / 2, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z); if (d < 80 || d > 190 || !this.world.isSolid(c.x, c.z) || this.world.surface(c.x, c.z) === Surface.Water) continue; this.incident = { at: new Vector3(c.x, this.world.ground(c.x, c.z) ?? c.y, c.z), live: false }; this.events.push({ type: 'incident', text: 'Undertow crew spotted nearby' }); break; } return; }
    const d = q.at.distanceTo(p.pos), mark = () => this.markers.push({ pos: q.at, kind: 'relay', radius: 1.2, dim: true });
    if (!q.live) { if (d < 75) { const n = this.level, w: EnemyKind[] = n < 3 ? ['grunt', 'grunt'] : n < 5 ? ['grunt', 'grunt', 'striker'] : ['heavy', 'grunt', 'striker']; q.live = this.spawnWave(w, q.at) > 0; } mark(); } else if (!this.combat.enemies.some((e) => e.alive)) { this.gain(35, p); this.incident = null; this.incidentT = 50 + this.rnd() * 50; this.events.push({ type: 'cleared', text: 'Street cleared, 35 XP' }); } else if (d > 60) mark();
    if (d > 420 && this.incident) { this.incident = null; this.combat.clear(); this.incidentT = 30; }
  }

  view(p: Player): ObjectiveView | null {
    const o = this.objective, blank = { progress: '', timer: null, countdown: false };
    if (!this.active || !o) { if (this.near) return { ...blank, mission: this.save.done.includes(this.near.id) ? 'Replay' : 'Mission here', text: this.near.title, hint: 'Press {interact} for the briefing' }; const d = this.destination(); return d && { ...blank, mission: d.mission ? (d.mission === this.next() ? 'Next mission' : 'Tracking') : 'Tracking', text: d.label, hint: '', progress: `${Math.round(Math.hypot(d.x - p.pos.x, d.z - p.pos.z))} m` }; }
    let progress = '', timer: number | null = null; const target = this.markers[0]?.pos;
    if (o.type === 'feat') progress = o.count > 1 && o.feat !== 'move' ? `${Math.min(o.count, Math.floor(this.count))} / ${o.count}` : '';
    else if (o.type === 'defeat' && this.spawned) progress = `${this.combat.enemies.filter((e) => e.alive).length} left${o.waves.length > 1 ? `, wave ${this.wave + 1} of ${o.waves.length}` : ''}`;
    else if (o.type === 'drone' && this.drone) progress = `${Math.min(this.hits, o.hits)} / ${o.hits}`; else if (o.type === 'rescue' && this.people.length) { progress = `${this.people.filter((q) => q.safe).length} / ${this.people.length} free`; timer = Math.max(0, this.timeLeft ?? 0); }
    else if (o.type === 'relay' && this.hold > 0) progress = `${Math.round((this.hold / HOLD.relay) * 100)}%`; else if (o.type === 'race') { progress = `${this.gate} / ${routes[o.route].gates.length}`; timer = this.timer; } else if (target) progress = `${Math.round(target.distanceTo(p.pos))} m`;
    return { mission: this.active.title, text: o.text, hint: o.hint ?? '', progress, timer, countdown: o.type === 'rescue' };
  }
}
