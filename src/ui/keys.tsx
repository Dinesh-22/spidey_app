import { ACTIONS, codeLabel, type Action, type Bindings } from '@/game/input/actions';
/** Renders "{jump}" placeholders as key caps using the player's current bindings. */
export function Keyed({ text, bindings }: { text: string; bindings: Bindings }) {
  return <>{text.split(/(\{\w+\})/).map((p, i) => { const a = p.slice(1, -1) as Action; return p.startsWith('{') && ACTIONS.includes(a) ? <kbd key={i}>{codeLabel(bindings[a][0])}</kbd> : <span key={i}>{p}</span>; })}</>;
}
