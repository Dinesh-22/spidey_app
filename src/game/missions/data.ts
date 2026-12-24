import type { EnemyKind } from '../combat/data';
import routes from './routes.json';

/** What the objective tracker can count. Emitted by the runtime from player and combat events. */
export type Feat = 'move' | 'sprint' | 'jump' | 'charged' | 'attach' | 'release' | 'transfer' | 'boost' | 'zip' | 'wall' | 'walljump' | 'dive' | 'glide' | 'perch' | 'trick' | 'hit' | 'launch' | 'dodge' | 'tether' | 'defeat';
export interface Spot { x: number; z: number; /** Roof spots resolve to the highest surface, street spots to the pavement. */ roof?: boolean }
export type Objective =
  | { type: 'feat'; feat: Feat; count: number; text: string; hint: string }
  | { type: 'goto'; at: Spot; radius: number; text: string; hint?: string }
  | { type: 'defeat'; at: Spot; waves: EnemyKind[][]; text: string; hint?: string }
  | { type: 'relay'; at: Spot; text: string; hint?: string }
  | { type: 'race'; route: keyof typeof routes; medals: [number, number, number]; text: string; hint?: string };
export interface Mission { id: string; title: string; kind: 'training' | 'story' | 'trial'; start: Spot; brief: string; needs?: string; xp: number; steps: Objective[]; lines?: Record<number, string>; outro: string }

const TIMES: Spot = { x: -110, z: 88, roof: true }, TERMINAL: Spot = { x: -555, z: 127, roof: true }, NORTH: Spot = { x: 396, z: -362, roof: true };
export const START = { x: -172, z: 306, yaw: -0.5 };

