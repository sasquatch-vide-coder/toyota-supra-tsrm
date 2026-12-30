import * as THREE from "three";
import { mesh, paint, PI } from "./geometry";
import { BARRIERS, BOX, END, FINISH, GRID } from "./course";
import type { Site } from "./light";

// A pair of worn-in paths per lane. The individual passes drift and overlap, then
// fade towards the end of the prepared surface. Grey values also control gloss.
function tractionCompound(random: () => number) {
  const map = paint(1024, 2048, (c) => {
    c.fillStyle = "white";
    c.fillRect(0, 0, 1024, 2048);
    const groove = c.createLinearGradient(0, 0, 1024, 0);
    for (const [x, color] of [
      [0, "#fff"],
      [0.13, "#eee"],
      [0.31, "#6c6c6c"],
      [0.5, "#a2a2a2"],
      [0.69, "#6c6c6c"],
      [0.87, "#eee"],
      [1, "#fff"],
    ] as const)
      groove.addColorStop(x, color);
    c.fillStyle = groove;
    c.fillRect(0, 0, 1024, 2048);
    for (let n = 0; n < 6400; n++) {
      const x = (random() + random() + random() - 1.5) * 97;
      const y = random() * 2048;
      c.strokeStyle = random() < 0.83 ? "#000" : "#eee";
      c.lineWidth = 0.3 + random() ** 5 * 19;
      c.globalAlpha = 0.012 + random() * 0.09;
      const length = 45 + random() * 1250,
        offset = (random() - 0.5) * 33;
      for (const dx of [402, 622]) {
        c.beginPath();
        c.moveTo(dx + x, y);
        c.quadraticCurveTo(dx + x - offset * 0.33, y + length * 0.5, dx + x + offset, y + length);
        c.stroke();
      }
    }
    // Blend the longitudinal join before repeating the map down the strip.
    c.globalAlpha = 1;
    const fade = c.getImageData(0, 0, 1024, 2048);
    for (let y = 0; y < 350; y++)
      for (let x = 0; x < 1024; x++) {
        const i = (y * 1024 + x) * 4,
          j = ((2047 - y) * 1024 + x) * 4;
        const l = THREE.MathUtils.lerp(fade.data[j], fade.data[i], y / 350);
        fade.data[i] = fade.data[i + 1] = fade.data[i + 2] = l;
      }
    c.putImageData(fade, 0, 0);
  });
  map.colorSpace = THREE.NoColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

const head = `
uniform sampler2D stones,dents,wear;
float gloss=0.;
vec2 turned(vec2 p,float a){ return mat2(cos(a),sin(a),-sin(a),cos(a))*p; }
// The same few metres of road, laid at two angles so that they never seem to repeat.
vec4 stonesAt(vec2 p){
  float pick=smoothstep(.42,.58,texture2D(noiseMap,p*.013).r);
  vec4 a=texture2D(stones,p*.2), b=texture2D(stones,turned(p,1.1)*.187+.37);
  return mix(a,b,pick);
}
vec3 dentsAt(vec2 p){
  float pick=smoothstep(.42,.58,texture2D(noiseMap,p*.013).r);
  vec3 a=texture2D(dents,p*.2).xyz*2.-1., b=texture2D(dents,turned(p,1.1)*.187+.37).xyz*2.-1.;
  b.xy=turned(b.xy,-1.1);
  return mix(a,b,pick);
}
float cracksAt(vec2 p,float scale,float width){
  vec2 q=p*scale+(texture2D(noiseMap,p*.11).rg-.5)*.075;
  float c=texture2D(noiseMap,q).a;
  float soft=fwidth(c)+.001;
  return 1.-smoothstep(width,width+soft+.012,c);
}
`;
// What is common to all paved ground, once color, bump and roughness are known.
const normalHook = `
  { vec3 dent=dentsAt(ground); dent.xy*=bumpy; normal=normalize((viewMatrix*vec4(dent.x,dent.z,-dent.y,0.)).xyz); }
`;
const outHook = `
  {
    float level=saturate(dot(geometryViewDir,(viewMatrix*vec4(0.,1.,0.,0.)).xyz));
    // A rough surface never quite turns into a mirror, however low one looks.
    float bounce=.04+mix(.92,.16,smoothstep(.08,.75,roughnessFactor))*pow(1.-level,5.);
    gloss*=bounce;
    // The mirror image is added once the whole picture is there.
    outgoingLight-=reflectedLight.indirectSpecular;
  }
`;
const paved = (material: THREE.MeshStandardMaterial) => {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a=1.-clamp(gloss,0.,.98);");
  };
  return material;
};

