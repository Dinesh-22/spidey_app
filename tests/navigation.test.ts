import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Combat } from '@/game/combat/combat';
import { Director } from '@/game/missions/director';
import { CAMPAIGN, missionById } from '@/game/missions/data';
import { newSave } from '@/game/missions/save';
import { initPhysics } from '@/game/physics/physics';
import { RoadGraph } from '@/game/world/roads';
import { DEFAULT_BINDINGS } from '@/game/input/actions';
import { ICON, marks, miniSpan, toScreen, toWorld } from '@/ui/navigation';
import { keyFor } from '@/ui/keys';
import { avenue } from './city';

beforeAll(() => initPhysics());
const make = async (done: string[] = []) => { const w = await avenue(new Vector3(0, 1, 0)); return new Director(w.phys, w.world, new Combat(w.phys, w.world), new RoadGraph(), { ...newSave(), done }); };

describe('navigation', () => {
  it('converts map points both ways, turned or not', () => { for (const rot of [0, 0.7, -2]) { const v = { x: 120, z: -40, mpp: 1.7, rot, w: 300, h: 200 }, [px, py] = toScreen(v, 33, 250), [x, z] = toWorld(v, px, py); expect(x).toBeCloseTo(33); expect(z).toBeCloseTo(250); } });
  it('is north up, east right', () => { const v = { x: 0, z: 0, mpp: 1, rot: 0, w: 100, h: 100 }; expect(toScreen(v, 10, 0)).toEqual([60, 50]); expect(toScreen(v, 0, -10)).toEqual([50, 40]); });
  it('puts what is ahead at the top of the turning minimap', () => { const yaw = 0.9, v = { x: 5, z: 5, mpp: 1, rot: yaw, w: 100, h: 100 }, [x, y] = toScreen(v, 5 - Math.sin(yaw) * 20, 5 - Math.cos(yaw) * 20); expect(x).toBeCloseTo(50); expect(y).toBeCloseTo(30); });
  it('gives every kind of mark its own shape and name', () => { const l = Object.values(ICON); expect(new Set(l.map((i) => i.path)).size).toBe(l.length); expect(new Set(l.map((i) => i.name)).size).toBe(l.length); });
  it('marks next, locked, completed and optional missions apart', async () => { const k = new Map(marks(await make(['first-line'])).map((m) => [m.key, m.kind])); expect(k.get('first-line')).toBe('done'); expect(k.get('dead-air')).toBe('next'); expect(k.get('terminal')).toBe('locked'); expect(k.get('avenue')).toBe('trial'); expect(k.get('advanced-lines')).toBe('training'); });
  it('shows one target, following every change of destination', async () => {
    const d = await make(['first-line']), t = () => marks(d).filter((m) => m.target).map((m) => m.key); d.track('dead-air'); expect(t()).toEqual(['dead-air']); d.track({ x: 9, z: 9 }); expect(t()).toEqual(['waypoint']); expect(marks(d).at(-1)).toMatchObject({ x: d.destination()!.x, z: d.destination()!.z }); d.track(null); expect(t()).toEqual([]);
  });
  it('widens the minimap with speed and height, within limits', () => { expect(miniSpan(0, 0)).toBeLessThan(miniSpan(30, 0)); expect(miniSpan(0, 200)).toBeGreaterThan(miniSpan(0, 0)); expect(miniSpan(500, 9000)).toBe(miniSpan(45, 0)); });
  it('teaches shooting with the bound keyboard key', () => { expect(keyFor('shoot', DEFAULT_BINDINGS)).toBe('B'); expect(keyFor('shoot', { ...DEFAULT_BINDINGS, shoot: ['KeyP', 'Mouse1'] })).toBe('P'); expect(keyFor('shoot', { ...DEFAULT_BINDINGS, shoot: ['Mouse3', 'KeyL'] })).toBe('L'); });
  it('every campaign mission teaches with a briefing', () => { for (const id of CAMPAIGN) { const m = missionById(id)!; expect(m.brief && m.risk && m.outro).toBeTruthy(); expect(m.steps.every((s) => s.text)).toBe(true); } });
});
