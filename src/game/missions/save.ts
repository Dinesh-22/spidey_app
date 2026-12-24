import { CAMPAIGN, missionById } from './data';

/** A mission id, a place on the map, or nothing. */
export type Track = string | { x: number; z: number } | null;
export interface SaveData { version: 1; /** The one chosen destination. Map, minimap and in-world guidance all read it. */ track: Track; pos: [number, number, number]; yaw: number; hour: number; xp: number; done: string[]; best: Record<string, number>; stats: { defeated: number; captured: number; distance: number; time: number } }
/** Keeps the prefix from the app's former name so existing saves still load. */
const KEY = 'halyard.save';
export const newSave = (): SaveData => ({ version: 1, track: CAMPAIGN[0], pos: [0, 0, 0], yaw: 0, hour: 16.4, xp: 0, done: [], best: {}, stats: { defeated: 0, captured: 0, distance: 0, time: 0 } });
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** The first required mission still to be finished. This list of completed ids is the only record of campaign progress. */
export const nextStory = (done: readonly string[]) => CAMPAIGN.find((id) => !done.includes(id)) ?? null;
export const unlocked = (id: string, done: readonly string[]) => { const m = missionById(id); return !!m && (!m.needs || done.includes(m.needs)); };
/** Saves from before tracking existed, and unusable values, fall back to the next story mission. */
function parseTrack(raw: unknown, done: string[]): Track {
  if (raw === null) return null; if (typeof raw === 'string' && unlocked(raw, done)) return raw;
  if (typeof raw === 'object' && raw) { const { x, z } = raw as Record<string, unknown>; if (num(x) && num(z)) return { x, z }; } return nextStory(done);
}
/** Rejects anything malformed: a corrupt save must never place the player somewhere invalid. */
export function parseSave(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null) return null; const r = raw as Record<string, unknown>, d = newSave(); if (r.version !== 1 || !Array.isArray(r.pos) || r.pos.length !== 3 || !r.pos.every(num) || !num(r.yaw) || !num(r.xp)) return null;
  d.pos = r.pos as [number, number, number]; d.yaw = r.yaw; d.xp = Math.max(0, r.xp); if (num(r.hour)) d.hour = r.hour; if (Array.isArray(r.done)) d.done = [...new Set(r.done.filter((x): x is string => typeof x === 'string'))]; d.track = parseTrack(r.track, d.done);
  if (typeof r.best === 'object' && r.best) for (const [k, v] of Object.entries(r.best)) if (num(v) && v > 0) d.best[k] = v; if (typeof r.stats === 'object' && r.stats) for (const k of Object.keys(d.stats) as (keyof SaveData['stats'])[]) { const v = (r.stats as Record<string, unknown>)[k]; if (num(v)) d.stats[k] = v; } return d;
}
export function loadSave(): SaveData | null { try { return parseSave(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return null; } }
export function writeSave(s: SaveData): boolean { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } }
