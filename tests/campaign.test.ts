import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Combat } from '@/game/combat/combat';
import type { Action } from '@/game/input/actions';
import { makeFrame } from '@/game/input/buffer';
import { CAMPAIGN, MISSIONS, type Mission } from '@/game/missions/data';
import { Director } from '@/game/missions/director';
import { newSave, parseSave, type SaveData } from '@/game/missions/save';
import { initPhysics } from '@/game/physics/physics';
import { RoadGraph } from '@/game/world/roads';
import { avenue } from './city';

beforeAll(() => initPhysics());
const old = (done: string[], xp = 0) => parseSave({ version: 1, pos: [0, 0, 0], yaw: 0, hour: 16, xp, done, best: { avenue: 61.2 }, stats: { defeated: 3, captured: 1, distance: 9, time: 9 } })!;
async function game(save: SaveData = newSave()) {
  const w = await avenue(new Vector3(0, 1, 0)), c = new Combat(w.phys, w.world), d = new Director(w.phys, w.world, c, new RoadGraph(), save);
  // The director is ticked on its own here, so the player is stood on the road by hand.
  w.player.state = 'ground';
  const step = (n = 1, held: Action[] = [], pressed: Action[] = []) => { for (let i = 0; i < n; i++) d.tick(w.player, makeFrame(held, i ? [] : pressed), 1 / 60); };
  /** Clears every objective through the same signals the game sends. */
  const finish = (id: string) => {
    expect(d.start(id, w.player)).toBe(true); for (let i = 0; i < 4000 && d.active; i++) {
      const o = d.objective!; if (o.type === 'feat') d.feat(o.feat, o.count); else if (o.type === 'race') { const m = d.markers[0]; if (m) { w.player.prev.copy(m.pos); w.player.pos.copy(m.pos); } }
      else { const g = c.goals[0], who = d.people.find((q) => !q.safe); const t = who?.pos ?? d.markers[0]?.pos; if (t) { w.player.pos.copy(t).setY(t.y + 0.9); w.player.prev.copy(w.player.pos); } if (g) c.onGoal?.(g.id); for (const e of c.enemies) if (e.alive) e.capture(); }
      step(1, ['interact']);
    } return !d.active;
  };
  return { ...w, c, d, step, finish };
}
/** Puts every mission on the synthetic avenue so objectives resolve without the real city. */
const local = (m: Mission) => { for (const o of m.steps) if ('at' in o) o.at = { x: 0, z: o.at.z % 7 }; };
beforeAll(() => MISSIONS.filter((m) => m.kind !== 'trial').forEach(local));

