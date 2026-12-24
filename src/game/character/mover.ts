import { Vector3 } from 'three';
import { BODY } from '../config/tunables';
import { newHit, type PhysicsWorld } from '../physics/physics';

export interface Contact { wall: boolean; floor: boolean; ceiling: boolean; normal: Vector3; impact: number; travelled: number }

/** Swept collide-and-slide for the character capsule. All movement in the game goes through here. */
export class Mover {
  private rem = new Vector3(); private hit = newHit(); private planes = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()]; private crease = new Vector3();
  readonly contact: Contact = { wall: false, floor: false, ceiling: false, normal: new Vector3(), impact: 0, travelled: 0 };
  constructor(private phys: PhysicsWorld) {}

  /** Moves `p` by `delta`, clipping `v` against anything hit. */
  move(p: Vector3, delta: Vector3, v: Vector3, crouch = false): Contact {
    const c = this.contact, rem = this.rem.copy(delta), first = delta.length(); c.wall = c.floor = c.ceiling = false; c.impact = 0; c.travelled = 0; let np = 0;
    for (let k = 0; k < 5; k++) {
      const len = rem.length(); if (len < 1e-5) break;
      const inv = 1 / len; rem.multiplyScalar((len + BODY.skin) * inv);
      if (!this.phys.sweep(p, rem, this.hit, crouch)) { rem.multiplyScalar(len / (len + BODY.skin)); p.add(rem); c.travelled += len; break; }
      const n = this.hit.normal, dirDot = Math.min(-0.05, rem.dot(n) / (len + BODY.skin)), adv = Math.max(0, Math.min(len, this.hit.t + BODY.skin / dirDot));
      p.addScaledVector(rem, adv / (len + BODY.skin)); c.travelled += adv;
      rem.multiplyScalar(Math.max(0, len - adv) / (len + BODY.skin));
      const into = -v.dot(n);
      if (n.y > 0.6) c.floor = true; else if (n.y < -0.6) c.ceiling = true; else { if (!c.wall || into > c.impact) c.normal.copy(n); c.wall = true; }
      if (into > 0) { c.impact = Math.max(c.impact, into); v.addScaledVector(n, into); }
      const ri = rem.dot(n); if (ri < 0) rem.addScaledVector(n, -ri);
      // Against two planes, travel only along their crease; against three, stop.
      for (let i = 0; i < np; i++) if (rem.dot(this.planes[i]) < -1e-6) {
        this.crease.crossVectors(this.planes[i], n);
        if (this.crease.lengthSq() < 1e-6) { rem.set(0, 0, 0); break; }
        this.crease.normalize(); rem.copy(this.crease).multiplyScalar(rem.dot(this.crease)); v.copy(this.crease.multiplyScalar(v.dot(this.crease)));
      }
      if (np < 5) this.planes[np++].copy(n);
    }
    if (first > 0 && c.travelled < first * 0.02) this.phys.depenetrate(p, crouch);
    return c;
  }
}
