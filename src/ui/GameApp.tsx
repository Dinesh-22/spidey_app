'use client';
import { disposeMap } from './mapTiles';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Game, type Notice } from '@/game/runtime/game';
import { missionById, START, type Mission } from '@/game/missions/data';
import { loadSave, type SaveData } from '@/game/missions/save';
import { hasSavedSettings, loadSettings, PRESETS, saveSettings, type Settings } from '@/shared/settings';
import TitleScreen from './TitleScreen';
import Hud from './Hud';
import Loading from './Loading';
import MapView from './MapView';
import { Briefing, Outcome } from './MissionPanel';
import Photo from './Photo';
import SettingsPanel, { type Tab } from './Settings';
import Trailer from './Trailer';

type Phase = 'loading' | 'menu' | 'play' | 'pause' | 'map' | 'photo' | 'brief' | 'result' | 'error';
const webgl2 = () => { const c = document.createElement('canvas'), g = c.getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g; };

/** Owns menus and mode changes. The Game instance owns everything that happens per frame. */
export default function GameApp() {
  const canvas = useRef<HTMLCanvasElement>(null), [game, setGame] = useState<Game | null>(null), [phase, setPhaseState] = useState<Phase>('loading'), ph = useRef<Phase>('loading'), [panel, setPanelState] = useState<Tab | 'about' | 'new' | 'trailer' | null>(null), pn = useRef<typeof panel>(null), [k, setK] = useState(0), [error, setError] = useState(''), [settings, setSettingsState] = useState<Settings>(loadSettings), first = useRef(settings), [save, setSave] = useState<SaveData | null>(loadSave), [notice, setNotice] = useState<(Notice & { id: number }) | null>(null), [caption, setCaption] = useState(''), [perf, setPerf] = useState(false), [brief, setBrief] = useState<Mission | null>(null), nid = useRef(0), capTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setPhase = useCallback((p: Phase) => { ph.current = p; setPhaseState(p); }, []), setPanel = useCallback((p: typeof panel) => { pn.current = p; setPanelState(p); }, []);
  const setSettings = useCallback((s: Settings) => { setSettingsState(s); saveSettings(s); game?.apply(s); }, [game]);
  const enter = useCallback((g: Game, p: Phase) => { setPhase(p); setPanel(null); if (p !== 'play') setNotice(null); g.setMenuCam(p === 'menu'); g.setMode(p === 'play' ? 'play' : p === 'photo' ? 'photo' : 'hold'); if (p === 'play') { g.audio.unlock(); g.devices.lock(); } else { g.devices.unlock(); if (p === 'pause') setSave(g.persist() ? structuredClone(g.director.save) : null); } }, [setPhase, setPanel]);

  useEffect(() => {
    let g: Game | undefined, dead = false; const c = canvas.current!, fail = (m: string) => { if (dead) return; setError(m); setPhase('error'); };
    const lost = (e: Event) => { e.preventDefault(); g?.stop(); fail('The graphics driver reset. Your progress is saved.'); }; c.addEventListener('webglcontextlost', lost);
    if (!webgl2()) { queueMicrotask(() => fail('This browser or graphics driver does not provide WebGL 2. Try a current version of Chrome, Edge or Firefox with hardware acceleration on.')); } else Game.create(c, first.current).then(async (x) => {
      if (dead) return x.dispose(); g = x; if (x.integrated && !hasSavedSettings()) { const s: Settings = { ...first.current, graphics: { preset: 'low', ...PRESETS.low } }; first.current = s; setSettingsState(s); x.apply(s); } x.spawn(START.x, 18.5, START.z, START.yaw); await x.load((v) => !dead && setK(v)); if (dead) return; (window as unknown as { game: Game }).game = x; setGame(x); x.setMenuCam(true); x.start(); setPhase('menu');
    }).catch((e: unknown) => { console.error(e); fail(e instanceof Error ? e.message : 'The city could not be loaded.'); });
    return () => { dead = true; c.removeEventListener('webglcontextlost', lost); g?.dispose(); disposeMap(); };
  }, [setPhase]);

  useEffect(() => {
    if (!game) return; const g = game;
    const say = (n: Notice) => setNotice({ ...n, id: ++nid.current });
    const off = g.connect({
      notice: say, caption: (t) => { setCaption(t); clearTimeout(capTimer.current); capTimer.current = setTimeout(() => setCaption(''), 1800); },
      action: (a) => { if (a === 'debug') setPerf((p) => !p); else if (a === 'photo' && ph.current === 'photo') enter(g, 'play'); else if (ph.current !== 'play') return; else if (a === 'offer') { setBrief(g.director.offer); enter(g, 'brief'); } else enter(g, a === 'map' ? 'map' : a === 'photo' ? 'photo' : a === 'result' ? 'result' : 'pause'); },
      lock: (l) => { if (!l && ph.current === 'play') enter(g, 'pause'); }, lockError: () => say({ kind: 'toast', text: 'Mouse capture was refused. Move the mouse to look.' }),
    });
    const key = (e: KeyboardEvent) => { if (ph.current === 'play' || ph.current === 'loading') return; const is = (a: 'map' | 'pause' | 'photo') => g.settings.bindings[a].includes(e.code); if (e.code === 'Escape' || is('pause')) { if (pn.current) setPanel(null); else if (['pause', 'map', 'brief', 'result'].includes(ph.current)) enter(g, 'play'); else if (ph.current === 'photo' && !g.devices.locked) enter(g, 'play'); } else if (is('map') && ph.current === 'map') enter(g, 'play'); };
    const hide = () => { if (document.hidden && ph.current === 'play') enter(g, 'pause'); }, leave = () => { if (ph.current !== 'menu' && ph.current !== 'loading') g.persist(); }, size = () => g.resize(); addEventListener('keydown', key); document.addEventListener('visibilitychange', hide); addEventListener('pagehide', leave); addEventListener('resize', size);
    return () => { off(); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', leave); removeEventListener('resize', size); };
  }, [game, enter, setPanel]);
  useMenuPad(phase !== 'play');

  const play = async (s: SaveData | null) => { const g = game!; g.audio.unlock(); g.devices.lock(); setPanel(null); setK(0); setPhase('loading'); g.setMenuCam(false); g.stop(); g.begin(s); try { await g.load(setK); } catch (e) { setError(String(e)); setPhase('error'); return; } g.start(); if (s) return enter(g, 'play'); setBrief(missionById('first-line')); enter(g, 'brief'); };
  const toMenu = () => { const g = game!; g.persist(); setSave(structuredClone(g.director.save)); g.director.abandon(true); enter(g, 'menu'); };
  return (
    <main className="game"><canvas ref={canvas} className="view" tabIndex={-1} aria-label="Game view" />
      {game && phase === 'play' && <Hud game={game} settings={settings} perf={perf} notice={notice} caption={caption} />}
      {phase === 'loading' && <Loading reducedMotion={settings.access.reducedMotion} k={k} />}
      {phase === 'menu' && !panel && game && <TitleScreen game={game} save={save} settings={settings} play={play} open={setPanel} />}
      {phase === 'menu' && panel === 'new' && <div className="screen shade"><section className="sheet"><h1>Start over?</h1><p>This replaces your saved progress: {save?.xp} XP and {save?.done.length} completed activities.</p><div className="acts"><button className="act primary" onClick={() => play(null)}>Start a new game</button><button className="act" autoFocus onClick={() => setPanel(null)}>Keep my progress</button></div></section></div>}
      {game && phase === 'menu' && panel === 'trailer' && <Trailer game={game} settings={settings} close={() => setPanel(null)} />}
      {panel === 'about' && <div className="screen shade"><section className="sheet"><h1>About the city</h1><p>Buildings come from the New York City 3D Building Model (NYC DoITT, via NYC Open Data). Streets, parks, water, trees and lamps come from OpenStreetMap.</p><p>© OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright).</p><p className="small">Terrain is estimated from building base heights. Facades, shops, signs, people and vehicles are invented. Heights and positions are close to reality but not survey accurate.</p><div className="acts"><button className="act primary" autoFocus onClick={() => setPanel(null)}>Back</button></div></section></div>}
      {game && phase === 'pause' && !panel && <div className="screen shade"><section className="sheet"><h1>Paused</h1>{game.director.active && <p className="lede">{game.director.active.title}: {game.director.objective?.text}</p>}<nav className="acts"><button className="act primary" autoFocus onClick={() => enter(game, 'play')}>Resume</button><button className="act" onClick={() => enter(game, 'map')}>City map</button><button className="act" onClick={() => enter(game, 'photo')}>Photo mode</button>{game.director.active && <button className="act" onClick={() => { game.director.abandon(); enter(game, 'play'); }}>Abandon mission</button>}{game.director.active && <button className="act" onClick={() => { game.director.restart(game.player); enter(game, 'play'); }}>Restart mission</button>}<button className="act" onClick={() => setPanel('controls')}>Controls</button><button className="act" onClick={() => setPanel('graphics')}>Settings</button><button className="act" onClick={() => setPanel('about')}>About the city</button><button className="act" onClick={toMenu}>Save and quit to menu</button></nav></section></div>}
      {panel && panel !== 'about' && panel !== 'new' && panel !== 'trailer' && <SettingsPanel key={panel} s={settings} set={setSettings} first={panel} back={() => setPanel(null)} />}
      {game && phase === 'map' && <MapView game={game} close={() => enter(game, 'play')} brief={(m) => { setBrief(m); enter(game, 'brief'); }} />}{game && phase === 'brief' && brief && <Briefing game={game} mission={brief} close={() => enter(game, 'play')} />}{game && phase === 'result' && game.director.result && <Outcome game={game} result={game.director.result} close={() => enter(game, 'play')} map={() => enter(game, 'map')} />}{game && phase === 'photo' && <Photo game={game} close={() => enter(game, 'play')} look={() => game.devices.lock()} />}
      {phase === 'error' && <div className="screen solid"><section className="sheet"><h1>The line snapped</h1><p role="alert">{error}</p><div className="acts"><button className="act primary" onClick={() => location.reload()}>Reload</button></div></section></div>}
    </main>);
}
/** Menu navigation for a gamepad: up/down moves focus, A activates, B goes back. */
function useMenuPad(on: boolean) {
  useEffect(() => {
    if (!on) return; let was = ~0; /* A button still held from play is not a press on the panel that just opened. */ const i = setInterval(() => { const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard'); if (!p) return; const b = (n: number) => p.buttons[n]?.pressed, m = (b(12) || p.axes[1] < -0.6 ? 1 : 0) | (b(13) || p.axes[1] > 0.6 ? 2 : 0) | (b(0) ? 4 : 0) | (b(1) ? 8 : 0), e = m & ~was; was = m; if (!e) return; const l = [...document.querySelectorAll<HTMLElement>('button:not(:disabled),input')], at = l.indexOf(document.activeElement as HTMLElement); if (e & 1) l[(at - 1 + l.length) % l.length]?.focus(); if (e & 2) l[(at + 1) % l.length]?.focus(); if (e & 4) (document.activeElement as HTMLElement | null)?.click?.(); if (e & 8) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); }, 60); return () => clearInterval(i);
  }, [on]);
}
