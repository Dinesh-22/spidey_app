/** Deterministic synthetic district in the real tile format, plus real tiles generated from the packed city. */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { initPhysics, PhysicsWorld } from '@/game/physics/physics';
import { Q, STRIDE, Y_OFF, type TileData } from '@/game/world/format';
import { decodePack, readSource, type Source } from '@/game/world/gen/pack';
import { detailTile } from '@/game/world/gen/tile';
import { WorldStore } from '@/game/world/store';
import { Player, type CameraIntent } from '@/game/character/player';
import { makeFrame, type InputFrame } from '@/game/input/buffer';
import type { Action } from '@/game/input/actions';

export interface Box { x: number; z: number; w: number; d: number; h: number }
export function boxTile(tx: number, tz: number, boxes: Box[], ground = 0): TileData {
  const size = 256, cx = (tx + 0.5) * size, cz = (tz + 0.5) * size, P: number[] = [], I: number[] = [], S: number[] = [];
  const quad = (q: number[][]) => { const b = P.length / 3; for (const v of q) P.push(...v); I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (const b of boxes) {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, t = ground + b.h, g = ground - 1;
    quad([[x0, g, z1], [x1, g, z1], [x1, t, z1], [x0, t, z1]]); quad([[x1, g, z0], [x0, g, z0], [x0, t, z0], [x1, t, z0]]);
    quad([[x1, g, z1], [x1, g, z0], [x1, t, z0], [x1, t, z1]]); quad([[x0, g, z0], [x0, g, z1], [x0, t, z1], [x0, t, z0]]); quad([[x0, t, z1], [x1, t, z1], [x1, t, z0], [x0, t, z0]]);
    const sock = (x: number, z: number, a: number) => { for (let y = t - 0.4, k = 0; y > ground + 9; y -= 14, k++) S.push(Math.round((x - cx) * Q), Math.round((y - Y_OFF) * Q), Math.round((z - cz) * Q), Math.round((a / Math.PI) * 8000) * 2 + (k ? 1 : 0)); };
    for (let x = x0 + 4; x < x1; x += 9) { sock(x, z1, 0); sock(x, z0, Math.PI); }
    for (let z = z0 + 4; z < z1; z += 9) { sock(x1, z, Math.PI / 2); sock(x0, z, -Math.PI / 2); }
  }
  const vert = new ArrayBuffer((P.length / 3) * STRIDE), v = new Int16Array(vert);
  for (let i = 0; i < P.length / 3; i++) { v[i * 12] = Math.round((P[i * 3] - cx) * Q); v[i * 12 + 1] = Math.round((P[i * 3 + 1] - Y_OFF) * Q); v[i * 12 + 2] = Math.round((P[i * 3 + 2] - cz) * Q); }
  return {
    head: { v: 1, lod: 0, tx, tz, size, grid: 32, clamp: 8, u32: false, top: 60, chunks: I.length ? [[0, I.length]] : [], props: {}, edges: [] },
    cx, cz, vert, idx: new Uint16Array(I), height: new Float32Array(33 * 33).fill(ground), ground: new Uint8Array(), cls: new Uint8Array(4096), mark: new Int16Array(), prop: new Float32Array(), sock: new Int16Array(S), epts: new Float32Array(),
  };
}

/** Avenue running along -Z at x=0 (24 m wide), blocks 60 m long with 14 m cross streets, 45-75 m towers. */
export function avenueBoxes(tx: number, tz: number): Box[] {
  const out: Box[] = [];
  for (let z = -2000; z < 2000; z += 74) for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
    const b = { x: s * (12 + 20 + k * 58), z: z + 30, w: 40, d: 60, h: 45 + ((Math.abs(z * 7 + s * 31 + k * 13) % 31)) };
    if (Math.floor(b.x / 256) === tx && Math.floor(b.z / 256) === tz) out.push(b);
  }
  return out;
}

export async function rig(tiles: TileData[], spawn: Vector3, yaw = 0) {
  await initPhysics();
  const phys = new PhysicsWorld(), world = new WorldStore(phys);
  for (const t of tiles) { const l = world.add(t); while (!world.solidifyStep(l)); }
  phys.step();
  const player = new Player(phys, world); player.spawn(spawn, yaw);
  const cam: CameraIntent = { yaw, aim: new Vector3(-Math.sin(yaw), 0.15, -Math.cos(yaw)).normalize(), eye: new Vector3() };
  let prev = new Set<Action>(); const log: string[] = [];
  const step = (held: Action[] = [], mx = 0, my = 0, n = 1) => {
    for (let i = 0; i < n; i++) {
      const h = new Set(held), f: InputFrame = makeFrame(held, held.filter((a) => !prev.has(a)), [...prev].filter((a) => !h.has(a)), mx, my); prev = h;
      cam.eye.copy(player.pos).addScaledVector(cam.aim, -5); cam.eye.y += 1; player.tick(f, cam, 1 / 60); phys.step();
      for (const e of player.events.splice(0)) log.push(e.type);
    }
  };
  const look = (y: number, pitch = 0.15) => { cam.yaw = y; cam.aim.set(-Math.sin(y) * Math.cos(pitch), Math.sin(pitch), -Math.cos(y) * Math.cos(pitch)); };
  return { phys, world, player, cam, step, look, log };
}
export const avenue = (spawn: Vector3, yaw = 0, r = 4) => {
  const t: TileData[] = []; for (let x = -2; x < 2; x++) for (let z = -r; z < r; z++) t.push(boxTile(x, z, avenueBoxes(x, z))); return rig(t, spawn, yaw);
};
const sources = new Map<string, Source | undefined>();
export function source(kind: 'c' | 's', x: number, z: number): Source | undefined {
  const f = `public/city/${kind}/${x}_${z}.bin`; if (!sources.has(f)) sources.set(f, existsSync(f) ? readSource(decodePack(gunzipSync(readFileSync(f)))) : undefined); return sources.get(f);
}
/** A real New York tile, generated exactly as the game's workers do it. */
export const realTile = (x: number, z: number): TileData => detailTile(x, z, (a, b) => source('c', a, b));
export const energy = (p: Player, g: number) => 0.5 * p.vel.lengthSq() + g * p.pos.y;
