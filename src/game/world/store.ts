import { Vector3 } from 'three';
import { CAR_SIZE, parkedKind } from './traffic';
import type { Collider, PhysicsWorld } from '../physics/physics';
import { buildSolid, gridHeight, PROP_STRIDE, Q, Y_OFF, type TileData } from './format';

export const TILE = 256;
export const tileKey = (x: number, z: number) => `${x},${z}`;
export const enum Surface { Pavement, Road, Grass, Water }

export interface Socket { id: string; tile: string; pos: Vector3; normal: Vector3; edge: boolean }

export interface LoadedTile {
  key: string; data: TileData; colliders: (Collider | null)[]; nextChunk: number; solid: boolean; pins: number;
}

/** Logical (non-visual) city state: resident LOD0 tiles, collision activation and world queries. */
export class WorldStore {
  tiles = new Map<string, LoadedTile>();
  constructor(readonly physics: PhysicsWorld) {}

  add(data: TileData): LoadedTile {
    const key = tileKey(data.head.tx, data.head.tz), t: LoadedTile = { key, data, colliders: [], nextChunk: 0, solid: false, pins: 0 };
    this.tiles.set(key, t);
    return t;
  }
  remove(key: string) {
    const t = this.tiles.get(key);
    if (!t) return;
    this.unsolidify(t); this.tiles.delete(key);
  }
  unsolidify(t: LoadedTile) {
    for (const c of t.colliders) this.physics.remove(c);
    t.colliders = []; t.nextChunk = 0; t.solid = false;
  }

  /** Builds the next collider piece. Returns true once the tile is fully solid. */
  solidifyStep(t: LoadedTile): boolean {
    if (t.solid) return true;
    const { data: d } = t, solid = (d.solid ??= buildSolid(d)), m = solid[t.nextChunk];
    if (t.nextChunk === 0) this.propColliders(t);
    t.colliders.push(this.physics.addMesh(m.v, m.i, d.cx, d.cz));
    if (++t.nextChunk >= solid.length) t.solid = true;
    return t.solid;
  }
  private propColliders(t: LoadedTile) {
    const { data: d } = t, p = d.prop!, P = this.physics;
    const each = (k: string, f: (x: number, y: number, z: number, r: number, s: number) => Collider | null) => {
      const r = d.head.props?.[k];
      if (r) for (let i = r[0]; i < r[0] + r[1]; i++) { const o = i * PROP_STRIDE; t.colliders.push(f(p[o] + d.cx, p[o + 1], p[o + 2] + d.cz, p[o + 3], p[o + 4])); }
    };
    each('watertower', (x, y, z, _r, s) => P.addCylinder(x, y + 3.6 * s, z, 3.6 * s, 1.75 * s));
    each('bulkhead', (x, y, z, r, s) => P.addBox(x, y + 1.35 * s, z, 1.5 * s, 1.35 * s, 2 * s, r));
    each('hvac', (x, y, z, r, s) => P.addBox(x, y + 0.85 * s, z, 1.1 * s, 0.85 * s, 1.5 * s, r));
    each('shelter', (x, y, z, r) => P.addBox(x, y + 1.27, z, 2.05, 1.27, 0.55, r));
    each('car', (x, y, z, r, s) => { const [l, w, h] = CAR_SIZE[parkedKind(s)]; return P.addBox(x, y + h / 2, z, w, h / 2, l - 0.08, r); });
  }

  tileAt(x: number, z: number) { return this.tiles.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE))); }
  isSolid(x: number, z: number) { return this.tileAt(x, z)?.solid ?? false; }

  /** Terrain elevation, or null when the region is not resident. */
  ground(x: number, z: number): number | null {
    const t = this.tileAt(x, z);
    return t ? gridHeight(t.data.height, t.data.head.grid, TILE, x - t.data.head.tx * TILE, z - t.data.head.tz * TILE) : null;
  }
  surface(x: number, z: number): Surface {
    const t = this.tileAt(x, z);
    if (!t) return Surface.Pavement;
    const i = Math.min(63, Math.floor((x - t.data.head.tx * TILE) / 4)), j = Math.min(63, Math.floor((z - t.data.head.tz * TILE) / 4));
    return t.data.cls![j * 64 + i];
  }

  /** Visits raw sockets of solid tiles within r. Sockets on unloaded or non-solid geometry are never offered. */
  sockets(p: Vector3, r: number, visit: (t: LoadedTile, i: number, x: number, y: number, z: number) => void) {
    // Buildings are owned by the tile holding their centroid, so walls can overhang by some metres.
    const m = r + 60, x0 = Math.floor((p.x - m) / TILE), x1 = Math.floor((p.x + m) / TILE), z0 = Math.floor((p.z - m) / TILE), z1 = Math.floor((p.z + m) / TILE), r2 = r * r;
    for (let tx = x0; tx <= x1; tx++) for (let tz = z0; tz <= z1; tz++) {
      const t = this.tiles.get(tileKey(tx, tz));
      if (!t?.solid) continue;
      const s = t.data.sock!, cx = t.data.cx, cz = t.data.cz;
      for (let i = 0; i < s.length; i += 4) {
        const x = s[i] / Q + cx, y = s[i + 1] / Q + Y_OFF, z = s[i + 2] / Q + cz, dx = x - p.x, dy = y - p.y, dz = z - p.z;
        if (dx * dx + dy * dy + dz * dz < r2) visit(t, i / 4, x, y, z);
      }
    }
  }
  socket(t: LoadedTile, i: number): Socket {
    const s = t.data.sock!, o = i * 4, a = ((s[o + 3] >> 1) / 8000) * Math.PI;
    return { id: `${t.key}#${i}`, tile: t.key, edge: (s[o + 3] & 1) === 0, normal: new Vector3(Math.sin(a), 0, Math.cos(a)), pos: new Vector3(s[o] / Q + t.data.cx, s[o + 1] / Q + Y_OFF, s[o + 2] / Q + t.data.cz) };
  }
  alive(s: Socket) { return this.tiles.get(s.tile)?.solid ?? false; }
  pin(key: string, d: 1 | -1) { const t = this.tiles.get(key); if (t) t.pins += d; }
}
