import { SIM } from '../config/tunables';

/** Fixed-step accumulator. Bounded catch-up; surplus time is dropped rather than spiralling. */
export class FixedClock {
  private acc = 0; dropped = 0; tick = 0;
  /** Runs `step` 0..maxCatchUp times and returns the interpolation alpha in [0,1). */
  advance(frame: number, step: (dt: number) => void): number {
    this.acc += Math.min(Math.max(frame, 0), SIM.maxFrame); let n = 0;
    while (this.acc >= SIM.dt - 1e-9 && n < SIM.maxCatchUp) { step(SIM.dt); this.acc -= SIM.dt; this.tick++; n++; }
    if (this.acc >= SIM.dt) { this.dropped += Math.floor(this.acc / SIM.dt); this.acc %= SIM.dt; }
    return Math.min(0.999999, Math.max(0, this.acc / SIM.dt));
  }
  reset() { this.acc = 0; }
}
