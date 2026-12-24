import { Vector3 } from 'three';
import type { Player } from '../character/player';
import type { Combat } from '../combat/combat';
import type { EnemyKind } from '../combat/data';
import type { InputFrame } from '../input/buffer';
import { newHit, type PhysicsWorld } from '../physics/physics';
import type { Marker } from '../render/fx';
import { RoadGraph } from '../world/roads';
import { Surface, type WorldStore } from '../world/store';
import { LEVELS, MISSIONS, routes, type Feat, type Mission, type Objective, type Spot } from './data';
import type { SaveData } from './save';

export type DirectorEvent = { type: 'start' | 'step' | 'gate' | 'complete' | 'fail' | 'level' | 'wave' | 'incident'; text?: string };
export interface ObjectiveView { mission: string; text: string; hint: string; progress: string; timer: number | null; target: Vector3 | null }
const DOWN = new Vector3(0, -1, 0), GATE_R = 8.5, /** Gates are tall ovals: swing arcs vary far more in height than in line. */ GATE_H = 15;

/** Missions, trials, street incidents and progression. Advances on simulation ticks. */
export class Director {
  active: Mission | null = null; step = 0; markers: Marker[] = []; readonly events: DirectorEvent[] = []; line = ''; lineT = 0; waypoint: Spot | null = null; near: Mission | null = null; timer = 0;
  private count = 0; private wave = 0; private spawned = false; private gate = 0; private hold = 0; private spots = new Map<string, Vector3>(); private hit = newHit(); private a = new Vector3(); private incident: { at: Vector3; live: boolean } | null = null; private incidentT = 35; private last = new Vector3(); private back = new Vector3(); private seed = 4242;
  constructor(private phys: PhysicsWorld, private world: WorldStore, private combat: Combat, private graph: RoadGraph, public save: SaveData) {}
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  get level() { let l = 1; while (l < LEVELS.length && this.save.xp >= LEVELS[l].xp) l++; return l; }
  available(m: Mission) { return !m.needs || this.save.done.includes(m.needs); }
  get objective(): Objective | null { return this.active?.steps[this.step] ?? null; }
  /** Applies level perks to the player and combat systems. */
  perks(p: Player) { const l = this.level; p.maxHealth = 100 + (l >= 2 ? 20 : 0) + (l >= 5 ? 30 : 0); this.combat.damageScale = 1 + (l >= 3 ? 0.15 : 0) + (l >= 6 ? 0.2 : 0); this.combat.fastTether = l >= 4; }

  start(id: string, p: Player) { const m = MISSIONS.find((x) => x.id === id); if (!m || !this.available(m)) return false; this.abandon(true); this.incident = null; this.waypoint = null; this.combat.clear(); this.active = m; this.step = -1; this.back.copy(p.pos); this.events.push({ type: 'start', text: m.title }); this.next(p); return true; }
  setWaypoint(s: Spot | null) { this.waypoint = s; }
  abandon(quiet = false) { if (!this.active) return; this.active = null; this.combat.clear(); if (!quiet) this.events.push({ type: 'fail', text: 'Activity abandoned' }); }
  private say(s: string | undefined) { if (s) { this.line = s; this.lineT = 6; } }
  private next(p: Player) {
    this.step++; this.count = 0; this.wave = 0; this.spawned = false; this.gate = 0; this.hold = 0; this.timer = 0; const m = this.active!; this.last.copy(p.pos);
    if (this.step >= m.steps.length) return this.complete(p); this.say(m.lines?.[this.step]); if (this.step) this.events.push({ type: 'step' });
  }
  private complete(p: Player) {
    const m = this.active!; this.active = null; const first = !this.save.done.includes(m.id); if (first) this.save.done.push(m.id); this.gain(first ? m.xp : Math.round(m.xp * 0.25), p); this.say(m.outro); this.events.push({ type: 'complete', text: m.title });
  }
  private gain(xp: number, p: Player) { const l = this.level; this.save.xp += xp; if (this.level > l) { this.perks(p); this.events.push({ type: 'level', text: LEVELS[this.level - 1].perk }); } }
  /** Player went down: restart the current objective rather than the whole mission. */
  onDown() { if (!this.active) { this.incident = null; this.combat.clear(); return; } this.combat.clear(); this.spawned = false; this.wave = 0; this.gate = 0; this.timer = 0; this.hold = 0; this.events.push({ type: 'fail', text: 'Back to the last checkpoint' }); }

  feat(f: Feat, n = 1) { const o = this.objective; if (o?.type === 'feat' && o.feat === f) this.count += n; if (f === 'defeat') this.save.stats.defeated += n; }
  /** World position of a spot once its colliders exist. */
  resolve(s: Spot): Vector3 | null {
    const k = `${s.x},${s.z},${s.roof ? 1 : 0}`, c = this.spots.get(k); if (c) return c; if (!this.world.isSolid(s.x, s.z)) return null; const g = this.world.ground(s.x, s.z) ?? 0; let y = g; if (s.roof && this.phys.raycast(this.a.set(s.x, 480, s.z), DOWN, 500, this.hit)) y = this.hit.point.y; const v = new Vector3(s.x, y, s.z); this.spots.set(k, v); return v;
  }
  private approx(s: Spot, p: Player) { return this.resolve(s) ?? this.a.set(s.x, p.pos.y, s.z).clone(); }

