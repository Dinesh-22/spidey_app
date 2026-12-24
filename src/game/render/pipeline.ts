import { DepthTexture, FloatType, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type IUniform, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import type { Graphics } from '@/shared/settings';
import { SKY_GLSL, shared } from './env';

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const LEVELS = 5;

/** HDR scene -> AO -> aerial perspective -> bloom -> grade. All passes share one fullscreen triangle pair. */
export class Pipeline {
  private scene!: WebGLRenderTarget; private hdr!: WebGLRenderTarget; private aoA!: WebGLRenderTarget; private aoB!: WebGLRenderTarget; private mips: WebGLRenderTarget[] = [];
  private quad = new Mesh(new PlaneGeometry(2, 2)); private qs = new Scene(); private qc = new OrthographicCamera(-1, 1, 1, -1, 0, 1); private mats: ShaderMaterial[] = []; private inv = new Matrix4(); private g!: Graphics; private w = 1; private h = 1; scale = 1;
  readonly grade = { uSpeed: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 0 }, uFocusOn: { value: 0 }, uFocus: { value: 12 }, uLook: { value: 0 }, uVig: { value: 0.2 } }; fogDensity = 0.0002;
  private ao; private blur; private fog; private down; private up; private final;
  constructor(private gl: WebGLRenderer) {
    this.qs.add(this.quad); this.quad.frustumCulled = false;
    const px = () => ({ value: new Vector2() }), t = (): IUniform<Texture | null> => ({ value: null });
    this.ao = this.mat({ tD: t(), uInv: { value: this.inv }, uProj: { value: new Matrix4() }, uPx: px(), uT: { value: 0 } }, `
      uniform sampler2D tD;uniform mat4 uInv,uProj;uniform vec2 uPx;
      vec3 vp(vec2 u){vec4 p=uInv*vec4(vec3(u,texture2D(tD,u).r)*2.-1.,1.);return p.xyz/p.w;}
      void main(){vec3 p=vp(vUv);if(-p.z>260.){gl_FragColor=vec4(1.);return;}
        vec3 r=vp(vUv+vec2(uPx.x,0.)),l=vp(vUv-vec2(uPx.x,0.)),u=vp(vUv+vec2(0.,uPx.y)),d=vp(vUv-vec2(0.,uPx.y));
        vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l,dy=abs(u.z-p.z)<abs(p.z-d.z)?u-p:p-d;vec3 n=normalize(cross(dx,dy));
        float R=clamp(-p.z*.05,.45,3.2),occ=0.;float a=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.283;
        for(int i=0;i<12;i++){float k=(float(i)+.5)/12.,t=a+float(i)*2.399963;vec2 o=vec2(cos(t),sin(t))*sqrt(k)*R*vec2(uProj[0][0],uProj[1][1])/-p.z*.5;
          vec3 q=vp(vUv+o)-p;float dd=dot(q,q);occ+=max(dot(q,n)-.03-.0012*-p.z,0.)/(dd+.06*R)*smoothstep(R*R*2.2,0.,dd);}
        gl_FragColor=vec4(clamp(1.-occ*R*.30,0.,1.),-p.z,0.,1.);}`);
    this.blur = this.mat({ tA: t(), uDir: px() }, `uniform sampler2D tA;uniform vec2 uDir;void main(){vec2 c=texture2D(tA,vUv).rg;float s=c.r,w=1.;for(int i=-3;i<=3;i++){if(i==0)continue;vec2 q=texture2D(tA,vUv+uDir*float(i)).rg;float k=exp(-abs(q.g-c.g)*3./(1.+c.g*.06))*(1.-abs(float(i))*.2);s+=q.r*k;w+=k;}gl_FragColor=vec4(s/w,c.g,0.,1.);}`);
    this.fog = this.mat({ tC: t(), tD: t(), tA: t(), uAO: { value: 0 }, uInv: { value: this.inv }, uCamW: { value: new Matrix4() }, uCam: { value: new Vector3() }, uDen: { value: 0 }, uSun: shared.uSun, uSunCol: shared.uSunCol, uZen: shared.uSkyCol, uHor: shared.uHorizon, uNight: shared.uNight, uWet: shared.uWet }, `
      uniform sampler2D tC,tD,tA;uniform mat4 uInv,uCamW;uniform vec3 uCam,uSun,uSunCol,uZen,uHor;uniform float uAO,uDen,uNight,uWet;${SKY_GLSL}
      void main(){vec3 c=texture2D(tC,vUv).rgb;float z=texture2D(tD,vUv).r;
        if(z<1.){vec4 v=uInv*vec4(vec3(vUv,z)*2.-1.,1.);v.xyz/=v.w;vec3 d=(uCamW*vec4(v.xyz,0.)).xyz;float L=length(d);d/=L;
          if(uAO>.5)c*=mix(1.,texture2D(tA,vUv).r,1.-smoothstep(120.,250.,L));
          /* analytic height fog: density falls off exponentially above the street */
          float H=95.,y0=max(uCam.y,0.),dy=d.y*L;float k=abs(dy)>.5?(1.-exp(-dy/H))/(dy/H):1.;float od=uDen*(L*.42+L*exp(-y0/H)*k*1.25);
          float f=1.-exp(-od);vec3 fc=skyColor(normalize(vec3(d.x,max(d.y,.015),d.z)),uSun,uZen,uHor,uSunCol,uNight);float m=max(dot(d,uSun),0.);
          fc=mix(fc,fc*.8+uSunCol*.05,pow(m,8.)*(1.-uNight));vec3 ext=exp(-od*vec3(.8,1.,1.28));c=c*mix(vec3(1.-f),ext,.6)+fc*f;}
        gl_FragColor=vec4(min(c,vec3(60.)),1.);}`);
    this.down = this.mat({ tC: t(), uPx: px(), uFirst: { value: 0 } }, `uniform sampler2D tC;uniform vec2 uPx;uniform float uFirst;vec3 s(vec2 o){vec3 c=texture2D(tC,vUv+o*uPx).rgb;return uFirst>.5?c/(1.+max(c.r,max(c.g,c.b))*.25):c;}
      void main(){vec3 c=s(vec2(0.))*4.+s(vec2(-1.))+s(vec2(1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.));c/=8.;if(uFirst>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.85,2.4,l);}gl_FragColor=vec4(c,1.);}`);
    this.up = this.mat({ tC: t(), tB: t(), uPx: px() }, `uniform sampler2D tC,tB;uniform vec2 uPx;vec3 s(vec2 o){return texture2D(tB,vUv+o*uPx).rgb;}
      void main(){vec3 b=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,2.))+s(vec2(0.,-2.))+2.*(s(vec2(1.))+s(vec2(-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))))/12.;gl_FragColor=vec4(texture2D(tC,vUv).rgb+b*.92,1.);}`);
    this.final = this.mat({ tC: t(), tB: t(), tD: t(), uEdges: { value: false }, uBloom: { value: 0 }, uExp: { value: 1 }, uInv: { value: this.inv }, uTime: shared.uTime, uNight: shared.uNight, uPx: px(), ...this.grade }, `
      uniform sampler2D tC,tB,tD;uniform bool uEdges;uniform mat4 uInv;uniform vec2 uPx;uniform float uBloom,uExp,uSpeed,uHurt,uFade,uFocusOn,uFocus,uTime,uNight,uLook,uVig;
      /* AgX (Sobotka) fit by Wrensch, plus a mild punch */
      vec3 agx(vec3 v){const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
        v=A*v;v=clamp(log2(max(v,1e-8)),-12.47393,4.026069);v=(v+12.47393)/16.5;vec3 x2=v*v,x4=x2*x2;return 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;}
      vec3 agxOut(vec3 v){const mat3 B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);return B*v;}
      float dist(vec2 u){vec4 p=uInv*vec4(vec3(u,texture2D(tD,u).r)*2.-1.,1.);return -p.z/p.w;}
      void main(){vec2 c=vUv-.5;float r2=dot(c,c);vec3 col=texture2D(tC,vUv).rgb;
        // Filter along high-contrast edges when hardware multisampling is off.
        if(uEdges) {
          vec2 h = uPx*.5;
          vec3 luma = vec3(.299,.587,.114);
          float nw = dot(texture2D(tC,vUv-h).rgb,luma);
          float se = dot(texture2D(tC,vUv+h).rgb,luma);
          float ne = dot(texture2D(tC,vUv+vec2(h.x,-h.y)).rgb,luma);
          float sw = dot(texture2D(tC,vUv+vec2(-h.x,h.y)).rgb,luma);
          float lo = min(min(nw,ne),min(sw,se)), hi = max(max(nw,ne),max(sw,se));
          if(hi-lo>max(.035,hi*.16)) {
            vec2 dir = vec2(sw+se-nw-ne,nw+sw-ne-se);
            dir = clamp(dir/(min(abs(dir.x),abs(dir.y))+.03+.12*hi),-3.,3.)*uPx*.25;
            col = .4*col+.3*(texture2D(tC,vUv-dir).rgb+texture2D(tC,vUv+dir).rgb);
          }
        }
        if(uSpeed>.01){vec2 s=c*uSpeed*.055*smoothstep(.02,.3,r2);for(int i=1;i<6;i++)col+=texture2D(tC,vUv-s*float(i)/5.).rgb;col/=6.;}
        if(uFocusOn>.5){float d=dist(vUv),k=clamp(abs(d-uFocus)/max(uFocus,1.)*1.1-.12,0.,1.)*7.;vec3 a=col;float w=1.;for(int i=0;i<24;i++){float t=float(i)*2.39996,q=sqrt(float(i)/24.);vec2 o=vec2(cos(t),sin(t))*q*k*uPx;float weight=smoothstep(.35,.8,dist(vUv+o)/d);a+=texture2D(tC,vUv+o).rgb*weight;w+=weight;}col=a/w;}
        col+=texture2D(tB,vUv).rgb*uBloom;col*=uExp;col=agxOut(agx(col));
        float l=dot(col,vec3(.2126,.7152,.0722));vec3 cool=mix(vec3(.985,.995,1.03),vec3(.95,.98,1.08),uNight),warm=vec3(1.035,1.,.955);col*=mix(cool,warm,smoothstep(.12,.75,l));
        col=mix(vec3(l),col,1.16);col=max(col,0.);col=mix(col,col*col*(3.-2.*col),.55);
        if(uLook>.5&&uLook<1.5)col=mix(col,vec3(l)*vec3(1.05,1.,.93),.92);else if(uLook>1.5&&uLook<2.5)col=mix(col,col*vec3(1.12,1.,.82),.8);else if(uLook>2.5)col=mix(col,vec3(col.r*.86,col.g,col.b*1.16),.85);
        col*=1.-uVig*smoothstep(.12,.72,r2*1.35);col=mix(col,vec3(.55,.03,.02),uHurt*smoothstep(.16,.62,r2)*.6);col*=1.-uFade;
        float n=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453);gl_FragColor=vec4(clamp(col,0.,1.)+(n-.5)/190.,1.);}`);
  }
  private mat<T extends Record<string, IUniform>>(uniforms: T, fs: string) { const m = new ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: `varying vec2 vUv;${fs}`, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false }); this.mats.push(m); return m as ShaderMaterial & { uniforms: T }; }

  configure(g: Graphics, w: number, h: number, scale = this.scale) {
    this.g = g; this.w = Math.max(2, Math.round(w * scale)); this.h = Math.max(2, Math.round(h * scale)); this.free(); const { w: W, h: H } = this;
    const rt = (x: number, y: number, type: typeof HalfFloatType | typeof UnsignedByteType | typeof FloatType = HalfFloatType, near = false) => { const r = new WebGLRenderTarget(Math.max(1, x), Math.max(1, y), { type, format: RGBAFormat, depthBuffer: false, minFilter: near ? NearestFilter : LinearFilter, magFilter: near ? NearestFilter : LinearFilter }); r.texture.generateMipmaps = false; return r; };
    this.scene = new WebGLRenderTarget(W, H, { type: HalfFloatType, samples: g.msaa, depthTexture: new DepthTexture(W, H, FloatType) }); this.hdr = rt(W, H);
    this.aoA = rt(W >> 1, H >> 1, HalfFloatType, true); this.aoB = rt(W >> 1, H >> 1); this.mips = Array.from({ length: LEVELS }, (_, i) => rt(W >> (i + 1), H >> (i + 1)));
    // Up-sampling writes into separate targets: reading and writing one texture is undefined in GL.
    this.mips.push(...Array.from({ length: LEVELS - 1 }, (_, i) => rt(W >> (i + 1), H >> (i + 1))));
  }
  private free() { for (const t of [this.scene, this.hdr, this.aoA, this.aoB, ...this.mips]) { t?.depthTexture?.dispose(); t?.dispose(); } this.mips = []; }
  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null) { this.quad.material = m; this.gl.setRenderTarget(to); this.gl.render(this.qs, this.qc); }
  get size() { return { w: this.w, h: this.h }; }

  render(world: Scene, cam: PerspectiveCamera, exposure: number) {
    const { gl, g, w, h } = this; gl.setRenderTarget(this.scene); gl.clear(); gl.render(world, cam); this.inv.copy(cam.projectionMatrixInverse); const depth = this.scene.depthTexture;
    if (g.ao) { const a = this.ao.uniforms; a.tD.value = depth; (a.uProj.value as Matrix4).copy(cam.projectionMatrix); a.uPx.value.set(2 / w, 2 / h); this.pass(this.ao, this.aoA); const b = this.blur.uniforms; b.tA.value = this.aoA.texture; b.uDir.value.set(2 / w, 0); this.pass(this.blur, this.aoB); b.tA.value = this.aoB.texture; b.uDir.value.set(0, 2 / h); this.pass(this.blur, this.aoA); }
    const f = this.fog.uniforms; f.tC.value = this.scene.texture; f.tD.value = depth; f.tA.value = this.aoA.texture; f.uAO.value = g.ao ? 1 : 0; (f.uCamW.value as Matrix4).copy(cam.matrixWorld); f.uCam.value.setFromMatrixPosition(cam.matrixWorld); f.uDen.value = this.fogDensity; this.pass(this.fog, this.hdr);
    if (g.bloom) {
      const d = this.down.uniforms, u = this.up.uniforms; let src: Texture = this.hdr.texture;
      for (let i = 0; i < LEVELS; i++) { d.tC.value = src; d.uFirst.value = i ? 0 : 1; d.uPx.value.set(2 ** i / w, 2 ** i / h); this.pass(this.down, this.mips[i]); src = this.mips[i].texture; }
      for (let i = LEVELS - 2; i >= 0; i--) { u.tC.value = this.mips[i].texture; u.tB.value = src; u.uPx.value.set(2 ** (i + 2) / w / 2, 2 ** (i + 2) / h / 2); this.pass(this.up, this.mips[LEVELS + i]); src = this.mips[LEVELS + i].texture; }
      this.final.uniforms.tB.value = src;
    }
    const n = this.final.uniforms; n.tC.value = this.hdr.texture; n.tD.value = depth; n.uEdges.value = !g.msaa; n.uBloom.value = g.bloom ? 0.10 : 0; n.uExp.value = exposure; n.uPx.value.set(1 / w, 1 / h); this.pass(this.final, null);
  }
  dispose() { this.free(); for (const m of this.mats) m.dispose(); this.quad.geometry.dispose(); }
}
