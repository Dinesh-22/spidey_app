/**
 * Packs the source map data into the small files the game generates its city from.
 *   npm run city:pack -- [nyc|manhattan|midtown] [--fresh]
 * Output: public/city/index.json, c/ (1,024 m chunks) and s/ (4,096 m skyline cells). Intermediates stay in tools/city-pack/.cache.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { LANDMARKS, simplifyRing } from '../../src/game/world/gen/buildings';
import type { CityIndex, FileRow } from '../../src/game/world/gen/files';
import { CHUNK, DM, encodePack, HPAD, HQ, HSTEP, MARGIN, putLine, ringArea, SKY, SKY_MARGIN, wayFlags, type Columns, type Deck, type PackHeader, type Path, type Source, type Way } from '../../src/game/world/gen/pack';
import { groundFields, SKY_CLAMP, SKYLINE } from '../../src/game/world/gen/tile';
import { lonLatToWorld } from '../../src/game/world/geo';
import { extractBuildings, readBuildings, type RawBuilding } from './gml';
import { landRings } from './land';
import * as osm from './osm';
import { AREAS, log, OUT } from './paths';
import { decks as buildDecks, graph } from './roads';
import { Terrain } from './terrain';

const TILE = 256, SKY_PX = 256, SKY_STEP = 4;
type Box = [x0: number, z0: number, x1: number, z1: number];
const boxOf = (p: ArrayLike<number>): Box => { const b: Box = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); } return b; };
const dm = (p: ArrayLike<number>) => Int32Array.from(p, (v) => Math.round(v * DM));

/** Even-odd test against many rings, with edges bucketed by row. */
class SeaIndex {
  private rows = new Map<number, number[]>();
  constructor(rings: Float64Array[]) { for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) for (let k = Math.floor(Math.min(r[i + 1], r[j + 1]) / 32), e = Math.floor(Math.max(r[i + 1], r[j + 1]) / 32); k <= e; k++) { const l = this.rows.get(k), q = [r[i], r[i + 1], r[j], r[j + 1]]; if (l) l.push(...q); else this.rows.set(k, q); } }
  sea = (x: number, z: number) => { const e = this.rows.get(Math.floor(z / 32)) ?? []; let land = false; for (let i = 0; i < e.length; i += 4) if (e[i + 1] > z !== e[i + 3] > z && x < ((e[i + 2] - e[i]) * (z - e[i + 1])) / (e[i + 3] - e[i + 1]) + e[i]) land = !land; return !land; };
}
/** Keeps the part of a ring on one side of an axis-aligned line. Cuts run along the line, beyond every clamp distance. */
function cut(p: Float64Array, axis: 0 | 1, at: number, keepAbove: boolean) {
  const o: number[] = [], inn = (i: number) => (keepAbove ? p[i + axis] >= at : p[i + axis] <= at); for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { if (inn(i) !== inn(j)) { const t = (at - p[j + axis]) / (p[i + axis] - p[j + axis]), q = [p[j] + (p[i] - p[j]) * t, p[j + 1] + (p[i + 1] - p[j + 1]) * t]; q[axis] = at; o.push(...q); } if (inn(i)) o.push(p[i], p[i + 1]); } return Float64Array.from(o);
}
const cell = (x: number, z: number) => x * 65536 + z;
class Grid<T> { private m = new Map<number, T[]>(); add(x: number, z: number, v: T) { const k = cell(x, z), l = this.m.get(k); if (l) l.push(v); else this.m.set(k, [v]); } get(x: number, z: number): T[] { return this.m.get(cell(x, z)) ?? []; } }
/** Files each feature under every cell its box reaches, margin included. */
function file<T>(items: T[], box: (t: T) => Box, size: number, margin: number) { const g = new Grid<T>(); for (const t of items) { const b = box(t); for (let x = Math.floor((b[0] - margin) / size), X = Math.floor((b[2] + margin) / size); x <= X; x++) for (let z = Math.floor((b[1] - margin) / size), Z = Math.floor((b[3] + margin) / size); z <= Z; z++) g.add(x, z, t); } return g; }
/** Clips polygons to every cell they reach. */
function fileAreas(items: Float64Array[][], size: number, margin: number) {
  const g = new Grid<Float64Array[]>();
  for (const rings of items) {
    const b = boxOf(rings[0]);
    for (let z = Math.floor((b[1] - margin) / size), Z = Math.floor((b[3] + margin) / size); z <= Z; z++) {
      const row = rings.map((r) => cut(cut(r, 1, z * size - margin, true), 1, (z + 1) * size + margin, false)).filter((r) => r.length >= 6);
      if (row.length) for (let x = Math.floor((b[0] - margin) / size), X = Math.floor((b[2] + margin) / size); x <= X; x++) { const c = row.map((r) => cut(cut(r, 0, x * size - margin, true), 0, (x + 1) * size + margin, false)).filter((r) => r.length >= 6); if (c.length) g.add(x, z, c); }
    }
  }
  return g;
}

