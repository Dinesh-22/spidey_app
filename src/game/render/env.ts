import { BackSide, Color, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, type WebGLRenderer, type WebGLRenderTarget } from 'three';

/** Uniforms shared by reference across every material that reacts to time, weather or wind. */
export const shared = {
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uSun: { value: new Vector3(0.4, 0.7, 0.3) }, uSunCol: { value: new Color() }, uSkyCol: { value: new Color() }, uHorizon: { value: new Color() },
  uFocus: { value: new Vector3() }, uWind: { value: new Vector2(1, 0.4) }, uCloud: { value: 0.4 }, uLamp: { value: new Color('#ffd3a0') }, /** Pavement height near the player: lamp light falls off above it. */ uStreet: { value: 0 },
};
interface Key { t: number; zen: string; hor: string; sun: string; si: number; amb: number; night: number; exp: number }
/** Art-directed sky keys by hour. Intensities are relative scene units. */
const KEYS: Key[] = [
  { t: 0, zen: '#060a18', hor: '#1c2136', sun: '#8fa8d8', si: 0.32, amb: 0.5, night: 1, exp: 1.25 }, { t: 5, zen: '#0b1330', hor: '#3b3350', sun: '#8fa8d8', si: 0.25, amb: 0.5, night: 1, exp: 1.2 },
  { t: 6.4, zen: '#2c4a80', hor: '#e8a27a', sun: '#ff9a5a', si: 2.2, amb: 0.6, night: 0.45, exp: 1.08 }, { t: 8.5, zen: '#4a76ac', hor: '#c9d6e2', sun: '#ffdcb0', si: 4.2, amb: 0.9, night: 0, exp: 0.95 },
  { t: 13, zen: '#4275b4', hor: '#c8d6e2', sun: '#fff1dc', si: 5, amb: 1, night: 0, exp: 0.9 }, { t: 16.6, zen: '#4a74a8', hor: '#d3d7da', sun: '#ffdfb8', si: 4.6, amb: 0.92, night: 0, exp: 0.95 },
  { t: 18.6, zen: '#3a4d80', hor: '#dba488', sun: '#ff8a4a', si: 2.6, amb: 0.62, night: 0.4, exp: 1.08 }, { t: 19.8, zen: '#141d42', hor: '#6a4a6a', sun: '#a8a0d0', si: 0.4, amb: 0.52, night: 0.95, exp: 1.2 }, { t: 24, zen: '#060a18', hor: '#1c2136', sun: '#8fa8d8', si: 0.32, amb: 0.5, night: 1, exp: 1.25 },
];
export const SKY_GLSL = /* glsl */ `
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.62,1.21,-1.21,1.62)*p+17.;a*=.5;}return s;}
vec3 skyColor(vec3 d,vec3 sun,vec3 zen,vec3 hor,vec3 sc,float night){
  float y=max(d.y,0.),m=max(dot(d,sun),0.);
  vec3 c=mix(hor,zen,1.-pow(1.-y,3.2));
  c+=sc*(pow(m,6.)*.10+pow(m,64.)*.22)*(1.-night*.7);
  return mix(c,hor*.8,smoothstep(0.,-.12,d.y));
}`;

/** Lets a standard material pick up street-lamp light near pavement level at night. */
export function addLampLight(s: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }) {
  s.uniforms.uLNight = shared.uNight; s.uniforms.uLamp = shared.uLamp; s.uniforms.uStreet = shared.uStreet;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLy;').replace('#include <project_vertex>', '#include <project_vertex>\n{vec4 q=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq=instanceMatrix*q;\n#endif\nvLy=(modelMatrix*q).y;}');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLy;uniform float uLNight,uStreet;uniform vec3 uLamp;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{float up=(viewMatrix*vec4(0.,1.,0.,0.)).x*normal.x+(viewMatrix*vec4(0.,1.,0.,0.)).y*normal.y+(viewMatrix*vec4(0.,1.,0.,0.)).z*normal.z;totalEmissiveRadiance+=diffuseColor.rgb*uLamp*uLNight*(.30+.20*max(up,0.))*exp(-max(vLy-uStreet-5.,0.)*.13);}');
}

