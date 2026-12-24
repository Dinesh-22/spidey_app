import { useState } from 'react';
import type { Game } from '@/game/runtime/game';
import type { SaveData } from '@/game/missions/save';
import { missionById } from '@/game/missions/data';
import { nextStory } from '@/game/missions/save';
import type { Settings } from '@/shared/settings';
import { Keyed } from './keys';
import styles from './TitleScreen.module.css';

const moves = [
  ['Web swing', '{hold:grapple} to swing   ·   {let-go:grapple} to fly'],
  ['Web zip', '{zip} Pull toward a marked anchor'],
  ['Air trick', '{trick} Perform a trick in midair'],
] as const;

interface Props {
  game: Game;
  save: SaveData | null;
  settings: Settings;
  play: (save: SaveData | null) => void;
  open: (panel: 'controls' | 'graphics' | 'about' | 'new' | 'trailer') => void;
}

export default function TitleScreen({ game, save, settings, play, open }: Props) {
  const [move, setMove] = useState(game.hero.previewMove);
  function cycle(step: number) {
    const next = (move + step + moves.length) % moves.length;
    game.hero.selectMove(next);
    setMove(next);
  }
  return <div className={styles.title}>
    <section>
      <div className={styles.city}>
        <svg aria-hidden viewBox="-24 -24 48 48" width="42" height="42" fill="currentColor">
          {[-1,1].map(side => <path key={side} transform={`scale(${side} 1)`} d="M0 -6L11 -12L8 -24L14 -11L6 -4L17 -7L21 -20L20 -5L5 0L20 5L21 20L17 7L6 4L14 11L8 24L11 12L0 6Z"/>)}
          <ellipse rx="5" ry="9" cy="3"/><circle r="4" cy="-6"/>
        </svg>
        Manhattan, NY
      </div>
      <h1 className={`mark ${styles.logo}`}>Spidey <span>Skyrigger</span></h1>
      <nav aria-label="Main menu">
        {save && <button className="act primary" autoFocus onClick={() => play(save)}>Continue <small>{missionById(nextStory(save.done))?.title ?? 'Free roam'} · {save.xp} XP</small></button>}
        <button className={save ? "act" : "act primary"} autoFocus={!save} onClick={() => save ? open('new') : play(null)}>New game</button>
        <button className="act" onClick={() => open('trailer')}>Watch trailer</button>
        <button className="act" onClick={() => open('controls')}>Controls</button>
        <button className="act" onClick={() => open('graphics')}>Settings</button>
        <button className="act" onClick={() => open('about')}>About the city</button>
      </nav>
    </section>
    <aside aria-label="Move preview">
      <button aria-label="Previous move" onClick={() => cycle(-1)}>‹</button>
      <div aria-live="polite">
        <strong>{moves[move][0]}</strong>
        <div><Keyed text={moves[move][1]} settings={settings} /></div>
      </div>
      <button aria-label="Next move" onClick={() => cycle(1)}>›</button>
    </aside>
  </div>;
}
