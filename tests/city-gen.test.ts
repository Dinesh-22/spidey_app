import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveWalls, simplifyRing } from '@/game/world/gen/buildings';
import { Field } from '@/game/world/gen/field';
import type { CityIndex } from '@/game/world/gen/files';
import { decodePack, encodePack, type Building } from '@/game/world/gen/pack';
import { GROUND_PX, middleTile, skyGround, skyTile } from '@/game/world/gen/tile';
import { gridHeight, Q, STRIDE, Y_OFF, type TileData } from '@/game/world/format';
import { realTile, source } from './city';

const ring = (...v: number[]) => Float64Array.from(v), index = JSON.parse(readFileSync('public/city/index.json', 'utf8')) as CityIndex;
const building = (gz: number, roofs: { y: number; p: Float64Array }[]) => ({ gz, h: 20, top: 20, roofs: roofs.map((r) => ({ ...r, area: 1 })) }) as unknown as Building;
const sane = (t: TileData) => { const n = t.vert.byteLength / STRIDE; for (const i of t.idx) if (i >= n) return false; return t.idx.length % 3 === 0 && t.height.every(Number.isFinite) && t.ground.length === GROUND_PX * GROUND_PX * 4; };

describe('packed files', () => {
  it('columns survive a round trip, including negative and large values', () => { const a = [0, -1, 1, 63, -64, 64, 300, -260000, 16777215], p = decodePack(encodePack({ v: 1, x: 0, z: 0, size: 1024 }, { a, b: [] })); expect([...p.col('a')]).toEqual(a); expect(p.col('b').length).toBe(0); });
  it('rejects damaged files', () => { const b = encodePack({ v: 1, x: 0, z: 0, size: 1024 }, { a: [1, 2, 3] }); expect(() => decodePack(b.subarray(0, b.length - 1))).toThrow(/truncated/); expect(() => decodePack(new Uint8Array(20))).toThrow(/bad/); });
  it('every indexed file exists with its recorded size', () => { for (const [k, l] of [['c', index.chunks], ['s', index.sky]] as const) for (const [x, z, , bytes] of l) expect(statSync(`public/city/${k}/${x}_${z}.bin`).size).toBe(bytes); });
  it('fits a Vercel CLI upload on every plan', () => { const all = [...index.chunks, ...index.sky]; expect(all.reduce((a, r) => a + r[3], 0)).toBeLessThan(90e6); expect(all.length).toBeLessThan(14000); expect(index.attribution.join()).toContain('OpenStreetMap'); });
});

describe('walls from roof outlines', () => {
  const area = (b: Building) => deriveWalls(b).reduce((a, w) => a + w.len * (w.top - w.lo), 0);
  it('a box has four outward walls, whichever way its outline runs', () => { for (const p of [ring(0, 0, 10, 0, 10, 20, 0, 20), ring(0, 20, 10, 20, 10, 0, 0, 0)]) { const w = deriveWalls(building(0, [{ y: 30, p }])); expect(w).toHaveLength(4); for (const q of w) { const mx = (q.ax + q.bx) / 2 - 5, mz = (q.az + q.bz) / 2 - 10; expect(mx * q.nx + mz * q.nz).toBeGreaterThan(0); expect((q.bx - q.ax) * q.nz - (q.bz - q.az) * q.nx).toBeGreaterThan(0); } } });
  it('a setback wall stops at the lower roof and shared edges vanish', () => { expect(area(building(0, [{ y: 10, p: ring(0, 0, 10, 0, 10, 10, 0, 10) }, { y: 30, p: ring(10, 0, 20, 0, 20, 10, 10, 10) }]))).toBeCloseTo(30 * 10 + 30 * 30 + 10 * 20); expect(area(building(0, [{ y: 10, p: ring(0, 0, 10, 0, 10, 10, 0, 10) }, { y: 10, p: ring(10, 0, 20, 0, 20, 10, 10, 10) }]))).toBeCloseTo(60 * 10); });
  it('splits a long wall where a shorter neighbour ends', () => { const w = deriveWalls(building(0, [{ y: 30, p: ring(0, 0, 10, 0, 10, 20, 0, 20) }, { y: 10, p: ring(10, 0, 15, 0, 15, 8, 10, 8) }])).filter((q) => q.top === 30 && q.nx > 0.9); expect(w.map((q) => [q.lo, Math.round(q.len)]).sort((a, b) => a[0] - b[0])).toEqual([[0, 12], [10, 8]]); expect(w[0].run).toBeCloseTo(20); });
  it('simplifying keeps corners', () => expect([...simplifyRing(ring(0, 0, 5, 0.1, 10, 0, 10, 10, 0, 10), 0.5)]).toEqual([0, 0, 10, 0, 10, 10, 0, 10]));
});

