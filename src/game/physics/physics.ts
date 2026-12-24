import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { BODY } from '../config/tunables';

let ready: Promise<void> | undefined;
export const initPhysics = () => (ready ??= RAPIER.init());

export interface Hit { t: number; point: Vector3; normal: Vector3 }
export type Collider = RAPIER.Collider;
const IDENT = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Sole owner of the Rapier world and of the floating origin. Callers always use absolute
 * world metres (JS doubles); only this class knows that Rapier works in f32 around `origin`.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  private ox = 0; private oz = 0;
  private items = new Map<number, { c: Collider; x: number; y: number; z: number }>();
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private a = { x: 0, y: 0, z: 0 }; private b = { x: 0, y: 0, z: 0 };
  readonly capsule = new RAPIER.Capsule(BODY.halfSeg, BODY.radius);
  readonly crouched = new RAPIER.Capsule(BODY.crouchHalfSeg, BODY.radius);
  private balls = new Map<number, RAPIER.Ball>();
  rebases = 0; private dirty = true;

  constructor() { this.world = new RAPIER.World({ x: 0, y: 0, z: 0 }); }

  get origin() { return { x: this.ox, z: this.oz }; }
  get count() { return this.items.size; }

  private add(desc: RAPIER.ColliderDesc | null, x: number, y: number, z: number): Collider | null {
    if (!desc) return null;
    const c = this.world.createCollider(desc.setTranslation(x - this.ox, y, z - this.oz));
    this.items.set(c.handle, { c, x, y, z }); this.dirty = true;
    return c;
  }
  addMesh(v: Float32Array, i: Uint32Array, x: number, z: number) {
    return i.length ? this.add(RAPIER.ColliderDesc.trimesh(v, i), x, 0, z) : null;
  }
  addBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0) {
    return this.add(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }), x, y, z);
  }
  addCylinder(x: number, y: number, z: number, hh: number, r: number) { return this.add(RAPIER.ColliderDesc.cylinder(hh, r), x, y, z); }
  /** Repositions a kinematic obstacle (traffic). Costs one broad-phase refresh per tick when used. */
  moveBox(c: Collider, x: number, y: number, z: number, yaw: number) { const i = this.items.get(c.handle); if (!i) return; i.x = x; i.y = y; i.z = z; c.setTranslation({ x: x - this.ox, y, z: z - this.oz }); c.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }); this.dirty = true; }
  remove(c: Collider | null | undefined) {
    if (c && this.items.delete(c.handle)) { this.world.removeCollider(c, false); this.dirty = true; }
  }

  /** Refreshes the broad phase after collider changes. There are no dynamic bodies: characters are query-driven. */
  step() { if (this.dirty) { this.dirty = false; this.world.step(); } }

  /** Moves the origin and every collider together; callers' coordinates are unaffected. */
  rebase(x: number, z: number) {
    this.ox = x; this.oz = z; this.rebases++;
    for (const i of this.items.values()) i.c.setTranslation({ x: i.x - x, y: i.y, z: i.z - z });
    this.world.step();
  }

  raycast(o: Vector3, dir: Vector3, max: number, out: Hit): boolean {
    const r = this.ray; r.origin.x = o.x - this.ox; r.origin.y = o.y; r.origin.z = o.z - this.oz; r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    const h = this.world.castRayAndGetNormal(r, max, true);
    if (!h) return false;
    out.t = h.timeOfImpact; out.point.copy(dir).multiplyScalar(out.t).add(o); out.normal.set(h.normal.x, h.normal.y, h.normal.z);
    // Trimesh faces are two-sided; always report the side the ray came from.
    if (out.normal.dot(dir) > 0) out.normal.negate();
    return true;
  }

  /** True when the open segment a-b (shortened by `slack` at the far end) is clear. */
  clear(a: Vector3, b: Vector3, slack = 0.4): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (d <= slack) return true;
    const r = this.ray; r.origin.x = a.x - this.ox; r.origin.y = a.y; r.origin.z = a.z - this.oz;
    r.dir.x = (b.x - a.x) / d; r.dir.y = (b.y - a.y) / d; r.dir.z = (b.z - a.z) / d;
    return this.world.castRay(r, d - slack, true) === null;
  }

  private shapeCast(shape: RAPIER.Shape, p: Vector3, d: Vector3, out: Hit): boolean {
    const len = d.length();
    if (len < 1e-7) return false;
    this.a.x = p.x - this.ox; this.a.y = p.y; this.a.z = p.z - this.oz; this.b.x = d.x / len; this.b.y = d.y / len; this.b.z = d.z / len;
    const h = this.world.castShape(this.a, IDENT, this.b, shape, 0, len, false);
    if (!h) return false;
    out.t = h.time_of_impact;
    out.normal.set(h.normal1.x, h.normal1.y, h.normal1.z);
    if (out.normal.x * d.x + out.normal.y * d.y + out.normal.z * d.z > 0) out.normal.negate();
    out.point.set(h.witness1.x + this.ox, h.witness1.y, h.witness1.z + this.oz);
    return true;
  }
  sweep(p: Vector3, d: Vector3, out: Hit, crouch = false) { return this.shapeCast(crouch ? this.crouched : this.capsule, p, d, out); }
  sweepBall(p: Vector3, d: Vector3, r: number, out: Hit) {
    let s = this.balls.get(r);
    if (!s) this.balls.set(r, (s = new RAPIER.Ball(r)));
    return this.shapeCast(s, p, d, out);
  }

  overlaps(p: Vector3, crouch = false): boolean {
    this.a.x = p.x - this.ox; this.a.y = p.y; this.a.z = p.z - this.oz;
    return this.world.intersectionWithShape(this.a, IDENT, crouch ? this.crouched : this.capsule) !== null;
  }

  /** Pushes a capsule out of shallow overlaps. Returns the distance corrected. */
  depenetrate(p: Vector3, crouch = false): number {
    const shape = crouch ? this.crouched : this.capsule; let total = 0;
    for (let k = 0; k < 4; k++) {
      this.a.x = p.x - this.ox; this.a.y = p.y; this.a.z = p.z - this.oz;
      let best = 0, nx = 0, ny = 0, nz = 0;
      this.world.intersectionsWithShape(this.a, IDENT, shape, (c) => {
        const h = c.contactShape(shape, this.a, IDENT, 0.0);
        if (h && h.distance < best) { best = h.distance; nx = h.normal1.x; ny = h.normal1.y; nz = h.normal1.z; }
        return true;
      });
      if (best > -1e-4) break;
      const m = Math.min(-best, 0.35) + 1e-3; p.x += nx * m; p.y += ny * m; p.z += nz * m; total += m;
    }
    return total;
  }
  dispose() { this.items.clear(); this.world.free(); }
}

export const newHit = (): Hit => ({ t: 0, point: new Vector3(), normal: new Vector3() });
