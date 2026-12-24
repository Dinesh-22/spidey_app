'use client';
import { useState } from 'react';
import type { Game } from '@/game/runtime/game';
import { Seg, Slide } from './Settings';
export default function Photo({ game, close, look }: { game: Game; close: () => void; look: () => void }) {
  const [v, setV] = useState({ fov: Math.round(game.rig.photo?.fov ?? 60), roll: 0, focus: 0, look: 0, hour: game.hour });
  const on = (n: Partial<typeof v>) => { const x = { ...v, ...n }; setV(x); game.setPhoto({ ...x, hour: n.hour }); };
  const save = () => { game.render(1, 0); game.canvas.toBlob((b) => { if (!b) return; const a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = `spidey-skyrigger-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }); };
  return <section className="photo" data-testid="photo"><h2>Photo mode</h2><p className="small">Click the scene to look around, Esc to get the cursor back. Move with the movement keys, jump and crouch for height.</p>
    <div className="row"><span>Lens</span><Slide label="Lens" value={v.fov} min={15} max={100} step={1} show={(x) => `${x}°`} onChange={(fov) => on({ fov })} /></div><div className="row"><span>Tilt</span><Slide label="Tilt" value={v.roll} min={-45} max={45} step={1} show={(x) => `${x}°`} onChange={(roll) => on({ roll })} /></div><div className="row"><span>Focus</span><Slide label="Focus" value={v.focus} min={0} max={80} step={1} show={(x) => (x ? `${x} m` : 'All')} onChange={(focus) => on({ focus })} /></div><div className="row"><span>Time</span><Slide label="Time" value={v.hour} min={0} max={23.75} step={0.25} show={(x) => `${Math.floor(x)} h`} onChange={(hour) => on({ hour })} /></div>
    <Seg label="Film look" value={v.look} options={[[0, 'Natural'], [1, 'Mono'], [2, 'Warm'], [3, 'Cold']]} onChange={(l) => on({ look: l })} /><div className="acts"><button className="act primary" onClick={save}>Save picture</button><button className="act" onClick={look}>Look around</button><button className="act" onClick={() => { game.env.set(game.hour, game.env.weather); close(); }}>Leave photo mode</button></div></section>;
}
