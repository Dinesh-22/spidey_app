import { Euler, Quaternion, Vector3, type Bone } from 'three';
import { BONES, HIP_HEIGHT, type BoneName, type Humanoid } from './humanoid';

const D = Math.PI / 180, X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), qa = new Quaternion(), qb = new Quaternion(), qc = new Quaternion(), e = new Euler(), v = new Vector3(), w = new Vector3();
export type Side = 'R' | 'L';

/**
 * Pose target built from semantic joint controls (degrees). All clips are authored in code:
 * each writes a target, and the animator cross-fades by damped slerp so no transition can pop.
 */
export class Pose {
  readonly q = Object.fromEntries(BONES.map((b) => [b, new Quaternion()])) as Record<BoneName, Quaternion>; readonly hip = new Vector3(); readonly root = new Quaternion(); reach: { R: Vector3 | null; L: Vector3 | null } = { R: null, L: null };
  reset() { for (const b of BONES) this.q[b].identity(); this.hip.set(0, 0, 0); this.root.identity(); this.reach.R = this.reach.L = null; this.arm('R', 0, 8, 12); this.arm('L', 0, 8, 12); return this; }
  /** swing: forward +, raise: 0 hanging .. 90 T-pose .. 170 overhead, flex: elbow, twist about the bone. */
  arm(s: Side, swing: number, raise: number, flex: number, twist = 0) {
    const k = s === 'R' ? 1 : -1; qa.setFromAxisAngle(X, swing * D); qb.setFromAxisAngle(Z, k * (raise - 90) * D); qc.setFromAxisAngle(X, twist * D); this.q[`arm${s}`].copy(qa).multiply(qb).multiply(qc); this.q[`fore${s}`].setFromEuler(e.set(0, k * flex * D, 0));
  }
  hand(s: Side, bend: number, yaw = 0) { this.q[`hand${s}`].setFromEuler(e.set(0, yaw * D, (s === 'R' ? 1 : -1) * bend * D)); }
  /** flex: thigh forward +, knee: bend, out: abduction, foot: toe down +. */
  leg(s: Side, flex: number, knee: number, out = 3, foot = 0, turn = 0) { const k = s === 'R' ? 1 : -1; this.q[`leg${s}`].setFromEuler(e.set(flex * D, -k * turn * D, k * out * D, 'YZX')); this.q[`shin${s}`].setFromEuler(e.set(-knee * D, 0, 0)); this.q[`foot${s}`].setFromEuler(e.set(-foot * D, 0, 0)); }
  /** lean: forward +, twist: left +, side: right +. Distributed over three joints. */
  torso(lean: number, twist = 0, side = 0) { for (const [b, k] of [['spine', 0.45], ['chest', 0.55]] as const) this.q[b].setFromEuler(e.set(-lean * k * D, twist * k * D, -side * k * D)); }
  head(pitch: number, yaw = 0, roll = 0) { for (const b of ['neck', 'head'] as const) this.q[b].setFromEuler(e.set(pitch * 0.5 * D, yaw * 0.5 * D, roll * 0.5 * D)); }
}

