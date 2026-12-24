import { InterleavedBuffer, InterleavedBufferAttribute, MeshStandardMaterial, type BufferGeometry } from 'three';
import { SKY_GLSL, shared } from './env';

/** Binds the 24-byte baked vertex (tools/world-build/buildings.py) as one shared int16 buffer. */
export function bindBuildingAttributes(g: BufferGeometry, vert: ArrayBuffer) {
  const b = new InterleavedBuffer(new Int16Array(vert), 12);
  g.setAttribute('position', new InterleavedBufferAttribute(b, 3, 0)); g.setAttribute('aU', new InterleavedBufferAttribute(b, 1, 3)); g.setAttribute('aDim', new InterleavedBufferAttribute(b, 4, 4)); g.setAttribute('aBytes', new InterleavedBufferAttribute(b, 4, 8));
}

const VERT_PARS = /* glsl */ `
attribute float aU; attribute vec4 aDim; attribute vec4 aBytes;
varying vec4 vWall; varying vec3 vTint; varying vec3 vW; varying vec3 vWN; flat varying vec3 vId;
float u16(float x){return x<0.?x+65536.:x;}
vec2 by(float x){x=u16(x);float h=floor(x/256.);return vec2(x-h*256.,h);}
float sgn(float b){return b>127.?b-256.:b;}`;
const VERT_NORMAL = /* glsl */ `
vec2 b0=by(aBytes.x),b1=by(aBytes.y),b2=by(aBytes.z),b3=by(aBytes.w);
vec3 objectNormal=normalize(vec3(sgn(b0.x),sgn(b0.y),sgn(b1.x)));`;
const VERT_END = /* glsl */ `
vec4 wp=modelMatrix*vec4(position,1.);vW=wp.xyz;vWN=objectNormal;
vWall=vec4(u16(aU)/64.,wp.y-(u16(aDim.y)/64.-64.),u16(aDim.x)/64.,u16(aDim.z)/64.-u16(aDim.y)/64.);
vTint=pow(vec3(b2.x,b2.y,b3.x)/255.,vec3(2.2));{float tl=dot(vTint,vec3(.3,.6,.1));vTint=mix(vec3(tl)*vec3(1.05,1.,.93),vTint,.62)*(tl>.35?.72:.88);}vId=vec3(b1.y,b3.y,u16(aDim.w)/64.);`;