describe('campaign', () => {
  it('is First Line, Dead Air, Terminal Velocity, Load-Bearing, Undertow, each needing the one before', () => {
    expect(CAMPAIGN).toEqual(['first-line', 'dead-air', 'terminal', 'load-bearing', 'undertow']); CAMPAIGN.forEach((id, i) => expect(MISSIONS.find((m) => m.id === id)!.needs).toBe(i ? CAMPAIGN[i - 1] : undefined));
  });
  it('plays through all five levels, unlocking one at a time', async () => {
    const g = await game(); for (const [i, id] of CAMPAIGN.entries()) {
      expect(g.d.next()?.id).toBe(id); for (const later of CAMPAIGN.slice(i + 1)) { expect(g.d.status(later)).toBe('locked'); expect(g.d.start(later, g.player)).toBe(false); }
      expect(g.finish(id)).toBe(true); expect(g.d.status(id)).toBe('completed'); expect(g.d.result).toMatchObject({ id, first: true, next: CAMPAIGN[i + 1] ?? null, finale: i === 4 });
    } expect(g.d.next()).toBeNull();
  });
  it('pays the first completion once; a replay pays nothing and unlocks nothing', async () => {
    const g = await game(), xp = MISSIONS.find((m) => m.id === 'first-line')!.xp; g.finish('first-line'); expect(g.d.save.xp).toBe(xp); g.finish('first-line'); expect(g.d.save.xp).toBe(xp); expect(g.d.result).toMatchObject({ first: false, xp: 0 }); expect(g.d.save.done).toEqual(['first-line']);
  });
  it('landing counts when the player is already standing', async () => { const g = await game(); g.d.start('first-line', g.player, MISSIONS[0].steps.findIndex((o) => o.type === 'feat' && o.feat === 'land')); const at = g.d.step; g.step(5); expect(g.d.step).toBeGreaterThan(at); });
  it('optional activities and XP never open a story level', async () => { const g = await game(old(['first-line', 'avenue', 'crosstown', 'garment', 'advanced-lines'], 99999)); expect(g.d.status('dead-air')).toBe('available'); expect(g.d.status('terminal')).toBe('locked'); });
  it('abandoning keeps progress and leaves the mission available', async () => { const g = await game(old(['first-line'], 120)); g.d.start('dead-air', g.player); g.step(3); g.d.abandon(); expect(g.d.status('dead-air')).toBe('available'); expect(g.d.save.xp).toBe(120); expect(g.c.enemies.length).toBe(0); expect(g.c.goals.length).toBe(0); });
  it('running out of time fails the mission; retry resumes at that objective with a fresh clock', async () => {
    const g = await game(old(['first-line', 'dead-air', 'terminal'], 560)); g.d.start('load-bearing', g.player); for (let i = 0; i < 4000 && g.d.objective?.type !== 'rescue'; i++) { const t = g.d.markers[0]?.pos; if (t) g.player.pos.copy(t).setY(t.y + 0.9); if (g.c.goals[0]) g.c.onGoal?.(g.c.goals[0].id); for (const e of g.c.enemies) if (e.alive) e.capture(); g.step(); }
    const at = g.d.step; g.player.pos.y += 60; g.step(60 * 400); expect(g.d.active).toBeNull(); expect(g.d.status('load-bearing')).toBe('failed'); expect(g.d.result?.failed).toBeTruthy(); expect(g.d.save.done).not.toContain('load-bearing');
    expect(g.d.retry(g.player)).toBe(true); expect(g.d.step).toBe(at); g.step(); expect(g.d.timeLeft).toBeGreaterThan(60); expect(g.d.people.every((q) => !q.safe)).toBe(true); expect(g.d.save.xp).toBe(560);
  });
  it('a knockdown restarts the objective and eases the damage taken', async () => { const g = await game(old(['first-line'])); g.d.start('dead-air', g.player); const s = g.d.step; g.d.onDown(); expect(g.d.step).toBe(s); expect(g.d.active?.id).toBe('dead-air'); expect(g.c.damageTaken).toBeLessThan(1); g.d.start('dead-air', g.player); expect(g.c.damageTaken).toBe(1); });
  it('an enemy knocked off the roof is out of the fight, so the wave can still be cleared', async () => {
    const g = await game(old(['first-line'])), i = MISSIONS.find((m) => m.id === 'dead-air')!.steps.findIndex((o) => o.type === 'defeat'); g.d.start('dead-air', g.player, i); g.step(5); const foes = g.c.enemies; expect(foes.length).toBeGreaterThan(0); const at = g.d.step;
    for (const e of foes) { e.home.y = e.pos.y + 18; e.grounded = true; } g.step(400); expect(foes.every((e) => !e.alive)).toBe(true); expect(g.d.step > at || g.d.view(g.player)!.progress.includes('wave 2')).toBe(true);
  });
  it('an enemy that has wandered out of reach is marked', async () => {
    const g = await game(old(['first-line'])), i = MISSIONS.find((m) => m.id === 'dead-air')!.steps.findIndex((o) => o.type === 'defeat'); g.d.start('dead-air', g.player, i); g.step(5); expect(g.c.enemies.length).toBeGreaterThan(0);
    for (const e of g.c.enemies) e.pos.x += 40; g.step(1); expect(g.d.destination()?.pos?.distanceTo(g.c.enemies[0].pos)).toBeLessThan(12);
  });
  it('keeps the relay mast standing during the fight around it', async () => { const g = await game(old(['first-line'])), m = MISSIONS.find((q) => q.id === 'dead-air')!, i = m.steps.findIndex((o, k) => o.type === 'defeat' && m.steps[k - 1]?.type === 'web'); expect(i).toBeGreaterThan(0); g.d.start('dead-air', g.player, i); g.step(3); expect(g.d.relay).not.toBeNull(); });
});