  /** Returns how many were placed. Zero means the site is not ready, and must never count as a cleared wave. */
  private spawnWave(kinds: EnemyKind[], at: Vector3): number {
    if (!this.world.isSolid(at.x, at.z)) return 0; const n0 = this.combat.enemies.length;
    kinds.forEach((k, i) => { for (let t = 0; t < 14; t++) { const a = (i / kinds.length) * 6.283 + t * 0.7, r = 5 + ((t * 1.3) % 6), q = this.a.set(at.x + Math.cos(a) * r, at.y + 3, at.z + Math.sin(a) * r); if (!this.phys.raycast(q, DOWN, 6, this.hit) || Math.abs(this.hit.point.y - at.y) > 1.2 || this.hit.normal.y < 0.8) continue; const s = this.hit.point.clone(); s.y += 0.95; if (this.phys.overlaps(s) || !this.phys.clear(at.clone().setY(at.y + 1), s, 0.3)) continue; this.combat.spawn(k, s); return; } }); return this.combat.enemies.length - n0;
  }

  tick(p: Player, inp: InputFrame, dt: number) {
    const s = this.save.stats, moved = Math.min(3, Math.hypot(p.pos.x - this.last.x, p.pos.z - this.last.z)); s.distance += moved; s.time += dt; this.lineT = Math.max(0, this.lineT - dt); this.markers.length = 0; this.near = null; if (p.grounded) { this.feat('move', moved); if (p.state === 'sprint') this.feat('sprint', moved); } this.last.copy(p.pos);
    if (!this.active) return this.roam(p, inp, dt); const o = this.objective!;
    switch (o.type) {
      case 'feat': if (this.count >= o.count) this.next(p); break;
      case 'goto': { const t = this.approx(o.at, p); this.markers.push({ pos: t, kind: 'beacon', radius: 2.2 }); if (this.resolve(o.at) && Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < o.radius && Math.abs(p.pos.y - t.y) < 9) this.next(p); break; }
      case 'defeat': {
        // Street brawls in training happen where the player is, not back at the start.
        const t = this.active.kind === 'training' ? (this.spots.get('here') ?? null) : this.resolve(o.at); if (!this.spawned) { if (this.active.kind === 'training') { if (!p.grounded) { this.markers.push({ pos: this.approx(o.at, p), kind: 'beacon', radius: 1.5, dim: true }); break; } this.spots.set('here', p.pos.clone().setY(p.pos.y - 0.875)); this.spawned = this.spawnWave(o.waves[0], this.spots.get('here')!) > 0; this.combat.enemies.forEach((e) => e.alert()); break; } if (t) { this.markers.push({ pos: t, kind: 'beacon', radius: 2.2 }); if (p.pos.distanceTo(t) < 70) { this.spawned = this.spawnWave(o.waves[this.wave], t) > 0; if (this.spawned) this.events.push({ type: 'wave' }); } } else this.markers.push({ pos: this.approx(o.at, p), kind: 'beacon', radius: 2.2 }); break; }
        if (!this.combat.enemies.some((e) => e.alive)) { if (++this.wave >= o.waves.length) this.next(p); else { this.spawned = this.spawnWave(o.waves[this.wave], t ?? p.pos) > 0; this.combat.enemies.forEach((e) => e.alert()); this.events.push({ type: 'wave' }); this.say(this.active.lines?.[this.step + this.wave]); } } else if (t && p.pos.distanceTo(t) > 60) this.markers.push({ pos: t, kind: 'beacon', radius: 2.2 }); break;
      }
      case 'relay': { const t = this.approx(o.at, p); this.markers.push({ pos: t, kind: 'relay', radius: 1.1 }); const on = Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 3.4 && Math.abs(p.pos.y - t.y) < 2.5 && inp.held('interact'); this.hold = on ? this.hold + dt : Math.max(0, this.hold - dt * 2); if (this.hold > 1.6) this.next(p); break; }
      case 'race': this.race(o, p, dt); break;
    }
  }
  private race(o: Extract<Objective, { type: 'race' }>, p: Player, dt: number) {
    const g = routes[o.route].gates; const pos = (i: number) => new Vector3(g[i][0], (this.world.ground(g[i][0], g[i][1]) ?? p.pos.y - g[i][2]) + g[i][2], g[i][1]);
    if (this.gate > 0) this.timer += dt; for (let i = this.gate; i < Math.min(g.length, this.gate + 3); i++) this.markers.push({ pos: pos(i), kind: i === this.gate ? 'gate' : 'gateNext', radius: GATE_R, yaw: g[i][3], dim: i > this.gate + 1 });
    const q = this.markers[0].pos, v = this.a.copy(p.pos).sub(p.prev), l = v.length(), k = l > 0 ? Math.min(1, Math.max(0, q.clone().sub(p.prev).dot(v) / (l * l))) : 0, near = p.prev.clone().addScaledVector(v, k); // Closest approach within the tick: fast passes still count.
    if (Math.hypot(near.x - q.x, near.z - q.z) < GATE_R + 1 && Math.abs(near.y - q.y) < GATE_H + 1) { this.gate++; this.events.push({ type: 'gate' }); if (this.gate >= g.length) { const id = this.active!.id, b = this.save.best[id], t = this.timer; if (!b || t < b) this.save.best[id] = t; const medal = o.medals.findIndex((x) => t <= x); this.active!.outro = `${t.toFixed(2)} s: ${['gold', 'silver', 'bronze'][medal] ?? 'finished'}${!b || t < b ? ', personal best' : ''}`; this.next(p); } }
  }
  private roam(p: Player, inp: InputFrame, dt: number) {
    for (const m of MISSIONS) { if (this.save.done.includes(m.id) && m.kind !== 'trial') continue; if (!this.available(m)) continue; const d = Math.hypot(m.start.x - p.pos.x, m.start.z - p.pos.z); if (d > 900) continue; const t = this.approx(m.start, p); this.markers.push({ pos: t, kind: 'beacon', radius: 1.3, dim: this.save.done.includes(m.id) }); if (d < 5 && Math.abs(p.pos.y - t.y) < 4) { this.near = m; if (inp.pressed('interact')) this.start(m.id, p); } }
    if (this.waypoint) { const t = this.approx(this.waypoint, p); if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 9) this.waypoint = null; else this.markers.unshift({ pos: t, kind: 'beacon', radius: 2.4 }); }
    if (this.active) return; const q = this.incident;
    if (!q) { if (!this.save.done.includes('first-line') || (this.incidentT -= dt) > 0) return; this.incidentT = 6; const l = [...this.graph.roads.values()]; for (let i = 0; i < 12 && l.length; i++) { const r = l[Math.floor(this.rnd() * l.length)]; if (r.len < 40 || r.cls === 0) continue; const c = RoadGraph.at(r, r.len / 2, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z); if (d < 80 || d > 190 || !this.world.isSolid(c.x, c.z) || this.world.surface(c.x, c.z) === Surface.Water) continue; this.incident = { at: new Vector3(c.x, this.world.ground(c.x, c.z) ?? c.y, c.z), live: false }; this.events.push({ type: 'incident', text: 'Undertow crew spotted nearby' }); break; } return; }
    const d = q.at.distanceTo(p.pos); if (!q.live) { if (d < 75) { const n = this.level, w: EnemyKind[] = n < 3 ? ['grunt', 'grunt', 'grunt'] : n < 5 ? ['grunt', 'grunt', 'striker'] : ['heavy', 'grunt', 'striker', 'grunt']; q.live = this.spawnWave(w, q.at) > 0; } this.markers.push({ pos: q.at, kind: 'relay', radius: 1.2 }); } else if (!this.combat.enemies.some((e) => e.alive)) { this.gain(35, p); this.incident = null; this.incidentT = 50 + this.rnd() * 50; this.events.push({ type: 'complete', text: 'Street cleared' }); } else if (d > 60) this.markers.push({ pos: q.at, kind: 'relay', radius: 1.2 });
    if (d > 420 && this.incident) { this.incident = null; this.combat.clear(); this.incidentT = 30; }
  }
  view(p: Player): ObjectiveView | null {
    const o = this.objective; if (!this.active || !o) return this.near ? { mission: this.near.title, text: this.near.brief, hint: 'Press {interact} to begin', progress: '', timer: null, target: null } : this.waypoint ? { mission: 'Waypoint', text: 'Head for the marker', hint: '', progress: `${Math.round(Math.hypot(this.waypoint.x - p.pos.x, this.waypoint.z - p.pos.z))} m`, timer: null, target: this.markers[0]?.pos ?? null } : null; let progress = '', timer: number | null = null; const target = this.markers[0]?.pos ?? null;
    if (o.type === 'feat') progress = o.count > 1 ? `${Math.min(o.count, Math.floor(this.count))} / ${o.count}` : ''; else if (o.type === 'defeat') { const n = this.combat.enemies.filter((e) => e.alive).length; progress = this.spawned ? `${n} left${o.waves.length > 1 ? `, wave ${this.wave + 1} of ${o.waves.length}` : ''}` : ''; } else if (o.type === 'relay') progress = this.hold > 0 ? `${Math.round((this.hold / 1.6) * 100)}%` : ''; else if (o.type === 'race') { progress = `${this.gate} / ${routes[o.route].gates.length}`; timer = this.timer; } else if (target) progress = `${Math.round(target.distanceTo(p.pos))} m`;
    return { mission: this.active.title, text: o.text, hint: o.hint ?? '', progress, timer, target };
  }
}
