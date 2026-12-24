import type { Settings } from '@/shared/settings';

export type Cue = 'attach' | 'release' | 'zip' | 'jump' | 'walljump' | 'land' | 'hardland' | 'step' | 'wall' | 'vault' | 'glide' | 'trick' | 'boost' | 'whoosh' | 'hit' | 'kill' | 'hurt' | 'dodge' | 'perfect' | 'windup' | 'slam' | 'shot' | 'tether' | 'capture' | 'deny' | 'gate' | 'step2' | 'complete' | 'splash' | 'ui' | 'alert';
export interface Mix { speed: number; airborne: boolean; tension: number; gliding: boolean; rain: number; height: number; combat: boolean; night: number }
interface Voice { gain: GainNode; stop: () => void }

/** Everything is synthesised at runtime: no samples, so no licences and nothing to download. */
export class AudioEngine {
  private ctx: AudioContext | null = null; private bus!: Record<'master' | 'effects' | 'ambience' | 'music', GainNode>; private noise!: AudioBuffer; private loops!: { wind: Voice & { f: BiquadFilterNode }; city: Voice; rain: Voice; rope: Voice & { f: BiquadFilterNode }; flap: Voice }; private s: Settings | null = null; private nextBar = 0; private bar = 0; private honk = 6; private voices = 0; captions: ((s: string) => void) | null = null; private capT: Record<string, number> = {};
  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; } if (typeof AudioContext === 'undefined') return; const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' })), g = () => c.createGain(); this.bus = { master: g(), effects: g(), ambience: g(), music: g() }; const lim = c.createDynamicsCompressor(); lim.threshold.value = -12; lim.ratio.value = 8; this.bus.master.connect(lim).connect(c.destination); for (const k of ['effects', 'ambience', 'music'] as const) this.bus[k].connect(this.bus.master);
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)), d = n.getChannelData(0); let p = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p = p * 0.82 + w * 0.18; d[i] = w * 0.5 + p * 0.9; }
    const loop = (type: BiquadFilterType, f: number, q: number) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const v = g(); v.gain.value = 0; s.connect(b).connect(v).connect(this.bus.ambience); s.start(0, Math.random() * 2); return { gain: v, f: b, stop: () => s.stop() }; };
    this.loops = { wind: loop('bandpass', 500, 0.6), city: loop('lowpass', 210, 0.4), rain: loop('highpass', 2600, 0.3), rope: loop('bandpass', 320, 9), flap: loop('lowpass', 420, 1.2) }; this.loops.rope.gain.disconnect(); this.loops.rope.gain.connect(this.bus.effects); if (this.s) this.apply(this.s);
  }
  apply(s: Settings) { this.s = s; if (!this.ctx) return; const t = this.ctx.currentTime; for (const k of ['master', 'effects', 'ambience', 'music'] as const) this.bus[k].gain.setTargetAtTime(s.audio[k] ** 1.6, t, 0.05); }
  suspend() { void this.ctx?.suspend(); } resume() { void this.ctx?.resume(); }

  private env(v: number, a: number, d: number, pan: number, to: AudioNode, t: number) { const c = this.ctx!, g = c.createGain(), p = c.createStereoPanner(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); p.pan.value = pan; g.connect(p).connect(to); return g; }
  private burst(type: BiquadFilterType, f0: number, f1: number, q: number, v: number, a: number, d: number, pan = 0, at = 0) { const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(); s.buffer = this.noise; const b = c.createBiquadFilter(); b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + a + d); s.connect(b).connect(this.env(v, a, d, pan, this.bus.effects, t)); s.start(t, Math.random() * 2, a + d + 0.05); this.track(s); }
  private tone(type: OscillatorType, f0: number, f1: number, v: number, a: number, d: number, pan = 0, at = 0, to: AudioNode = this.bus.effects) { const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + d); o.connect(this.env(v, a, d, pan, to, t)); o.start(t); o.stop(t + a + d + 0.05); this.track(o); }
  private track(n: AudioScheduledSourceNode) { this.voices++; n.onended = () => { this.voices--; n.disconnect(); }; }
  private cap(k: string, s: string) { const n = performance.now(); if (this.captions && n - (this.capT[k] ?? -9e9) > 2500) { this.capT[k] = n; this.captions(s); } }

  /** k: strength 0-1, pan: -1 left .. 1 right. */
  play(cue: Cue, k = 1, pan = 0) {
    if (cue === 'windup') this.cap(cue, pan < -0.35 ? 'Attack winding up, left' : pan > 0.35 ? 'Attack winding up, right' : 'Attack winding up'); else if (cue === 'alert') this.cap(cue, 'Shouting nearby'); else if (cue === 'shot') this.cap(cue, 'Pulse shot');
    if (!this.ctx || this.ctx.state !== 'running' || this.voices > 48) return; const j = 0.94 + Math.random() * 0.12;
    switch (cue) {
      case 'attach': this.burst('bandpass', 5200, 900, 1.6, 0.4, 0.003, 0.13, pan); this.tone('triangle', 720 * j, 210, 0.2, 0.002, 0.16, pan); this.tone('square', 130, 96, 0.05, 0.004, 0.09, pan, 0.07); break;
      case 'release': this.burst('highpass', 2200, 5200, 0.8, 0.16, 0.004, 0.12); this.tone('triangle', 260 * j, 520, 0.08, 0.004, 0.1); break;
      case 'zip': this.burst('bandpass', 900, 5200, 2.4, 0.35, 0.02, 0.34); this.tone('sawtooth', 150, 620, 0.06, 0.02, 0.32); break;
      case 'jump': this.burst('bandpass', 700, 300, 1, 0.16 + 0.15 * k, 0.005, 0.12); break; case 'walljump': this.burst('bandpass', 900, 260, 1, 0.3, 0.004, 0.14); this.tone('sine', 130, 60, 0.25, 0.003, 0.12); break;
      case 'land': this.tone('sine', 120, 46, 0.3 * k, 0.003, 0.13); this.burst('lowpass', 1100, 240, 0.7, 0.26 * k, 0.003, 0.12); break; case 'hardland': this.tone('sine', 105, 30, 0.8, 0.003, 0.4); this.burst('lowpass', 2000, 120, 0.6, 0.7, 0.003, 0.4); break;
      case 'step': this.burst('bandpass', 900 * j, 420, 1.1, 0.075 * k, 0.002, 0.055, pan); this.tone('sine', 95 * j, 60, 0.07 * k, 0.002, 0.05); break; case 'step2': this.burst('bandpass', 2300 * j, 1400, 0.6, 0.06 * k, 0.006, 0.09, pan); break;
      case 'wall': this.burst('bandpass', 1500, 500, 1.4, 0.24, 0.002, 0.09); this.tone('sine', 160, 80, 0.2, 0.002, 0.08); break; case 'vault': this.burst('bandpass', 1200, 500, 1, 0.2, 0.01, 0.14); break;
      case 'glide': this.burst('lowpass', 900, 300, 1, 0.5, 0.02, 0.28); break; case 'trick': this.burst('bandpass', 500, 1600, 1.4, 0.22, 0.12, 0.3); break; case 'boost': this.burst('bandpass', 600, 2600, 1, 0.32, 0.05, 0.4); break;
      case 'whoosh': this.burst('bandpass', 1900 * j, 500, 1.3, 0.22, 0.03, 0.1, pan); break;
      case 'hit': this.tone('sine', 190 * j, 52, 0.5 + 0.35 * k, 0.001, 0.13, pan); this.burst('bandpass', 2600 * j, 700, 0.8, 0.45, 0.001, 0.07, pan); break; case 'kill': this.tone('sine', 150, 34, 0.9, 0.001, 0.3, pan); this.burst('bandpass', 1800, 260, 0.7, 0.6, 0.001, 0.2, pan); break;
      case 'hurt': this.tone('sawtooth', 170, 62, 0.22, 0.002, 0.2); this.burst('lowpass', 1400, 260, 0.8, 0.5, 0.002, 0.16); break; case 'dodge': this.burst('bandpass', 1300, 2900, 1, 0.24, 0.03, 0.16); break;
      case 'perfect': [880, 1320, 1760].forEach((f, i) => this.tone('sine', f, f, 0.13, 0.004, 0.5, 0, i * 0.045)); break; case 'windup': this.tone('triangle', 420, 940, 0.14 * k, 0.06, 0.24, pan); break;
      case 'slam': this.tone('sine', 88, 24, 1, 0.002, 0.55, pan); this.burst('lowpass', 1500, 80, 0.6, 0.85, 0.002, 0.5, pan); break; case 'shot': this.tone('square', 1250, 210, 0.13, 0.002, 0.2, pan); break;
      case 'tether': this.burst('bandpass', 4200, 1100, 2, 0.36, 0.003, 0.18); this.tone('triangle', 540, 260, 0.15, 0.003, 0.2); break; case 'capture': [0, 0.06, 0.12].forEach((a) => this.burst('bandpass', 2600, 900, 2, 0.32, 0.003, 0.08, pan, a)); this.tone('sine', 330, 495, 0.12, 0.01, 0.3, 0, 0.15); break;
      case 'deny': this.tone('square', 190, 150, 0.05, 0.004, 0.1); break; case 'gate': this.tone('sine', 740, 740, 0.16, 0.004, 0.3); this.tone('sine', 1110, 1110, 0.11, 0.004, 0.42, 0, 0.05); break;
      case 'complete': [392, 494, 587, 784].forEach((f, i) => { this.tone('triangle', f, f, 0.15, 0.01, 0.75, 0, i * 0.09); }); break; case 'splash': this.burst('lowpass', 3200, 380, 0.6, 0.7, 0.01, 0.7); break; case 'ui': this.tone('triangle', 620, 700, 0.07, 0.002, 0.05); break; case 'alert': this.tone('sawtooth', 210 * j, 300, 0.08, 0.02, 0.2, pan); break;
    }
  }
  /** Continuous layers. Called once per rendered frame. */
  update(m: Mix, dt: number) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, L = this.loops, w = Math.min(1, Math.max(0, (m.speed - 5) / 42)); L.wind.gain.gain.setTargetAtTime((m.airborne ? 0.75 : 0.28) * w ** 1.3 + Math.min(0.1, m.height / 1600), t, 0.09); L.wind.f.frequency.setTargetAtTime(340 + 1250 * w, t, 0.12); L.city.gain.gain.setTargetAtTime(0.5 * Math.exp(-m.height / 140) + 0.12, t, 0.5); L.rain.gain.gain.setTargetAtTime(m.rain * 0.16, t, 0.6); L.flap.gain.gain.setTargetAtTime(m.gliding ? 0.2 + 0.35 * w : 0, t, 0.08); L.rope.gain.gain.setTargetAtTime(Math.min(1, m.tension / 65) * 0.2, t, 0.06); L.rope.f.frequency.setTargetAtTime(180 + Math.min(1, m.tension / 65) * 260, t, 0.08);
    if ((this.honk -= dt) < 0) { this.honk = 4 + Math.random() * 11; const f = 330 + Math.random() * 130, v = 0.045 * Math.exp(-m.height / 80), pan = Math.random() * 1.6 - 0.8; if (v > 0.004) for (const k of [1, 1.26]) this.tone('sawtooth', f * k, f * k, v, 0.02, 0.18 + Math.random() * 0.3, pan, 0, this.bus.ambience); } this.music(m);
  }
  /** Two-chord-per-bar generative bed: sparse while roaming, a pulse when fighting. */
  private music(m: Mix) {
    const c = this.ctx!; if (!this.s || this.s.audio.music < 0.01) return; if (c.currentTime < this.nextBar - 0.15) return; const at = Math.max(0.02, this.nextBar - c.currentTime), B = 2.6, roots = [110, 87.31, 130.81, 98], r = roots[this.bar % 4], chord = this.bar % 4 === 0 || this.bar % 4 === 3 ? [1, 1.5, 1.782, 2.378] : [1, 1.5, 1.888, 2.52];
    for (const k of chord) this.tone('triangle', r * k, r * k, 0.032, 0.9, 2.2, (k - 1.7) * 0.4, at, this.bus.music); this.tone('sine', r / 2, r / 2, 0.12, 0.05, 2.1, 0, at, this.bus.music); if (Math.random() < 0.7) { const n = chord[1 + Math.floor(Math.random() * 3)] * 4 * r; this.tone('sine', n, n, 0.03, 0.01, 1.4, Math.random() - 0.5, at + (B / 8) * Math.floor(Math.random() * 6), this.bus.music); }
    if (m.combat) for (let i = 0; i < 8; i++) { this.tone('sine', i % 4 === 0 ? 130 : 86, 40, i % 4 === 0 ? 0.32 : 0.12, 0.002, 0.14, 0, at + (i * B) / 8, this.bus.music); this.tone('sawtooth', r * (i % 3 === 2 ? 1.5 : 1), r, 0.03, 0.004, 0.13, 0, at + (i * B) / 8, this.bus.music); } this.bar++; this.nextBar = c.currentTime + at + B;
  }
  dispose() { void this.ctx?.close(); this.ctx = null; }
}