const FRAG_PARS = /* glsl */ `
varying vec4 vWall; varying vec3 vTint; varying vec3 vW; varying vec3 vWN; flat varying vec3 vId;
uniform float uNight,uWet,uTime; uniform vec3 uSun,uSunCol,uSkyCol,uHorizon,uLamp; ${SKY_GLSL}
vec3 gEmit; float gRough; float gMetal; vec3 gN; float gAO; float gGlass;
float box(vec2 p,vec2 c,vec2 h,vec2 w){vec2 d=smoothstep(h+w,h-w,abs(p-c));return d.x*d.y;}
vec3 roomTone(float r){return r<.55?vec3(1.,.72,.42):r<.8?vec3(1.,.88,.7):vec3(.72,.86,1.);}
/* Ray-marched box room behind a pane: p is the entry point in room units. */
vec3 room(vec2 p,vec3 v,float id,float depth){
  vec3 o=vec3(p,0.),d=vec3(v.xy,max(v.z,.05));vec3 inv=1./d;vec3 t=max((vec3(0.)-o)*inv,(vec3(1.,1.,depth)-o)*inv);
  float m=min(min(t.x,t.y),t.z);vec3 h=o+d*m;float shade=1.-.55*h.z/depth;vec3 c;
  vec3 wall=mix(vec3(.55,.5,.44),vec3(.42,.47,.5),h21(vec2(id,3.)));
  if(m==t.y)c=d.y>0.?vec3(.62)+step(.4,abs(fract(h.x*2.)-.5))*.5:vec3(.2,.15,.11);
  else if(m==t.z){c=wall;c*=1.-.45*step(h.y,.38)*step(.25,h21(vec2(floor(h.x*4.),id)));}
  else c=wall*.8;
  return c*shade;
}
struct Style{float bay;float floorH;vec2 win;vec2 sill;float relief;float glass;};
Style styleOf(float s,float seed){
  float r=h21(vec2(seed,1.7));
  if(s<.5)return Style(mix(2.3,3.1,r),3.3,vec2(.40,.56),vec2(.5,.54),.22,0.);
  if(s<1.5)return Style(mix(2.2,2.7,r),3.6,vec2(.44,.62),vec2(.5,.52),.28,0.);
  if(s<2.5)return Style(mix(2.4,3.4,r),3.7,vec2(.50,.60),vec2(.5,.52),.32,0.);
  if(s<3.5)return Style(mix(1.45,1.9,r),3.9,vec2(.955,.80),vec2(.5,.58),.05,1.);
  if(s<4.5)return Style(mix(3.,4.4,r),3.4,vec2(.80,.56),vec2(.5,.55),.35,0.);
  if(s<5.5)return Style(mix(2.7,3.7,r),3.05,vec2(.50,.52),vec2(.5,.54),.18,0.);
  if(s<6.5)return Style(mix(1.5,1.8,r),3.8,vec2(.88,.84),vec2(.5,.54),.12,1.);
  if(s<7.5)return Style(3.,2.9,vec2(.34,.46),vec2(.5,.55),.1,0.);
  return Style(mix(3.4,5.,r),4.2,vec2(.62,.56),vec2(.5,.56),.25,0.);
}
vec3 bricks(vec2 p,vec3 c,float fw,float seed){
  float k=1.-smoothstep(.02,.07,fw);vec2 q=p/vec2(.23,.078);q.x+=.5*mod(floor(q.y),2.);vec2 id=floor(q),f=abs(fract(q)-.5);
  float mortar=smoothstep(.40,.47,f.y)+smoothstep(.45,.485,f.x);
  float var=h21(id+seed);c*=mix(1.,.80+.4*var,k*.8);return mix(c,vec3(.5,.47,.43)*.75,clamp(mortar,0.,1.)*k*.55);
}`;

