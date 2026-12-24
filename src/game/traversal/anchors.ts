import { Vector3 } from 'three';
import { SWING, ZIP } from '../config/tunables';
import { newHit, type PhysicsWorld } from '../physics/physics';
import type { LoadedTile, Socket, WorldStore } from '../world/store';

export interface AimContext { pos: Vector3; vel: Vector3; aim: Vector3; eye: Vector3 }
interface Cand { t: LoadedTile; i: number; s: number }

/** Pure score for a swing socket; higher is better, -Infinity rejects. dx,dy,dz = socket - player. */
export function swingScore(dx: number, dy: number, dz: number, aim: Vector3, vel: Vector3, side: number): number {
  const d = Math.hypot(dx, dy, dz);
  if (d < SWING.minDist || d > SWING.maxDist || dy < SWING.minRise) return -Infinity;
  const ah = Math.hypot(aim.x, aim.z) || 1, ax = aim.x / ah, az = aim.z / ah, hd = Math.hypot(dx, dz) || 1e-6;
  const fwd = (dx * ax + dz * az) / hd;
  // Backward anchors are allowed only when the player is really looking at them.
  const direct = (dx * aim.x + dy * aim.y + dz * aim.z) / d;
  if (fwd < Math.cos(SWING.cone) && direct < 0.93) return -Infinity;
  const vh = Math.hypot(vel.x, vel.z), go = vh > 4 ? (dx * vel.x + dz * vel.z) / (hd * vh) : fwd;
  const elev = dy / d, lat = dx * -az + dz * ax;
  const ideal = Math.min(26 + vh * 0.9, 58);
  return direct * 1.5 + fwd * 1.1 + go * 0.7 - Math.abs(elev - 0.72) * 1.5 - Math.abs(d - ideal) / 45 - Math.abs(lat) / 60 + (side !== 0 && Math.sign(lat) === side ? 0.18 : 0);
}

export class AnchorSelector {
  current: Socket | null = null; zip: { point: Vector3; stand: Vector3; normal: Vector3; tile: string; edge: boolean } | null = null;
  private hit = newHit(); private a = new Vector3(); private b = new Vector3(); private best: Cand[] = [];
  constructor(private world: WorldStore, private phys: PhysicsWorld) {}

  /** Best visible socket, or null. Deterministic: ties resolve by tile key then socket index. */
  pick(c: AimContext, side: number, exclude?: string, wide = false, strict = false): Socket | null {
    // `strict` keeps only sockets on the requested side of the aim line.
    const best = this.best; best.length = 0; const keep = this.current?.id;
    this.world.sockets(c.pos, SWING.maxDist, (t, i, x, y, z) => {
      let s = swingScore(x - c.pos.x, y - c.pos.y, z - c.pos.z, c.aim, c.vel, side);
      if (s === -Infinity || (strict && ((x - c.pos.x) * -c.aim.z + (z - c.pos.z) * c.aim.x) * side < 2)) return;
      const id = keep || exclude ? `${t.key}#${i}` : '';
      if (id && id === exclude) return;
      if (id && id === keep) s += 0.25;
      if (best.length === 14 && s < best[13].s) return;
      let k = best.length; const e = { t, i, s };
      while (k > 0 && (best[k - 1].s < s || (best[k - 1].s === s && (best[k - 1].t.key > t.key || (best[k - 1].t.key === t.key && best[k - 1].i > i))))) k--;
      best.splice(k, 0, e); if (best.length > 14) best.pop();
    });
    for (const e of best) {
      if (!wide && e.s < 0.2) break;
      const s = this.world.socket(e.t, e.i); this.b.copy(s.pos).addScaledVector(s.normal, 0.25);
      this.a.copy(c.pos); this.a.y += 0.6;
      if (this.phys.clear(this.a, this.b, 0.15)) return s;
    }
    return null;
  }

  /** Point under the reticle, snapped to a nearby roof edge when one is close to the aim ray. */
  pickZip(c: AimContext) {
    this.zip = null; const near: Cand[] = [];
    this.world.sockets(c.pos, ZIP.range, (t, i, x, y, z) => {
      if (t.data.sock![i * 4 + 3] & 1) return;
      const dx = x - c.eye.x, dy = y - c.eye.y, dz = z - c.eye.z, d = Math.hypot(dx, dy, dz), k = Math.acos(Math.min(1, (dx * c.aim.x + dy * c.aim.y + dz * c.aim.z) / d));
      if (k > ZIP.aimCone || Math.hypot(x - c.pos.x, y - c.pos.y, z - c.pos.z) < 6) return;
      near.push({ t, i, s: k + d * 0.0006 });
    });
    near.sort((x, y) => x.s - y.s || x.i - y.i);
    for (const e of near.slice(0, 5)) {
      const s = this.world.socket(e.t, e.i); this.a.copy(c.pos); this.a.y += 0.6; this.b.copy(s.pos).addScaledVector(s.normal, 0.3);
      if (this.phys.clear(this.a, this.b, 0.2)) {
        // Probe down just inside the edge for the actual standable top (parapet or roof).
        // Baked parapets are 0.3 m thick: aim for their centre line, not the gutter behind them.
        this.a.copy(s.pos).addScaledVector(s.normal, -0.15); this.a.y += 2.2;
        if (this.phys.raycast(this.a, DOWN, 4, this.hit) && this.hit.normal.y > 0.7) {
          const stand = this.hit.point.clone(); stand.y += 0.54; // crouched capsule centre
          if (!this.phys.overlaps(stand, true)) return (this.zip = { point: s.pos, stand, normal: s.normal, tile: s.tile, edge: true });
        }
      }
    }
    if (this.phys.raycast(c.eye, c.aim, ZIP.range, this.hit)) {
      const p = this.hit.point.clone(), n = this.hit.normal.clone(), d = p.distanceTo(c.pos);
      if (d > 6 && this.world.isSolid(p.x, p.z)) {
        const stand = p.clone().addScaledVector(n, n.y > 0.7 ? 0.92 : 0.45), t = this.world.tileAt(p.x, p.z)!;
        this.a.copy(c.pos); this.a.y += 0.4;
        if (this.phys.clear(this.a, stand, 0.1)) this.zip = { point: p, stand, normal: n, tile: t.key, edge: false };
      }
    }
    return this.zip;
  }
}
const DOWN = new Vector3(0, -1, 0);
