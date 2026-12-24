/** Gameplay tunables. SI units (m, s, rad). Rationale for non-obvious values lives in docs/tuning.md. */
export const SIM = { dt: 1 / 60, maxCatchUp: 5, maxFrame: 0.25 } as const;

export const BODY = { height: 1.75, radius: 0.3, halfSeg: 0.575, crouchHalfSeg: 0.2, skin: 0.02, feet: 0.875 } as const;

export const MOVE = {
  gravity: 21, fallGravityScale: 1.12, terminal: 58, hardCap: 72,
  walk: 3.2, run: 7, sprint: 11.5, crouch: 2.4,
  accel: 48, decel: 38, airAccel: 14, airSpeedRef: 14, turnRate: 14,
  slopeCos: Math.cos((50 * Math.PI) / 180), snap: 0.35, step: 0.42,
  jump: 8.6, jumpCut: 0.5, chargeMin: 0.22, chargeMax: 0.9, chargedJump: 19,
  coyote: 0.1, buffer: 0.12,
  slideMin: 6.5, slideBoost: 2.5, slideFriction: 5, slideExit: 3.2,
  softLand: 13, hardLand: 27, hardLandTime: 0.5, brake: 26, diveAccel: 16,
} as const;

export const SWING = {
  minDist: 10, maxDist: 85, minRise: 5, cone: 1.25,
  minLength: 7, reelRate: 15, tensionRamp: 0.7, clearance: 3.5,
  turnAccel: 30, pump: 6.5, takeUp: 0.8, dipMin: 7, dipScale: 0.42, boost: 15, boostTime: 1.1, boostCooldown: 1.6,
  drag: 0.0032, softCap: 46, softCapDrag: 0.9, hardCap: 62,
  /** Street launch: below lowHeight an attach kicks upward and the line reels faster until the arc clears the road. */
  lowHeight: 7, lowKick: 13.5, lowReel: 34, skimKick: 10, skimSpeed: 5,
  releaseUp: 3, jumpUp: 6, jumpForward: 3, blockedTime: 0.22, reattach: 0.08,
} as const;

export const ZIP = { range: 95, speed: 38, accel: 170, arrive: 1.6, stall: 0.3, cooldown: 0.25, launchUp: 11, launchFwd: 17, aimCone: 0.3 } as const;

/** Slingshot: brace between two real anchors ahead, hold to load, release to fly along the reticle. */
export const SLING = { minCharge: 0.25, maxCharge: 1, minSpeed: 20, maxSpeed: 44, minPitch: 0.35, cooldown: 0.5 } as const;

export const WALL = {
  reach: 0.55, run: 12.5, climb: 5.5, crawl: 3, accel: 60, minNormalY: -0.35, maxNormalY: 0.55, grace: 0.12,
  jumpOut: 8, jumpUp: 9, reattach: 0.28, autoSpeed: 5,
} as const;

export const VAULT = { probe: 0.75, minH: 0.42, maxH: 1.35, time: 0.34, mantleTime: 0.42, ledgeReach: 0.75 } as const;

export const GLIDE = { sink: 4.2, minSpeed: 11, maxSpeed: 40, turn: 1.7, dive: 15, drag: 0.018, lift: 5.5, deploy: 0.35 } as const;

export const CAMERA = {
  distance: 5.4, height: 0.75, shoulder: 0.35, fov: 68, fovSpeed: 13, minPitch: -1.35, maxPitch: 1.2,
  followRate: 16, lookAhead: 0.055, maxLook: 2.6, roll: 0.09, probe: 0.24, recover: 5,
} as const;

export const PLAYER = { health: 100, regenDelay: 5, regen: 9 } as const;

export const STREAM = {
  near: 760, nearOut: 900, mid: 4200, midOut: 4700, collide: 230, collideOut: 330,
  /** Tile workers: cores minus two, within these limits. Each keeps this many jobs in hand so downloads overlap generation. */
  minWorkers: 2, maxWorkers: 6, perWorker: 2, prefetchSeconds: 5, rebase: 1536, colliderBudgetMs: 2.2,
} as const;
