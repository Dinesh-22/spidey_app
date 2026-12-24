// Stable per-person palettes, described in bind space so seams follow the walk cycle.
export const clothing = /* glsl */ `
  float x = abs(vB.x), y = vB.y;
  bool arm = x > .19 && y > 1.32;
  bool front = vB.z < 0.;
  vec3 skin = mix(vec3(.66,.36,.22),vec3(.105,.049,.027),hs(3.));
  vec3 jacket = pal(hs(1.)), shirt = mix(vec3(.73,.69,.61),vec3(.11,.18,.31),step(.6,hs(7.)));
  vec3 c = jacket;
  bool coat = hs(6.) > .51;
  if (arm) {
    float cuff = coat ? .676 : .36;
    if (x > cuff) c = coat && x < .715 ? shirt : skin;
    else if (x > cuff-.035) c *= .64;
  } else if (y < (coat ? .825 : .954)) {
    c = pal(hs(2.)*.61);
    if (y < .105) c = hs(8.) > .73 ? shirt : vec3(.023,.019,.017);
    if (y < .028) c = vec3(.24);
  } else if (y < 1.525) {
    if (front && x < .033 + .34*max(0.,y-1.29)) c = coat ? shirt : jacket;
    if (front && coat && abs(x-.045) < .006 && y < 1.32) c *= .38;
    if (y < (coat ? .87 : 1.0)) c *= .67;
    if (y > 1.456 + x*.7 && front) c = skin;
    if (hs(9.) > .65 && y > 1.08 && y < 1.49 && abs(x-.12) < .018) c = vec3(.025);
  } else {
    c = skin;
    float hairline = mix(1.72,1.62,smoothstep(-.085,.01,vB.z)) + .012*sin(45.*vB.x+hs(4.)*9.);
    if (y > hairline || (hs(4.)>.54 && vB.z>.018))
      c = mix(vec3(.012,.009,.008),vec3(.34,.19,.065),pow(hs(5.),3.));
    if (vB.z < -.046) {
      float brow = length(vec2(x-.034,(y-1.699+.1*x)*3.));
      float eye = length(vec2(x-.034,(y-1.681)*2.));
      if (brow < .022 || eye < .011) c *= .17;
      if (hs(10.)>.76 && eye < .028) c = vec3(.017,.021,.032);
      if (abs(y-1.631) < .003 && x < .023) c *= vec3(.65,.36,.36);
    }
  }
  if (vI > .5) {
    vec3 hairCol = mix(vec3(.012,.009,.008),vec3(.34,.19,.065),pow(hs(5.),3.));
    c = vI < 1.5 ? pal(hs(11.))*1.1 : vI < 2.5 ? mix(vec3(.12,.06,.03),vec3(.03),step(.5,hs(12.))) : vI < 3.5 ? pal(hs(13.)) : vI < 5.5 ? hairCol : vI < 6.5 ? vec3(.012) : mix(vec3(.55,.48,.38),vec3(.62),step(.6,hs(14.)));
    if (vI < 1.5 && abs(y-1.33) < .004) c *= .4;
  }
  diffuseColor.rgb = c;
`;
