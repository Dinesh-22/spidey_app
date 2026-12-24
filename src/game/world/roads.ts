import { gridHeight, type Edge } from './format';
import type { Entry } from './streamer';
import { TILE } from './store';

export interface Road { id: string; n0: number; n1: number; pts: Float32Array; cum: Float32Array; len: number; w: number; lanes: number; oneway: boolean; cls: number; c0: number; c1: number; tile: string }
export interface RoadPoint { x: number; y: number; z: number; dx: number; dz: number }

/** Road graph for resident tiles, assembled from per-tile edges that share global node ids. */
export class RoadGraph {
  roads = new Map<string, Road>(); nodes = new Map<number, Road[]>();
  addTile(e: Entry) {
    const d = e.tile!.data, h = d.head, p = d.epts!; (h.edges ?? []).forEach((q: Edge, i) => {
      const [n0, n1, w, lanes, one, cls, start, count, c0, c1] = q, pts = new Float32Array(count * 3), cum = new Float32Array(count);
      for (let k = 0; k < count; k++) { const lx = p[(start + k) * 2], lz = p[(start + k) * 2 + 1]; pts[k * 3] = lx + h.tx * TILE; pts[k * 3 + 1] = gridHeight(d.height, h.grid, TILE, lx, lz); pts[k * 3 + 2] = lz + h.tz * TILE; if (k) cum[k] = cum[k - 1] + Math.hypot(pts[k * 3] - pts[k * 3 - 3], pts[k * 3 + 2] - pts[k * 3 - 1]); }
      const r: Road = { id: `${e.key}:${i}`, n0, n1, pts, cum, len: cum[count - 1], w, lanes, oneway: !!one, cls, c0, c1, tile: e.key }; if (r.len < 1) return; this.roads.set(r.id, r); for (const n of [n0, n1]) { const l = this.nodes.get(n); if (l) l.push(r); else this.nodes.set(n, [r]); }
    });
  }
  removeTile(key: string) { for (const r of [...this.roads.values()]) if (r.tile === key) { this.roads.delete(r.id); for (const n of [r.n0, r.n1]) { const l = this.nodes.get(n)?.filter((x) => x !== r); if (l?.length) this.nodes.set(n, l); else this.nodes.delete(n); } } }
  /** Position at distance s along the road; direction is unit horizontal in the n0->n1 sense. */
  static at(r: Road, s: number, o: RoadPoint): RoadPoint {
    s = Math.min(Math.max(s, 0), r.len); let i = 0; while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++; const l = r.cum[i + 1] - r.cum[i] || 1, k = (s - r.cum[i]) / l, a = i * 3, p = r.pts; o.dx = (p[a + 3] - p[a]) / l; o.dz = (p[a + 5] - p[a + 2]) / l; o.x = p[a] + (p[a + 3] - p[a]) * k; o.y = p[a + 1] + (p[a + 4] - p[a + 1]) * k; o.z = p[a + 2] + (p[a + 5] - p[a + 2]) * k; return o;
  }
  /** Signals alternate by street axis with a per-node offset. The Manhattan grid is ~29 degrees off north. */
  static green(node: number, dx: number, dz: number, t: number): boolean { const avenue = Math.abs(dx * 0.485 - dz * 0.875) > 0.7, ph = (t / 13 + ((node * 7) % 5) * 0.07) % 2; return avenue ? ph < 0.92 : ph > 1 && ph < 1.92; }
}
