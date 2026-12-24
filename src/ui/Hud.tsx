'use client';
import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import type { Game, Notice } from '@/game/runtime/game';
import type { ObjectiveView } from '@/game/missions/director';
import type { Settings } from '@/shared/settings';
import { Keyed } from './keys';
import { drawMap } from './mapTiles';

const FOES = 8, v = new Vector3();
interface Slow { obj: ObjectiveView | null; line: string; combo: number; perf: string }
/** Positions that change every frame are written straight to the DOM; React only holds text sampled a few times a second. */
export default function Hud({ game, settings, perf, notice, caption }: { game: Game; settings: Settings; perf: boolean; notice: (Notice & { id: number }) | null; caption: string }) {
  const root = useRef<HTMLDivElement>(null), [slow, setSlow] = useState<Slow>({ obj: null, line: '', combo: 0, perf: '' }), showPerf = useRef(perf), access = settings.access; useEffect(() => { showPerf.current = perf; }, [perf]);
  useEffect(() => {
    const q = <T extends HTMLElement>(s: string) => root.current!.querySelector<T>(s)!, anchor = q('.anchor'), zip = q('.zip'), lock = q('.lock'), goal = q('.goal'), sense = q('.sense'), goalText = q('.goal span'), hp = q('.hp'), hpBar = q('.hp i'), speed = root.current!.querySelector('.spd b'), tether = root.current!.querySelector<HTMLElement>('.spd i'), foes = [...root.current!.querySelectorAll<HTMLElement>('.foe')], timer = () => root.current?.querySelector('.time'), mini = root.current!.querySelector<HTMLCanvasElement>('.mini'), ctx = mini?.getContext('2d'); let t = 0, m = 0, last = '';
    const place = (el: HTMLElement, p: Vector3 | null | undefined, edge = false, dy = 0): boolean => {
      if (!p) { el.style.display = 'none'; return false; } const w = innerWidth, h = innerHeight; v.copy(p); v.y += dy; v.project(game.rig.cam); const behind = v.z > 1; let x = v.x, y = v.y; if (behind) { x = -x; y = -y; } const out = behind || Math.abs(x) > 0.94 || Math.abs(y) > 0.9; if (out && !edge) { el.style.display = 'none'; return false; } if (out) { const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.86) || 1; x /= k; y /= k; }
      el.style.display = 'block'; el.style.transform = `translate(${((x + 1) / 2) * w}px,${((1 - y) / 2) * h}px)${out && el.classList.contains('foe') ? ` rotate(${Math.atan2(x * w, y * h) - Math.PI / 4}rad)` : ''}`; return out;
    };
    const frame = (dt: number) => {
      if (!root.current) return; const p = game.player, c = game.combat, d = game.director, sel = p.selector, airy = p.state !== 'recover'; place(anchor, airy && !p.rope && !c.engaged || p.airborne ? sel.current?.pos : null); place(zip, airy && sel.zip ? sel.zip.point : null); place(lock, c.lock?.pos, false, 0.2);
      sense.style.opacity = String(c.sense); if (c.sense > 0) { const a = Math.atan2(-(c.senseFrom.x - p.pos.x), -(c.senseFrom.z - p.pos.z)) - game.rig.yaw; sense.style.transform = `rotate(${-a}rad)`; }
      const near = c.enemies.filter((e) => e.hostile).slice(0, FOES); foes.forEach((el, i) => { const e = near[i]; if (!e) { el.style.display = 'none'; return; } const off = place(el, e.pos, e.attacking || e === c.lock, 1.25); el.className = `abs foe${e.state === 'windup' ? ' wind' : ''}${e.health <= e.def.health * 0.4 ? ' weak' : ''}${off ? ' off' : ''}`; (el.firstElementChild as HTMLElement).style.width = `${(e.health / e.def.health) * 100}%`; });
      const ob = d.objective, goalAt = game.mode === 'play' && (d.active || d.waypoint) && ob?.type !== 'feat' ? d.markers[0]?.pos : null; place(goal, goalAt, true, ob?.type === 'race' && !d.waypoint ? 0 : 2.5); if (goalAt) { const s = `${Math.round(goalAt.distanceTo(p.pos))} m`; if (goalText.textContent !== s) goalText.textContent = s; }
      hpBar.style.width = `${(p.health / p.maxHealth) * 100}%`; hp.classList.toggle('low', p.health < p.maxHealth * 0.3); if (speed) speed.textContent = String(Math.round(p.speed * 3.6)); if (tether) tether.style.width = `${Math.min(1, 1 - Math.max(0, c.tetherCool) / 1.1) * 100}%`; const tm = timer(); if (tm) tm.textContent = d.timer.toFixed(2);
      if (ctx && mini && (m += dt) > 1 / 20) {
        m = 0; const W = mini.width, yaw = game.rig.yaw, mpp = 300 / W; drawMap(ctx, W, W, p.pos.x, p.pos.z, mpp, yaw); const dot = (x: number, z: number, col: string, r: number, clamp: boolean) => { let dx = (x - p.pos.x) / mpp, dz = (z - p.pos.z) / mpp; const l = Math.hypot(dx, dz), R = W / 2 - 9; if (l > R) { if (!clamp) return; dx *= R / l; dz *= R / l; } ctx.setTransform(1, 0, 0, 1, W / 2, W / 2); ctx.rotate(yaw); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(dx, dz, r, 0, 7); ctx.fill(); ctx.strokeStyle = '#0b1018'; ctx.lineWidth = 2; ctx.stroke(); };
        for (const e of c.enemies) if (e.alive) dot(e.pos.x, e.pos.z, '#ff6a55', 5, false); for (const k of d.markers) dot(k.pos.x, k.pos.z, k.kind === 'relay' ? '#d77bff' : k.kind === 'gateNext' ? '#8ff0ff' : '#f0672a', 6, k === d.markers[0]);
        ctx.setTransform(1, 0, 0, 1, W / 2, W / 2); ctx.rotate(yaw - p.yaw); ctx.fillStyle = '#efe9da'; ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9); ctx.fill();
      }
      if ((t += dt) > 0.2) { t = 0; let text = ''; if (showPerf.current) { const s = game.tele.summary(), i = game.gl.info, k = game.streamer.stats, f = (x: number | null, n = 1) => (x === null ? 'n/a' : x.toFixed(n)); text = [`fps ${f(s.fps)}   p50 ${f(s.p50)}  p95 ${f(s.p95)}  p99 ${f(s.p99)} ms`, `sim ${f(s.sim, 2)}  cpu ${f(s.cpu, 2)}  gpu ${f(s.gpu, 2)} ms  scale ${game.resolutionScale.toFixed(2)}  shed ${game.tier}`, `draws ${i.render.calls}  tris ${(i.render.triangles / 1e6).toFixed(2)}M  tex ${i.memory.textures}  geo ${i.memory.geometries}`, `tiles ${k.near}+${k.mid}  queued ${k.queued}  colliders ${game.phys.count}  heap ${f(s.heap, 0)} MB`, `${p.state}  ${p.speed.toFixed(1)} m/s  ${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(0)}, ${p.pos.z.toFixed(0)}  dropped ${game.clock.dropped}`].join('\n'); }
        const next: Slow = { obj: d.view(p), line: d.lineT > 0 ? d.line : '', combo: c.comboHits >= 3 ? c.comboHits : 0, perf: text }, key = JSON.stringify([next.obj && { ...next.obj, target: null, timer: next.obj.timer !== null }, next.line, next.combo, next.perf]); if (key !== last) { last = key; setSlow(next); } }
    };
    return game.setFrameHook(frame);
  }, [game, access.minimap, access.speed]);
  const o = slow.obj;
  return (
    <div ref={root} className={`hud${access.contrast ? ' contrast' : ''}${access.reducedMotion ? ' calm' : ''}`} data-testid="hud">
      <div className="dot" /><div className="sense" aria-hidden="true" /><div className="abs anchor" /><div className="abs zip" /><div className="abs lock" /><div className="abs goal"><span /></div>{Array.from({ length: FOES }, (_, i) => <div key={i} className="abs foe"><i /></div>)}
      {o && <section className="obj" aria-live="polite"><em>{o.mission}</em><b>{o.text}</b>{o.timer !== null && <div className="time" />}{o.progress && <span>{o.progress}</span>}{o.hint && (access.hints || !game.director.active) && <p><Keyed text={o.hint} bindings={settings.bindings} /></p>}</section>}
      <div className="vit">{access.minimap && <canvas className="mini" width={300} height={300} aria-label="Minimap" />}<div className="hp"><span>Suit integrity</span><div className="bar"><i /></div></div></div>
      {access.speed && <div className="spd"><b /><small>km/h</small><div className="tet" title="Tether"><i /></div></div>}
      {slow.combo > 0 && <div className="combo">{slow.combo} <small>hits</small></div>}
      {notice && (notice.kind === 'banner' ? <div key={notice.id} className="banner"><span>{notice.sub}</span><b>{notice.text}</b></div> : <div key={notice.id} className={`toast ${notice.kind}`}>{notice.text}</div>)}
      {caption && access.captions && <div className="cap">[{caption}]</div>}{slow.line && <div className="radio" role="status">{slow.line}</div>}{perf && slow.perf && <pre className="perf" data-testid="perf">{slow.perf}</pre>}
    </div>);
}
