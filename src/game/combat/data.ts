/** Combat data. Times in seconds, distances in metres, angles in radians. Tuning rationale: docs/tuning.md. */
export interface AttackDef {
  id: string; anim: number; windup: number; active: number; recover: number;
  damage: number; range: number; /** Half-angle of the hit cone. */ arc: number; push: number; lift: number; stun: number;
  /** Farthest target the attacker will close on, and the speed it does so. */ reach: number; lunge: number;
  /** Fraction of recovery after which another action may interrupt. */ cancel: number;
}
export const PLAYER_ATTACKS = {
  jab: { id: 'jab', anim: 0, windup: 0.09, active: 0.09, recover: 0.2, damage: 11, range: 1.9, arc: 1.1, push: 2.2, lift: 0, stun: 0.42, reach: 7, lunge: 19, cancel: 0.25 },
  cross: { id: 'cross', anim: 1, windup: 0.09, active: 0.09, recover: 0.22, damage: 12, range: 1.9, arc: 1.1, push: 2.6, lift: 0, stun: 0.45, reach: 6, lunge: 18, cancel: 0.3 },
  heel: { id: 'heel', anim: 2, windup: 0.16, active: 0.11, recover: 0.36, damage: 22, range: 2.2, arc: 1.35, push: 11, lift: 3.5, stun: 0.9, reach: 5, lunge: 15, cancel: 0.55 },
  launcher: { id: 'launcher', anim: 3, windup: 0.17, active: 0.11, recover: 0.3, damage: 14, range: 2.1, arc: 1, push: 0.6, lift: 10.5, stun: 1.4, reach: 5, lunge: 15, cancel: 0.3 },
  air: { id: 'air', anim: 1, windup: 0.08, active: 0.1, recover: 0.17, damage: 12, range: 2.3, arc: 1.4, push: 1.2, lift: 4.2, stun: 0.8, reach: 9, lunge: 24, cancel: 0.2 },
  slam: { id: 'slam', anim: 4, windup: 0.13, active: 0.13, recover: 0.34, damage: 24, range: 2.5, arc: 1.6, push: 5, lift: -17, stun: 1.2, reach: 8, lunge: 24, cancel: 0.6 },
} satisfies Record<string, AttackDef>;
export type PlayerAttack = keyof typeof PLAYER_ATTACKS;
export const GROUND_CHAIN: PlayerAttack[] = ['jab', 'cross', 'heel'];
export const AIR_CHAIN: PlayerAttack[] = ['air', 'air', 'slam'];

export const COMBAT = {
  buffer: 0.22, comboWindow: 0.55, dodgeTime: 0.32, dodgeSpeed: 15, dodgeInvuln: 0.36, dodgeCooldown: 0.42, perfectWindow: 0.24,
  /** Line shots: each hit slows and binds; `bindHits` in a row capture a light target. */
  lineSpeed: 75, lineRange: 55, lineCooldown: 0.16, /** A press during the cooldown or a vault still fires, this many seconds later at most. */ shotBuffer: 0.3, strandTime: 0.45,
  /** Web aim, radians past the target's edge: assist for near misses, what counts as dead on, and the handicap that keeps an anchor from stealing a shot meant for an enemy. */ aimAssist: 0.13, aimExact: 0.03, anchorBias: 0.06, anchorAssist: 0.07,
  lineDamage: 4, bindHits: 3, bindTime: 5, senseRange: 40, focusTime: 0.9, focusScale: 0.35,
  lockRange: 32, tetherRange: 24, tetherCooldown: 1.1, captureHealth: 0.4, softCone: 1.25, hitStop: 0.055, maxAttackers: 2, heightReach: 1.9,
} as const;

export type EnemyKind = 'grunt' | 'heavy' | 'striker';
export interface EnemyDef {
  name: string; suit: 1 | 2 | 3; bulk: number; health: number; walk: number; run: number; /** Preferred distance while waiting for a turn. */ hold: number;
  sight: number; /** Hits below this stun value do not interrupt an attack. */ poise: number; weight: number;
  attack: { windup: number; active: number; recover: number; range: number; damage: number; push: number; stun: number; cooldown: number; kind: 'melee' | 'slam' | 'shot'; radius: number; anim: number };
}
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  grunt: { name: 'Undertow hand', suit: 1, bulk: 1, health: 52, walk: 1.6, run: 5.4, hold: 4, sight: 30, poise: 0, weight: 1, attack: { windup: 0.55, active: 0.12, recover: 0.6, range: 1.9, damage: 9, push: 4, stun: 0.25, cooldown: 1.7, kind: 'melee', radius: 0, anim: 0 } },
  heavy: { name: 'Undertow anchor', suit: 2, bulk: 1.26, health: 130, walk: 1.3, run: 3.9, hold: 4.5, sight: 28, poise: 0.6, weight: 2.1, attack: { windup: 0.95, active: 0.15, recover: 1.05, range: 2.7, damage: 22, push: 9, stun: 0.5, cooldown: 2.8, kind: 'slam', radius: 3.4, anim: 4 } },
  striker: { name: 'Undertow signaller', suit: 3, bulk: 0.94, health: 42, walk: 1.7, run: 5.8, hold: 12, sight: 42, poise: 0, weight: 0.85, attack: { windup: 0.8, active: 0.08, recover: 0.7, range: 26, damage: 12, push: 3, stun: 0.2, cooldown: 2.4, kind: 'shot', radius: 0.5, anim: 1 } },
};
