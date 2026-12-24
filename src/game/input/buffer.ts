import { ACTIONS, type Action, type Bindings } from './actions';

/** Immutable view of one simulation tick. */
export interface InputFrame {
  held(a: Action): boolean; pressed(a: Action): boolean; released(a: Action): boolean;
  /** Camera-relative intent, |move| <= 1. +y is forward. */
  moveX: number; moveY: number;
}

const bit = Object.fromEntries(ACTIONS.map((a, i) => [a, 1 << i])) as Record<Action, number>;

class Frame implements InputFrame {
  constructor(private h: number, private p: number, private r: number, readonly moveX: number, readonly moveY: number) {}
  held(a: Action) { return (this.h & bit[a]) !== 0; }
  pressed(a: Action) { return (this.p & bit[a]) !== 0; }
  released(a: Action) { return (this.r & bit[a]) !== 0; }
}
export const makeFrame = (held: Action[] = [], pressed: Action[] = [], released: Action[] = [], moveX = 0, moveY = 0): InputFrame =>
  new Frame(...([held, pressed, released].map((l) => l.reduce((m, a) => m | bit[a], 0)) as [number, number, number]), moveX, moveY);

/**
 * Device-independent action buffer. Edges are latched until exactly one tick consumes them,
 * so a press+release between two ticks is never lost and never seen twice.
 */
export class InputBuffer {
  private down = new Map<string, number>(); private heldMask = 0; private pressMask = 0; private relMask = 0; private lookup = new Map<string, number>();
  private lx = 0; private ly = 0; private toggled = 0;
  padX = 0; padY = 0; padMask = 0; private lastPad = 0;
  toggleGrapple = false;

  constructor(b: Bindings) { this.bind(b); }
  bind(b: Bindings) {
    this.lookup.clear();
    for (const a of ACTIONS) for (const c of b[a]) this.lookup.set(c, (this.lookup.get(c) ?? 0) | bit[a]);
    this.clear();
  }
  bound(code: string) { return this.lookup.has(code); }

  private recompute() { let m = this.toggled | this.padMask; for (const v of this.down.values()) m |= v; return m; }
  private apply() { const m = this.recompute(); this.pressMask |= m & ~this.heldMask; this.relMask |= this.heldMask & ~m; this.heldMask = m; }

  codeDown(code: string) {
    const m = this.lookup.get(code);
    if (m === undefined || this.down.has(code)) return;
    if (this.toggleGrapple && m & bit.grapple) { this.toggled ^= bit.grapple; this.down.set(code, m & ~bit.grapple); }
    else this.down.set(code, m);
    this.apply();
  }
  codeUp(code: string) { if (this.down.delete(code)) this.apply(); }
  look(dx: number, dy: number) { this.lx += dx; this.ly += dy; }
  setPad(mask: number, x: number, y: number) { this.padX = x; this.padY = y; if (mask !== this.lastPad) { this.lastPad = this.padMask = mask; this.apply(); } }

  /** Drops everything: blur, pause, pointer-lock loss. Emits releases so ropes are not left held. */
  clear() { this.down.clear(); this.toggled = 0; this.padMask = this.lastPad = 0; this.padX = this.padY = 0; this.relMask |= this.heldMask; this.heldMask = 0; this.pressMask = 0; this.lx = this.ly = 0; }

  sample(): InputFrame {
    const h = this.heldMask, on = (a: Action) => ((h | this.pressMask) & bit[a] ? 1 : 0);
    let x = on('right') - on('left') + this.padX, y = on('forward') - on('back') + this.padY;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    const f = new Frame(h, this.pressMask, this.relMask, x, y);
    this.pressMask = this.relMask = 0;
    return f;
  }
  takeLook(out: { x: number; y: number }) { out.x = this.lx; out.y = this.ly; this.lx = this.ly = 0; return out; }
}
export const actionMask = (...a: Action[]) => a.reduce((m, k) => m | bit[k], 0);
