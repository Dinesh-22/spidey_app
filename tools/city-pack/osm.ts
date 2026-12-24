/** OpenStreetMap: osmium filters the regional extracts, this module types and projects the result. */
import { execFile } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { Era, Mat, ringArea } from '../../src/game/world/gen/pack';
import { lonLatToWorld } from '../../src/game/world/geo';
import { BBOX, CACHE, RAW } from './paths';

const DIR = path.join(CACHE, 'osm'), run = promisify(execFile);
const LAYERS: Record<string, { geometry: string; filter: string[] }> = {
  roads: { geometry: 'linestring', filter: ['w/highway'] },
  area: { geometry: 'polygon', filter: ['wr/leisure=park,garden,pitch,playground,golf_course', 'wr/landuse=grass,forest,cemetery,recreation_ground,meadow', 'wr/natural=wood,grassland,scrub,wetland,beach,sand', 'wr/natural=water', 'wr/waterway=riverbank'] },
  coast: { geometry: 'linestring', filter: ['w/natural=coastline'] },
  nodes: { geometry: 'point', filter: ['n/natural=tree'] },
  attr: { geometry: 'polygon', filter: ['wr/nycdoitt:bin'] },
};
/** Runs osmium once; finished files are kept, half-written ones never are. */
export async function extract() {
  mkdirSync(DIR, { recursive: true }); const file = (f: string) => path.join(DIR, f);
  const make = async (out: string, args: (tmp: string) => string[]) => { if (existsSync(file(out))) return; const tmp = file(`tmp-${out}`); await run('osmium', args(tmp)); renameSync(tmp, file(out)); };
  const src = { ny: path.join(RAW, 'new-york-latest.osm.pbf'), nj: path.join(RAW, 'data/raw/osm/new-jersey-latest.osm.pbf') };
  await Promise.all(Object.entries(src).map(([k, f]) => make(`${k}.osm.pbf`, (o) => ['extract', '-s', 'smart', '-b', BBOX.join(), f, '-o', o, '--overwrite'])));
  await make('all.osm.pbf', (o) => ['merge', file('ny.osm.pbf'), file('nj.osm.pbf'), '-o', o, '--overwrite']);
  await Promise.all(Object.entries(LAYERS).map(async ([k, l]) => {
    await make(`${k}.osm.pbf`, (o) => ['tags-filter', file('all.osm.pbf'), ...l.filter, '-o', o, '--overwrite']);
    await make(`${k}.geojsonseq`, (o) => ['export', file(`${k}.osm.pbf`), `--geometry-types=${l.geometry}`, '-f', 'geojsonseq', '-x', 'print_record_separator=false', '-o', o, '--overwrite']);
  }));
}
type Tags = Record<string, string | undefined>; type Pt = [number, number];
interface Feature { properties: Tags; geometry: { coordinates: unknown } }
async function* features(k: string): AsyncGenerator<Feature> { for await (const line of createInterface({ input: createReadStream(path.join(DIR, `${k}.geojsonseq`)), crlfDelay: Infinity })) if (line) yield JSON.parse(line) as Feature; }
const project = (c: Pt[]) => { const o = new Float64Array(c.length * 2); c.forEach(([lon, lat], i) => { const p = lonLatToWorld(lon, lat); o[i * 2] = p.x; o[i * 2 + 1] = p.z; }); return o; };

