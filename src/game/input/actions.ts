export const ACTIONS = [
  'forward', 'back', 'left', 'right', 'jump', 'sprint', 'grapple', 'grapple2', 'zip', 'interact', 'wall', 'crouch', 'brake', 'glide',
  'trick', 'recover', 'attack', 'launcher', 'dodge', 'tether', 'shoot', 'sling', 'lock', 'map', 'photo', 'pause', 'debug',
] as const;
export type Action = (typeof ACTIONS)[number];
/** Binding codes: KeyboardEvent.code or 'Mouse0'..'Mouse4'. */
export type Bindings = Record<Action, string[]>;

export const DEFAULT_BINDINGS: Bindings = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space'], sprint: ['ShiftLeft', 'ShiftRight'], grapple: ['Mouse2'], grapple2: ['KeyQ'], zip: ['KeyE'], interact: ['KeyF'],
  wall: ['KeyC'], crouch: ['ControlLeft'], brake: ['AltLeft'], glide: ['KeyG'], trick: ['KeyZ'], recover: ['KeyR'],
  attack: ['Mouse0'], launcher: ['KeyX'], dodge: ['KeyV'], tether: ['KeyT'], shoot: ['KeyB', 'Mouse1'], sling: ['KeyN'], lock: ['Tab'], map: ['KeyM'], photo: ['KeyO'],
  pause: ['Escape'], debug: ['F3'],
};

export const ACTION_LABEL: Record<Action, string> = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', jump: 'Jump / release (hold: charge)', sprint: 'Sprint / boost',
  grapple: 'Swing line', grapple2: 'Second line', zip: 'Zip to point', interact: 'Interact / perch', wall: 'Wall cling / let go', crouch: 'Crouch / slide',
  brake: 'Air brake', glide: 'Glide', trick: 'Aerial trick', recover: 'Recover', attack: 'Strike', launcher: 'Launcher', dodge: 'Dodge',
  tether: 'Tether capture', shoot: 'Line shot (3 bind)', sling: 'Slingshot launch (hold)', lock: 'Target lock / cycle', map: 'City map', photo: 'Photo mode', pause: 'Pause', debug: 'Performance overlay',
};

export const codeLabel = (c: string) =>
  ({ Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', Escape: 'Esc' })[c] ??
  c.replace(/^Key|^Digit|^Arrow/, '');

/** Actions bound to the same code, for the remap UI. */
export function conflicts(b: Bindings): Map<string, Action[]> {
  const m = new Map<string, Action[]>();
  for (const a of ACTIONS) for (const c of b[a]) m.set(c, [...(m.get(c) ?? []), a]);
  for (const [c, l] of m) if (l.length < 2) m.delete(c);
  return m;
}
