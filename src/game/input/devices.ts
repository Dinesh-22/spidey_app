import type { Settings } from '@/shared/settings';
import { actionMask } from './buffer';
import type { InputBuffer } from './buffer';

/** Browser event plumbing: pointer lock, focus loss, gamepad. The only file that touches DOM input. */
export class Devices {
  private off: (() => void)[] = []; locked = false; enabled = false; padActive = false; onLockChange?: (locked: boolean) => void; onLockError?: () => void; onHotkey?: (code: string) => boolean; private want = false; /** An unlock we asked for is still on its way; it is not the player leaving. */ private leaving = false; private tries = 0; /** Pointer lock was refused: steer with plain mouse movement instead. */ free = false;
  constructor(private el: HTMLElement, private buf: InputBuffer) {
    const on = <T extends Event>(t: EventTarget, k: string, f: (e: T) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const typing = (e: Event) => { const t = e.target as HTMLElement | null; return !!t?.closest?.('input,textarea,select,[contenteditable]'); };
    on<KeyboardEvent>(window, 'keydown', (e) => { if (typing(e)) return; if (!e.repeat && this.onHotkey?.(e.code)) { e.preventDefault(); return; } if (!this.enabled) return; if (this.buf.bound(e.code) && !(e.metaKey || (e.ctrlKey && !['ControlLeft', 'ControlRight'].includes(e.code) && ['KeyR', 'KeyT', 'KeyL', 'KeyN'].includes(e.code) && !this.locked))) { e.preventDefault(); if (!e.repeat) this.buf.codeDown(e.code); } });
    on<KeyboardEvent>(window, 'keyup', (e) => this.buf.codeUp(e.code));
    on<MouseEvent>(el, 'mousedown', (e) => { if (!this.enabled) return; if (!this.locked && !this.free) { this.lock(); return; } e.preventDefault(); this.buf.codeDown(`Mouse${e.button}`); });
    on<MouseEvent>(window, 'mouseup', (e) => this.buf.codeUp(`Mouse${e.button}`)); on(el, 'contextmenu', (e) => e.preventDefault());
    // Some drivers emit a huge spurious delta on lock; discard implausible jumps.
    on<MouseEvent>(window, 'mousemove', (e) => { if ((this.locked || this.free) && this.enabled && Math.abs(e.movementX) < 500 && Math.abs(e.movementY) < 500) this.buf.look(e.movementX, e.movementY); });
    on(window, 'blur', () => this.buf.clear()); on(document, 'visibilitychange', () => { if (document.hidden) this.buf.clear(); });
    on(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (this.locked) { this.tries = 0; this.free = false; if (!this.want) return this.unlock(); } else { this.buf.clear(); if (this.leaving) { this.leaving = false; if (this.want && this.enabled) this.lock(); return; } } this.onLockChange?.(this.locked); }); on(document, 'pointerlockerror', () => this.refused());
    on(window, 'gamepaddisconnected', () => { this.padActive = false; this.buf.setPad(0, 0, 0); });
  }
  lock() { this.want = true; if (this.locked || this.leaving) return; try { const r = this.el.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => { /* also reported through pointerlockerror */ }); } catch { this.refused(); } }
  /** Browsers refuse a re-lock for about a second after Escape, so retry before giving up on it. */
  private refused() { if (!this.want || this.locked) return; if (this.tries++ < 2) { setTimeout(() => { if (this.want && this.enabled) this.lock(); }, 700); return; } this.tries = 0; this.free = true; this.onLockError?.(); }
  unlock() { this.want = false; if (document.pointerLockElement && !this.leaving) { this.leaving = true; document.exitPointerLock(); } }
  /** Standard-mapping gamepad, polled once per frame. */
  poll(dt: number, s: Settings) {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard'); if (!p || !this.enabled) return; const dz = (x: number) => (Math.abs(x) < 0.16 ? 0 : Math.sign(x) * ((Math.abs(x) - 0.16) / 0.84) ** 1.4), b = (i: number) => p.buttons[i]?.pressed;
    const x = dz(p.axes[0]), y = -dz(p.axes[1]), lx = dz(p.axes[2]), ly = dz(p.axes[3]); let m = 0; const A = (i: number, ...a: Parameters<typeof actionMask>) => { if (b(i)) m |= actionMask(...a); };
    A(0, 'jump'); A(1, 'dodge'); A(2, 'attack'); A(3, 'launcher', 'interact'); A(4, 'grapple2'); A(5, 'zip'); A(6, 'shoot'); A(7, 'grapple'); A(8, 'map'); A(9, 'pause'); A(10, 'sprint'); A(11, 'lock'); A(12, 'glide'); A(13, 'crouch', 'brake'); A(14, 'tether'); A(15, 'trick');
    if (m || x || y || lx || ly) this.padActive = true; if (this.padActive) { this.buf.setPad(m, x, y); if (lx || ly) this.buf.look(lx * 1150 * dt * (0.6 + 0.4 * s.sensitivity), ly * 780 * dt); }
  }
  dispose() { this.unlock(); for (const f of this.off) f(); this.off = []; }
}
