import { lonLatToWorld } from '@/game/world/geo';
import { CAMPAIGN, MISSIONS, type Mission } from '@/game/missions/data';
import type { Director } from '@/game/missions/director';

/** Shared by the map, minimap, list and legend, so one place always looks the same everywhere. */
export type MarkKind = 'objective' | 'next' | 'story' | 'training' | 'trial' | 'incident' | 'locked' | 'done' | 'waypoint';
export interface Mark { key: string; kind: MarkKind; x: number; z: number; label: string; mission: Mission | null; /** The place the player is being sent to. */ target: boolean }

/** 24-unit icon outlines (even-odd fill). Every kind has its own silhouette; colour only repeats it. */
export const ICON: Record<MarkKind, { path: string; color: string; name: string }> = {
  objective: { path: 'M12 0L24 12 12 24 0 12zM12 7L7 12l5 5 5-5z', color: '#ff4661', name: 'Current objective' },
  next: { path: 'M12 0l3.4 8.2 8.6.7-6.6 5.7 2.1 8.6L12 18.4l-7.5 4.8 2.1-8.6L0 8.9l8.6-.7z', color: '#ff4661', name: 'Next story mission' },
  story: { path: 'M12 1l11 11-11 11L1 12z', color: '#ff4661', name: 'Story mission' },
  training: { path: 'M12 2l12 20H0z', color: '#85deff', name: 'Training' },
  trial: { path: 'M9 0h6v3.5H9zM12 4a10 10 0 100 20 10 10 0 000-20zM10.8 8h2.4v5l3.6 3-1.6 1.9-4.4-3.7z', color: '#85deff', name: 'Time trial' },
  incident: { path: 'M8 0h8l-1.5 15h-5zM9 18h6v6H9z', color: '#ffc24a', name: 'Street crew' },
  locked: { path: 'M6 10V7a6 6 0 0112 0v3h2v13H4V10zM9 10h6V7a3 3 0 00-6 0z', color: '#8b9ab8', name: 'Locked' },
  done: { path: 'M12 0a12 12 0 100 24 12 12 0 000-24zM10 18l-6-6 2.3-2.3L10 13.4l7.7-7.7L20 8z', color: '#b6c5df', name: 'Completed' },
  waypoint: { path: 'M12 0a9 9 0 00-9 9c0 6.5 9 15 9 15s9-8.5 9-15a9 9 0 00-9-9zM12 5.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z', color: '#f6f9ff', name: 'Your waypoint' },
};

