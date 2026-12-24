import { addLampLight } from './env';
import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Sphere, Vector3, Vector4, type Material, type Texture } from 'three';
import { Q, Y_OFF } from '../world/format';
import type { Entry, TileSink } from '../world/streamer';
import { bindBuildingAttributes, facadeMaterial } from './facade';
import { groundMaterial, groundTexture } from './ground';

interface View { e: Entry; group: Group; geos: BufferGeometry[]; tex: Texture; mat: Material; build?: Mesh; ground: Mesh; bFull?: Uint16Array | Uint32Array; gFull: Uint32Array; mask: number }

/** Owns GPU objects for resident tiles, and hides coarse geometry wherever finer children are shown. */
export class TileView implements TileSink {
  readonly root = new Group(); private views = new Map<string, View>(); readonly facade = facadeMaterial(); version = 0;
  private paint = new MeshStandardMaterial({ roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  onTile?: (e: Entry, shown: boolean) => void;
  constructor() {
    this.root.matrixAutoUpdate = false; this.paint.customProgramCacheKey = () => 'paint';
    this.paint.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind;varying float vK;varying vec2 vP;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvK=aKind;vP=(modelMatrix*vec4(position,1.)).xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vK;varying vec2 vP;float hh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float hn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}')
        .replace('#include <color_fragment>', 'vec3 wc=vK>2.5?vec3(.045,.17,.085):vK>.5&&vK<1.5?vec3(.60,.38,.05):vec3(.56,.56,.54);float wear=smoothstep(.52,.86,hn(vP*2.3)*.6+hn(vP*11.)*.4);diffuseColor.rgb=mix(wc*(.78+.22*hn(vP*5.)),vec3(.045),wear*.7);'); addLampLight(s);
    };
  }

  show(e: Entry) {
    const { data: d, ground: g, bitmap } = e.tile!, h = d.head, group = new Group(), geos: BufferGeometry[] = []; group.position.set(d.cx, 0, d.cz); const q = h.q ?? Q;
    const gg = new BufferGeometry(); gg.setAttribute('position', new BufferAttribute(g.pos, 3)); gg.setAttribute('normal', new BufferAttribute(g.nor, 4, true)); gg.setIndex(new BufferAttribute(h.lod ? g.idx.slice() : g.idx, 1)); gg.boundingSphere = new Sphere(new Vector3(0, 30, 0), h.size * 0.72 + 60); geos.push(gg);
    const tex = groundTexture(bitmap!), mat = groundMaterial(tex, new Vector4(h.size, h.clamp, 0, 0)), ground = new Mesh(gg, mat); ground.receiveShadow = true; group.add(ground);
    const v: View = { e, group, geos, tex, mat, ground, gFull: g.idx, mask: 0 };
    if (d.idx.length) {
      const b = new BufferGeometry(); bindBuildingAttributes(b, d.vert); b.setIndex(new BufferAttribute(h.lod ? d.idx.slice() : d.idx, 1)); b.boundingSphere = new Sphere(new Vector3(0, (h.top / 2 - Y_OFF) * q, 0), Math.hypot(h.size * 0.75 + 40, h.top / 2 + 5) * q); geos.push(b);
      const m = new Mesh(b, this.facade); m.scale.setScalar(1 / q); m.position.y = Y_OFF; m.castShadow = m.receiveShadow = true; group.add(m); v.build = m; v.bFull = d.idx;
    }
    if (d.mark?.length) {
      const b = new BufferGeometry(), n = d.mark.length / 4, p = new Int16Array(n * 3), k = new Uint8Array(n), nn = new Int8Array(n * 3), idx = new Uint32Array((n / 4) * 6);
      for (let i = 0; i < n; i++) { p[i * 3] = d.mark[i * 4]; p[i * 3 + 1] = d.mark[i * 4 + 1]; p[i * 3 + 2] = d.mark[i * 4 + 2]; k[i] = d.mark[i * 4 + 3]; nn[i * 3 + 1] = 127; }
      for (let i = 0; i < n / 4; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      b.setAttribute('position', new BufferAttribute(p, 3)); b.setAttribute('normal', new BufferAttribute(nn, 3, true)); b.setAttribute('aKind', new BufferAttribute(k, 1)); b.setIndex(new BufferAttribute(idx, 1)); b.boundingSphere = new Sphere(new Vector3(0, (30 - Y_OFF) * Q, 0), 220 * Q); geos.push(b);
      const m = new Mesh(b, this.paint); m.scale.setScalar(1 / Q); m.position.y = Y_OFF; m.receiveShadow = true; group.add(m);
    }
    group.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; }); this.root.add(group); group.updateMatrixWorld(true);
    this.views.set(e.key, v); this.version++; this.remask(e); this.maskParent(e); this.onTile?.(e, true);
  }
  hide(e: Entry) {
    const v = this.views.get(e.key); if (!v) return; this.views.delete(e.key); this.root.remove(v.group); for (const g of v.geos) g.dispose(); v.tex.dispose(); v.mat.dispose(); this.version++; this.maskParent(e); this.onTile?.(e, false);
  }
  private maskParent(e: Entry) { if (e.lod < 2) { const p = this.views.get(`${e.lod + 1}/${Math.floor(e.x / 4)}_${Math.floor(e.z / 4)}`); if (p) this.remask(p.e); } }
  /** Rewrites the index buffers of an LOD1/2 cell to skip children that are drawn at higher detail. */
  private remask(e: Entry) {
    if (e.lod === 0) return; const v = this.views.get(e.key)!; let mask = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (this.views.has(`${e.lod - 1}/${e.x * 4 + i}_${e.z * 4 + j}`)) mask |= 1 << (j * 4 + i);
    if (mask === v.mask) return; v.mask = mask;
    const pack = (geo: BufferGeometry, full: Uint16Array | Uint32Array, ranges: [number, number][]) => { const ix = geo.index!, a = ix.array as Uint32Array; let n = 0; ranges.forEach(([s, c], k) => { if (!(mask & (1 << k)) && c) { a.set(full.subarray(s, s + c), n); n += c; } }); ix.needsUpdate = true; geo.setDrawRange(0, n); };
    if (v.build) { pack(v.build.geometry, v.bFull!, v.e.tile!.data.head.ranges!); v.build.visible = v.build.geometry.drawRange.count > 0; }
    pack(v.ground.geometry, v.gFull, v.e.tile!.ground.ranges); v.ground.visible = v.ground.geometry.drawRange.count > 0;
  }
  /** Only nearby geometry casts shadows. */
  shadowRange(p: Vector3, r: number) { for (const v of this.views.values()) if (v.build) v.build.castShadow = v.e.lod === 0 && Math.hypot(v.group.position.x - p.x, v.group.position.z - p.z) < r + 200; }
  near(): Iterable<Entry> { const out: Entry[] = []; for (const v of this.views.values()) if (v.e.lod === 0) out.push(v.e); return out; }
  get count() { return this.views.size; }
  dispose() { for (const v of [...this.views.values()]) this.hide(v.e); this.facade.dispose(); this.paint.dispose(); }
}
export const M4 = new Matrix4();
