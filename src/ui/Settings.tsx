'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { ACTIONS, ACTION_LABEL, codeLabel, conflicts, DEFAULT_BINDINGS, type Action } from '@/game/input/actions';
import { PRESETS, type Graphics, type Preset, type Settings } from '@/shared/settings';

type Set = (s: Settings) => void;
const Row = ({ label, note, children }: { label: string; note?: string; children: ReactNode }) => <div className="row"><span>{label}{note && <small>{note}</small>}</span>{children}</div>;
export function Seg<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) { return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>; }
export function Slide({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show?: (v: number) => string; onChange: (v: number) => void }) { return <div className="slide"><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /><output>{(show ?? ((x) => x.toFixed(2)))(value)}</output></div>; }
const YN: [boolean, string][] = [[false, 'Off'], [true, 'On']], pct = (v: number) => `${Math.round(v * 100)}%`, clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

export function Controls({ s, set }: { s: Settings; set: Set }) {
  const [wait, setWait] = useState<Action | null>(null), [note, setNote] = useState('Select a key to change it.'), clash = conflicts(s.bindings);
  useEffect(() => {
    if (!wait) return; const take = (code: string) => {
      if (code === 'Escape' && wait !== 'pause') { setWait(null); setNote('Cancelled.'); return; } const b = structuredClone(s.bindings), old = b[wait][0], other = ACTIONS.find((a) => a !== wait && b[a].includes(code)); b[wait] = [code, ...b[wait].slice(1).filter((c) => c !== code)];
      // A key does one thing: whoever held it takes the key being given up.
      if (other) { b[other] = b[other].map((c) => (c === code ? old : c)); setNote(`${codeLabel(code)} was ${ACTION_LABEL[other].toLowerCase()}. The two actions swapped keys.`); } else setNote(`${ACTION_LABEL[wait]} is now ${codeLabel(code)}.`); set({ ...s, bindings: b }); setWait(null);
    };
    const k = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); take(e.code); }, m = (e: MouseEvent) => { e.preventDefault(); e.stopImmediatePropagation(); take(`Mouse${e.button}`); }, no = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
    addEventListener('keydown', k, true); addEventListener('mousedown', m, true); addEventListener('contextmenu', no, true); return () => { removeEventListener('keydown', k, true); removeEventListener('mousedown', m, true); setTimeout(() => removeEventListener('contextmenu', no, true), 50); };
  }, [wait, s, set]);
  return <>
    <p className="note" role="status">{wait ? `Press a key or mouse button for ${ACTION_LABEL[wait].toLowerCase()}. Esc cancels.` : note}</p>
    <div className="keys">{ACTIONS.map((a) => <div className="bind" key={a}><span>{ACTION_LABEL[a]}</span><div>{s.bindings[a].map((c, i) => i === 0 ? <button key={i} data-action={a} className={`key${wait === a ? ' wait' : ''}${clash.has(c) ? ' clash' : ''}`} onClick={(e) => { e.currentTarget.blur(); setWait(a); }}>{wait === a ? '…' : codeLabel(c)}</button> : <kbd key={i}>{codeLabel(c)}</kbd>)}</div></div>)}</div>
    <Row label="Mouse sensitivity"><Slide label="Mouse sensitivity" value={s.sensitivity} min={0.2} max={3} step={0.05} onChange={(v) => set({ ...s, sensitivity: v })} /></Row>
    <Row label="Invert vertical look"><Seg label="Invert vertical look" value={s.invertY} options={YN} onChange={(v) => set({ ...s, invertY: v })} /></Row>
    <Row label="Swing line" note="Toggle: press once to hold on, again to let go"><Seg label="Swing line" value={s.toggleGrapple} options={[[false, 'Hold'], [true, 'Toggle']]} onChange={(v) => set({ ...s, toggleGrapple: v })} /></Row>
    <Row label="Automatic wall run" note="Flow onto walls without pressing a key"><Seg label="Automatic wall run" value={s.autoWall} options={YN} onChange={(v) => set({ ...s, autoWall: v })} /></Row>
    <Row label="Swing assist" note="A little extra lift when you release"><Seg label="Swing assist" value={s.swingAssist} options={YN} onChange={(v) => set({ ...s, swingAssist: v })} /></Row>
    <p><button className="act" onClick={() => { set({ ...s, bindings: structuredClone(DEFAULT_BINDINGS) }); setNote('Default keys restored.'); }}>Restore default keys</button></p>
    <p className="small">A standard gamepad works too: sticks move and look, RT swings, LT shoots a web, LB second line, RB zip, A jump, X strike, Y interact and launcher, B dodge. On the map the right stick pans, LT and RT zoom, X finds you and Y sets a waypoint.</p></>;
}
function GraphicsTab({ s, set }: { s: Settings; set: Set }) {
  const g = s.graphics, one = (p: Partial<Graphics>) => set({ ...s, graphics: { ...g, ...p, preset: 'custom' } });
  return <>
    <Row label="Quality"><Seg<Preset> label="Quality" value={g.preset} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['custom', 'Custom']]} onChange={(p) => set({ ...s, graphics: p === 'custom' ? { ...g, preset: p } : { preset: p, ...PRESETS[p] } })} /></Row>
    <Row label="Render scale"><Slide label="Render scale" value={g.scale} min={0.5} max={1.25} step={0.05} show={pct} onChange={(v) => one({ scale: v })} /></Row>
    <Row label="Dynamic resolution" note="Lowers scale when the GPU falls behind"><Seg label="Dynamic resolution" value={g.dynamic} options={YN} onChange={(v) => one({ dynamic: v })} /></Row>
    <Row label="Shadows"><Seg<Graphics['shadows']> label="Shadows" value={g.shadows} options={[[0, 'Off'], [1024, 'Low'], [2048, 'Medium'], [4096, 'High']]} onChange={(v) => one({ shadows: v })} /></Row>
    <Row label="Multisampling"><Seg<Graphics['msaa']> label="Multisampling" value={g.msaa} options={[[0, 'Off'], [2, '2x'], [4, '4x']]} onChange={(v) => one({ msaa: v })} /></Row>
    <Row label="Ambient occlusion"><Seg label="Ambient occlusion" value={g.ao} options={YN} onChange={(v) => one({ ao: v })} /></Row><Row label="Bloom"><Seg label="Bloom" value={g.bloom} options={YN} onChange={(v) => one({ bloom: v })} /></Row><Row label="Speed blur"><Seg label="Speed blur" value={g.blur} options={YN} onChange={(v) => one({ blur: v })} /></Row>
    <Row label="Traffic and people"><Slide label="Traffic and people" value={g.crowd} min={0} max={1} step={0.05} show={pct} onChange={(v) => one({ crowd: v })} /></Row><Row label="Distant trees"><Slide label="Distant trees" value={g.foliage} min={0.1} max={1} step={0.05} show={pct} onChange={(v) => one({ foliage: v })} /></Row>
    <Row label="Time of day"><Slide label="Time of day" value={s.hour} min={0} max={23.75} step={0.25} show={clock} onChange={(v) => set({ ...s, hour: v })} /></Row><Row label="Day cycle" note="One game hour per minute"><Seg label="Day cycle" value={s.dayCycle} options={YN} onChange={(v) => set({ ...s, dayCycle: v })} /></Row>
    <Row label="Weather"><Seg<Settings['weather']> label="Weather" value={s.weather} options={[['clear', 'Clear'], ['overcast', 'Overcast'], ['rain', 'Rain']]} onChange={(v) => set({ ...s, weather: v })} /></Row></>;
}
const Audio = ({ s, set }: { s: Settings; set: Set }) => <>{(['master', 'effects', 'ambience', 'music'] as const).map((k) => <Row key={k} label={{ master: 'Master volume', effects: 'Effects', ambience: 'City and wind', music: 'Music' }[k]}><Slide label={k} value={s.audio[k]} min={0} max={1} step={0.05} show={pct} onChange={(v) => set({ ...s, audio: { ...s.audio, [k]: v } })} /></Row>)}</>;
function Access({ s, set }: { s: Settings; set: Set }) {
  const a = s.access, T = ({ k, label, note }: { k: Exclude<keyof Settings['access'], 'shake'>; label: string; note?: string }) => <Row label={label} note={note}><Seg label={label} value={a[k]} options={YN} onChange={(v) => set({ ...s, access: { ...a, [k]: v } })} /></Row>;
  return <>{T({ k: 'reducedMotion', label: 'Reduced motion', note: 'No shake, roll, speed blur or field-of-view change' })}{T({ k: 'dynamicFov', label: 'Speed widens the view' })}{T({ k: 'roll', label: 'Camera banks in turns' })}<Row label="Camera shake"><Slide label="Camera shake" value={a.shake} min={0} max={1} step={0.05} show={pct} onChange={(v) => set({ ...s, access: { ...a, shake: v } })} /></Row>{T({ k: 'contrast', label: 'High-contrast interface' })}{T({ k: 'captions', label: 'Sound captions', note: 'Describes important sounds, such as incoming attacks' })}{T({ k: 'hints', label: 'Control hints' })}{T({ k: 'minimap', label: 'Minimap' })}{T({ k: 'speed', label: 'Speed readout' })}</>;
}
const TABS = { controls: 'Controls', graphics: 'Graphics', audio: 'Audio', access: 'Accessibility' } as const;
export type Tab = keyof typeof TABS;
export default function SettingsPanel({ s, set, back, first = 'graphics' }: { s: Settings; set: Set; back: () => void; first?: Tab }) {
  const [tab, setTab] = useState<Tab>(first);
  return <div className="screen shade"><section className="sheet wide"><h1>Settings</h1><div className="tabs" role="tablist">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{TABS[t]}</button>)}</div>{tab === 'controls' ? <Controls s={s} set={set} /> : tab === 'graphics' ? <GraphicsTab s={s} set={set} /> : tab === 'audio' ? <Audio s={s} set={set} /> : <Access s={s} set={set} />}<div className="acts foot"><button className="act primary" onClick={back}>Back</button></div></section></div>;
}
