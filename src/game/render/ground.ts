import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RGBAFormat, Texture, type Vector4 } from 'three';
import { SKY_GLSL, shared } from './env';

const HEAD = /* glsl */ `varying vec3 vW; varying vec2 vG; uniform sampler2D uMap; uniform vec4 uInfo; uniform float uNight,uWet,uTime; uniform vec3 uSun,uSunCol,uSkyCol,uHorizon,uLamp; ${SKY_GLSL}
float gRough,gAO,gMetal,gHt; vec3 gEmit,gBump;`;
const MAIN = /* glsl */ `
vec3 sd=(texture2D(uMap,(vG*510.+2.)/514.).rgb*255.-128.)/127.*uInfo.y;float camD=distance(cameraPosition,vW),fw=max(length(dFdx(vW.xz)),length(dFdy(vW.xz)));
const float A=.5061;vec2 g=mat2(cos(A),-sin(A),sin(A),cos(A))*vW.xz; /* street grid axes */
float aa=max(fw*.7,.02),road=smoothstep(-aa,aa,sd.r),grass=smoothstep(-aa,aa,sd.g),water=smoothstep(-aa,aa,sd.b);
float n1=fbm(vW.xz*.09),n2=vn(vW.xz*1.7),n3=vn(vW.xz*14.);float det=1.-smoothstep(18.,70.,camD);
/* sidewalk */
vec2 sl=abs(fract(g/1.52)-.5);float joint=smoothstep(.488,.497,max(sl.x,sl.y))*(1.-smoothstep(.04,.16,fw));vec2 slab=floor(g/1.52);
vec3 c=vec3(.33,.32,.305)*(.72+.38*n1+.14*(h21(slab)-.5)*(1.-smoothstep(.2,1.,fw)))*(1.+.12*(n3-.5)*det);c*=1.-.42*joint;c*=1.-.35*step(.9925,h21(floor(vW.xz*5.)))*det;
float rough=.86;gBump=vec3(0.);gMetal=0.;
/* curb */
float curb=smoothstep(-.32-aa,-.30,sd.r)*(1.-road);c=mix(c,vec3(.42,.41,.39)*(.85+.2*n2),curb*.85);
/* asphalt: aggregate, patches, wear */
float patchy=smoothstep(.54,.57,vn(g*vec2(.11,.045)+3.));vec3 as=vec3(.088,.086,.084)*(.75+.65*n1);as=mix(as,as*1.45,patchy*.45);as*=1.+.55*(n3-.5)*det;
float crack=smoothstep(.012,.0,abs(fbm(vW.xz*.8+9.)-.5))*smoothstep(.5,.62,n1);as*=1.-.28*crack*(1.-smoothstep(15.,40.,camD));
float lane=abs(fract(sd.r/3.3)-.5);as*=1.-.13*smoothstep(.18,.32,lane)*det;
as*=1.-.30*smoothstep(.55,.0,sd.r)*road;c=mix(c,as,road);rough=mix(rough,.80,road);
/* vegetation */
vec3 gr=mix(vec3(.055,.085,.028),vec3(.115,.135,.045),n1)*(.75+.5*n2);gr*=1.+.5*(n3-.5)*det;c=mix(c,gr,grass);rough=mix(rough,.95,grass);
/* rain film and puddles */
float pud=smoothstep(.50,.60,fbm(vW.xz*.16+31.)+.10*road*smoothstep(1.6,0.,sd.r))*uWet*(1.-grass);c*=1.-.45*uWet*(1.-water);rough=mix(rough,mix(.36,.05,pud),uWet*(1.-grass*.7));
gAO=mix(.52,.85,grass*.8+water);
/* water */
if(water>.001){vec2 w=vW.xz;float t=uTime;vec2 b=vec2(0.);float k=1.-smoothstep(300.,1800.,camD);
  for(int i=0;i<4;i++){float f=.09*pow(2.1,float(i)),a=float(i)*1.9+.4;vec2 d=vec2(cos(a),sin(a));float ph=dot(w,d)*f+t*(.5+.35*float(i))+vn(w*f*.6)*4.;b+=d*cos(ph)*.045;}
  gBump=vec3(b.x,0.,b.y)*(.25+.75*k)*water;c=mix(c,mix(vec3(.012,.03,.036),vec3(.02,.05,.055),n1),water);rough=mix(rough,mix(.22,.09,k),water);}
/* pools of streetlight, spaced like the lamps */
float pool=smoothstep(.25,.85,vn(g*vec2(.07,.045)))*(.45+.55*smoothstep(9.,0.,abs(sd.r+1.)));gEmit=c*uLamp*uNight*(1.-water)*(1.-grass*.6)*(.10+.34*pool);
gRough=rough;gHt=0.;diffuseColor.rgb=c;`;
const REFLECT = /* glsl */ `
#if defined(USE_ENVMAP)&&defined(RE_IndirectSpecular)
{vec3 rw=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);float az=atan(rw.z,rw.x);float open=clamp(water+grass*.6,0.,1.);
 float hh=(.35+.5*vn(vec2(az*5.,3.)))*(1.-open);float occ=smoothstep(hh+.12,hh-.12,rw.y);
 /* wet streets smear city light into soft vertical streaks */
 float ca=az*9.,ci=floor(ca),cf=fract(ca);float sA=h21(vec2(ci,7.)),sB=h21(vec2(ci+1.,7.));float sm=smoothstep(.2,.8,cf);
 vec3 pA=mix(vec3(1.,.62,.32),mix(vec3(.25,.5,1.),vec3(1.,.2,.42),step(.5,fract(sA*7.))),step(.62,sA)),pB=mix(vec3(1.,.62,.32),mix(vec3(.25,.5,1.),vec3(1.,.2,.42),step(.5,fract(sB*7.))),step(.62,sB));
 vec3 lights=mix(pA*(.25+sA),pB*(.25+sB),sm)*exp(-rw.y*2.6);
 vec3 bc=uHorizon*.22+uNight*lights*.42*uWet;radiance=mix(radiance,bc,occ);}
#endif`;

/** Ground splat material. One program, per-tile map; uInfo = (tile size, sdf clamp, -, -). */
export function groundMaterial(map: Texture, info: Vector4): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.customProgramCacheKey = () => 'ground';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uMap: { value: map }, uInfo: { value: info }, uNight: shared.uNight, uWet: shared.uWet, uTime: shared.uTime, uSun: shared.uSun, uSunCol: shared.uSunCol, uSkyCol: shared.uSkyCol, uHorizon: shared.uHorizon, uLamp: shared.uLamp });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;varying vec2 vG;uniform vec4 uInfo;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;vG=position.xz/uInfo.x+.5;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <color_fragment>', MAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=0.;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+(viewMatrix*vec4(gBump,0.)).xyz);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${REFLECT}`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO;reflectedLight.indirectSpecular*=mix(.55,1.,water);totalEmissiveRadiance+=gEmit;');
  };
  return m;
}
export function groundTexture(b: ImageBitmap): Texture {
  const t = new Texture(b); t.flipY = false; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
export const blankTexture = () => { const t = new DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1, RGBAFormat); t.needsUpdate = true; return t; };
