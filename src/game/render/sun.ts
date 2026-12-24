import { PerspectiveCamera, type Camera, type Color, type Vector3 } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';

/**
 * Cascaded sun. Cascades are fitted to a proxy camera with a constant FOV, so the
 * speed-driven gameplay FOV never changes texel density (which would make shadows crawl).
 */
export class Sun {
  readonly light = new SunLight('#ffffff', 4); private proxy = new PerspectiveCamera(84, 16 / 9, 0.3, 420);
  constructor(size: number, far: number) {
    const s = this.light.shadow; this.light.castShadow = size > 0; s.mapSize.set(size || 512, size || 512); s.camera.near = 1; s.camera.far = far; s.bias = -0.0004; s.normalBias = 0.06; s.radius = 1.6;
    const base = s.updateMatrices.bind(s) as (l: unknown, c?: Camera) => void, proxy = this.proxy;
    (s as unknown as { updateMatrices: (l: unknown, c?: Camera) => void }).updateMatrices = (l, c) => {
      if (!c) return;
      const p = c as PerspectiveCamera; if (Math.abs(proxy.aspect - p.aspect) > 1e-3) proxy.aspect = p.aspect;
      proxy.updateProjectionMatrix(); proxy.matrixWorld.copy(p.matrixWorld); proxy.matrixWorldInverse.copy(p.matrixWorldInverse); base(l, proxy);
    };
  }
  configure(size: number, far: number) { const s = this.light.shadow; this.light.castShadow = size > 0; if (size && s.mapSize.x !== size) { s.mapSize.set(size, size); s.map?.dispose(); s.map = null; } s.camera.far = far; }
  set(dir: Vector3, col: Color, intensity: number) { this.light.position.copy(dir); this.light.color.copy(col); this.light.intensity = intensity; }
  dispose() { this.light.dispose(); }
}
