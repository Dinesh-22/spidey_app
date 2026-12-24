'use client';
import type { Game } from '@/game/runtime/game';
import { missionById, type Mission } from '@/game/missions/data';
import type { Result } from '@/game/missions/director';
import { clock, levelOf } from './navigation';

const Facts = ({ rows }: { rows: [string, string][] }) => <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
const kindName = (m: Mission) => (m.kind === 'story' ? `Level ${levelOf(m)}` : m.kind === 'trial' ? 'Time trial' : 'Training');

export function Briefing({ game, mission: m, close }: { game: Game; mission: Mission; close: () => void }) {
  const d = game.director, done = d.save.done.includes(m.id), other = d.active && d.active !== m ? d.active : null;
  const steps = m.kind === 'trial' ? ['Pass every gate in order'] : m.steps.map((s) => s.text);
  return <div className="screen shade" data-testid="briefing"><section className="sheet" aria-labelledby="brief-title">
    <p className="tag">{kindName(m)}</p><h1 id="brief-title">{m.title}</h1><p className="lede">{m.brief}</p>
    <h3>Objectives</h3><ol className="goals">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    <Facts rows={[['Difficulty', m.difficulty], ['Reward', done ? 'Already earned' : `${m.xp} XP`], ['You succeed when', 'every objective is done'], ['What can go wrong', m.risk]]} />
    {other && <p className="note">Starting this ends your attempt at {other.title}.</p>}
    <div className="acts"><button className="act primary" autoFocus onClick={() => { d.start(m.id, game.player); close(); }}>{done ? 'Replay mission' : 'Start mission'}</button><button className="act" onClick={close}>Not now</button></div>
  </section></div>;
}

export function Outcome({ game, result: r, close, map }: { game: Game; result: Result; close: () => void; map: () => void }) {
  const d = game.director, next = missionById(r.next), act = (f: () => void) => () => { f(); game.persist(); close(); };
  const again = <button className="act" onClick={act(() => d.start(r.id, game.player))}>{missionById(r.id)?.kind === 'trial' ? 'Run it again' : 'Replay mission'}</button>, roam = <button className="act" onClick={act(() => d.track(null))}>Free roam</button>;
  if (r.failed) return <div className="screen shade" data-testid="outcome"><section className="sheet"><p className="tag">Mission failed</p><h1>{r.title}</h1><p className="lede" role="status">{r.failed}</p><p>Your progress, XP and earlier objectives are safe.</p>
    <div className="acts"><button className="act primary" autoFocus onClick={act(() => d.retry(game.player))}>Retry from checkpoint</button><button className="act" onClick={act(() => d.restart(game.player))}>Restart mission</button><button className="act" onClick={act(() => d.track(null))}>Leave it for now</button></div></section></div>;
  return <div className="screen shade" data-testid="outcome"><section className="sheet"><p className="tag">{r.finale ? 'Campaign complete' : 'Complete'}</p><h1>{r.title}</h1><p className="lede" role="status">{r.text}</p>
    <Facts rows={[['Time', clock(r.time)], ['XP awarded', r.first ? `+${r.xp}` : 'None, already earned'], ...r.perks.map((p): [string, string] => ['New perk', p]), ...(next ? [['Next mission', next.title] as [string, string]] : [])]} />
    {r.finale && <p>All five levels are done. The city is yours: replay any mission from the map, chase trial times or just swing.</p>}
    <div className="acts">{next ? <button className="act primary" autoFocus onClick={act(() => d.track(next.id))}>Track next mission</button> : <button className="act primary" autoFocus onClick={act(() => d.track(null))}>Free roam</button>}{next && roam}{again}<button className="act" onClick={map}>City map</button></div></section></div>;
}
