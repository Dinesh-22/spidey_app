// All coordinates are in the undeformed mesh so markings move with the skin.
export const spiderFunctions = /* glsl */ `
#if KIND == 0
  float strand(float distanceToLine) {
    float pixel = max(.0001, fwidth(distanceToLine));
    return (1. - smoothstep(.0014 - pixel*.55, .0014 + pixel*.55, abs(distanceToLine)))
      * min(1., .003 / pixel);
  }

  float radialWeb(vec2 p, float spacing) {
    float r = length(p);
    float spoke = abs(sin(8. * atan(p.y, abs(p.x)+.00001)));
    float arc = r + .004 * spoke;
    return max(strand(spoke*r*.125), strand(arc-spacing*floor(arc/spacing+.5)));
  }

  float limbWeb(float along, vec2 crossSection) {
    float spoke = abs(sin(5.*atan(crossSection.y, abs(crossSection.x)+.00001)));
    float arc = along + .005 * spoke;
    return max(strand(spoke*.009), strand(arc-.034*floor(arc/.034+.5)));
  }

  float segmentDistance(vec2 p, vec2 a, vec2 b, float widthA, float widthB) {
    vec2 v = b-a;
    float t = clamp(dot(p-a,v)/dot(v,v),0.,1.);
    return length(p-a-v*t)-mix(widthA,widthB,t);
  }
  float spiderLeg(vec2 p, vec2 root, vec2 knee, vec2 tip) {
    return min(segmentDistance(p,root,knee,.069,.046),segmentDistance(p,knee,tip,.046,.003));
  }
  float spider(vec2 p) {
    float d = min(length(p-vec2(0.,.13))-.15, length(vec2(p.x,(p.y+.17)*.64))-.175);
    d = min(d,spiderLeg(p,vec2(.08,.11),vec2(.41,.42),vec2(.31,.98)));
    d = min(d,spiderLeg(p,vec2(.11,.055),vec2(.68,.24),vec2(.77,.80)));
    d = min(d,spiderLeg(p,vec2(.11,-.04),vec2(.68,-.19),vec2(.75,-.84)));
    d = min(d,spiderLeg(p,vec2(.10,-.10),vec2(.42,-.4),vec2(.29,-1.)));
    return 1.-st(0.,d);
  }
#endif
`;

export const spiderSuit = /* glsl */ `
  vec3 red = vec3(.76,.009,.021), navy = vec3(.006,.055,.165), ink = vec3(.004,.005,.009);
  bool front = b.z < 0.;
  float panel, web;
  if (arm) {
    panel = max(st(.49,ax+.4*(b.y-1.445)),st(1.39+.055*smoothstep(.2,.35,ax),b.y));
    web = limbWeb(ax,vec2(b.z-.01,b.y-1.445));
  } else if (b.y < .8) {
    panel = 1.-st(.36,b.y+.52*b.z);
    web = mix(limbWeb(-b.z,vec2(ax-.105,b.y-.05)),limbWeb(b.y,vec2(ax-.102,b.z-.015)),smoothstep(.07,.14,b.y));
  } else if (b.y > 1.55) {
    panel = 1.;
    vec2 mask = vec2(b.x,b.y-1.684);
    web = mix(radialWeb(mask,.026),limbWeb(b.y,vec2(b.x,b.z)),smoothstep(-.05,.01,b.z));
  } else {
    float belt = .96 + .48*ax;
    float bib = front ? st(ax,.072+.15*smoothstep(1.22,1.39,b.y)) : st(1.466,b.y+.32*ax);
    panel = st(belt,b.y)*max(bib,1.-st(1.066,b.y));
    web = radialWeb(vec2(b.x,b.y-1.35),.04);
  }
  base = mix(navy,red*(1.-.74*web),panel)*(1.+.18*wv);
  gR = mix(.38,.53,panel)-.12*web*panel;
  gM = .13;
  if (b.y>1.12 && b.y<1.51 && ax<.16) {
    vec2 logo = vec2(ax,b.y-(front ? 1.35 : 1.304))/(front ? .105 : .144);
    float mark = spider(logo);
    base = mix(base,front ? ink : red,mark);
    gR = mix(gR,.25,mark);
  }
  if (b.y>1.62 && b.z<-.02) {
    // Wrap the outer tips around the temples. Inset the white lens into its dark frame.
    vec2 lens = vec2(atan(ax,-b.z)*.088,b.y-1.69);
    float upper = lens.y+.009-.51*lens.x-3.2*lens.x*lens.x;
    float lower = length((lens-vec2(.055,.036))*vec2(1.22,1.))-.062;
    float edge = max(upper,lower);
    float aaLens = clamp(fwidth(edge),.0001,.006);
    float frame = 1.-smoothstep(-aaLens,aaLens,edge);
    float glass = 1.-smoothstep(-aaLens,aaLens,edge+.010);
    base = mix(mix(base,ink,frame),vec3(.83,.93,1.),glass);
    gR = mix(gR,.16,frame);
    gE += vec3(.55,.7,.85)*glass*uGlow;
  }
  // A soft fill and grazing highlight keep the fabric legible in street shadows.
  vec3 suitNormal = normalize(vNormal);
  float key = max(0.,dot(suitNormal,normalize(vec3(-.7,.65,.4))));
  float rim = 1.-max(0.,dot(suitNormal,normalize(vViewPosition)));
  base *= .32+.69*key;
  gE += vec3(.065,.115,.19)*rim*rim*rim + base*.09 + vec3(.6,.8,1.)*(uGlow-1.)*ln(ax-.68,.005)*float(arm);
`;