/** The two lanes, from behind the water to the last wall. */
export function pavement(track: THREE.Group, site: Site, road: THREE.Texture, normal: THREE.Texture, random: () => number) {
  const wear = tractionCompound(random);
  const [front, back] = [GRID + 10, END - 6];
  // Where cars turn off there is no wall and no line at the edge.
  const gaps = [1, 2].map((i) => `max(step(${(-BARRIERS[i - 1][1] - 1).toFixed(1)},ft)*step(ft,${(-BARRIERS[i][0] + 1).toFixed(1)}),`).join("") + "0.))";
  const asphalt = paved(
    site.sited(new THREE.MeshStandardMaterial({ roughness: 0.78 }), {
      key: "strip",
      cars: false, // they bring their own, traced
      uniforms: { stones: { value: road }, dents: { value: normal }, wear: { value: wear } },
      head,
      color: `
        vec2 ground=vec2(vSite.x,-vSite.z);
        float x=vSite.x, ft=-vSite.z, lane=mod(x+3.5,7.)-3.5, edge=abs(x-3.5);
        vec4 stone=stonesAt(ground);
        vec4 broad=texture2D(noiseMap,ground*vec2(.031,.011)), fine=texture2D(noiseMap,ground*vec2(.9,.31)), speck=texture2D(noiseMap,ground*3.1);
        // Smooth concrete where the cars launch, asphalt from there on.
        float slab=smoothstep(-9.05,-9.,ft)*(1.-smoothstep(100.,100.05,ft));
        vec3 tar=stone.rgb*vec3(1.02,1.03,1.09)*(1.05+broad.r*.95);
        vec3 cement=vec3(.158,.150,.140)*(.62+broad.g*.45+fine.r*.3)*(.82+speck.b*.2+stone.g*1.2);
        diffuseColor.rgb=mix(tar,cement,slab);
        float bumpy=mix(.85,.22,slab);
        // Rubber, laid down thickest by the launches.
        float hard=1.-smoothstep(20.,250.,ft), used=1.-smoothstep(330.,560.,ft);
        float laid=1.-texture2D(wear,vec2(lane/7.+.5,ft/25.)).x;
        float behind=smoothstep(-19.,-11.,ft);
        float prep=laid*(.40+.62*hard)*mix(.35,1.,used)*behind;
        float spray=(1.-smoothstep(2.35,2.75,abs(lane)+broad.g*.3))*smoothstep(-10.,-8.,ft)*(1.-smoothstep(300.,360.,ft));
        // Burnouts from the water up to the line.
        float burnt=smoothstep(-13.,-9.,ft)*(1.-smoothstep(-3.,14.,ft))*(1.-smoothstep(.16,.44,abs(abs(lane)-.78)+(fine.r-.5)*.16));
        prep=clamp(prep+burnt*.45,0.,1.);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.085,.085,.095),min(.97,prep*1.12+spray*.1));
        // Joints between the slabs and between the lengths of asphalt.
        float every=mix(24.,6.1,slab), joint=abs(fract(ft/every+.5)-.5)*every;
        float cut=1.-smoothstep(.006,.012+fwidth(joint),joint);
        cut=max(cut,(1.-smoothstep(.005,.012+fwidth(edge),abs(edge-7.5)))*slab);
        diffuseColor.rgb*=1.-cut*.62;

        // Markings.
        float gap=${gaps};
        float dist=min(abs(ft),abs(ft-${FINISH.toFixed(3)}));
        float paintLine=min(dist-.061,abs(edge-7.19)-.061+gap);
        if(abs(ft+3.35)<2.1) paintLine=min(paintLine,abs(abs(lane)-2.12)-.046);
        float middle=abs(edge-.165)-.05;
        float line=1.-smoothstep(-.004,.001+fwidth(x)*.6,min(paintLine,middle)+(.5-fine.g)*.02);
        float chips=smoothstep(.16,.42,stone.g*2.4+fine.r*.35+speck.g*.2-prep*.38);
        vec3 ink=middle<paintLine?vec3(.60,.335,.045):vec3(.60,.60,.575);
        diffuseColor.rgb=mix(diffuseColor.rgb,ink*(.72+.28*broad.g),line*chips*(1.-prep*.75));
        // Dust and crumbs of rubber blown up against the walls.
        float swept=smoothstep(6.4,8.1,edge+broad.r*.8-.4)*(1.-gap);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.071,.056)*(.7+speck.b*.6),swept*.62);
        diffuseColor.rgb*=1.-.75*step(.93,speck.b)*smoothstep(5.2,7.4,edge)*(1.-gap);
        // Water, and what the tires carry on out of it.
        vec2 q=abs(vec2(edge-3.5,ft+${((BOX.from + BOX.to) / 2).toFixed(2)}))-vec2(1.62,${((BOX.to - BOX.from) / 2).toFixed(2)});
        float shore=length(max(q+.5,0.))-.5+min(max(q.x+.5,q.y+.5),0.);
        // Deepest in the middle, in hollows of the ground, and thrown about at the edges.
        vec4 hollow=texture2D(noiseMap,ground*.115+.2);
        float deep=clamp(-shore*.85,0.,1.)*.95+(hollow.r-.5)*1.5+(fine.r-.5)*.28-max(shore,0.)*2.;
        float pool=smoothstep(.36,.46,deep), damp=smoothstep(-.42,.12,deep);

        float trail=(1.-smoothstep(.12,.3,abs(abs(lane)-.76)+(fine.g-.5)*.2))*smoothstep(-13.,-12.,ft)*(1.-smoothstep(-11.,-2.,ft));
        damp=max(damp,trail*.75);
        diffuseColor.rgb*=mix(1.,.36,damp);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.45+vec3(.004,.005,.006),pool);
        bumpy*=mix(1.,.25,prep)*(1.-.45*damp)*(1.-pool);`,
      rough: `
        roughnessFactor=mix(mix(.86,.66,slab),.40,prep)+(fine.r-.5)*.16+(speck.g-.5)*.08+(stone.g-.1)*.5;
        roughnessFactor=mix(roughnessFactor,.34,spray*.35);
        roughnessFactor=clamp(mix(roughnessFactor,mix(.3,.07,pool),max(damp*.8,pool)),.05,.98);
        gloss=mix(.10+.06*slab,.44,prep)*(.75+.5*broad.g)+spray*.08;
        gloss=mix(gloss,.55,damp*.8); gloss=mix(gloss,1.,pool);
        gloss*=1.-line*chips*.5-swept*.6*(1.-pool);`,
      normal: normalHook,
      out: outHook,
    }),
  );
  const strip = mesh(track, new THREE.PlaneGeometry(20, front - back, 1, 40), asphalt, 3.5, 0, (front + back) / 2);
  strip.rotation.x = -PI / 2;
  strip.receiveShadow = true;
  return wear;
}

