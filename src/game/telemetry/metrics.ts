import type { WebGLRenderer } from 'three';

export interface Metrics { fps: number; p50: number; p95: number; p99: number; sim: number; cpu: number; gpu: number | null; calls: number; tris: number; textures: number; geometries: number; heap: number | null; scale: number; near: number; mid: number; queued: number; colliders: number; dropped: number }
interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Rolling frame statistics. GPU time is null when the timer extension is unavailable; it is never estimated. */
export class Telemetry {
  private ring = new Float32Array(600); private n = 0; private sim = 0; private cpu = 0; private ext: TimerExt | null; private ctx: WebGL2RenderingContext; private pending: WebGLQuery[] = []; private active: WebGLQuery | null = null; gpu: number | null = null;
  constructor(gl: WebGLRenderer) { this.ctx = gl.getContext() as WebGL2RenderingContext; this.ext = this.ctx.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null; }
  frame(ms: number, simMs: number, cpuMs: number) { this.ring[this.n++ % 600] = ms; this.sim += (simMs - this.sim) * 0.05; this.cpu += (cpuMs - this.cpu) * 0.05; }
  beginGpu() { if (!this.ext || this.pending.length > 4) return; this.active = this.ctx.createQuery(); this.ctx.beginQuery(this.ext.TIME_ELAPSED_EXT, this.active!); }
  endGpu() {
    if (!this.ext) return; if (this.active) { this.ctx.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.active); this.active = null; }
    const q = this.pending[0]; if (q && this.ctx.getQueryParameter(q, this.ctx.QUERY_RESULT_AVAILABLE)) { const bad = this.ctx.getParameter(this.ext.GPU_DISJOINT_EXT); if (!bad) { const ms = this.ctx.getQueryParameter(q, this.ctx.QUERY_RESULT) / 1e6; this.gpu = this.gpu === null ? ms : this.gpu + (ms - this.gpu) * 0.08; } this.ctx.deleteQuery(q); this.pending.shift(); }
  }
  reset() { this.n = 0; }
  summary(): Pick<Metrics, 'fps' | 'p50' | 'p95' | 'p99' | 'sim' | 'cpu' | 'gpu' | 'heap'> {
    const a = this.ring.slice(0, Math.min(this.n, 600)).sort(), at = (q: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0), mean = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return { fps: mean ? 1000 / mean : 0, p50: at(0.5), p95: at(0.95), p99: at(0.99), sim: this.sim, cpu: this.cpu, gpu: this.gpu, heap: mem ? mem.usedJSHeapSize / 1048576 : null };
  }
  dispose() { for (const q of this.pending) this.ctx.deleteQuery(q); this.pending = []; }
}