export function markKind(d: Director, m: Mission): MarkKind {
  const s = d.status(m.id); if (s === 'active') return 'objective'; if (s === 'locked') return 'locked'; if (m === d.next()) return 'next'; if (s === 'completed') return 'done';
  return m.kind;
}
/** Everything worth drawing, the current target last so it lands on top. */
export function marks(d: Director): Mark[] {
  const to = d.destination(), out: Mark[] = [];
  for (const m of MISSIONS) if (d.active !== m) out.push({ key: m.id, kind: markKind(d, m), x: m.start.x, z: m.start.z, label: m.title, mission: m, target: to?.mission === m });
  const q = d.incidentAt; if (q) out.push({ key: 'incident', kind: 'incident', x: q.x, z: q.z, label: 'Street crew', mission: null, target: false });
  if (to && d.active) out.push({ key: d.active.id, kind: 'objective', x: to.x, z: to.z, label: to.label, mission: d.active, target: true });
  else if (to && !to.mission) out.push({ key: 'waypoint', kind: 'waypoint', x: to.x, z: to.z, label: to.label, mission: null, target: true });
  return out.sort((a, b) => Number(a.target) - Number(b.target));
}
export const levelOf = (m: Mission) => CAMPAIGN.indexOf(m.id) + 1;
export const metres = (d: number) => (d < 995 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`);
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A north-up or turned view of the world: centre, metres per pixel, clockwise turn. */
export interface MapView2D { x: number; z: number; mpp: number; rot: number; w: number; h: number }
export function toScreen(v: MapView2D, x: number, z: number): [number, number] {
  const a = (x - v.x) / v.mpp, b = (z - v.z) / v.mpp, c = Math.cos(v.rot), s = Math.sin(v.rot); return [v.w / 2 + a * c - b * s, v.h / 2 + a * s + b * c];
}
export function toWorld(v: MapView2D, px: number, py: number): [number, number] {
  const a = px - v.w / 2, b = py - v.h / 2, c = Math.cos(v.rot), s = Math.sin(v.rot); return [v.x + (a * c + b * s) * v.mpp, v.z + (-a * s + b * c) * v.mpp];
}
/** Minimap scale: wider when fast or high, so the next few seconds of travel stay on it. */
export const miniSpan = (speed: number, height: number) => 280 + 340 * Math.min(1, Math.max(speed / 45, height / 260));

const paths = new Map<MarkKind, Path2D>();
export function drawIcon(c: CanvasRenderingContext2D, kind: MarkKind, x: number, y: number, size: number, ring = false) {
  let p = paths.get(kind); if (!p) paths.set(kind, (p = new Path2D(ICON[kind].path))); const k = size / 24;
  c.save(); c.translate(x, y);
  if (ring) { c.strokeStyle = '#f6f9ff'; c.lineWidth = size * 0.12; c.beginPath(); c.arc(0, 0, size * 0.86, 0, 7); c.stroke(); }
  c.scale(k, k); c.translate(-12, -12); c.lineJoin = 'round'; c.lineWidth = 6; c.strokeStyle = '#060e20'; c.stroke(p); c.fillStyle = ICON[kind].color; c.fill(p, 'evenodd'); c.restore();
}
/** Arrow for the player, pointing along -Z at yaw 0. */
export function drawPlayer(c: CanvasRenderingContext2D, x: number, y: number, turn: number, r: number) {
  c.save(); c.translate(x, y); c.rotate(turn); c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.7, r * 0.8); c.lineTo(0, r * 0.35); c.lineTo(-r * 0.7, r * 0.8); c.closePath(); c.lineJoin = 'round'; c.lineWidth = r * 0.4; c.strokeStyle = '#060e20'; c.stroke(); c.fillStyle = '#f6f9ff'; c.fill(); c.restore();
}

export interface Place { name: string; x: number; z: number; kind: 'district' | 'landmark' | 'water' | 'road'; /** Hidden when zoomed out past this many metres per pixel. */ max: number }
const at = (kind: Place['kind'], max: number, list: [string, number, number][]): Place[] => list.map(([name, lon, lat]) => ({ name, kind, max, ...lonLatToWorld(lon, lat) }));
/** Label positions, placed by hand from public coordinates. */
export const PLACES: Place[] = [
  ...at('district', 40, [['Manhattan', -73.972, 40.778], ['Brooklyn', -73.95, 40.65], ['Queens', -73.82, 40.71], ['The Bronx', -73.87, 40.85], ['Staten Island', -74.15, 40.58]]),
  ...at('district', 11, [['Midtown', -73.981, 40.7545], ['Hell’s Kitchen', -73.9925, 40.763], ['Chelsea', -74.0015, 40.7465], ['Garment District', -73.991, 40.753], ['Murray Hill', -73.978, 40.748], ['Upper West Side', -73.976, 40.787], ['Upper East Side', -73.957, 40.7735], ['Gramercy', -73.984, 40.737], ['Greenwich Village', -74.001, 40.7335], ['East Village', -73.984, 40.727], ['SoHo', -74.002, 40.723], ['Lower East Side', -73.986, 40.715], ['Tribeca', -74.0085, 40.7165], ['Financial District', -74.0095, 40.7075], ['Harlem', -73.945, 40.811], ['Washington Heights', -73.939, 40.842], ['Long Island City', -73.946, 40.746], ['Astoria', -73.923, 40.765], ['Williamsburg', -73.955, 40.713], ['Downtown Brooklyn', -73.986, 40.693], ['Park Slope', -73.98, 40.671]]),
  ...at('landmark', 3.4, [['Times Square', -73.9855, 40.758], ['Bryant Park', -73.9832, 40.7536], ['Grand Central', -73.9772, 40.7527], ['Penn Station', -73.9935, 40.7506], ['Empire State Building', -73.9857, 40.7484], ['Rockefeller Center', -73.9787, 40.7587], ['Bus Terminal', -73.9903, 40.7569], ['Columbus Circle', -73.9819, 40.7681], ['United Nations', -73.968, 40.7489], ['Union Square', -73.9903, 40.7359], ['Washington Square', -73.9973, 40.7308], ['City Hall', -74.006, 40.7128], ['Battery Park', -74.017, 40.7033]]),
  ...at('landmark', 11, [['Central Park', -73.9665, 40.7825], ['Brooklyn Bridge', -73.9969, 40.7061], ['Prospect Park', -73.969, 40.6602], ['Roosevelt Island', -73.9495, 40.762]]),
  ...at('water', 22, [['Hudson River', -74.013, 40.765], ['East River', -73.9655, 40.7365], ['Upper Bay', -74.04, 40.67]]),
  ...at('road', 2.6, [['Broadway', -73.9868, 40.7549], ['Fifth Avenue', -73.9797, 40.7562], ['Madison Avenue', -73.9763, 40.7577], ['Park Avenue', -73.9738, 40.7568], ['Lexington Avenue', -73.9727, 40.7549], ['Sixth Avenue', -73.9832, 40.7568], ['Seventh Avenue', -73.9882, 40.7535], ['Eighth Avenue', -73.9893, 40.7583], ['Ninth Avenue', -73.991, 40.7607], ['Tenth Avenue', -73.9957, 40.7597]]),
];
const STYLE: Record<Place['kind'], { font: string; color: string; tilt: number }> = { district: { font: 'italic 900 15px', color: '#dfe8f8', tilt: 0 }, landmark: { font: '700 12px', color: '#a9e6ff', tilt: 0 }, water: { font: 'italic 500 13px', color: '#7f9fce', tilt: 0 }, road: { font: '600 11px', color: '#c3cde0', tilt: -1.065 } };
/** Draws labels, most important first, skipping any that would touch one already placed. */
export function drawLabels(c: CanvasRenderingContext2D, v: MapView2D, dpr: number, family: string, taken: [number, number, number, number][] = []) {
  const mpp = v.mpp * dpr; c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  for (const kind of ['district', 'landmark', 'water', 'road'] as const) {
    const s = STYLE[kind], px = Number(/(\d+)px/.exec(s.font)![1]) * dpr; c.font = `${s.font.replace(/\d+px/, `${px}px`)} ${family}`;
    for (const p of PLACES) {
      if (p.kind !== kind || mpp > p.max || (p.max === 40 && mpp < 11)) continue; const [x, y] = toScreen(v, p.x, p.z); if (x < 0 || y < 0 || x > v.w || y > v.h) continue;
      const text = kind === 'district' ? p.name.toUpperCase() : p.name, w = c.measureText(text).width / 2 + 4 * dpr, tall = s.tilt ? w * 0.88 : px * 0.7, wide = s.tilt ? w * 0.5 : w; if (taken.some((t) => Math.abs(t[0] - x) < t[2] + wide && Math.abs(t[1] - y) < t[3] + tall)) continue; taken.push([x, y, wide, tall]);
      c.save(); c.translate(x, y); c.rotate(s.tilt); c.lineWidth = 3.5 * dpr; c.strokeStyle = '#0a1426'; c.strokeText(text, 0, 0); c.fillStyle = s.color; c.fillText(text, 0, 0); c.restore();
    }
  } c.restore();
}
