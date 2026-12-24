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
  /**
   * Place in the signal cycle, 0..2 half-cycles, counted from the start of green for a road heading (dx, dz).
   * Avenues and streets alternate; the Manhattan grid is ~29 degrees off north. Each node has a small offset.
   */
  static phase(node: number, dx: number, dz: number, t: number): number { return (t / SIGNAL.half + SIGNAL.offset(node) + (SIGNAL.avenue(dx, dz) ? 0 : 1)) % 2; }
  static signal(node: number, dx: number, dz: number, t: number): 'green' | 'amber' | 'red' { const p = RoadGraph.phase(node, dx, dz, t); return p < SIGNAL.green ? 'green' : p < SIGNAL.amber ? 'amber' : 'red'; }
  static green(node: number, dx: number, dz: number, t: number): boolean { return RoadGraph.signal(node, dx, dz, t) === 'green'; }
  /** Seconds until this road next gets a green, or 0 while it is not red: how long people have to walk across it. */
  static redLeft(node: number, dx: number, dz: number, t: number): number { const p = RoadGraph.phase(node, dx, dz, t); return p < SIGNAL.amber ? 0 : (2 - p) * SIGNAL.half; }
}
/** One timing table for the simulation and the visible lamps. After amber every approach is red until the next half-cycle. */
export const SIGNAL = {
  half: 18, green: 0.76, amber: 0.9, offset: (node: number) => ((((node * 7) % 5) + 5) % 5) * 0.07, avenue: (dx: number, dz: number) => Math.abs(dx * 0.485 - dz * 0.875) > 0.7,
  /** Packs what a signal prop needs to know into its spare number: offset step, plus 5 on avenues. */
  code: (node: number, dx: number, dz: number) => Math.round(SIGNAL.offset(node) / 0.07) + (SIGNAL.avenue(dx, dz) ? 5 : 0),
};