function putBuildings(cols: Columns, head: PackHeader, list: RawBuilding[], attrs: Map<number, osm.Attr>, ox: number, oz: number, tilesWide: number, tx0: number, tz0: number) {
  const slot = (b: RawBuilding) => (b.tz - tz0) * tilesWide + b.tx - tx0; list.sort((a, b) => slot(a) - slot(b) || Math.floor(a.rings[0].p[1] / 320) - Math.floor(b.rings[0].p[1] / 320) || a.rings[0].p[0] - b.rings[0].p[0]);
  for (const k of ['bt', 'bg', 'bf', 'br', 'bn', 'by', 'bc']) cols[k] ??= []; let tile = 0, gz = 0; const last: [number, number] = [0, 0], names: Record<string, string> = {};
  list.forEach((b, i) => {
    const a = attrs.get(b.bin), roofs = b.roofs > 1 ? b.rings.slice(1) : b.rings, h = Math.max(...roofs.map((r) => r.y)) - b.gz, name = a?.name && (h > 600 || LANDMARKS.includes(a.name)) ? a.name : undefined; if (name) names[i] = name;
    cols.bt.push(slot(b) - tile); tile = slot(b); cols.bg.push(b.gz - gz); gz = b.gz; cols.br.push(b.roofs); cols.bf.push((a?.mat ?? 0) | ((a?.era ?? 0) << 3) | ((a?.colour ?? -1) >= 0 ? 32 : 0) | (name ? 64 : 0)); if (a && a.colour >= 0) cols.bc.push(a.colour);
    for (const r of b.rings) { cols.bn.push(r.p.length / 2); putLine(cols, 'b', r.p, ox * DM, oz * DM, last); } for (const r of roofs) cols.by.push(r.y - b.gz);
  });
  if (Object.keys(names).length) head.names = names;
}
function putTerrain(cols: Columns, land: Terrain, ox: number, oz: number, size: number) { const w = size / HSTEP + HPAD * 2, q = new Int32Array(w * w), H = (cols.h = [] as number[]); for (let j = 0, i = 0; j < w; j++) for (let k = 0; k < w; k++, i++) { q[i] = Math.round(land.at(ox + (k - HPAD + 0.5) * HSTEP, oz + (j - HPAD + 0.5) * HSTEP) * HQ); H.push(q[i] - (k ? q[i - 1] : 0) - (j ? q[i - w] : 0) + (k && j ? q[i - w - 1] : 0)); } }
function putDecks(cols: Columns, decks: Deck[], ox: number, oz: number) { const last: [number, number] = [0, 0]; for (const k of ['dn', 'dm', 'dy', 'dg']) cols[k] ??= []; for (const d of decks) { cols.dn.push(d.y.length); cols.dm.push(Math.round(d.width * DM), Math.round(d.w0 * DM), Math.round(d.w1 * DM)); for (const v of d.y) cols.dy.push(Math.round(v * 100)); for (const v of d.g) cols.dg.push(Math.round(v * 100)); putLine(cols, 'd', dm(d.p), ox * DM, oz * DM, last); } }

/** Writes to a scratch folder that replaces the old city only once everything succeeded. */
const NEXT = `${OUT}.next`; let total = 0;
function write(kind: 'c' | 's', head: PackHeader, cols: Columns): FileRow { const z = gzipSync(encodePack(head, cols), { level: 9 }); z.fill(0, 4, 8); const hash = createHash('sha256').update(z).digest('hex').slice(0, 10); writeFileSync(path.join(NEXT, kind, `${head.x}_${head.z}.bin`), z); total += z.length; return [head.x, head.z, hash, z.length]; }