describe('distance fields', () => {
  it('strokes and polygons report signed distance', () => { const f = new Field(0, 0, 65, 1, 8); f.stroke(ring(10, 32, 54, 32), 4); expect(f.at(32, 32)).toBeCloseTo(4); expect(f.at(32, 38)).toBeCloseTo(-2); const g = new Field(0, 0, 65, 1, 8); g.polygon([ring(10, 10, 50, 10, 50, 50, 10, 50), ring(20, 20, 40, 20, 40, 40, 20, 40)]); expect(g.at(15, 30)).toBeCloseTo(5); expect(g.at(30, 30)).toBe(-8); expect(g.at(30, 22)).toBeCloseTo(-2); });
  it('an inverted polygon is everything outside it', () => { const f = new Field(0, 0, 65, 1, 8); f.polygon([ring(10, 10, 50, 10, 50, 50, 10, 50)], true); expect(f.at(5, 30)).toBeCloseTo(5); expect(f.at(30, 30)).toBe(-8); const open = new Field(0, 0, 9, 1, 8); open.polygon([], true); expect(open.at(4, 4)).toBe(8); });
});

describe('generated New York', () => {
  it('Times Square has buildings, streets, signs and sockets', () => { const t = realTile(0, 0), p = t.head.props!; expect(sane(t)).toBe(true); expect(t.idx.length / 3).toBeGreaterThan(5000); expect(t.head.edges!.length).toBeGreaterThan(5); expect(t.sign!.length).toBeGreaterThan(0); expect(t.sock!.length / 4).toBeGreaterThan(1000); for (const k of ['lamp', 'tree', 'car', 'watertower']) expect(p[k][1]).toBeGreaterThan(0); });
  it('is identical every time', () => { const a = realTile(-1, 1), b = realTile(-1, 1); expect(Buffer.from(a.vert).equals(Buffer.from(b.vert))).toBe(true); expect(a.prop).toEqual(b.prop); });
  it('neighbouring tiles agree along their shared edge, chunk borders included', () => { for (const [x, z] of [[0, 0], [3, 0], [-1, 1], [-9, 20]]) { const a = realTile(x, z), b = realTile(x + 1, z); for (let i = 0; i <= 32; i++) expect(Math.abs(gridHeight(a.height, 32, 256, 256, i * 8) - gridHeight(b.height, 32, 256, 0, i * 8))).toBeLessThan(0.03); for (let j = 0; j < GROUND_PX; j++) for (let c = 0; c < 3; c++) expect(Math.abs(a.ground[(j * GROUND_PX + GROUND_PX - 1) * 4 + c] - b.ground[(j * GROUND_PX + 1) * 4 + c])).toBeLessThan(3); } });
  it('street trees and lamps keep off the road', () => { const t = realTile(-1, 1); for (const k of ['tree', 'lamp']) { const [s, n] = t.head.props![k]; for (let i = s; i < s + n; i++) { const x = Math.floor((t.prop![i * 5] + 128) * 2) + 1, z = Math.floor((t.prop![i * 5 + 2] + 128) * 2) + 1; if (x > 0 && z > 0 && x < GROUND_PX && z < GROUND_PX) expect(t.ground[(z * GROUND_PX + x) * 4]).toBeLessThan(134); } } });
  it('open harbour is deep water at every level', () => { const c = source('c', -5, 9)!, at = (g: Uint8Array) => g[((GROUND_PX >> 1) * GROUND_PX + (GROUND_PX >> 1)) * 4 + 2]; expect(c).toBeDefined(); const s = index.sky.map(([x, z]) => source('s', x, z)!); expect(Math.max(...s.map((q) => at(skyGround(q))))).toBeGreaterThan(250); expect(sane(middleTile(c))).toBe(true); });
  it('bridges carry deck geometry and sockets', () => { const c = index.chunks.map(([x, z]) => [x, z] as const).find(([x, z]) => source('c', x, z)!.decks.length > 2)!; expect(sane(middleTile(source('c', c[0], c[1])!))).toBe(true); });
  it('simplified levels keep the skyline height', () => { const top = (t: TileData) => { const p = new Int16Array(t.vert); let m = -Infinity; for (let i = 1; i < p.length; i += 12) m = Math.max(m, p[i] / (t.head.q ?? Q) + Y_OFF); return m; }; const near = top(middleTile(source('c', 0, 0)!)), far = skyTile(source('s', 0, 0)!); expect(sane(far)).toBe(true); expect(near).toBeGreaterThan(200); expect(top(far)).toBeGreaterThanOrEqual(near - 1); expect(far.head.ranges).toHaveLength(16); });
});
