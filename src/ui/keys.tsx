import { Fragment } from 'react';
import { ACTIONS, codeLabel, type Action } from '@/game/input/actions';
import type { Settings } from '@/shared/settings';

type Keys = Pick<Settings, 'bindings' | 'toggleGrapple'>;
/** The key to show for an action. Shooting is taught as a keyboard key, so a mouse button is only shown when it is all there is. */
export function keyFor(a: Action, bindings: Settings['bindings']) {
  const l = bindings[a]; return codeLabel((a === 'shoot' && l.find((c) => !c.startsWith('Mouse'))) || l[0]);
}
/** Renders "{jump}" as a key cap. "{hold:grapple}" and "{let-go:grapple}" also follow the hold or toggle setting. */
export function Keyed({ text, settings }: { text: string; settings: Keys }) {
  return <>{text.split(/(\{[\w:-]+\})/).map((p, i) => {
    const m = /^\{(?:(hold|let-go):)?(\w+)\}$/.exec(p), a = m?.[2] as Action; if (!m || !ACTIONS.includes(a)) return <Fragment key={i}>{p}</Fragment>;
    const key = <kbd>{keyFor(a, settings.bindings)}</kbd>, toggle = settings.toggleGrapple && a === 'grapple', cap = (s: string) => (i <= 1 ? s[0].toUpperCase() + s.slice(1) : s);
    if (m[1] === 'hold') return <Fragment key={i}>{cap(toggle ? 'press' : 'hold')} {key}</Fragment>;
    if (m[1] === 'let-go') return <Fragment key={i}>{toggle ? <>{cap('press')} {key} again</> : <>{cap('let go of')} {key}</>}</Fragment>;
    return <Fragment key={i}>{key}</Fragment>;
  })}</>;
}
