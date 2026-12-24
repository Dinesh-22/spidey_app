'use client';

import { useEffect, useState, type PointerEvent } from 'react';
import styles from './Loading.module.css';

const tips = [
  'Release your web on the upswing to launch above the rooftops.',
  'Dive before attaching a web to build speed.',
  'Hold jump as you zip to a ledge to launch off the edge.',
  'Dodge just before a hit to throw your attacker off balance.',
];

const face = 'M0 -140 C84 -140 112 -76 104 1 C102 38 83 65 77 91 Q68 111 31 137 Q0 153 -31 137 Q-68 111 -77 91 C-83 65 -102 38 -104 1 C-112 -76 -84 -140 0 -140Z';
const spokes = Array.from({ length: 16 }, (_, i) => i * 22.5);

// Each sector meets the next at the same radius. Bow the silk toward the hub.
function sector(radii: number[]) {
  return radii.map(r => `M0 ${-r} Q${r * .17} ${-r * .84} ${r * .382683} ${-r * .92388}`).join(' ');
}
const mesh = sector([20, 42, 66, 91, 118, 147]);
const silk = sector([164, 212, 276, 362, 480, 646, 870]);

function Mask() {
  return <svg className={styles.mask} viewBox="-160 -160 320 320" aria-hidden>
    <defs>
      <clipPath id="face"><path d={face}/></clipPath>
      <radialGradient id="suit" cx=".34" cy=".23" r=".8">
        <stop stopColor="#ff624e"/><stop offset=".4" stopColor="#ff1037"/>
        <stop offset=".76" stopColor="#a50029"/><stop offset="1" stopColor="#250c28"/>
      </radialGradient>
      <linearGradient id="rim" x2="1" y2=".35">
        <stop stopColor="#ffdad2"/><stop offset=".35" stopColor="#ff344a"/>
        <stop offset=".8" stopColor="#9c0d35"/><stop offset="1" stopColor="#6ebeff"/>
      </linearGradient>
      <linearGradient id="lens" x2=".4" y2="1">
        <stop stopColor="#739abf"/><stop offset=".52" stopColor="white"/><stop offset="1" stopColor="#bcdfff"/>
      </linearGradient>
      <pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <circle cx="2" cy="2" r="1.15" fill="#150926"/>
      </pattern>
      <g id="eye">
        <path d="M6 10Q68 -22 95 -72C106 -10 92 47 58 49Q22 48 6 10Z" fill="#040919" stroke="#79122b" strokeWidth="2"/>
        <path d="M19 14Q66 -12 88 -43C89 18 73 39 55 38Q35 37 19 14Z" fill="url(#lens)"/>
        <path d="M26 14Q62 -6 83 -33L80 -15Q54 1 32 23Z" fill="white" opacity=".56"/>
      </g>
    </defs>
    <path d={face} fill="url(#suit)" stroke="url(#rim)" strokeWidth="4"/>
    <g clipPath="url(#face)">
      <path d="M35 -145Q128 -25 48 74L-25 151H112V-145Z" fill="#190723" opacity=".38"/>
      <path d={face} fill="url(#dots)" opacity=".35"/>
      <g transform="translate(0 9) scale(.93 1)" stroke="#210d24" strokeWidth="1.6" fill="none" opacity=".84">
        {spokes.map(angle => <path key={angle} transform={`rotate(${angle})`} d={`M0 0V-160 ${mesh}`}/>)}
      </g>
      <g className={styles.eyes}><use href="#eye"/><use href="#eye" transform="scale(-1 1)"/></g>
    </g>
  </svg>;
}

export default function Loading({ k = 0, reducedMotion = false }: { k?: number; reducedMotion?: boolean }) {
  const [tip, setTip] = useState(0);
  const percent = Math.round(Math.max(0, Math.min(1, k)) * 100);
  useEffect(() => {
    if (reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setTip(t => (t + 1) % tips.length), 5400);
    return () => clearInterval(timer);
  }, [reducedMotion]);

  function look(event: PointerEvent<HTMLDivElement>) {
    if (reducedMotion) return;
    const { style } = event.currentTarget;
    style.setProperty('--turn', `${(event.clientX / innerWidth - .5) * 32}deg`);
    style.setProperty('--tilt', `${(.5 - event.clientY / innerHeight) * 24}deg`);
  }

  return <div className={styles.loading} data-calm={reducedMotion} onPointerMove={look}>
    <div className={styles.stage}>
      <svg className={styles.web} viewBox="-160 -160 320 320" aria-hidden>
        {spokes.map((angle, i) => <g key={angle} transform={`rotate(${angle})`}>
          <path d={`M0 0V-1100 ${silk}`} stroke={percent >= (i + 1) * 6.25 ? '#ff365b' : '#8abfff'}/>
          <path className={styles.spark} pathLength="100" d="M0 -95V-810" style={{ animationDelay: `${-i * .81}s` }}/>
        </g>)}
      </svg>
      <Mask/>
    </div>
    <section>
      <div className={styles.status}>
        <h1>Loading <span>Manhattan</span></h1>
        <strong>{percent}<span>%</span></strong>
      </div>
      <div className={styles.track} role="progressbar" aria-label="Loading Manhattan" aria-valuenow={percent}>
        <i style={{ transform: `scaleX(${percent / 100})` }}/>
      </div>
      <p>{tips[tip]}</p>
    </section>
  </div>;
}
