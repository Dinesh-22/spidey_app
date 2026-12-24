'use client';
import { useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import type { Game, Notice } from '@/game/runtime/game';
import type { ObjectiveView } from '@/game/missions/director';
import type { Settings } from '@/shared/settings';
import { Keyed } from './keys';
import { drawMap } from './mapTiles';
import { drawIcon, drawPlayer, marks, metres, miniSpan, toScreen, type MapView2D } from './navigation';

const FOES = 8, CUE_TIME = 0.45, v = new Vector3(), goalPos = new Vector3();
interface Slow { obj: ObjectiveView | null; line: string; combo: number; perf: string }
/** Positions that change every frame are written straight to the DOM; React only holds text sampled a few times a second. */
export default function Hud({ game, settings, perf, notice, caption }: { game: Game; settings: Settings; perf: boolean; notice: (Notice & { id: number }) | null; caption: string }) {
  const root = useRef<HTMLDivElement>(null), [slow, setSlow] = useState<Slow>({ obj: null, line: '', combo: 0, perf: '' }), showPerf = useRef(perf), access = settings.access; useEffect(() => { showPerf.current = perf; }, [perf]);
  useEffect(() => {
    const q = <T extends HTMLElement>(s: string) => root.current!.querySelector<T>(s)!, dot = q('.dot'), web = q('.web'), miniText = root.current!.querySelector('.minibox output'), anchor = q('.anchor'), zip = q('.zip'), lock = q('.lock'), goal = q('.goal'), sense = q('.sense'), goalText = q('.goal span'), goalArrow = q('.goal i'), hp = q('.hp'), hpBar = q('.hp i'), speed = root.current!.querySelector('.spd b'), tether = root.current!.querySelector<HTMLElement>('.spd i'), foes = [...root.current!.querySelectorAll<HTMLElement>('.foe')], timer = () => root.current?.querySelector('.time'), mini = root.current!.querySelector<HTMLCanvasElement>('.mini'), ctx = mini?.getContext('2d'); let t = 0, m = 0, last = '', span = 300;
    const place = (el: HTMLElement, p: Vector3 | null | undefined, edge = false, dy = 0): boolean => {
      if (!p) { el.style.display = 'none'; return false; } const w = innerWidth, h = innerHeight; v.copy(p); v.y += dy; v.project(game.rig.cam); const behind = v.z > 1; let x = v.x, y = v.y; if (behind) { x = -x; y = -y; } const out = behind || Math.abs(x) > 0.94 || Math.abs(y) > 0.9; if (out && !edge) { el.style.display = 'none'; return false; } if (out) { const k = Math.max(Math.abs(x) / (el === goal ? Math.min(0.92, 1 - 110 / w) : 0.92), Math.abs(y) / 0.86) || 1; x /= k; y /= k; }
      el.style.display = 'block'; el.style.transform = `translate(${((x + 1) / 2) * w}px,${((1 - y) / 2) * h}px)${out && el.classList.contains('foe') ? ` rotate(${Math.atan2(x * w, y * h) - Math.PI / 4}rad)` : ''}`; return out;
    };
    const frame = (dt: number) => {
      if (!root.current) return; const p = game.player, c = game.combat, d = game.director, sel = p.selector, airy = p.state !== 'recover'; place(anchor, airy && !p.rope && !c.engaged || p.airborne ? sel.current?.pos : null); place(zip, airy && sel.zip ? sel.zip.point : null); place(lock, c.lock?.pos, false, 0.2);
      const aim = c.aim, ready = airy && !p.onWall && aim.kind !== 'none' && aim.kind !== 'surface'; web.dataset.kind = aim.kind; place(web, ready ? aim.pos : null); const cue = game.time - game.webCue.t < CUE_TIME ? game.webCue.kind : aim.kind === 'surface' ? 'ready' : ''; if (dot.dataset.cue !== cue) dot.dataset.cue = cue;
      sense.style.opacity = String(c.sense); if (c.sense > 0) { const a = Math.atan2(-(c.senseFrom.x - p.pos.x), -(c.senseFrom.z - p.pos.z)) - game.rig.yaw; sense.style.transform = `rotate(${-a}rad)`; }
      const near = c.enemies.filter((e) => e.hostile).slice(0, FOES); foes.forEach((el, i) => { const e = near[i]; if (!e) { el.style.display = 'none'; return; } const off = place(el, e.pos, e.attacking || e === c.lock, 1.25); el.className = `abs foe${e.state === 'windup' ? ' wind' : ''}${e.health <= e.def.health * 0.4 ? ' weak' : ''}${off ? ' off' : ''}`; (el.firstElementChild as HTMLElement).style.width = `${(e.health / e.def.health) * 100}%`; });
      const dest = d.near && !d.active ? null : d.destination(), goalAt = dest && (dest.pos ? goalPos.copy(dest.pos) : goalPos.set(dest.x, p.pos.y, dest.z)), out = place(goal, goalAt, true, d.objective?.type === 'race' ? 0 : 2.5); let far = '';
      if (goalAt) { const up = goalAt.y - (p.pos.y - 0.9); far = metres(Math.hypot(goalAt.x - p.pos.x, goalAt.z - p.pos.z)); const s = `${far}${Math.abs(up) > 8 ? ` ${up > 0 ? '▲' : '▼'} ${Math.round(Math.abs(up))} m` : ''}`; if (goalText.textContent !== s) goalText.textContent = s; goalArrow.style.display = out ? 'block' : 'none'; let flip = false; if (out) { v.copy(goalAt).project(game.rig.cam); const f = v.z > 1 ? -1 : 1, angle = Math.atan2(v.x * f * innerWidth, v.y * f * innerHeight); goalArrow.style.transform = `rotate(${angle}rad)`; flip = Math.cos(angle) < 0.1; } goal.dataset.flip = String(flip); }
      hpBar.style.width = `${(p.health / p.maxHealth) * 100}%`; hp.classList.toggle('low', p.health < p.maxHealth * 0.3); if (speed) speed.textContent = String(Math.round(p.speed * 3.6)); if (tether) tether.style.width = `${Math.min(1, 1 - Math.max(0, c.tetherCool) / 1.1) * 100}%`; const tm = timer(); if (tm) tm.textContent = d.timeLeft !== null ? String(Math.ceil(d.timeLeft)) : d.timer.toFixed(2);
      if (ctx && mini && (m += dt) > 1 / 20) {
        // Wider when fast or high, eased so the scale never jumps.
        span += (miniSpan(p.speed, p.pos.y - p.groundY) - span) * Math.min(1, m * 1.8); m = 0; const W = mini.width, yaw = game.rig.yaw, s: MapView2D = { x: p.pos.x, z: p.pos.z, mpp: span / W, rot: yaw, w: W, h: W }, R = W / 2 - 20; drawMap(ctx, W, W, s.x, s.z, s.mpp, yaw); ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ff715b'; ctx.strokeStyle = '#060e20'; ctx.lineWidth = 3; for (const e of c.enemies) if (e.alive) { const [x, y] = toScreen(s, e.pos.x, e.pos.z); ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.stroke(); ctx.fill(); }
        for (const k of marks(d)) { let [x, y] = toScreen(s, k.x, k.z); const dx = x - W / 2, dy = y - W / 2, l = Math.hypot(dx, dy); if (l > R) { if (!k.target) continue; x = W / 2 + (dx * R) / l; y = W / 2 + (dy * R) / l; ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(dx, -dy)); ctx.fillStyle = '#f6f9ff'; ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(9, -8); ctx.lineTo(-9, -8); ctx.fill(); ctx.restore(); } drawIcon(ctx, k.kind, x, y, k.target ? 26 : 19); }
        if (d.objective?.type === 'race') for (const g of d.markers.slice(1)) { const [x, y] = toScreen(s, g.pos.x, g.pos.z); ctx.fillStyle = '#85deff'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
        const nx = W / 2 + Math.sin(yaw) * (W / 2 - 13), ny = W / 2 - Math.cos(yaw) * (W / 2 - 13); ctx.font = '900 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 5; ctx.strokeText('N', nx, ny); ctx.fillStyle = '#f6f9ff'; ctx.fillText('N', nx, ny); drawPlayer(ctx, W / 2, W / 2, yaw - p.yaw, 15); if (miniText && miniText.textContent !== far) miniText.textContent = far;
      }
      if ((t += dt) > 0.2) { t = 0; let text = ''; if (showPerf.current) { const s = game.tele.summary(), i = game.gl.info, k = game.streamer.stats, f = (x: number | null, n = 1) => (x === null ? 'n/a' : x.toFixed(n)); text = [`fps ${f(s.fps)}   p50 ${f(s.p50)}  p95 ${f(s.p95)}  p99 ${f(s.p99)} ms`, `sim ${f(s.sim, 2)}  cpu ${f(s.cpu, 2)}  gpu ${f(s.gpu, 2)} ms  scale ${game.resolutionScale.toFixed(2)}  shed ${game.tier}`, `draws ${i.render.calls}  tris ${(i.render.triangles / 1e6).toFixed(2)}M  tex ${i.memory.textures}  geo ${i.memory.geometries}`, `tiles ${k.near}+${k.mid}  queued ${k.queued}  colliders ${game.phys.count}  heap ${f(s.heap, 0)} MB`, `${p.state}  ${p.speed.toFixed(1)} m/s  ${p.pos.x.toFixed(0)}, ${p.pos.y.toFixed(0)}, ${p.pos.z.toFixed(0)}  dropped ${game.clock.dropped}`].join('\n'); }
        const next: Slow = { obj: d.view(p), line: d.lineT > 0 ? d.line : '', combo: c.comboHits >= 3 ? c.comboHits : 0, perf: text }, key = JSON.stringify([next.obj && { ...next.obj, target: null, timer: next.obj.timer !== null }, next.line, next.combo, next.perf]); if (key !== last) { last = key; setSlow(next); } }
    };
    return game.setFrameHook(frame);
  }, [game, access.minimap, access.speed]);
  const o = slow.obj;
  return (
    <div ref={root} className={`hud${access.contrast ? ' contrast' : ''}${access.reducedMotion ? ' calm' : ''}`} data-testid="hud">
      <div className="dot" /><div className="abs web" /><div className="sense" aria-hidden="true" /><div className="abs anchor" /><div className="abs zip" /><div className="abs lock" /><div className="abs goal"><i /><span /></div>{Array.from({ length: FOES }, (_, i) => <div key={i} className="abs foe"><i /></div>)}
      {o && <section className="obj" aria-live="polite"><em>{o.mission}</em><b>{o.text}</b>{o.timer !== null && <div className={`time${o.countdown ? ' down' : ''}`} />}{o.progress && <span>{o.progress}</span>}{o.hint && (access.hints || !game.director.active) && <p><Keyed text={o.hint} settings={settings} /></p>}</section>}
      <div className="vit">{access.minimap && <div className="minibox"><canvas className="mini" width={300} height={300} aria-label="Minimap" /><output aria-label="Distance to destination" /></div>}<div className="hp"><span>Suit integrity</span><div className="bar"><i /></div></div></div>
      {access.speed && <div className="spd"><b /><small>km/h</small><div className="tet" title="Tether"><i /></div></div>}
      {slow.combo > 0 && <div className="combo">{slow.combo} <small>hits</small></div>}
      {notice && (notice.kind === 'banner' ? <div key={notice.id} className="banner"><span>{notice.sub}</span><b>{notice.text}</b></div> : <div key={notice.id} className={`toast ${notice.kind}`}>{notice.text}</div>)}
      {caption && access.captions && <div className="cap">[{caption}]</div>}{slow.line && <div className="radio" role="status">{slow.line}</div>}{perf && slow.perf && <pre className="perf" data-testid="perf">{slow.perf}</pre>}
    </div>);
}