const S = Math.sin, C = Math.cos, TAU = Math.PI * 2, sat = (x: number) => Math.min(1, Math.max(0, x)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clips = {
  ready(p: Pose, t: number) {
    const breath = S(t * 1.7);
    p.torso(10 + breath, -12, 3);
    p.head(6 - breath, 12 + S(t * .37) * 7);
    p.leg('R', 24, 26, 12, -2, 14);
    p.leg('L', -4, 13, 10, -17, 12);
    p.arm('R', -9 + breath, 22, 32);
    p.arm('L', -18 - breath, 26, 23);
    p.hip.y = -.049 + breath * .003;
  },
  idle(p: Pose, t: number) { const b = S(t * 1.7); p.torso(3 + b * 1.1, S(t * 0.5) * 2); p.head(2 - b, S(t * 0.37) * 9); p.leg('R', 7, 10, 7, -3, 12); p.leg('L', -5, 5, 6, 0, 8); p.arm('R', 3 + b, 13, 24); p.arm('L', -4 - b, 13, 20); p.hip.y = -0.012 + b * 0.003; },
  /** c: gait cycles, v: speed. Blends walk -> run -> sprint continuously. */
  gait(p: Pose, c: number, v: number) {
    const a = c * TAU, r = sat((v - 2.6) / 4), sp = sat((v - 7) / 4.5), amp = mix(24, mix(42, 56, sp), r) * sat(v / 2.2);
    for (const [s, o] of [['R', 0], ['L', Math.PI]] as const) {
      const f = a + o, th = S(f) * amp + mix(2, mix(9, 14, sp), r), swing = sat(C(f) * 0.5 + 0.5), knee = mix(7 + 46 * swing * swing * sat(v / 2), 18 + mix(74, 104, sp) * Math.max(0, C(f - 0.35)) ** 1.35 + 10 * Math.max(0, -C(f)), r), toe = mix(12 * Math.max(0, -S(f)), 8 + 34 * Math.max(0, -S(f - 0.2)), r) - 9 * Math.max(0, S(f));
      p.leg(s, th, knee, 2.5, toe); const A = mix(20, mix(40, 58, sp), r) * sat(v / 2.2); p.arm(s, -S(f) * A + mix(0, 4, r), mix(9, 14, r), mix(18, mix(78, 92, sp), r) + S(f) * -mix(6, 16, r), mix(0, -10, r)); p.hand(s, 4, 0);
    }
    p.torso(mix(3, mix(9, 17, sp), r), S(a) * mix(5, 11, r)); p.head(mix(1, mix(5, 10, sp), r), -S(a) * mix(3, 6, r)); p.hip.y = -0.02 - mix(0.012, 0.05, r) + Math.abs(S(a + 0.5)) * mix(0.022, 0.06, r); p.hip.x = S(a) * 0.012;
  },
  crouch(p: Pose, c: number, v: number) { const a = c * TAU, k = sat(v / 1.5) * 22; p.leg('R', 82 + S(a) * k, 112 + C(a) * k, 9, -30, 14); p.leg('L', 58 - S(a) * k, 108 - C(a) * k, 8, -42, 10); p.torso(36, 0); p.head(26); p.arm('R', 34 - S(a) * k * 0.6, 14, 52); p.arm('L', 26 + S(a) * k * 0.6, 16, 58); p.hip.y = -0.4; },
  slide(p: Pose) { p.leg('R', 78, 12, 6, -18, 8); p.leg('L', 66, 104, 16, -10, 26); p.torso(-14, -14); p.head(24, 8); p.arm('R', 20, 62, 34); p.arm('L', -46, 38, 10); p.hip.y = -0.62; p.root.setFromEuler(e.set(24 * D, 0, 6 * D)); },
  charge(p: Pose, k: number, t: number) { const j = S(t * 46) * k * 0.6; p.leg('R', mix(30, 80, k), mix(52, 122, k), 9, -34, 14); p.leg('L', mix(24, 70, k), mix(50, 118, k), 9, -36, 14); p.torso(mix(16, 42, k) + j); p.head(mix(8, 36, k)); p.arm('R', mix(-18, -52, k), 18, 18); p.arm('L', mix(-18, -52, k), 18, 18); p.hip.y = -mix(0.08, 0.42, k); },
  rise(p: Pose, vy: number, side: number) { const k = sat(vy / 9), R = side > 0 ? 'R' : 'L', L = side > 0 ? 'L' : 'R'; p.leg(R, 66, 88, 5, 14, 6); p.leg(L, -16, 24, 4, 34); p.torso(mix(4, -4, k), side * 8); p.head(-6); p.arm(R, -34, 26, 34); p.arm(L, mix(70, 128, k), 24, 28); },
  fall(p: Pose, t: number, vy: number) { const k = sat((-vy - 6) / 26), f = S(t * 7) * (2 + 5 * k), g = S(t * 6.1 + 1); p.leg('R', mix(24, 6, k) + g * 3, mix(38, 52, k), mix(10, 20, k), 18, 8); p.leg('L', mix(-4, -10, k) - g * 3, mix(26, 44, k), mix(9, 18, k), 22, 8); p.torso(mix(6, -13, k)); p.head(mix(12, 30, k)); p.arm('R', mix(12, -8, k), mix(58, 104, k) + f, mix(34, 44, k), 20); p.arm('L', mix(4, -8, k), mix(62, 108, k) - f, mix(38, 40, k), 20); },
  dive(p: Pose, t: number) { const f = S(t * 9) * 1.5; p.leg('R', -4 + f, 5, 2.5, 48); p.leg('L', -2 - f, 9, 2.5, 48); p.torso(-7); p.head(-34); p.arm('R', -22, 17 + f, 8); p.arm('L', -22, 17 - f, 8); p.root.setFromEuler(e.set(-158 * D, 0, 0)); },
  brake(p: Pose, t: number) { const f = S(t * 15) * 3; p.leg('R', 48 + f, 58, 17, -12, 10); p.leg('L', 36 - f, 46, 17, -12, 10); p.torso(-15); p.head(24); p.arm('R', 34, 88 + f, 18); p.arm('L', 34, 88 - f, 18); p.root.setFromEuler(e.set(20 * D, 0, 0)); },
  /** k: arc phase -1 descending .. +1 rising. hand holds the line. */
  swing(p: Pose, k: number, hand: Side, t: number, sp: number) {
    const O = hand === 'R' ? 'L' : 'R', u = sat(-k), up = sat(k), f = S(t * 5) * 2, z = sat(sp / 30), sg = hand === 'R' ? 1 : -1;
    p.leg(hand, mix(mix(12, -24, u), 74, up), mix(mix(22, 48, u), 58, up) + f, 4, 28); p.leg(O, mix(mix(34, -6, u), 48, up), mix(mix(60, 82, u), 26, up) - f, 6, 26, 6); p.torso(mix(mix(-4, -20, u * z), 26, up), sg * -16, sg * 5); p.head(mix(10, -6, up), sg * 12); p.arm(O, mix(mix(-22, -58, u), 42, up), mix(36, 52, u), mix(24, 46, up)); p.arm(hand, 40, 168, 8);
  },
  zip(p: Pose, t: number) { const f = S(t * 14) * 2; p.leg('R', 54, 98 + f, 4, 30); p.leg('L', -12, 26 - f, 4, 40); p.torso(8); p.head(-34); p.arm('R', 150, 14, 6); p.arm('L', 142, 14, 10); p.root.setFromEuler(e.set(-42 * D, 0, 0)); },
  cling(p: Pose, t: number) { const b = S(t * 1.6) * 1.5; p.leg('R', 98 + b, 116, 44, 30, 38); p.leg('L', 52 - b, 92, 38, 34, 38); p.torso(-9, 6); p.head(20, -26); p.arm('R', 118, 34, 52, 20); p.arm('L', 78, 48, 74, 20); },
  climb(p: Pose, c: number, k: number) { const a = c * TAU; for (const [s, o] of [['R', 0], ['L', Math.PI]] as const) { const f = S(a + o); p.arm(s, 118 + f * 38, 26, 58 - f * 40, 20); p.leg(s, 74 - f * 40, 98 - f * 44, 30, 30 + f * 10, 30); } p.torso(-5 + 2 * C(a * 2), S(a) * 9 * k, S(a) * 7 * k); p.head(18); p.hip.x = S(a) * 0.03; },
  /** Upright sprint straight up the facade. */
  wallUp(p: Pose, c: number, v: number) { clips.gait(p, c, Math.max(v, 8)); p.torso(4, S(c * TAU) * 9); p.head(-12); },
  vault(p: Pose, k: number, side: number) { const b = S(sat(k) * Math.PI), R = side > 0 ? 'R' : 'L', L = side > 0 ? 'L' : 'R'; p.leg(R, 40 + 70 * b, 60 + 60 * b, 14 + 34 * b, 10); p.leg(L, 20 + 86 * b, 40 + 74 * b, 8, 10); p.torso(20 + 26 * b, side * 18); p.head(6); p.arm(R, 62 - 60 * k, 18, 8); p.arm(L, -20 + 60 * k, 44, 40); p.root.setFromEuler(e.set(0, 0, side * 22 * b * D)); },
  ledge(p: Pose, k: number) { const u = sat(k * 1.6); p.arm('R', mix(168, 28, u), 14, mix(24, 6, u)); p.arm('L', mix(164, 26, u), 14, mix(30, 6, u)); p.leg('R', mix(12, 108, sat(k * 2)), mix(30, 118, sat(k * 2)) * (1 - 0.4 * sat(k * 2 - 1)), 8, 10); p.leg('L', mix(-6, 34, k), mix(24, 60, k), 6, 26); p.torso(mix(-4, 34, k)); p.head(mix(-22, 10, k)); },
  glide(p: Pose, t: number, bank: number, pitch: number) { const f = S(t * 11) * 1.3; p.leg('R', -7 + f, 7, 17, 46); p.leg('L', -7 - f, 7, 17, 46); p.torso(-10, 0, bank * 8); p.head(-44 - pitch * 12, bank * -18); p.arm('R', -10, 84 + f + bank * 8, 7, -14); p.arm('L', -10, 84 - f - bank * 8, 7, -14); p.root.setFromEuler(e.set((-76 - pitch * 24) * D, 0, -bank * 38 * D, 'YXZ')); },
  perch(p: Pose, t: number) { const b = S(t * 1.5); p.leg('R', 112, 136, 26, -26, 30); p.leg('L', 98, 132, 22, -34, 26); p.torso(38 + b, -7); p.head(30, S(t * 0.4) * 22); p.arm('R', 62, 7, 26); p.arm('L', 58, 24, 74); p.hip.y = -0.12; },
  land(p: Pose, k: number, hard: boolean) { const d = (1 - k) ** 1.5 * (hard ? 1 : 0.6); p.leg('R', 10 + 88 * d, 12 + 112 * d, 8, -12 - 22 * d, 14); p.leg('L', 4 + (hard ? 22 : 78) * d, 8 + (hard ? 108 : 104) * d, 9, hard ? 30 * d : -28 * d, 10); p.torso(6 + 40 * d, hard ? -16 * d : 0); p.head(4 + 26 * d); p.arm('R', 14 + 48 * d, 14, 16); p.arm('L', -10 - 54 * d, 16 + 30 * d, 20); p.hip.y = -0.5 * d; },
  hurt(p: Pose, t: number) { const j = S(t * 30) * 3; p.torso(-24 + j, 14); p.head(-18, 20); p.arm('R', -20, 48, 50); p.arm('L', 20, 52, 66); p.leg('R', 26, 40, 8); p.leg('L', -14, 24, 8); p.hip.y = -0.06; },
  guard(p: Pose, t: number) { const b = S(t * 4); p.torso(12 + b, 18); p.head(4, -14); p.leg('R', -14, 26, 10, 10, 16); p.leg('L', 28, 34, 8, -6); p.arm('R', 34 + b, 22, 104); p.arm('L', 56 - b, 18, 88); p.hip.y = -0.09 + b * 0.008; },
  /** Strikes: k runs 0-1 over windup+active+recovery, a is the active point. */
  strike(p: Pose, n: number, k: number, a: number) {
    const hit = k < a ? (k / a) ** 2 : 1 - ((k - a) / (1 - a)) ** 1.6, back = k < a * 0.6 ? S((k / (a * 0.6)) * Math.PI) : 0; clips.guard(p, 0);
    if (n === 0) { p.arm('R', mix(20 - 50 * back, 90, hit), 24, mix(110, 4, hit)); p.torso(12 + 8 * hit, mix(-26 * back, 34, hit)); p.leg('L', 40 * hit + 20, 44, 8); }
    else if (n === 1) { p.arm('L', mix(20 - 50 * back, 88, hit), 34 + 30 * hit, mix(110, 46, hit)); p.torso(12 + 8 * hit, mix(26 * back, -40, hit)); p.leg('R', 40 * hit, 44, 8); }
    else if (n === 2) { p.leg('R', mix(-30 * back, 104, hit), mix(80, 6, hit), 10, 10); p.leg('L', -4, 16, 8, 6); p.torso(mix(12, -24, hit), 24 * hit); p.arm('R', -30, 44, 40); p.arm('L', 30, 40, 70); p.hip.y = 0; }
    else if (n === 3) { p.arm('R', mix(-30, 158, hit), 16, mix(80, 30, hit)); p.torso(mix(34, -16, hit), 26 * hit); p.leg('R', mix(50, 4, hit), mix(90, 8, hit), 8, 24 * hit); p.leg('L', mix(60, -8, hit), mix(100, 12, hit), 8, 30 * hit); p.hip.y = mix(-0.34, 0, hit); }
    else { p.leg('R', mix(90, -30, hit), mix(110, 6, hit), 6); p.leg('L', 40, 90, 8); p.torso(24, 0); p.arm('R', mix(170, 20, hit), 20, 24); p.arm('L', mix(165, 20, hit), 20, 24); }
  },
  /** Wrist shot. `body` is false when the legs and torso are busy, as in a swing. */
  throw(p: Pose, k: number, s: Side, body: boolean) { const h = sat(k * 5) * (1 - sat((k - 0.55) * 2.2)); if (body) { clips.guard(p, 0); p.torso(10, (s === 'R' ? 22 : -22) * h); } p.arm(s, mix(30, 92, h), 12, mix(90, 3, h)); },
};

export class Animator {
  readonly target = new Pose(); private hip = new Vector3(); private root = new Quaternion(); private warm = false; rate = 18;
  constructor(readonly h: Humanoid) {}
  /** Blends the skeleton towards the target. `pivot` (capsule feet) and `facing` place the body. */
  apply(feet: Vector3, facing: Quaternion, dt: number) {
    const k = this.warm ? 1 - Math.exp(-this.rate * dt) : 1, t = this.target, b = this.h.bones, m = this.h.mesh; if (this.warm) this.settle(); this.warm = true;
    for (const n of BONES) b[n].quaternion.slerp(t.q[n], k); this.hip.lerp(t.hip, k); this.root.slerp(t.root, k); m.position.copy(feet); m.quaternion.copy(facing);
    // Whole-body rotation pivots about the pelvis, not the feet.
    b.hips.position.set(this.hip.x, HIP_HEIGHT + this.hip.y, this.hip.z); b.hips.quaternion.premultiply(this.root); this.carry.copy(this.root); m.updateMatrixWorld(true);
    for (const s of ['R', 'L'] as const) { const r = t.reach[s]; if (r) this.reach(s, r); }
  }
  private carry = new Quaternion();
  /** Removes the root rotation folded into the hips so the next blend starts from the joint value. */
  private settle() { this.h.bones.hips.quaternion.premultiply(qa.copy(this.carry).invert()); }
  private reach(s: Side, to: Vector3) {
    const a = this.h.bones[`arm${s}`] as Bone, f = this.h.bones[`fore${s}`]; a.getWorldPosition(v); w.copy(to).sub(v).normalize(); a.parent!.getWorldQuaternion(qa).invert(); w.applyQuaternion(qa); qb.setFromUnitVectors(v.set(s === 'R' ? 1 : -1, 0, 0), w); a.quaternion.slerp(qb, 0.92); f.quaternion.slerp(qc.identity(), 0.8); a.updateMatrixWorld(true);
  }
  handPos(s: Side, out: Vector3) { return this.h.bones[`hand${s}`].localToWorld(out.set(s === 'R' ? 0.08 : -0.08, 0, 0)); }
}
