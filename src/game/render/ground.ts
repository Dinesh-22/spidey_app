import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RGBAFormat, Texture, type Vector4 } from 'three';
import { SKY_GLSL, shared } from './env';

const HEAD = /* glsl */ `varying vec3 vW; varying vec2 vG; uniform sampler2D uMap; uniform vec4 uInfo; uniform float uNight,uWet,uTime; uniform vec3 uSun,uSunCol,uSkyCol,uHorizon,uLamp; ${SKY_GLSL}
float gRough,gAO,gMetal,gHt; vec3 gEmit,gBump;vec2 rot(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}`;
const MAIN = /* glsl */ `
vec3 sd=(texture2D(uMap,(vG*510.+2.)/514.).rgb*255.-128.)/127.*uInfo.y;float camD=distance(cameraPosition,vW),fw=max(length(dFdx(vW.xz)),length(dFdy(vW.xz)));
const float A=.5061;vec2 g=mat2(cos(A),-sin(A),sin(A),cos(A))*vW.xz; /* street grid axes */
float aa=max(fw*.7,.02),road=smoothstep(-aa,aa,sd.r),grass=smoothstep(-aa,aa,sd.g),water=smoothstep(-aa,aa,sd.b);
float n1=fbm(vW.xz*.09),n2=vn(vW.xz*1.7),n3=vn(rot(vW.xz,.9)*14.);float det=1.-smoothstep(18.,70.,camD);
/* sidewalk: poured flags with tooled joints, tone varying per flag and per pour */
vec2 sl=abs(fract(g/1.52)-.5);float joint=smoothstep(.484,.495,max(sl.x,sl.y))*(1.-smoothstep(.04,.16,fw));vec2 slab=floor(g/1.52);
float grain=mix(.5,vn(rot(vW.xz,.7)*31.)*.6+vn(rot(vW.xz,2.1)*67.)*.4,1.-smoothstep(.010,.035,fw)),flagK=1.-smoothstep(.2,1.,fw);
vec3 c=vec3(.185,.190,.196)*(.80+.28*n1+(.20*(h21(slab)-.5)+.12*(h21(floor(slab/vec2(3.,5.))+9.)-.5))*flagK)*(1.+.30*(grain-.5));c*=1.-.50*joint;
float gum=smoothstep(.055,.03,length(fract(vW.xz*2.3)-.5-.36*(vec2(h21(floor(vW.xz*2.3)),h21(floor(vW.xz*2.3)+5.))-.5)))*step(.72,h21(floor(vW.xz*2.3)+2.));c*=1.-.38*gum*(1.-smoothstep(.02,.07,fw));
float rough=.86;gBump=vec3(0.);gMetal=0.;
/* granite curb, with the dark riser line where it meets the gutter */
float curb=smoothstep(-.34-aa,-.30,sd.r)*(1.-road);c=mix(c,vec3(.33,.33,.325)*(.86+.22*n2),curb*.9);c*=1.-.45*curb*smoothstep(-.29,-.335,sd.r)*(1.-smoothstep(.05,.2,fw));
/* asphalt: near-black binder, fine aggregate, resurfaced patches, polished wheel paths, oil */
float patchy=smoothstep(.55,.565,vn(floor(g*vec2(.42,.19))*.77+vn(g*.6)*.05+3.));vec3 as=vec3(.021,.0245,.030)*(.80+.42*n1);as=mix(as,as*.66,patchy*.8);
as*=1.+.85*(grain-.5);as+=vec3(.028,.030,.033)*smoothstep(.80,.95,vn(rot(vW.xz,1.2)*44.))*(1.-smoothstep(.008,.025,fw));
float crack=smoothstep(.010,.0,abs(fbm(vW.xz*.55+9.)-.5))*smoothstep(.52,.64,n1);as*=1.-.45*crack*(1.-smoothstep(12.,34.,camD));
float lane=abs(fract(sd.r/3.3)-.5),wheel=smoothstep(.10,.0,abs(lane-.24));as*=1.+.16*wheel*(.4+.6*n2);as*=1.-.20*smoothstep(.09,.0,lane)*smoothstep(.35,.7,n1);
as*=1.-.42*smoothstep(.55,.05,sd.r);as=mix(as,vec3(.060,.062,.064),smoothstep(.0,.05,sd.r)*smoothstep(.34,.28,sd.r)*.45*(1.-smoothstep(.1,.4,fw)));
c=mix(c,as,road);rough=mix(rough,.90-.10*wheel,road);
if(road>.5&&camD<60.){
  float k=1.-smoothstep(28.,58.,camD);
  /* cast-iron covers: one per jittered cell, never against the curb */
  vec2 cell=vec2(13.,19.),q=g/cell,id=floor(q),o=(fract(q)-.5-.5*(vec2(h21(id),h21(id+7.))-.5))*cell;float r=length(o);
  if(sd.r>1.4&&h21(id+3.)>.42){float lid=smoothstep(.40,.385,r),ring=lid*smoothstep(.335,.35,r);vec2 t=abs(fract(o*11.)-.5);float tread=step(.28,max(t.x,t.y))*(1.-smoothstep(.01,.04,fw));
    c=mix(c,vec3(.060,.056,.052)*(1.+.7*tread-.55*ring),lid*k);rough=mix(rough,.48,lid*k);c*=1.-.45*smoothstep(.46,.40,r)*(1.-lid)*k;}
  /* catch basins sit in the gutter; the curb direction comes from the distance field */
  if(sd.r<.75){vec2 e=vec2(.004,0.);vec2 uv=(vG*510.+2.)/514.;vec2 dn=vec2(texture2D(uMap,uv+e).r-texture2D(uMap,uv-e).r,texture2D(uMap,uv+e.yx).r-texture2D(uMap,uv-e.yx).r);vec2 gn=mat2(cos(A),-sin(A),sin(A),cos(A))*dn;
    float al=abs(gn.x)>abs(gn.y)?g.y:g.x,cl=floor(al/27.),u=(fract(al/27.)-.5)*27.+6.*(h21(vec2(cl,3.))-.5);float bx=smoothstep(.62,.60,abs(u))*smoothstep(.10,.12,sd.r)*smoothstep(.66,.64,sd.r);
    float bar=step(.42,fract(u*9.));c=mix(c,mix(vec3(.004),vec3(.062,.06,.058),bar),bx*k);rough=mix(rough,.6,bx*k);}
}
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
float pool=smoothstep(.25,.85,vn(g*vec2(.07,.045)))*(.45+.55*smoothstep(9.,0.,abs(sd.r+1.)));gEmit=c*uLamp*uNight*(1.-water)*(1.-grass*.6)*(.10+.34*pool)*mix(1.,3.2,road);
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
      // Rough binder scatters most of its sheen away; only wet streets keep the full highlight.
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n{float sk=mix(1.,mix(.3,1.,uWet),road);material.specularColor*=sk;material.specularColorBlended*=sk;}')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${REFLECT}`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO;reflectedLight.indirectSpecular*=mix(.55,1.,water);totalEmissiveRadiance+=gEmit;');
  };
  return m;
}
export function groundTexture(b: ImageBitmap): Texture {
  const t = new Texture(b); t.flipY = false; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
export const blankTexture = () => { const t = new DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1, RGBAFormat); t.needsUpdate = true; return t; };