async function main() {
  const args = process.argv.slice(2), area = args.find((a) => !a.startsWith('--')) ?? 'nyc', box = AREAS[area]; if (!box) throw new Error(`unknown area "${area}"; use ${Object.keys(AREAS).join(', ')}`);
  const corner = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => lonLatToWorld(x, y)), tx0 = Math.floor(Math.min(...corner.map((c) => c.x)) / TILE), tx1 = Math.ceil(Math.max(...corner.map((c) => c.x)) / TILE), tz0 = Math.floor(Math.min(...corner.map((c) => c.z)) / TILE), tz1 = Math.ceil(Math.max(...corner.map((c) => c.z)) / TILE);
  log('filtering OpenStreetMap'); await osm.extract();
  const files = await extractBuildings(args.includes('--fresh'));
  const [{ drive, foot }, { green, lake }, treesAll, coast, attrs] = [await osm.roads(), await osm.areas(), await osm.trees(), await osm.coastline(), await osm.attributes()];
  const land = landRings(coast); log(`${drive.length} roads, ${foot.length} paths, ${green.length} green areas, ${lake.length} lakes, ${attrs.size} tagged buildings, ${(land.reduce((a, r) => a + Math.abs(ringArea(r)), 0) / 1e6).toFixed(0)} km2 land`);
  const base: number[] = [], byChunk = new Grid<RawBuilding>(), bySky = new Grid<RawBuilding>(), X0 = Math.floor(tx0 / 4) - 1, X1 = Math.floor((tx1 - 1) / 4) + 1, Z0 = Math.floor(tz0 / 4) - 1, Z1 = Math.floor((tz1 - 1) / 4) + 1; let count = 0;
  for (const b of readBuildings(files)) {
    const p = b.rings[0].p, n = p.length / 2; let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i] / n / DM; z += p[i + 1] / n / DM; } base.push(x, z, b.gz / DM); const cx = Math.floor(b.tx / 4), cz = Math.floor(b.tz / 4); if (cx < X0 || cx > X1 || cz < Z0 || cz > Z1) continue;
    count++; byChunk.add(cx, cz, b); if (Math.max(...b.rings.map((r) => r.y)) - b.gz >= SKYLINE * DM) bySky.add(Math.floor(b.tx / 16), Math.floor(b.tz / 16), b);
  }
  log(`${count} buildings in the area`); const terrain = new Terrain(base); log('terrain done');
  const { sea } = new SeaIndex(land), ways = graph(drive, sea), spans = buildDecks(drive, sea, terrain); log(`${ways.length} road pieces, ${spans.length} bridge decks`);
  const paths: Path[] = foot, wayBox = (w: { p: ArrayLike<number>; w: number }): Box => { const b = boxOf(w.p), h = w.w / 2; return [b[0] - h, b[1] - h, b[2] + h, b[3] + h]; }, thin = (g: Float64Array[][], t: number) => g.map((r) => r.map((q) => simplifyRing(q, t)).filter((q) => q.length >= 6)).filter((r) => r.length), deckBox = (d: Deck): Box => { const b = boxOf(d.p), m = d.width / 2 + 12; return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; };

  rmSync(NEXT, { recursive: true, force: true }); for (const k of ['c', 's']) mkdirSync(path.join(NEXT, k), { recursive: true });
  const chunks: FileRow[] = [], sky: FileRow[] = [], bytes: Record<string, number> = {}; let cells = 0;
  {
    const W = file(ways, wayBox, CHUNK, MARGIN), P = file(paths, wayBox, CHUNK, MARGIN), G = fileAreas(thin(green, 0.4), CHUNK, MARGIN), L = fileAreas(thin(lake, 0.4), CHUNK, MARGIN), S = fileAreas(land.map((r) => [simplifyRing(r, 0.4)]), CHUNK, MARGIN), D = file(spans, deckBox, CHUNK, 0), T = new Grid<[number, number]>(); for (let i = 0; i < treesAll.length; i += 2) T.add(Math.floor(treesAll[i] / CHUNK), Math.floor(treesAll[i + 1] / CHUNK), [Math.round(treesAll[i] * DM), Math.round(treesAll[i + 1] * DM)]);
    for (let x = X0; x <= X1; x++) for (let z = Z0; z <= Z1; z++) {
      const ox = x * CHUNK, oz = z * CHUNK, head: PackHeader = { v: 1, x, z, size: CHUNK }, cols: Columns = {}; putBuildings(cols, head, byChunk.get(x, z), attrs, ox, oz, 4, x * 4, z * 4);
      { const l: [number, number] = [0, 0], q = W.get(x, z).sort((a, b) => a.p[0] - b.p[0]); for (const k of ['wn', 'ww', 'wf', 'wa', 'wb']) cols[k] = []; for (const e of q) { cols.wn.push(e.p.length / 2); cols.ww.push(Math.round(e.w * DM)); cols.wf.push(wayFlags(e)); cols.wa.push(Math.round(e.c0 * 20)); cols.wb.push(Math.round(e.c1 * 20)); putLine(cols, 'w', dm(e.p), ox * DM, oz * DM, l); } }
      { const l: [number, number] = [0, 0]; cols.pn = []; cols.pw = []; for (const e of P.get(x, z)) { cols.pn.push(e.p.length / 2); cols.pw.push(Math.round(e.w * DM) * (e.area ? -1 : 1)); putLine(cols, 'p', dm(e.p), ox * DM, oz * DM, l); } }
      for (const [k, g] of [['g', G], ['l', L], ['s', S]] as const) { const l: [number, number] = [0, 0]; cols[`${k}r`] = []; cols[`${k}n`] = []; for (const rings of g.get(x, z)) { cols[`${k}r`].push(rings.length); for (const r of rings) { cols[`${k}n`].push(r.length / 2); putLine(cols, k, dm(r), ox * DM, oz * DM, l); } } }
      { const l: [number, number] = [0, 0]; for (const t of T.get(x, z).sort((a, b) => Math.floor(a[1] / 400) - Math.floor(b[1] / 400) || a[0] - b[0])) putLine(cols, 't', t, ox * DM, oz * DM, l); }
      putTerrain(cols, terrain, ox, oz, CHUNK); putDecks(cols, D.get(x, z), ox, oz);
      // Every cell of the area is playable, parks and open water included: a gap would leave the player hanging.
      let mask = 0; for (let k = 0; k < 16; k++) { const i = x * 4 + (k & 3), j = z * 4 + (k >> 2); if (i >= tx0 && i < tx1 && j >= tz0 && j < tz1) { mask |= 1 << k; cells++; } }
      const row = write('c', head, cols); row[4] = mask; chunks.push(row); if (args.includes('--sizes')) for (const [k, v] of Object.entries(cols)) if (v.length) bytes[k[0]] = (bytes[k[0]] ?? 0) + gzipSync(encodePack(head, { [k]: v })).length - 60;
    }
    log(`${chunks.length} chunks, ${cells} playable tiles, ${(total / 1e6).toFixed(1)} MB`); if (args.includes('--sizes')) console.log(Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, `${(v / 1e6).toFixed(1)} MB`])));
  }
  {
    const W = file(ways, wayBox, SKY, SKY_MARGIN), P = file(paths, wayBox, SKY, SKY_MARGIN), G = fileAreas(thin(green, 2), SKY, SKY_MARGIN), L = fileAreas(thin(lake, 2), SKY, SKY_MARGIN), S = fileAreas(land.map((r) => [simplifyRing(r, 2)]), SKY, SKY_MARGIN), D = file(spans, deckBox, SKY, 0);
    for (let x = Math.floor(tx0 / 16); x <= Math.floor((tx1 - 1) / 16); x++) for (let z = Math.floor(tz0 / 16); z <= Math.floor((tz1 - 1) / 16); z++) {
      const ox = x * SKY, oz = z * SKY, head: PackHeader = { v: 1, x, z, size: SKY, ground: { px: SKY_PX, step: SKY_STEP } }, cols: Columns = {}, src: Source = { x, z, size: SKY, tiles: [], ways: W.get(x, z) as Way[], paths: P.get(x, z), green: G.get(x, z), lake: L.get(x, z), land: S.get(x, z).flat(), trees: new Float64Array(), decks: [], terrain: new Float32Array() };
      const { rgba } = groundFields(src, ox, oz, SKY, SKY_CLAMP, false, SKY_PX), n = SKY_PX + 2, M: number[] = (cols.m = []); for (let c = 0; c < 3; c++) for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) { const v = (q: number) => Math.round(rgba[q * 4 + c] / SKY_STEP); M.push(v(i) - (k ? v(i - 1) : j ? v(i - n) : 0)); }
      putBuildings(cols, head, bySky.get(x, z), attrs, ox, oz, 16, x * 16, z * 16); putTerrain(cols, terrain, ox, oz, SKY); putDecks(cols, D.get(x, z), ox, oz); sky.push(write('s', head, cols));
    }
  }
  const index: CityIndex = { version: 1, built: new Date().toISOString().slice(0, 10), attribution: ['Buildings: NYC 3D Building Model, NYC DoITT / OTI (NYC Open Data)', 'Roads, land use, attributes: © OpenStreetMap contributors, ODbL 1.0'], chunks, sky };
  writeFileSync(path.join(NEXT, 'index.json'), JSON.stringify(index)); if (existsSync(OUT)) rmSync(OUT, { recursive: true }); renameSync(NEXT, OUT);
  log(`${sky.length} skyline cells; ${readdirSync(path.join(OUT, 'c')).length + sky.length + 1} files, ${(total / 1e6).toFixed(1)} MB in ${path.relative(process.cwd(), OUT)}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
