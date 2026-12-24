import type { EnemyKind } from '../combat/data';
import routes from './routes.json';

/** What the objective tracker can count. Emitted by the runtime from player and combat events. */
export type Feat = 'move' | 'look' | 'sprint' | 'jump' | 'charged' | 'attach' | 'release' | 'land' | 'transfer' | 'boost' | 'zip' | 'wall' | 'walljump' | 'dive' | 'glide' | 'perch' | 'trick' | 'hit' | 'launch' | 'dodge' | 'tether' | 'defeat' | 'shoot';
export interface Spot { x: number; z: number; /** Roof spots resolve to the highest surface, street spots to the pavement. */ roof?: boolean }
interface Base { text: string; hint?: string; /** Radio line spoken when the objective starts. */ line?: string }
/** Hints may hold `{action}` for a key cap, `{hold:action}` and `{let-go:action}` for wording that follows the hold/toggle setting. */
export type Objective = Base & (
  | { type: 'feat'; feat: Feat; count: number }
  | { type: 'goto'; at: Spot; radius: number; /** Accept any height, for street-level stops a player may fly over. */ anyHeight?: boolean }
  | { type: 'defeat'; at: Spot; waves: EnemyKind[][] }
  | { type: 'web'; at: Spot }
  | { type: 'drone'; at: Spot; hits: number }
  | { type: 'rescue'; at: Spot; people: number; seconds: number }
  | { type: 'relay'; at: Spot }
  | { type: 'race'; route: keyof typeof routes; medals: [number, number, number] });
export type MissionKind = 'story' | 'training' | 'trial';
export interface Mission { id: string; title: string; kind: MissionKind; start: Spot; brief: string; needs?: string; xp: number; difficulty: 'Easy' | 'Moderate'; /** What can end the attempt. */ risk: string; steps: Objective[]; outro: string }

const TIMES: Spot = { x: -110, z: 88, roof: true }, TERMINAL: Spot = { x: -555, z: 127, roof: true }, NORTH: Spot = { x: 396, z: -362, roof: true };
export const START = { x: -172, z: 306, yaw: -0.5 };
const DOWN = 'If you go down you restart the current objective.', RELAY = 'Stand by the relay and hold {interact}', SHOOT = '{shoot}';

/** Required missions in order. Finishing one unlocks the next; nothing else does. */
export const CAMPAIGN = ['first-line', 'dead-air', 'terminal', 'load-bearing', 'undertow'];