/** Older asphalt, for the roads round the strip. */
export function tarmac(site: Site, road: THREE.Texture, normal: THREE.Texture, material: THREE.MeshStandardMaterial) {
  return paved(
    site.sited(material, {
      key: "tarmac",
      cars: false,
      uniforms: { stones: { value: road }, dents: { value: normal }, wear: { value: null } },
      head,
      color: `
        vec2 ground=vec2(vSite.x,-vSite.z);
        vec4 stone=stonesAt(ground);
        vec4 broad=texture2D(noiseMap,ground*.021), fine=texture2D(noiseMap,ground*.37), speck=texture2D(noiseMap,ground*2.7);
        float bumpy=.95;
        vec3 worn=stone.rgb*vec3(1.16,1.13,1.12)*(1.1+broad.r*1.2);
        diffuseColor.rgb=worn;
        // Where wheels run it is polished and a little darker.
        float out_=abs(abs(vSite.x-3.5)-34.), run=(1.-smoothstep(.25,.75,abs(out_-.95)))*step(-590.,vSite.z)*step(vSite.z,44.);
        diffuseColor.rgb*=1.-.26*run;
        // Patches and seams of newer tar, and a web of cracks.
        vec2 plot=floor(ground*vec2(.17,.055)+.3), within=fract(ground*vec2(.17,.055)+.3);
        vec2 rag=min(within-vec2(.07,.06),vec2(.93,.90)-within)*vec2(5.9,18.2)+(fine.rg-.5)*.22;
        float patched=step(.88,fract(sin(dot(plot,vec2(41.3,289.1)))*4375.5))*smoothstep(0.,.03,min(rag.x,rag.y));
        float kerf=patched*(1.-smoothstep(.03,.09,min(rag.x,rag.y)));
        diffuseColor.rgb=mix(diffuseColor.rgb,stone.rgb*(1.05+.6*broad.r),patched*.75);
        float web=cracksAt(ground,.075,.012)*smoothstep(.50,.66,broad.g)*(1.-patched), filled=cracksAt(ground+7.,.036,.012)*smoothstep(.44,.52,broad.r)*(1.-patched);
        diffuseColor.rgb*=1.-.6*web;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014),max(filled*.8,kerf*.6));
        float oil=smoothstep(.70,.80,texture2D(noiseMap,ground*.083).g)*.6;
        diffuseColor.rgb*=1.-oil*.55;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.095,.077,.055),smoothstep(.52,.8,broad.r+fine.r*.22-.08)*.34);`,
      rough: `
        roughnessFactor=clamp(.88-run*.12-filled*.2-oil*.2+(speck.g-.5)*.14+(fine.r-.5)*.1,.3,.98);
        gloss=.05+.10*run+.08*filled+.10*oil;`,
      normal: normalHook,
      out: outHook,
    }),
  );
}
