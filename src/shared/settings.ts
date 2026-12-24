import { ACTIONS, DEFAULT_BINDINGS, type Bindings } from '@/game/input/actions';

export type Preset = 'low' | 'medium' | 'high' | 'custom';
export interface Graphics { preset: Preset; scale: number; dynamic: boolean; shadows: 0 | 1024 | 2048 | 4096; ao: boolean; bloom: boolean; msaa: 0 | 2 | 4; crowd: number; foliage: number; blur: boolean }
export interface Settings {
  version: 1; bindings: Bindings; sensitivity: number; invertY: boolean; toggleGrapple: boolean; autoWall: boolean; swingAssist: boolean;
  graphics: Graphics; audio: { master: number; effects: number; ambience: number; music: number };
  access: { reducedMotion: boolean; dynamicFov: boolean; roll: boolean; shake: number; contrast: boolean; captions: boolean; minimap: boolean; speed: boolean; hints: boolean };
  hour: number; dayCycle: boolean; weather: 'clear' | 'overcast' | 'rain';
}
export const PRESETS: Record<Exclude<Preset, 'custom'>, Omit<Graphics, 'preset'>> = {
  low: { scale: 0.7, dynamic: true, shadows: 1024, ao: false, bloom: false, msaa: 0, crowd: 0.3, foliage: 0.45, blur: false },
  medium: { scale: 0.85, dynamic: true, shadows: 2048, ao: false, bloom: true, msaa: 2, crowd: 0.65, foliage: 0.75, blur: false },
  high: { scale: 1, dynamic: true, shadows: 4096, ao: true, bloom: true, msaa: 4, crowd: 1, foliage: 1, blur: true },
};
export const defaultSettings = (): Settings => ({
  version: 1, bindings: structuredClone(DEFAULT_BINDINGS), sensitivity: 1, invertY: false, toggleGrapple: false, autoWall: true, swingAssist: true,
  graphics: { preset: 'high', ...PRESETS.high }, audio: { master: 0.8, effects: 0.9, ambience: 0.7, music: 0.35 },
  access: { reducedMotion: false, dynamicFov: true, roll: true, shake: 0.6, contrast: false, captions: false, minimap: true, speed: true, hints: true }, hour: 16.4, dayCycle: false, weather: 'clear',
});

/** Steps the automatic quality governor may take below the chosen preset. Resolution is scaled separately. */
export const MAX_TIER = 2;
export function degrade(g: Graphics, tier: number): Graphics {
  if (tier <= 0) return g; const cap = (n: Graphics['shadows']) => Math.min(g.shadows, n) as Graphics['shadows'];
  if (tier === 1) return { ...g, msaa: 0, ao: false, shadows: cap(2048), crowd: Math.min(g.crowd, 0.65) };
  return { ...g, msaa: 0, ao: false, bloom: false, blur: false, shadows: cap(1024), crowd: Math.min(g.crowd, 0.3), foliage: Math.min(g.foliage, 0.45) };
}
/** True for processor graphics and software renderers, judging by the WebGL renderer string. */
export const isIntegrated = (renderer: string) => /swiftshader|llvmpipe|softpipe/i.test(renderer) || (/intel/i.test(renderer) && !/\barc\b/i.test(renderer) && !/nvidia|geforce/i.test(renderer)) || /radeon(\(tm\))? (vega \d+ )?graphics/i.test(renderer);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** Overlays stored values on defaults, keeping only keys whose type matches. Anything malformed falls back. */
export function mergeSettings(raw: unknown): Settings {
  const d = defaultSettings(); if (!isObj(raw) || raw.version !== 1) return d;
  const over = <T extends object>(base: T, src: unknown): T => { if (!isObj(src)) return base; for (const k of Object.keys(base) as (keyof T)[]) { const v = src[k as string], b = base[k]; if (typeof v === typeof b && !isObj(b) && !Array.isArray(b) && !(typeof v === 'number' && !Number.isFinite(v))) base[k] = v as T[keyof T]; } return base; };
  over(d, raw); over(d.graphics, raw.graphics); over(d.audio, raw.audio); over(d.access, raw.access); const b = raw.bindings;
  if (isObj(b)) for (const a of ACTIONS) { const v = b[a]; if (Array.isArray(v) && v.length && v.every((c) => typeof c === 'string')) d.bindings[a] = v as string[]; }
  if (!['low', 'medium', 'high', 'custom'].includes(d.graphics.preset)) d.graphics.preset = 'high'; if (!['clear', 'overcast', 'rain'].includes(d.weather)) d.weather = 'clear';
  return d;
}
/** Keeps the prefix from the app's former name so existing settings still load. */
const KEY = 'halyard.settings';
export function loadSettings(): Settings { try { return mergeSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return defaultSettings(); } }
export function hasSavedSettings(): boolean { try { return localStorage.getItem(KEY) !== null; } catch { return false; } }
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be unavailable (private mode); settings then last for the session */ } }