/** Original story: Halyard, a former bridge rigger, versus the Undertow, a crew bleeding the city grid through rooftop relays. */
export const MISSIONS: Mission[] = [
  { id: 'first-line', title: 'First Line', kind: 'training', start: { x: -172, z: 306 }, xp: 120, brief: 'Learn the lines: run, swing, zip, climb, glide and fight.', outro: 'That is everything I can teach you from a van. Go and be useful.',
    lines: { 0: 'Wren here. Radio check. Give me a jog so I know the boots are on.', 4: 'Now the real thing. Hold the line through the bottom of the arc, let go on the way up.', 13: 'Two Undertow lookouts just found us. Good. Practice.' },
    steps: [
      { type: 'feat', feat: 'move', count: 25, text: 'Move around', hint: '{forward}{left}{back}{right} to move, mouse to look' }, { type: 'feat', feat: 'sprint', count: 30, text: 'Sprint', hint: 'Hold {sprint} while moving' },
      { type: 'feat', feat: 'jump', count: 2, text: 'Jump', hint: 'Tap {jump}' }, { type: 'feat', feat: 'charged', count: 1, text: 'Charged jump', hint: 'Stand still, hold {jump}, release' },
      { type: 'feat', feat: 'release', count: 3, text: 'Swing and release', hint: 'In the air, hold {grapple}. Release as you rise' }, { type: 'feat', feat: 'transfer', count: 2, text: 'Swap lines mid-swing', hint: 'While swinging, press and hold {grapple2} (or {grapple}) for the next line' },
      { type: 'feat', feat: 'boost', count: 1, text: 'Boost a swing', hint: 'Press {sprint} during a swing' }, { type: 'feat', feat: 'zip', count: 2, text: 'Zip to a ledge', hint: 'Aim at a marked edge and press {zip}. Hold {jump} on arrival to launch' },
      { type: 'feat', feat: 'wall', count: 1, text: 'Run on a wall', hint: 'Fly into a wall, or press {wall} beside one. {forward} climbs, {sprint} runs' }, { type: 'feat', feat: 'walljump', count: 1, text: 'Jump off the wall', hint: 'Press {jump} while on a wall' },
      { type: 'feat', feat: 'perch', count: 1, text: 'Perch on an edge', hint: 'Aim at a ledge within 25 m and press {interact}, or zip to it' }, { type: 'feat', feat: 'dive', count: 1, text: 'Dive', hint: 'Hold {crouch} while falling' }, { type: 'feat', feat: 'glide', count: 1, text: 'Open the glide panels', hint: 'Press {glide} in the air, aim to steer' },
      { type: 'defeat', at: { x: -172, z: 306 }, waves: [['grunt', 'grunt']], text: 'Stop the lookouts', hint: '{attack} strikes, {launcher} launches, {dodge} dodges, {tether} tethers, {lock} locks on' },
    ] },
  { id: 'dead-air', title: 'Dead Air', kind: 'story', start: { x: -40, z: 60 }, needs: 'first-line', xp: 180, brief: 'Radio is dying around the square. Something on a roof is eating it.', outro: 'Signal is back. That box had a serial number: somebody built these in bulk.',
    lines: { 0: 'The dead patch is centred on a roof west of the square. Go up and look.', 1: 'Undertow. They guard the thing like it pays rent.', 2: 'Clear. Pull its teeth.' },
    steps: [{ type: 'goto', at: TIMES, radius: 16, text: 'Reach the rooftop relay' }, { type: 'defeat', at: TIMES, waves: [['grunt', 'grunt', 'grunt']], text: 'Clear the crew' }, { type: 'relay', at: TIMES, text: 'Shut down the relay', hint: 'Stand by the relay and hold {interact}' }] },
  { id: 'avenue', title: 'Avenue Run', kind: 'trial', start: { x: routes.avenue.start[0], z: routes.avenue.start[1] }, needs: 'first-line', xp: 100, brief: 'Straight up the avenue. Gates float where a good arc would take you.', outro: 'Logged.', steps: [{ type: 'race', route: 'avenue', medals: [62, 80, 110], text: 'Pass every gate' }] },
  { id: 'terminal', title: 'Terminal Velocity', kind: 'story', start: { x: -300, z: 160 }, needs: 'dead-air', xp: 260, brief: 'Crates are moving across the bus terminal roof at an hour when buses are not.', outro: 'Shipping labels: three more relays, all uptown.',
    lines: { 0: 'Big flat roof, no cover. They will see you coming, so come fast.', 1: 'Signallers shoot. Do not stand still for them.', 2: 'More coming. One of them is enormous.' },
    steps: [{ type: 'goto', at: TERMINAL, radius: 24, text: 'Get to the terminal roof' }, { type: 'defeat', at: TERMINAL, waves: [['grunt', 'grunt', 'striker'], ['heavy', 'grunt', 'striker']], text: 'Break up the handover' }] },
  { id: 'crosstown', title: 'Park South Loop', kind: 'trial', start: { x: routes.crosstown.start[0], z: routes.crosstown.start[1] }, needs: 'avenue', xp: 140, brief: 'North to the park, then a hard left. Corners reward short lines.', outro: 'Logged.', steps: [{ type: 'race', route: 'crosstown', medals: [72, 92, 125], text: 'Pass every gate' }] },
  { id: 'load-bearing', title: 'Load-Bearing', kind: 'story', start: { x: 250, z: -250 }, needs: 'terminal', xp: 300, brief: 'The uptown relay is bolted to something structural. Remove the people first.', outro: 'One relay left, and they know your name now.',
    lines: { 0: 'Eighty metres up. Mind the edges, they push.', 1: 'Two anchors. When the ring closes, be elsewhere.' },
    steps: [{ type: 'goto', at: NORTH, radius: 18, text: 'Climb to the uptown roof' }, { type: 'defeat', at: NORTH, waves: [['heavy', 'heavy'], ['striker', 'striker', 'grunt']], text: 'Clear the roof' }, { type: 'relay', at: NORTH, text: 'Unbolt the relay', hint: 'Stand by the relay and hold {interact}' }] },
  { id: 'garment', title: 'Garment Descent', kind: 'trial', start: { x: routes.garment.start[0], z: routes.garment.start[1] }, needs: 'crosstown', xp: 180, brief: 'Two kilometres downtown through the garment blocks.', outro: 'Logged.', steps: [{ type: 'race', route: 'garment', medals: [88, 112, 150], text: 'Pass every gate' }] },
  { id: 'undertow', title: 'Undertow', kind: 'story', start: { x: 20, z: -60 }, needs: 'load-bearing', xp: 500, brief: 'They are switching the last relay on over the square, all at once.', outro: 'Lights are steady from the river to the river. Take the night off. Or do not.',
    lines: { 0: 'Everything they have is on that roof or walking to it.', 1: 'Here they come.', 2: 'End it.' },
    steps: [{ type: 'goto', at: TIMES, radius: 18, text: 'Return to the square roof' }, { type: 'defeat', at: TIMES, waves: [['grunt', 'grunt', 'striker'], ['heavy', 'striker', 'grunt'], ['heavy', 'heavy', 'striker', 'striker']], text: 'Hold the roof' }, { type: 'relay', at: TIMES, text: 'Cut the last relay', hint: 'Stand by the relay and hold {interact}' }] },
];
/** Total experience required for each level, and what it grants. */
export const LEVELS: { xp: number; perk: string }[] = [{ xp: 0, perk: '' }, { xp: 100, perk: 'Reinforced suit: +20 health' }, { xp: 300, perk: 'Weighted gauntlets: +15% strike damage' }, { xp: 650, perk: 'Fast spool: quicker tether' }, { xp: 1100, perk: 'Reinforced suit II: +30 health' }, { xp: 1700, perk: 'Master rigger: +20% strike damage' }];
export { routes };