/** Original story: Halyard, a former bridge rigger, versus the Undertow, a crew bleeding the city grid through rooftop relays. */
export const MISSIONS: Mission[] = [
  { id: 'first-line', title: 'First Line', kind: 'story', start: { x: -172, z: 306 }, xp: 120, difficulty: 'Easy', risk: 'Nothing here can fail. Take your time.', brief: 'Learn the basics: move, shoot a web, swing, let go, land and find your way.', outro: 'That is everything I can teach you from a van. Go and be useful.',
    steps: [
      { type: 'feat', feat: 'move', count: 12, text: 'Move around', hint: '{forward}{left}{back}{right}', line: 'Wren here. Radio check. Give me a jog so I know the boots are on.' },
      { type: 'feat', feat: 'look', count: 1, text: 'Look around', hint: 'Move the mouse' },
      { type: 'feat', feat: 'jump', count: 1, text: 'Jump', hint: '{jump}' },
      { type: 'feat', feat: 'shoot', count: 2, text: 'Shoot a web', hint: SHOOT, line: 'Point the reticle at something solid. The marker shows where the web will land.' },
      { type: 'feat', feat: 'attach', count: 1, text: 'Attach a swing line', hint: 'Jump, then {hold:grapple}', line: 'Now the real thing. Jump first, then grab the line.' },
      { type: 'feat', feat: 'release', count: 1, text: 'Let go', hint: '{let-go:grapple} as you rise' },
      { type: 'feat', feat: 'land', count: 1, text: 'Land', hint: 'Steer with {forward}{left}{back}{right}. You cannot be hurt by a fall' },
      { type: 'goto', at: { x: -93, z: 166 }, radius: 22, anyHeight: true, text: 'Follow the marker up the avenue', hint: 'Swing or run. {map} opens the map', line: 'Good. Follow the marker. Street or sky, I do not mind.' },
      { type: 'defeat', at: { x: -93, z: 166 }, waves: [['grunt', 'grunt']], text: 'Stop the lookouts', hint: '{shoot} three times webs one up. {attack} strikes', line: 'Two Undertow lookouts just found us. Good. Practice.' },
    ] },
  { id: 'dead-air', title: 'Dead Air', kind: 'story', start: { x: -40, z: 60 }, needs: 'first-line', xp: 180, difficulty: 'Easy', risk: DOWN, brief: 'Radio is dying around the square. Something on a roof is eating it.', outro: 'Signal is back. That box had a serial number: somebody built these in bulk.',
    steps: [
      { type: 'goto', at: TIMES, radius: 22, text: 'Reach the rooftop relay', hint: 'Swing up, or {zip} to a marked ledge', line: 'The dead patch is centred on a roof west of the square. Go up and look.' },
      { type: 'web', at: TIMES, text: 'Web the relay mast', hint: SHOOT, line: 'That is the one. Put a web on the mast so I can trace it.' },
      { type: 'defeat', at: TIMES, waves: [['grunt', 'grunt']], text: 'Clear the crew', hint: '{shoot} binds, {attack} strikes, {dodge} dodges', line: 'Undertow. They guard the thing like it pays rent.' },
      { type: 'relay', at: TIMES, text: 'Shut down the relay', hint: RELAY, line: 'Clear. Pull its teeth.' },
    ] },
  { id: 'terminal', title: 'Terminal Velocity', kind: 'story', start: { x: -300, z: 160 }, needs: 'dead-air', xp: 260, difficulty: 'Easy', risk: DOWN, brief: 'Crates are moving across the bus terminal roof, and a drone is carrying the manifest.', outro: 'Shipping labels: three more relays, all uptown.',
    steps: [
      { type: 'goto', at: TERMINAL, radius: 30, text: 'Get to the terminal roof', line: 'Big flat roof, no cover. Come in fast.' },
      { type: 'drone', at: TERMINAL, hits: 3, text: 'Web the courier drone', hint: SHOOT, line: 'There is the courier. It circles, so let it come to you.' },
      { type: 'defeat', at: TERMINAL, waves: [['grunt', 'grunt'], ['grunt', 'striker']], text: 'Break up the handover', hint: 'Signallers shoot. {dodge} when the ring flashes', line: 'They noticed. Signallers shoot, so keep moving.' },
    ] },
  { id: 'load-bearing', title: 'Load-Bearing', kind: 'story', start: { x: 250, z: -250 }, needs: 'terminal', xp: 300, difficulty: 'Moderate', risk: `Free the workers before the timer runs out. ${DOWN}`, brief: 'The uptown relay is bolted to something structural, and the roof crew is trapped beside it.', outro: 'One relay left, and they know your name now.',
    steps: [
      { type: 'goto', at: NORTH, radius: 24, text: 'Climb to the uptown roof', hint: 'Swing up, or {zip} to a marked ledge', line: 'Eighty metres up. Mind the edges.' },
      { type: 'rescue', at: NORTH, people: 3, seconds: 150, text: 'Free the trapped workers', hint: 'Stand beside each one and hold {interact}', line: 'Three workers tied down. Get them loose first.' },
      { type: 'defeat', at: NORTH, waves: [['heavy', 'grunt']], text: 'Clear the roof', hint: 'When the big one raises a ring, step out of it', line: 'An anchor. When the ring closes, be elsewhere.' },
      { type: 'relay', at: NORTH, text: 'Unbolt the relay', hint: RELAY },
    ] },
  { id: 'undertow', title: 'Undertow', kind: 'story', start: { x: 20, z: -60 }, needs: 'load-bearing', xp: 500, difficulty: 'Moderate', risk: `Free the engineers before the timer runs out. ${DOWN}`, brief: 'They are switching the last relay on over the square, all at once.', outro: 'Lights are steady from the river to the river. Take the night off. Or do not.',
    steps: [
      { type: 'goto', at: TIMES, radius: 24, text: 'Return to the square roof', line: 'Everything they have is on that roof or walking to it.' },
      { type: 'drone', at: TIMES, hits: 3, text: 'Bring down the signal drone', hint: SHOOT, line: 'Blind them first. Take out the drone.' },
      { type: 'rescue', at: TIMES, people: 2, seconds: 150, text: 'Free the engineers', hint: 'Stand beside each one and hold {interact}', line: 'Two grid engineers up there. Get them clear.' },
      { type: 'defeat', at: TIMES, waves: [['grunt', 'grunt'], ['heavy', 'striker']], text: 'Hold the roof', hint: '{shoot} binds, {attack} strikes, {dodge} dodges', line: 'Here they come.' },
      { type: 'relay', at: TIMES, text: 'Cut the last relay', hint: RELAY, line: 'End it.' },
    ] },
  { id: 'advanced-lines', title: 'Advanced Lines', kind: 'training', start: { x: -139, z: 247 }, needs: 'first-line', xp: 100, difficulty: 'Easy', risk: 'Nothing here can fail.', brief: 'Optional tricks: swap lines, boost, zip, run on walls, perch, dive and glide.', outro: 'Now you are just showing off.',
    steps: [
      { type: 'feat', feat: 'transfer', count: 1, text: 'Swap lines mid-swing', hint: 'While swinging, {hold:grapple2} for the next line' }, { type: 'feat', feat: 'boost', count: 1, text: 'Boost a swing', hint: 'Press {sprint} during a swing' },
      { type: 'feat', feat: 'zip', count: 1, text: 'Zip to a ledge', hint: 'Aim at a marked edge and press {zip}' }, { type: 'feat', feat: 'wall', count: 1, text: 'Run on a wall', hint: 'Fly into a wall, or press {wall} beside one' },
      { type: 'feat', feat: 'walljump', count: 1, text: 'Jump off the wall', hint: 'Press {jump} while on a wall' }, { type: 'feat', feat: 'perch', count: 1, text: 'Perch on an edge', hint: 'Aim at a ledge within 25 m and press {interact}, or zip to it' },
      { type: 'feat', feat: 'dive', count: 1, text: 'Dive', hint: 'Hold {crouch} while falling' }, { type: 'feat', feat: 'glide', count: 1, text: 'Open the glide panels', hint: 'Press {glide} in the air, aim to steer' },
    ] },
  trial('avenue', 'Avenue Run', 'first-line', 100, [62, 80, 110], 'Straight up the avenue. Gates float where a good arc would take you.'),
  trial('crosstown', 'Park South Loop', 'avenue', 140, [72, 92, 125], 'North to the park, then a hard left. Corners reward short lines.'),
  trial('garment', 'Garment Descent', 'crosstown', 180, [88, 112, 150], 'Two kilometres downtown through the garment blocks.'),
];
function trial(route: keyof typeof routes, title: string, needs: string, xp: number, medals: [number, number, number], brief: string): Mission {
  const [x, z] = routes[route].start; return { id: route, title, kind: 'trial', start: { x, z }, needs, xp, difficulty: 'Moderate', risk: 'Any finish counts. Medals reward speed.', brief, outro: 'Logged.', steps: [{ type: 'race', route, medals, text: 'Pass every gate' }] };
}
export const missionById = (id: string | null | undefined) => MISSIONS.find((m) => m.id === id) ?? null;
/** Total experience required for each level, and what it grants. */
export const LEVELS: { xp: number; perk: string }[] = [{ xp: 0, perk: '' }, { xp: 100, perk: 'Reinforced suit: +20 health' }, { xp: 300, perk: 'Weighted gauntlets: +15% strike damage' }, { xp: 650, perk: 'Fast spool: quicker tether' }, { xp: 1100, perk: 'Reinforced suit II: +30 health' }, { xp: 1700, perk: 'Master rigger: +20% strike damage' }];
export { routes };