const FRAG_MAIN = /* glsl */ `
gEmit=vec3(0.);gMetal=0.;gGlass=0.;gN=normalize(vWN);gRough=.88;
float st=mod(vId.x,16.),flag=floor(vId.x/16.),seed=vId.y;bool blank=flag==1.;
vec3 base=vTint;vec3 V=normalize(cameraPosition-vW);float camD=distance(cameraPosition,vW);
float stain=fbm(vec2(vW.x+vW.z,vW.y*.35)*.12+seed);float hAbove=vWall.y;
gAO=mix(.46,1.,smoothstep(-2.,46.,hAbove));
if(flag>=2.){
  if(flag>=3.){ /* parapet caps, cornices */
    base=st>.5?mix(base,vec3(.42,.39,.34),.35)*.9:mix(base,vec3(.45,.43,.4),.45);base*=.82+.3*stain;gRough=.8;
  }else{
    vec2 p=vW.xz;float n=fbm(p*.35+seed*7.),m=vn(p*9.);float k=h21(vec2(seed,9.));gAO=mix(.6,1.,smoothstep(0.,40.,hAbove));
    vec3 tar=vec3(.055,.055,.06),grav=vec3(.25,.24,.22),silver=vec3(.38,.38,.37);
    base=k<.4?tar:k<.75?grav:silver;if(st>.5&&st<1.5)base=mix(vec3(.10,.085,.08),vTint*.35,.3);
    base*=.65+.6*n+.18*(m-.5)*(1.-smoothstep(40.,120.,camD));
    vec2 sm=abs(fract(p/vec2(3.6,7.))-.5);base*=1.-.18*smoothstep(.49,.498,max(sm.x,sm.y))*(1.-smoothstep(30.,110.,camD));
    float pud=smoothstep(.56,.62,n)*uWet;gRough=mix(.93,.12,pud);base*=1.-.4*uWet;
  }
}else{
  Style S=styleOf(st,seed);vec3 N=normalize(vWN),T=normalize(vec3(N.z,0.,-N.x));vec3 vt=vec3(dot(-V,T),-V.y,max(dot(V,N),.02));
  float fw=max(length(dFdx(vWall.xy)),length(dFdy(vWall.xy)));vec2 fw2=max(fwidth(vWall.xy),vec2(1e-4));
  float L=vWall.z,top=vWall.w,gf=S.glass>.5?5.2:(vId.z>20.?4.9:4.1);bool shop=!blank&&st!=7.&&hAbove<gf&&(vId.z>13.||h21(vec2(seed,5.))>.45);
  if(st==0.||st==1.||st==5.||st==7.||st==8.){base=st==7.?base*(.86+.14*smoothstep(.0,.25,fract(hAbove/.2))*(1.-smoothstep(.03,.1,fw))):bricks(vWall.xy,base,fw,seed);}
  else if(st==2.||st==4.){vec2 b=abs(fract(vec2(vWall.x/1.6+.5*mod(floor(hAbove/.9),2.),hAbove/.9))-.5);base*=1.-.28*max(smoothstep(.47,.495,b.x),smoothstep(.46,.49,b.y))*(1.-smoothstep(.03,.12,fw));}
  if(S.glass>.5)base=mix(base*.30,vec3(.12,.125,.13),st==6.?.5:.25);
  base*=.70+.55*stain;base*=mix(1.,.72,smoothstep(3.,0.,hAbove)*.6);
  base=mix(base,base*vec3(.62,.6,.6),smoothstep(.55,.8,vn(vec2(vWall.x*1.3,hAbove*.06+seed)))*smoothstep(top-14.,top,hAbove)*.7);
  if(!blank&&L>1.6){
    float bays,x0,bw;vec2 cell,f,sz,ctr;float id;bool ok;float fh=S.floorH;
    if(shop){bw=clamp(L/max(floor(L/5.2),1.),1.6,9.);bays=max(floor(L/bw),1.);x0=0.;cell=vec2(floor(vWall.x/bw),0.);f=vec2(fract(vWall.x/bw),hAbove/gf);sz=vec2(1.-.55/bw,.62);ctr=vec2(.5,.38);ok=true;fh=gf;}
    else{bays=max(floor((L-(S.glass>.5?0.:.7))/S.bay),1.);bw=S.glass>.5?L/bays:min(S.bay,L/bays);x0=(L-bays*bw)*.5;vec2 q=vec2((vWall.x-x0)/bw,(hAbove-gf)/fh);cell=floor(q);f=fract(q);sz=S.win;ctr=S.sill;ok=cell.x>=0.&&cell.x<bays&&cell.y>=0.&&(cell.y+1.)*fh+gf<top-(S.glass>.5?-.6:.9);}
    vec2 cs=vec2(bw,fh),hs=sz*.5,wAA=fw2/cs*.75;float far=smoothstep(.22,.75,max(fw2.x/bw,fw2.y/fh));id=h21(cell+seed*3.1);
    if(ok){
      float win=box(f,ctr,hs,wAA);float cover=sz.x*sz.y;win=mix(win,cover,far);
      /* Recess: slide the glass plane back along the view ray; what falls outside is the reveal. */
      vec2 off=vt.xy/vt.z*S.relief/cs;float near1=1.-smoothstep(60.,160.,camD);vec2 g=f+off*near1;
      float pane=mix(box(g,ctr,hs,wAA),1.,far);float reveal=win*(1.-pane)*(1.-far);
      vec3 sl=vec3(dot(uSun,T),uSun.y,dot(uSun,N));vec2 so=g+sl.xy/max(sl.z,.08)*S.relief/cs;float sh=mix(1.,box(so,ctr,hs,wAA*2.),near1);
      vec2 w=(g-ctr)/sz+.5;
      /* frames and mullions */
      float fr;vec2 aw=fw2/cs/sz;vec2 e=min(w,1.-w)*cs*sz;float fth=S.glass>.5?.035:.06;fr=1.-smoothstep(fth,fth+max(fw,.004)*1.5,min(e.x,e.y));
      if(st==0.||st==1.||st==5.||st==7.)fr=max(fr,1.-smoothstep(.022,.022+max(fw,.004)*1.5,abs(w.y-.5)*fh*sz.y));
      if(st==4.||st==8.)fr=max(fr,1.-smoothstep(.022,.022+max(fw,.004)*1.5,abs(fract(w.x*(st==8.?4.:3.)+.5)-.5)*bw*sz.x/(st==8.?4.:3.)));
      if(shop){fr=max(fr,1.-smoothstep(.04,.04+max(fw,.004)*1.5,abs(w.y-.78)*fh*sz.y));}
      fr=mix(fr,.14,far);
      float nightLit=step(h21(cell*1.7+seed),shop?.8:(vId.z>70.?.42:.34))*smoothstep(.25,.75,uNight+.25*(id-.5));
      float dayLit=S.glass>.5?.12:.05;float dn=1.-smoothstep(45.,110.,camD);
      vec3 rm=dn>.01?room(clamp(w,0.,1.),vec3(vt.xy/cs*3.2,vt.z),floor(id*97.),shop?2.2:1.4):vec3(.34);rm=mix(vec3(.34,.32,.3),rm,dn);if(shop){vec2 g=vec2(w.x*7.,w.y*5.);float sh=smoothstep(.06,.02,abs(fract(g.y)-.08))*step(w.y,.8);float item=step(.3,h21(floor(vec2(g.x*2.,g.y))+cell+seed))*step(.12,fract(g.y))*step(fract(g.y),.35+.5*h21(floor(vec2(g.x*2.,g.y))+seed))*step(w.y,.8);vec3 ic=.25+.6*vec3(h21(floor(vec2(g.x*2.,g.y))+1.3),h21(floor(vec2(g.x*2.,g.y))+4.1),h21(floor(vec2(g.x*2.,g.y))+7.7));float nearK=1.-smoothstep(.15,.6,fw*7.);rm=mix(rm,rm*mix(vec3(.8),ic,item*.8)*(1.-.5*sh),nearK*.9);}
      float blind=step(.52,h21(cell+seed*1.3))*step(.35+.6*h21(cell.yx+seed),w.y)*(shop||S.glass>.5?0.:1.);
      vec3 tone=shop?mix(vec3(1.,.86,.66),vec3(.8,.92,1.),h21(vec2(seed,cell.x))):roomTone(h21(cell+seed*2.3));
      vec3 inside=mix(rm,vec3(.72,.68,.6),blind*.85);
      vec3 glassCol=S.glass>.5?vTint*.42:vec3(.035,.045,.055);
      vec3 frameCol=S.glass>.5?mix(vec3(.10,.11,.12),vTint*.5,.4):(h21(vec2(seed,2.))>.5?vec3(.55,.53,.49):vec3(.08,.085,.08));if(shop)frameCol=vec3(.06);
      vec3 gl=glassCol+inside*(shop?.075:.045)*(1.-.5*S.glass);
      vec3 paneC=mix(gl,frameCol,fr);
      base=mix(base,mix(base*.62,paneC,pane),win);
      if(!shop&&S.glass<.5){float sill=box(f,vec2(ctr.x,ctr.y-hs.y-.035),vec2(hs.x+.04,.028),wAA)*(1.-far);base=mix(base,mix(base,vec3(.55,.52,.46),.7),sill);}
      gGlass=win*pane*(1.-fr);gRough=mix(gRough,S.glass>.5?.045:.09,gGlass);gMetal=gGlass*(S.glass>.5?.72:.0);
      gEmit+=inside*tone*gGlass*(nightLit*(shop?.8:1.15)+dayLit*(1.-uNight)*step(.6,id)+(shop?.07*(1.-uNight):0.));
      gAO*=mix(1.,.55,reveal);gShade=mix(1.,sh,win*step(.0,sl.z));
      /* tilt each pane slightly so reflections break up from bay to bay */
      gN=normalize(N+(T*(id-.5)+vec3(0.,h21(cell.yx+seed)-.5,0.))*.022*gGlass);
    }
    if(shop){ /* signage band and awnings, original colour blocks only */
      float cx=floor(vWall.x/(bw*2.)),r=h21(vec2(cx,seed));vec3 hue=.5+.5*cos(6.283*(r+vec3(0.,.33,.67)));
      float band=smoothstep(.70,.715,f.y)*smoothstep(.90,.885,f.y);vec3 sc=mix(vec3(.05),hue*.42,step(.35,r));base=mix(base,sc,band);gRough=mix(gRough,.45,band);
      float tx=vWall.x*3.1;float glyph=step(.42,h21(vec2(floor(tx),seed+cx)))*step(.16,fract(tx))*smoothstep(.76,.77,f.y)*smoothstep(.845,.835,f.y)*step(.18,fract(vWall.x/(bw*2.)))*step(fract(vWall.x/(bw*2.)),.82);
      vec3 gc=mix(vec3(1.,.95,.85),hue*1.4,step(.6,r));base=mix(base,gc*.7,glyph*band*(1.-smoothstep(.08,.3,fw)));gEmit+=gc*glyph*band*(.12+1.6*uNight)+sc*band*uNight*.5;
    }
  }
  /* belt courses and cap */
  if(S.glass<.5&&st!=7.){float bc=smoothstep(.22,.18,abs(hAbove-gf+.1))+(vId.z>30.?smoothstep(.3,.25,abs(hAbove-gf-S.floorH*3.)):0.);base=mix(base,mix(base,vec3(.6,.56,.5),.55)*1.05,clamp(bc,0.,1.)*(1.-smoothstep(.2,1.,fw))*(blank?0.:1.));}
  gRough=mix(gRough,gRough*.62,uWet*.6*(1.-gGlass));base*=1.-.22*uWet*(1.-gGlass);
  /* streetlight wash near the ground */
  gEmit+=base*uLamp*uNight*.34*exp(-max(hAbove-3.,0.)*.16);
}
diffuseColor.rgb=base;`;