const WIDTH: Record<string, number> = { motorway: 3.6, trunk: 3.5, primary: 3.4, secondary: 3.3, tertiary: 3.3, residential: 3, unclassified: 3.1 }, LANES: Record<string, number> = { motorway: 3, trunk: 3, primary: 4, secondary: 4, tertiary: 3, residential: 2, unclassified: 2 }, CLS: Record<string, number> = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3 };
export interface Drive { p: Float64Array; w: number; lanes: number; oneway: boolean; cls: number; service: boolean; bridge: boolean; name: string }
export async function roads() {
  const drive: Drive[] = [], foot: { p: Float64Array; w: number; area: boolean }[] = [];
  for await (const f of features('roads')) {
    const t = f.properties, h = t.highway!, link = h.endsWith('_link'), base = h.replace('_link', ''); let p = project(f.geometry.coordinates as Pt[]);
    if (t.tunnel === 'yes' || t.tunnel === 'building_passage' || t.layer?.startsWith('-')) continue;
    if (['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'track'].includes(h)) {
      if (t.footway === 'sidewalk' || t.footway === 'crossing') continue; const e = p.length, ped = h === 'pedestrian', closed = ped && e > 6 && Math.hypot(p[0] - p[e - 2], p[1] - p[e - 1]) < 0.01;
      foot.push({ p: closed ? p.slice(0, e - 2) : p, w: ped ? 8 : 3, area: closed }); continue;
    }
    const service = h === 'service'; if (!(base in WIDTH) && !service && h !== 'living_street') continue;
    let lanes = parseInt(t.lanes ?? '', 10); if (!(lanes > 0)) lanes = link ? 1 : (LANES[base] ?? 1);
    const oneway = ['yes', '1', '-1'].includes(t.oneway ?? '') || base === 'motorway', bridge = !!t.bridge && t.bridge !== 'no'; let w = 4;
    if (service) lanes = 1;
    else {
      // Kerbside parking is rarely mapped; most surface streets have it on both sides.
      w = lanes * (WIDTH[base] ?? 3) + (base === 'motorway' || base === 'trunk' || link || t.bridge ? 0 : 4.8);
      // Manhattan avenues have 100 ft rights-of-way; OSM lane counts omit turn, bus and bike lanes.
      if (oneway && (base === 'primary' || base === 'secondary') && t.name?.includes('Avenue') && !link && !t.bridge) { w = Math.max(w, 17); lanes = Math.max(lanes, 4); }
    }
    if (t.oneway === '-1') { const q = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { q[i] = p[p.length - 2 - i]; q[i + 1] = p[p.length - 1 - i]; } p = q; }
    drive.push({ p, w: Math.min(w, 30), lanes, oneway, cls: CLS[base] ?? 4, service, bridge, name: t.name ?? '' });
  }
  return { drive, foot };
}
export async function areas() {
  const green: Float64Array[][] = [], lake: Float64Array[][] = [];
  for await (const f of features('area')) {
    const t = f.properties; if (t.leisure === 'playground' || (t.leisure === 'pitch' && t.surface && t.surface !== 'grass')) continue;
    for (const poly of f.geometry.coordinates as Pt[][][]) { const rings = poly.map((r) => project(r.slice(0, -1))).filter((r) => r.length >= 6); if (rings.length && Math.abs(ringArea(rings[0])) >= 20) (t.natural === 'water' || t.waterway ? lake : green).push(rings); }
  }
  return { green, lake };
}
export async function trees() { const o: number[] = []; for await (const f of features('nodes')) { const p = lonLatToWorld(...(f.geometry.coordinates as Pt)); o.push(p.x, p.z); } return Float64Array.from(o); }
export async function coastline() { const o: Pt[][] = []; for await (const f of features('coast')) o.push(f.geometry.coordinates as Pt[]); return o; }

const NAMED: Record<string, number> = { black: 0, white: 0xffffff, red: 0xff0000, brown: 0xa52a2a, gray: 0x808080, grey: 0x808080, beige: 0xf5f5dc, tan: 0xd2b48c, blue: 0x0000ff, green: 0x008000, yellow: 0xffff00, orange: 0xffa500, silver: 0xc0c0c0, maroon: 0x800000, darkgray: 0xa9a9a9, darkgrey: 0xa9a9a9, lightgray: 0xd3d3d3, lightgrey: 0xd3d3d3, ivory: 0xfffff0, pink: 0xffc0cb, darkred: 0x8b0000, lightblue: 0xadd8e6, cream: 0xfffdd0 };
const colour = (c?: string) => { if (!c) return -1; const s = c.toLowerCase().trim(), m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s); if (m) return parseInt(m[1].length === 3 ? [...m[1]].map((q) => q + q).join('') : m[1], 16); return NAMED[s] ?? -1; };
export interface Attr { mat: Mat; era: Era; colour: number; name?: string }
/** Facade hints by NYC Building Identification Number. Buildings without useful tags are left out. */
export async function attributes() {
  const out = new Map<number, Attr>(), MAT: Record<string, Mat> = { brick: Mat.Brick, glass: Mat.Glass, concrete: Mat.Concrete, plaster: Mat.Concrete, metal: Mat.Metal, stone: Mat.Stone, limestone: Mat.Stone, sandstone: Mat.Stone };
  for await (const f of features('attr')) {
    const t = f.properties, y = Number(/\d{4}/.exec(t.start_date ?? '')?.[0]), a: Attr = { mat: MAT[t['building:material'] ?? ''] ?? (['industrial', 'warehouse', 'garage', 'garages'].includes(t.building ?? '') ? Mat.Industrial : Mat.None), era: !y ? Era.Unknown : y < 1940 ? Era.Prewar : y >= 1985 ? Era.Modern : Era.Other, colour: colour(t['building:colour']), name: t.name };
    if (a.mat || a.era || a.colour >= 0 || a.name) for (const b of (t['nycdoitt:bin'] ?? '').split(';')) if (Number(b)) out.set(Number(b), a);
  }
  return out;
}
