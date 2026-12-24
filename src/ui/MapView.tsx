'use client';
import { useEffect, useRef, useState } from 'react';
import type { Game } from '@/game/runtime/game';
import { LEVELS, missionById, MISSIONS, type Mission } from '@/game/missions/data';
import { Icon } from './Icon';
import { drawMap } from './mapTiles';
import { drawIcon, drawLabels, drawPlayer, ICON, levelOf, markKind, marks, metres, toScreen, toWorld, type MapView2D, type Mark, type MarkKind } from './navigation';

const CROWDED = 7, ZOOM = { min: 0.6, max: 24, step: 1.5 }, PAN = 480;
const FILTERS = { story: 'Story', training: 'Training', trial: 'Trials', done: 'Completed', locked: 'Locked' } as const;
type Filter = keyof typeof FILTERS;
const STATUS = { locked: 'Locked', available: 'Available', active: 'In progress', completed: 'Completed', failed: 'Failed, ready to retry' };
const filterOf = (k: MarkKind, m: Mission | null): Filter | null => (k === 'done' || k === 'locked' ? k : m?.kind === 'trial' ? 'trial' : m?.kind === 'training' ? 'training' : null);

export default function MapView({ game, close, brief }: { game: Game; close: () => void; brief: (m: Mission) => void }) {
  const d = game.director, canvas = useRef<HTMLCanvasElement>(null), list = useRef<HTMLDivElement>(null);
  const view = useRef<MapView2D>({ x: game.player.pos.x, z: game.player.pos.z, mpp: 2.2, rot: 0, w: 1, h: 1 });
  const [sel, setSel] = useState<string | null>(() => d.active?.id ?? (typeof d.save.track === 'string' ? d.save.track : d.next()?.id) ?? null);
  const [hidden, setHidden] = useState<Filter[]>([]), [note, setNote] = useState(''), [, refresh] = useState(0);
  const live = useRef({ sel, hidden }); useEffect(() => { live.current = { sel, hidden }; }, [sel, hidden]);
  const shown = (m: Mark) => { const f = filterOf(m.kind, m.mission) ?? (m.mission ? 'story' : null); return m.target || !f || !live.current.hidden.includes(f); };
  const changed = (text: string) => { setNote(text); game.persist(); refresh((n) => n + 1); };
  const zoom = (k: number) => { const v = view.current; v.mpp = Math.min(ZOOM.max, Math.max(ZOOM.min, v.mpp * k)); };
  const recenter = () => { view.current.x = game.player.pos.x; view.current.z = game.player.pos.z; };
  const waypoint = (x: number, z: number) => { if (!game.streamer.covered(x, z)) return setNote('That spot is outside the city.'); d.track({ x, z }); changed(d.active ? 'Waypoint set. It appears when this mission ends.' : 'Waypoint set.'); };
  const clear = () => { d.track(null); changed('Destination cleared.'); };
  const track = (m: Mission) => { if (d.track(m.id)) changed(`Tracking ${m.title}.`); };
  /** From a marker: highlight it and reveal its entry. From the list: also centre the map on it. */
  const select = (m: Mission, centre: boolean) => { setSel(m.id); if (centre) { const k = marks(d).find((q) => q.mission === m); if (k) { view.current.x = k.x; view.current.z = k.z; } } };
  const api = useRef({ zoom, recenter, waypoint, clear, select, shown }); useEffect(() => { api.current = { zoom, recenter, waypoint, clear, select, shown }; });
  useEffect(() => { list.current?.querySelector(`[data-mission="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  useEffect(() => {
    const c = canvas.current!, x = c.getContext('2d')!, v = view.current, family = getComputedStyle(c).fontFamily, held = new Set<string>(); let raf = 0, last = performance.now(), pad = 0, drag: { x: number; y: number; moved: number } | null = null;
    /** Zoomed far out the missions share a few pixels, so only the ones that matter stay. */
    const visible = () => marks(d).filter((m) => api.current.shown(m) && (v.mpp < CROWDED || m.target || m.kind === 'next' || (!!m.mission && m.mission.id === live.current.sel)));
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw); const dt = Math.min(0.1, (now - last) / 1000), dpr = Math.min(2, devicePixelRatio); last = now; steer(dt);
      const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (!w || !h) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const s: MapView2D = { ...v, mpp: v.mpp / dpr, w, h }, p = game.player, size = 20 * dpr, l = visible(); drawMap(x, w, h, v.x, v.z, s.mpp, 0); x.setTransform(1, 0, 0, 1, 0, 0);
      const [px, py] = toScreen(s, p.pos.x, p.pos.z), spots = l.map((m) => [...toScreen(s, m.x, m.z), size, size] as [number, number, number, number]), to = l.find((m) => m.target);
      if (to) { const [a, b] = toScreen(s, to.x, to.z); x.setLineDash([10 * dpr, 8 * dpr]); x.lineWidth = 2.5 * dpr; x.strokeStyle = '#f6f9ffb0'; x.beginPath(); x.moveTo(px, py); x.lineTo(a, b); x.stroke(); x.setLineDash([]); }
      drawLabels(x, s, dpr, family, [...spots, [px, py, size, size]]);
      for (const m of l) { const [a, b] = toScreen(s, m.x, m.z), on = !!m.mission && m.mission.id === live.current.sel; drawIcon(x, m.kind, a, b, on ? size * 1.35 : size, on); if (m.target || (on && v.mpp < CROWDED)) { x.font = `800 ${13 * dpr}px ${family}`; x.textAlign = 'center'; x.lineJoin = 'round'; x.lineWidth = 4 * dpr; x.strokeStyle = '#060e20'; x.strokeText(m.label, a, b + size * 1.75); x.fillStyle = '#f6f9ff'; x.fillText(m.label, a, b + size * 1.75); } }
      drawPlayer(x, px, py, -p.yaw, 15 * dpr);
      if (document.activeElement === c || pad) { x.strokeStyle = '#f6f9ff'; x.lineWidth = 2 * dpr; x.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { x.moveTo(w / 2 + a * 5 * dpr, h / 2 + b * 5 * dpr); x.lineTo(w / 2 + a * 15 * dpr, h / 2 + b * 15 * dpr); } x.stroke(); }
    };
    /** Arrow keys and the right stick pan; triggers zoom, X recentres, Y drops or clears a waypoint. */
    const steer = (dt: number) => {
      let dx = Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft')), dy = Number(held.has('ArrowDown')) - Number(held.has('ArrowUp')); const g = navigator.getGamepads?.().find((q) => q?.connected && q.mapping === 'standard');
      if (g) { const dz = (n: number) => (Math.abs(n) < 0.18 ? 0 : n), b = (n: number) => !!g.buttons[n]?.pressed, now = Number(b(2)) | (Number(b(3)) << 1), edge = now & ~(pad & 3); dx += dz(g.axes[2]); dy += dz(g.axes[3]); if (b(7)) api.current.zoom(Math.exp(-1.6 * dt)); if (b(6)) api.current.zoom(Math.exp(1.6 * dt)); if (edge & 1) api.current.recenter(); if (edge & 2) { if (typeof d.save.track === 'object' && d.save.track) api.current.clear(); else api.current.waypoint(v.x, v.z); } pad = now | 4; }
      v.x += dx * PAN * v.mpp * dt; v.z += dy * PAN * v.mpp * dt;
    };
    const point = (e: { clientX: number; clientY: number }): [number, number, MapView2D] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, { ...v, w: r.width, h: r.height }]; };
    const pick = (px: number, py: number, s: MapView2D) => { const l = visible().map((m) => { const [a, b] = toScreen(s, m.x, m.z); return { m, r: Math.hypot(a - px, b - py) }; }).filter((q) => q.r < 20 && q.m.mission).sort((a, b) => a.r - b.r)[0]; if (l) api.current.select(l.m.mission!, false); else api.current.waypoint(...toWorld(s, px, py)); };
    const down = (e: PointerEvent) => { c.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: 0 }; }, move = (e: PointerEvent) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) }; v.x -= dx * v.mpp; v.z -= dy * v.mpp; };
    const up = (e: PointerEvent) => { if (drag && drag.moved < 5) pick(...point(e)); drag = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const [px, py, s] = point(e), a = toWorld(s, px, py); api.current.zoom(Math.exp(e.deltaY * 0.0012)); const b = toWorld({ ...v, w: s.w, h: s.h }, px, py); v.x += a[0] - b[0]; v.z += a[1] - b[1]; };
    const key = (e: KeyboardEvent) => {
      if (e.code.startsWith('Arrow')) { held.add(e.code); e.preventDefault(); } else if (e.code === 'Equal' || e.code === 'NumpadAdd') api.current.zoom(1 / ZOOM.step); else if (e.code === 'Minus' || e.code === 'NumpadSubtract') api.current.zoom(ZOOM.step);
      else if (e.code === 'Home') api.current.recenter(); else if (e.code === 'Delete' || e.code === 'Backspace') api.current.clear(); else if (e.code === 'Enter' && document.activeElement === c) { const r = c.getBoundingClientRect(); pick(r.width / 2, r.height / 2, { ...v, w: r.width, h: r.height }); }
    }, lift = (e: KeyboardEvent) => held.delete(e.code), drop = () => held.clear(), cancel = () => { drag = null; };
    raf = requestAnimationFrame(draw); c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', cancel); c.addEventListener('wheel', wheel, { passive: false }); addEventListener('keydown', key); addEventListener('keyup', lift); addEventListener('blur', drop);
    return () => { cancelAnimationFrame(raf); c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', cancel); c.removeEventListener('wheel', wheel); removeEventListener('keydown', key); removeEventListener('keyup', lift); removeEventListener('blur', drop); };
  }, [game, d]);

  const s = d.save, up = LEVELS[d.level], p = game.player.pos;
  const entry = (m: Mission) => {
    const kind = markKind(d, m), st = d.status(m.id), on = sel === m.id, tracked = d.destination()?.mission === m, need = missionById(m.needs);
    return <div key={m.id} data-mission={m.id} data-status={st} className={`entry${st === 'locked' ? ' off' : ''}`}>
      <button className="act" aria-pressed={on} aria-expanded={on} onClick={() => select(m, true)}><Icon kind={kind} /><span>{m.kind === 'story' ? `${levelOf(m)}. ` : ''}{m.title}<small>{tracked ? 'Tracking · ' : ''}{ICON[kind].name === STATUS[st] ? STATUS[st] : `${kind === 'next' ? 'Next mission · ' : ''}${STATUS[st]}`}{s.best[m.id] ? ` · best ${s.best[m.id].toFixed(2)} s` : ''}</small></span></button>
      {on && <div className="detail"><p>{m.brief}</p><dl className="facts"><div><dt>Difficulty</dt><dd>{m.difficulty}</dd></div><div><dt>Distance</dt><dd>{metres(Math.hypot(m.start.x - p.x, m.start.z - p.z))}</dd></div><div><dt>Reward</dt><dd>{s.done.includes(m.id) ? `${m.xp} XP, earned` : `${m.xp} XP`}</dd></div>{need && <div><dt>Requires</dt><dd>{need.title}{s.done.includes(need.id) ? ', done' : ''}</dd></div>}</dl>
        {st === 'locked' ? <p className="note">Finish {need?.title} to unlock this.</p> : st !== 'active' && <div className="pair"><button className="act primary" disabled={tracked} onClick={() => track(m)}>{tracked ? 'Tracked' : 'Track'}</button><button className="act" onClick={() => brief(m)}>Briefing</button></div>}</div>}
    </div>;
  };
  const rows = (test: (m: Mission) => boolean) => MISSIONS.filter((m) => test(m) && (d.status(m.id) === 'active' || !hidden.includes(filterOf(markKind(d, m), m) ?? 'story'))).map(entry);
  return <div className="mapv" data-testid="map">
    <div className="plan"><canvas ref={canvas} tabIndex={0} aria-label="City map. Arrow keys pan, plus and minus zoom, Enter sets a waypoint at the centre, Home returns to you." />
      <div className="tools" role="toolbar" aria-label="Map controls"><button title="Zoom in (+)" aria-label="Zoom in" onClick={() => zoom(1 / ZOOM.step)}>+</button><button title="Zoom out (-)" aria-label="Zoom out" onClick={() => zoom(ZOOM.step)}>−</button><button title="Back to me (Home)" onClick={recenter}>Find me</button><button title="Set a waypoint at the centre" onClick={() => waypoint(view.current.x, view.current.z)}>Waypoint here</button><button title="Clear (Delete)" disabled={!s.track} onClick={clear}>Clear destination</button></div>
      <details className="legend" open><summary>Legend</summary><ul>{(Object.keys(ICON) as MarkKind[]).map((k) => <li key={k}><Icon kind={k} size={14} />{ICON[k].name}</li>)}<li><i style={{ background: '#22382f' }} />Park</li><li><i style={{ background: '#0c1624' }} />Water</li><li><i style={{ background: '#565f6c' }} />Road</li></ul></details>
    </div>
    <aside><h1>City map</h1><p className="small">Suit level {d.level} · {s.xp} XP{up ? ` · ${up.xp - s.xp} to next perk` : ''}</p>
      <div className="seg" role="group" aria-label="Show on map">{(Object.keys(FILTERS) as Filter[]).map((f) => <button key={f} aria-pressed={!hidden.includes(f)} onClick={() => setHidden((h) => (h.includes(f) ? h.filter((q) => q !== f) : [...h, f]))}>{FILTERS[f]}</button>)}</div>
      <p className="small" role="status">{note || 'Drag to pan, scroll to zoom, click the map to set a waypoint.'}</p>
      <div className="entries" ref={list}><h3>Story</h3>{rows((m) => m.kind === 'story')}<h3>Optional</h3>{rows((m) => m.kind !== 'story')}</div>
      <div className="acts foot"><button className="act primary" autoFocus onClick={close}>Back to the city</button></div></aside>
  </div>;
}
