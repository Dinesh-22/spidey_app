import { Vector3 } from 'three';

/** Unilateral distance constraint: pulls when taut, never pushes. */
export interface Rope { anchor: Vector3; length: number; taut: boolean; tension: number }
const n = new Vector3();

/** Removes outward radial velocity when taut. `reel` is the inward speed demanded by a shortening rope. */
export function constrainVelocity(r: Rope, p: Vector3, v: Vector3, dt: number, reel = 0): void {
  n.copy(p).sub(r.anchor); const d = n.length();
  if (d < 1e-6) return;
  n.multiplyScalar(1 / d);
  const vr = v.dot(n);
  // Predictive: taut if this tick would carry the body past the rope length.
  r.taut = d + vr * dt > r.length - 1e-3;
  if (!r.taut) { r.tension = 0; return; }
  const allowed = Math.max(Math.min((r.length - d) / dt, 0), -reel) || 0, over = vr - allowed;
  if (over > 0) { v.addScaledVector(n, -over); r.tension = over / dt; } else r.tension = 0;
}

/**
 * Position target for this tick. Travelling along the tangent leaves the sphere by O(dt^2);
 * projecting back and re-aligning velocity to the new tangent keeps speed (hence energy) intact.
 */
export function constrainTarget(r: Rope, target: Vector3, v: Vector3): void {
  n.copy(target).sub(r.anchor); const d = n.length();
  if (d <= r.length || d < 1e-6) return;
  n.multiplyScalar(1 / d); target.copy(r.anchor).addScaledVector(n, r.length);
  const vr = v.dot(n);
  if (vr > 0) { const s = v.length(); v.addScaledVector(n, -vr); const l = v.length(); if (l > 1e-6) v.multiplyScalar(s / l); }
}