/** Skyline occlusion: at street level the horizon is buildings, not sky. Applied to reflections. */
export const CITY_REFLECTION = /* glsl */ `
#if defined(USE_ENVMAP)&&defined(RE_IndirectSpecular)
{vec3 rw=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);float az=atan(rw.z,rw.x);
 float hh=.10+.62*h21(vec2(floor(az*9.),floor(vW.x/70.)+floor(vW.z/70.)*3.))+.25*h21(vec2(floor(az*23.),7.));hh*=1.-smoothstep(10.,190.,gHt)*.85;
 float occ=smoothstep(hh+.03,hh-.03,rw.y)*(1.-smoothstep(.35,.7,material.roughness));
 vec2 wq=vec2(az*60.,rw.y*70.);float ww=step(.35,fract(wq.x))*step(.4,fract(wq.y));float lit=step(.62,h21(floor(wq)));
 float wf=1.-smoothstep(.12,.5,fwidth(wq.x)+fwidth(wq.y));vec3 bc=mix(uHorizon*vec3(.17,.17,.175),uSunCol*vec3(.040,.036,.031),h21(vec2(floor(az*9.),2.))*(1.-uNight));bc*=1.-.30*ww*wf;bc+=uNight*mix(.12,ww*lit,wf)*vec3(1.,.75,.45)*.8;
 radiance=mix(radiance,bc,occ*.9);}
#endif`;

export function facadeMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 1, envMapIntensity: 1 });
  m.customProgramCacheKey = () => 'facade';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: shared.uNight, uWet: shared.uWet, uTime: shared.uTime, uSun: shared.uSun, uSunCol: shared.uSunCol, uSkyCol: shared.uSkyCol, uHorizon: shared.uHorizon, uLamp: shared.uLamp });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <fog_vertex>', `#include <fog_vertex>\n${VERT_END}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}\nfloat gShade=1.;float gHt;`)
      .replace('#include <color_fragment>', `${FRAG_MAIN}\ngHt=hAbove;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMetal;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz);vec3 nonPerturbedNormal=normal;float faceDirection=1.;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${CITY_REFLECTION}`)
      .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse*=gShade;reflectedLight.directSpecular*=gShade;reflectedLight.indirectDiffuse*=gAO;reflectedLight.indirectSpecular*=mix(gAO,1.,gGlass*.8);totalEmissiveRadiance+=gEmit;');
  };
  return m;
}