describe('tracking and saves', () => {
  it('a destination chosen during a mission survives finishing it', async () => { const g = await game(); g.d.start('first-line', g.player); g.d.track({ x: 40, z: 60 }); while (g.d.active) { const o = g.d.objective!; if (o.type === 'feat') g.d.feat(o.feat, o.count); else { const t = g.d.markers[0]?.pos; if (t) g.player.pos.copy(t).setY(t.y + 0.9); for (const e of g.c.enemies) if (e.alive) e.capture(); if (g.c.goals[0]) g.c.onGoal?.(g.c.goals[0].id); } g.step(1, ['interact']); } expect(g.d.save.track).toEqual({ x: 40, z: 60 }); });
  it('opening a save forgets the last session: no failed result, no street crew left to pay out', async () => {
    const g = await game(old(['first-line', 'dead-air', 'terminal'], 560)); Object.assign(g.d, { incident: { at: g.player.pos.clone(), live: true } }); g.d.result = { id: 'load-bearing', title: '', text: '', time: 0, xp: 0, perks: [], first: false, next: null, finale: false, failed: 'late', step: 3 };
    g.d.open(newSave()); expect(g.d.status('load-bearing')).toBe('locked'); g.step(2); expect(g.d.save.xp).toBe(0);
  });
  it('a finished mission points at the next one, and free roam clears it', async () => { const g = await game(); g.finish('first-line'); expect(g.d.save.track).toBe('dead-air'); expect(g.d.destination()).toMatchObject({ x: MISSIONS.find((m) => m.id === 'dead-air')!.start.x, mission: { id: 'dead-air' } }); g.d.track(null); expect(g.d.destination()).toBeNull(); });
  it('old saves resume at the next unlocked mission and keep everything else', () => { const s = old(['first-line', 'dead-air', 'avenue'], 400); expect(s.track).toBe('terminal'); expect(s.xp).toBe(400); expect(s.best).toEqual({ avenue: 61.2 }); expect(s.stats.defeated).toBe(3); expect(old([...CAMPAIGN]).track).toBeNull(); });
  it('tracking survives a save and reload; a cleared destination stays cleared', () => { const s = { ...newSave(), done: ['first-line'] }, trip = (x: SaveData) => parseSave(JSON.parse(JSON.stringify(x)))!; expect(trip({ ...s, track: { x: 5, z: -9 } }).track).toEqual({ x: 5, z: -9 }); expect(trip({ ...s, track: 'avenue' }).track).toBe('avenue'); expect(trip({ ...s, track: null }).track).toBeNull(); });
  it('rejects a track that is locked, unknown or malformed', () => { for (const track of ['undertow', 'nope', 7, { x: 'a', z: 1 }]) expect(parseSave({ ...newSave(), done: ['first-line'], track })!.track).toBe('dead-air'); });
  it('duplicate completions in a save collapse to one', () => expect(old(['first-line', 'first-line']).done).toEqual(['first-line']));
  it('locked missions cannot be tracked', async () => { const g = await game(); expect(g.d.track('undertow')).toBe(false); expect(g.d.save.track).not.toBe('undertow'); });
  it('while a mission runs its objective is the destination, then tracking returns', async () => { const g = await game(old(['first-line'])); g.d.track({ x: 50, z: 50 }); g.d.start('dead-air', g.player); g.step(); expect(g.d.destination()).toMatchObject({ x: 0, mission: { id: 'dead-air' } }); g.d.abandon(); expect(g.d.destination()?.mission?.id).toBe('dead-air'); });
  it('reaching a waypoint clears it', async () => { const g = await game(old(['first-line'])); g.d.track({ x: g.player.pos.x + 2, z: g.player.pos.z }); g.step(); expect(g.d.destination()).toBeNull(); });
});
