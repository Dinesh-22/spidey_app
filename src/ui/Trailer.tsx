import { useEffect, useRef, useState } from 'react';
import type { Game } from '@/game/runtime/game';
import type { Settings } from '@/shared/settings';
import styles from './Trailer.module.css';

/** Full-screen trailer. The video is fetched only once this opens, and the game rests behind it so playback gets the GPU. */
export default function Trailer({ game, settings, close }: { game: Game; settings: Settings; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null), [failed, setFailed] = useState(false), { captions } = settings.access, { master } = settings.audio;
  useEffect(() => { game.stop(); return () => game.start(); }, [game]);
  useEffect(() => { const v = video.current; if (!v) return; v.volume = master; v.focus(); if (captions && v.textTracks[0]) v.textTracks[0].mode = 'showing'; }, [captions, master]);
  return <div className={`screen solid ${styles.trailer}`} role="dialog" aria-modal="true" aria-label="Trailer">
    {failed
      ? <p role="alert">The trailer could not be loaded. Check your connection and try again.</p>
      : <video ref={video} src="/trailer/trailer.mp4" poster="/trailer/poster.jpg" controls autoPlay playsInline onError={() => setFailed(true)}>
          <track kind="captions" src="/trailer/captions.vtt" srcLang="en" label="English" />
        </video>}
    <button className="act" autoFocus={failed} onClick={close}>Back</button>
  </div>;
}