export class Environment {
  readonly scene = new Scene(); readonly dome: Mesh<SphereGeometry, ShaderMaterial>; hour = 16.2; weather = 0; sunIntensity = 4; ambient = 1; exposure = 1;
  private pm: PMREMGenerator; private rt: WebGLRenderTarget | null = null; private bakedKey = ''; private envScene = new Scene();
  constructor(private gl: WebGLRenderer) {
    this.pm = new PMREMGenerator(gl); const geo = new SphereGeometry(1, 48, 32);
    const make = (disc: number) => new ShaderMaterial({
      side: BackSide, depthWrite: false, depthTest: false, toneMapped: false, defines: { DISC: disc },
      uniforms: { uZen: shared.uSkyCol, uHor: shared.uHorizon, uSun: shared.uSun, uSunCol: shared.uSunCol, uNight: shared.uNight, uTime: shared.uTime, uCloud: shared.uCloud },
      vertexShader: `varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.);gl_Position=p.xyww;}`,
      fragmentShader: `uniform vec3 uZen,uHor,uSun,uSunCol;uniform float uNight,uTime,uCloud;varying vec3 vD;${SKY_GLSL}
      void main(){vec3 d=normalize(vD);vec3 c=skyColor(d,uSun,uZen,uHor,uSunCol,uNight);
        if(d.y>.01){
          vec2 p=d.xz/(d.y+.12)*1.15+uTime*vec2(.0035,.0016);float n=fbm(p*1.7),q=fbm(p*1.7+uSun.xz*.22);
          float cov=smoothstep(.62-uCloud*.42,.86-uCloud*.3,n)*smoothstep(.01,.2,d.y);
          float lit=clamp(.55+(n-q)*3.2,0.,1.);vec3 cc=mix(mix(uHor,uZen,.45)*.62,uHor*.62+uSunCol*.115,lit)*mix(1.,.6,uCloud*uCloud);
          c=mix(c,cc,cov*.9);
          #if DISC==1
          float m=dot(d,uSun);c+=uSunCol*(smoothstep(.99985,.99993,m)*mix(9.,1.2,uNight))*(1.-cov*.95);
          vec2 g=vec2(atan(d.z,d.x)*160.,d.y*160.);vec2 id=floor(g);float s=h21(id);
          c+=vec3(.8,.9,1.)*step(.988,s)*smoothstep(.35,.0,length(fract(g)-.5))*uNight*(1.-cov)*.55*smoothstep(.05,.4,d.y);
          #endif
        }
        #if DISC==0
        c=mix(vec3(dot(c,vec3(.25,.6,.15))),c,.5)*vec3(1.05,1.,.95); /* street canyons bounce warm light back into the shade */
        #endif
        gl_FragColor=vec4(c,1.);}`,
    });
    this.dome = new Mesh(geo, make(1)); this.dome.frustumCulled = false; this.dome.renderOrder = -1000; this.dome.matrixAutoUpdate = false; this.dome.scale.setScalar(10); this.dome.updateMatrix();
    const env = new Mesh(geo, make(0)); env.scale.setScalar(10); env.frustumCulled = false; this.envScene.add(env);
  }
  /** hour 0-24, weather 0 clear .. 1 rain. */
  set(hour: number, weather: number) {
    this.hour = ((hour % 24) + 24) % 24; this.weather = weather; let i = 0; while (KEYS[i + 1].t < this.hour) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = (this.hour - a.t) / (b.t - a.t), L = (x: number, y: number) => x + (y - x) * k, grey = weather * 0.75;
    const day = this.hour > 5.6 && this.hour < 19.4, el = day ? Math.sin(((this.hour - 5.6) / 13.8) * Math.PI) : 0.62, az = day ? -2.1 + ((this.hour - 5.6) / 13.8) * 4.2 : 0.9;
    const y = Math.max(0.12, el * 0.88), r = Math.sqrt(1 - y * y); shared.uSun.value.set(-Math.sin(az) * r, y, Math.cos(az) * r).normalize();
    const g = new Color(0.4, 0.44, 0.5).multiplyScalar(L(a.amb, b.amb) ** 2);
    shared.uSkyCol.value.set(a.zen).lerp(new Color(b.zen), k).lerp(g, grey); shared.uHorizon.value.set(a.hor).lerp(new Color(b.hor), k).lerp(g.clone().multiplyScalar(1.25), grey);
    this.sunIntensity = L(a.si, b.si) * 1.45 * (1 - weather * 0.88); shared.uSunCol.value.set(a.sun).lerp(new Color(b.sun), k).multiplyScalar(Math.min(this.sunIntensity, 7));
    this.ambient = L(a.amb, b.amb) * 1.35; this.exposure = L(a.exp, b.exp) * 1.32 * (1 + weather * 0.12); shared.uNight.value = Math.max(L(a.night, b.night), weather * 0.35); shared.uCloud.value = 0.35 + weather * 0.65;
  }
  sunColor(out: Color) { return out.copy(shared.uSunCol.value).multiplyScalar(1 / Math.max(0.01, Math.min(this.sunIntensity, 7))); }
  /** Rebuilds the reflection/ambient probe when the sky has changed enough to notice. */
  bake(target: Scene) {
    const key = `${(this.hour * 4).toFixed(0)}/${(this.weather * 8).toFixed(0)}`; if (key === this.bakedKey) return; this.bakedKey = key;
    const old = this.rt; this.rt = this.pm.fromScene(this.envScene, 0, 0.1, 100); target.environment = this.rt.texture; old?.dispose();
  }
  dispose() { this.rt?.dispose(); this.pm.dispose(); this.dome.geometry.dispose(); this.dome.material.dispose(); (this.envScene.children[0] as Mesh<SphereGeometry, ShaderMaterial>).material.dispose(); }
}
