import * as THREE from "three";
import { paint } from "./geometry";
import type { Site } from "./light";

// What the raceway is built of. Nothing here needs unwrapping: grain, dirt and wear are laid out in metres,
// from where a surface is and which way it faces.

const head = `
vec3 facing=vec3(0.,1.,0.); float upright=0.;
vec2 wallAt(){ vec3 a=abs(vHomeNormal); upright=1.-smoothstep(.5,.8,a.y); return a.y>.7?vHome.xz:(a.x>a.z?vHome.zy:vHome.xy); }
vec3 alongWall(){ vec3 a=abs(vHomeNormal); return a.x>a.z?vec3(0.,0.,1.):vec3(1.,0.,0.); }
`;
const base = `
  vec2 wall=wallAt();
  vec4 big=texture2D(noiseMap,wall*.071), mid=texture2D(noiseMap,wall*.47), tiny=texture2D(noiseMap,wall*4.3);
  float run=texture2D(noiseMap,vec2(wall.x*.9,wall.y*.045)).g*upright;
  float streak=smoothstep(.50,.78,run+big.r*.12);
  float foot=exp(-max(vHome.y,0.)*2.6)*upright*(.55+.7*mid.r);
`;

export type Shade = { color: THREE.ColorRepresentation; rough?: number; metal?: number; worn?: number };

export function makeStuff(site: Site, wall: THREE.Texture) {
  const kept = new Map<string, THREE.MeshStandardMaterial>();
  const keep = (key: string, make: () => THREE.MeshStandardMaterial) => {
    if (!kept.has(key)) kept.set(key, make());
    return kept.get(key)!;
  };
  const standard = ({ color, rough = 0.6, metal = 0 }: Shade) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const worn = (value: number) => `const float WORN=${value.toFixed(3)};\n`;

  /** Painted steel and wood: sun-bleached, with dirt that ran down from the edges. */
  const painted = (color: THREE.ColorRepresentation, rough = 0.46, metal = 0, wear = 0.5) =>
    keep(["painted", color, rough, metal, wear].join(), () =>
      site.sited(standard({ color, rough, metal }), {
        key: "painted" + wear,
        head: worn(wear) + head,
        color: base + `
          diffuseColor.rgb*=.84+.30*big.r;
          diffuseColor.rgb*=1.-WORN*.55*streak;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.10,.075),foot*WORN*.7);`,
        rough: "roughnessFactor=clamp(roughnessFactor+(mid.r-.5)*.26+WORN*(streak*.28+foot*.3),.06,1.);",
        normal: "normal=bumped(normal,(mid.g-.5)*.0011+(tiny.g-.5)*.00016);",
      }),
    );

  /** Zinc-dipped steel, with its frosty flakes. */
  const steel = (color: THREE.ColorRepresentation = 0x8d9094, rough = 0.44, metal = 0.75) =>
    keep(["steel", color, rough, metal].join(), () =>
      site.sited(standard({ color, rough, metal }), {
        key: "steel",
        head: head,
        color: base + "float flake=texture2D(noiseMap,wall*1.9).a; diffuseColor.rgb*=.80+.34*flake+.1*big.r; diffuseColor.rgb*=1.-.35*streak; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.075,.035),smoothstep(.66,.80,mid.g*.6+big.g*.45)*.35);",
        rough: "roughnessFactor=clamp(roughnessFactor+(flake-.5)*.22+streak*.2,.12,1.); metalnessFactor*=1.-.4*streak;",
      }),
    );

  /** Ribbed sheet, `ribs` to the metre. */
  const sheeting = (color: THREE.ColorRepresentation, ribs = 5, rough = 0.5, metal = 0.25) =>
    keep(["sheet", color, ribs, rough, metal].join(), () =>
      site.sited(standard({ color, rough, metal }), {
        key: "sheet" + ribs,
        head: head,
        color: base + `
          float rib=wall.x*${(ribs * 6.28318).toFixed(3)}, crisp=1.-smoothstep(.6,2.4,fwidth(rib));
          float bend=sin(rib), flat_=smoothstep(-.35,.35,bend);
          diffuseColor.rgb*=(.80+.36*big.r)*mix(.86,mix(.66,1.02,flat_),crisp);
          float lap=abs(fract(wall.y/2.35)-.5)*2.35;
          diffuseColor.rgb*=1.-.45*(1.-smoothstep(.004,.012+fwidth(wall.y),abs(lap-1.17)))*upright;
          vec2 screw=vec2(fract(wall.x*${(ribs / 2).toFixed(2)})-.5,(lap-1.08));
          diffuseColor.rgb*=1.-.6*(1.-smoothstep(.006,.011,length(screw*vec2(${(2 / ribs).toFixed(3)},1.))))*upright*crisp;
          diffuseColor.rgb*=1.-.26*streak; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.082,.04),smoothstep(.66,.84,run*.7+mid.g*.35)*.3*upright);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.10,.075),foot*.6);`,
        rough: "roughnessFactor=clamp(roughnessFactor+(mid.r-.5)*.2+streak*.25,.1,1.);",
        normal: "normal=normalize(normal+(viewMatrix*vec4(fromHome(alongWall()),0.)).xyz*cos(rib)*.52*crisp*upright*(1.-smoothstep(.2,.9,abs(bend))));",
      }),
    );

  /** Cast concrete, from a photograph, stained by weather and scuffed by tires. */
  const concrete = (color: THREE.ColorRepresentation = 0xc9c6bd, scuffed = 0) =>
    keep(["concrete", color, scuffed].join(), () =>
      site.sited(standard({ color, rough: 0.88 }), {
        key: "concrete" + scuffed,
        uniforms: { castMap: { value: wall } },
        head: "uniform sampler2D castMap;\n" + head,
        color: base + `
          vec3 face=texture2D(castMap,wall*.36).rgb, close_=texture2D(castMap,wall*1.7+.3).rgb;
          float grit=dot(face,vec3(.33))*2.1*(.72+close_.g*1.15);
          diffuseColor.rgb*=grit*(.72+.42*big.r);
          diffuseColor.rgb*=1.-.62*smoothstep(.44,.80,run+mid.r*.12);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.075,.060,.045),clamp(foot*.95,0.,.8));
          float wipe=${scuffed.toFixed(2)}*upright*smoothstep(.60,.72,texture2D(noiseMap,vec2(wall.x*.055,wall.y*1.9)).r+.12*mid.g)*smoothstep(.75,.45,abs(vHome.y-.42)*2.);
          diffuseColor.rgb*=1.-wipe*.72;`,
        rough: "roughnessFactor=clamp(.93-wipe*.3-.2*(1.-grit)*.4,.4,1.);",
        normal: "normal=bumped(normal,(close_.g*.8+face.g)*.006+(tiny.b-.5)*.0004);",
      }),
    );

  /** Planks of bare aluminium, brushed and dull, running the way of the stand. */
  const plank = (color: THREE.ColorRepresentation = 0xb4b6b8) =>
    keep(["plank", color].join(), () =>
      site.sited(standard({ color, rough: 0.42, metal: 0.8 }), {
        key: "plank",
        head: head,
        color: base + `
          float brush=texture2D(noiseMap,vec2(vHome.x*3.1+vHome.y*2.7,vHome.z*.06)).b;
          diffuseColor.rgb*=.72+.36*brush*.6+.22*big.r; diffuseColor.rgb*=1.-.35*smoothstep(.55,.85,mid.r*.6+big.g*.5);`,
        rough: "roughnessFactor=clamp(.34+brush*.24+mid.r*.16,.2,.9);",
        normal: "float groove=(vHome.x)*150.; normal=normalize(normal+(viewMatrix*vec4(fromHome(vec3(1.,0.,0.)),0.)).xyz*cos(groove)*.16*(1.-smoothstep(.5,1.8,fwidth(groove)))*step(.7,abs(vHomeNormal.y)));",
      }),
    );

  /** Windows with rooms behind them, `wide` by `high` metres, some of them lit. */
  const windows = (wide: number, high: number, floor: number, lit = 0.75) =>
    keep(["windows", wide, high, floor, lit].join(), () =>
      site.sited(new THREE.MeshStandardMaterial({ color: 0x1a2228, roughness: 0.05, metalness: 0.22 }), {
        key: ["windows", wide, high, floor, lit].join(),
        head: head + `
          float luck(vec3 p){ return fract(sin(dot(p,vec3(41.7,289.3,97.1)))*43758.5); }
          // Looks into a room: three walls, a ceiling with strip lights, a desk and whoever is at it.
          vec3 roomBehind(){
            vec3 away=normalize(toHome(vSite-cameraPosition)), n=sign(vHomeNormal)*step(.6,abs(vHomeNormal));
            bool side=abs(n.x)>abs(n.z);
            vec3 d=side?vec3(away.z,away.y,-away.x*sign(n.x)):vec3(away.x,away.y,-away.z*sign(n.z));
            vec2 at=side?vec2(vHome.z,vHome.y):vec2(vHome.x,vHome.y);
            const vec3 SIZE=vec3(${wide.toFixed(2)},${high.toFixed(2)},4.2);
            vec2 q=vec2(at.x/SIZE.x,(at.y-${floor.toFixed(2)})/SIZE.y), id=floor(q);
            vec3 p=vec3((q-id)*SIZE.xy,0.);
            float chance=luck(vec3(id,side?n.x:n.z+3.));
            bool on=chance<${lit.toFixed(2)};
            vec3 inv=1./(abs(d)+1e-4), t=(vec3(d.x>0.?SIZE.x-p.x:p.x,d.y>0.?SIZE.y-p.y:p.y,SIZE.z))*inv;
            float first=min(t.x,min(t.y,t.z));
            vec3 hit=p+vec3(d.x,d.y,abs(d.z))*first;
            vec3 warm=mix(vec3(1.,.70,.40),vec3(.86,.90,1.),step(.62,fract(chance*7.3)));
            float lamp=exp(-pow(abs(hit.z-2.1)/1.7,2.))*.5+.5;
            vec3 c;
            if(first==t.y&&d.y>0.){ float tube=smoothstep(.16,.10,abs(fract(hit.x/1.4)-.5)*1.4)*smoothstep(1.35,1.25,abs(hit.z-2.1)); c=vec3(.34)+tube*5.; }
            else if(first==t.y) c=vec3(.10,.085,.075);
            else if(first==t.z){ c=mix(vec3(.42,.38,.33),vec3(.24,.28,.33),step(.5,fract(chance*3.7)));
              vec2 f=vec2(fract(hit.x/1.15),hit.y); c*=1.-.55*step(.12,f.x)*step(f.x,.88)*step(1.15,f.y)*step(f.y,1.95)*step(.4,luck(vec3(id,floor(hit.x/1.15)))); }
            else c=vec3(.33,.30,.27)*(.55+.45*hit.y/SIZE.y);
            c*=lamp;
            // Desks and people as dark shapes nearer to the glass.
            float reach=1.35*inv.z; vec3 s=p+vec3(d.x,d.y,abs(d.z))*reach;
            if(reach<first){
              float seat=floor(s.x/.92), who=luck(vec3(id*1.7,seat)); vec2 m=vec2((fract(s.x/.92)-.5)*.92+(who-.5)*.3,s.y-(who>.55?.32:.0));
              float body=min(length((m-vec2(0.,1.33))*vec2(1.12,1.))-.115,max(length((m-vec2(0.,.86))*vec2(1.,.52))-.235,-m.y+.0));
              float shape=who>.38?1.-smoothstep(-.012,.012,body):0.;
              shape=max(shape,1.-smoothstep(.70,.72,s.y));
              c=mix(c,vec3(.035,.032,.034)+.06*lamp*vec3(who,fract(who*5.),fract(who*9.)),shape*.93);
            }
            float blind=step(.80,fract(chance*11.));
            c=on?c*warm*1.25:c*vec3(.030,.036,.05);
            if(blind>.5) c=mix(c,vec3(.30,.27,.23)*(on?.8:.12)*(.6+.4*step(.4,fract(at.y*17.))),step(${(high * 0.35).toFixed(2)},p.y));
            return c;
          }`,
        color: base,
        rough: "roughnessFactor=.045+.12*smoothstep(.5,.9,streak); totalEmissiveRadiance+=roomBehind()*.62*(1.-.5*streak);",
        normal: "normal=bumped(normal,(big.r+mid.r*.2)*.012);",
      }),
    );

  /** Print on a sheet, lit like everything round it. `glow` for one with lamps behind. */
  const print = (map: THREE.Texture, rough = 0.5, glow = 0) =>
    site.sited(new THREE.MeshStandardMaterial({ map, roughness: rough, ...(glow && { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow }) }), {
      key: "print" + (glow ? 1 : 0),
      head: head,
      color: base + "diffuseColor.rgb*=.86+.2*big.r; diffuseColor.rgb*=1.-.28*streak;",
      rough: "roughnessFactor=clamp(roughnessFactor+(mid.r-.5)*.2,.1,1.);",
    });

  /** Cloth that hangs or is stretched, with some of the sun coming through. */
  const cloth = (color: THREE.ColorRepresentation, flutter = false) =>
    keep(["cloth", color, flutter].join(), () => {
      const material = standard({ color, rough: 0.85 });
      material.side = THREE.DoubleSide;
      return site.sited(material, {
        key: "cloth",
        head: head,
        color: base + "diffuseColor.rgb*=.86+.24*big.r;",
        light: "reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*.16*saturate(-dot(geometryNormal,directLight.direction));",
      });
    });

  /** Tires in stacks, along the z of their own place. Of every `paint[0]` stacks, `paint[1]` are painted. */
  const stacks = (color: THREE.ColorRepresentation, paint_: [every: number, painted: number]) =>
    keep(["stacks", color, paint_].join(), () =>
      site.sited(standard({ color: 0x1b1b1c, rough: 0.86 }), {
        key: "stacks" + paint_.join(),
        uniforms: { dye: { value: new THREE.Color(color) } },
        head: head + "uniform vec3 dye;\n",
        color: base + `
          const float R=.64, HIGH=.212;
          bool above=abs(vHomeNormal.y)>.7;
          vec2 stackAt=above?vHome.zx/R:vec2(vHome.z/R,vHome.y/HIGH), in_=fract(stackAt)*2.-1.;
          float plain=smoothstep(.25,.9,fwidth(stackAt.x)), flat_=smoothstep(.25,.9,fwidth(stackAt.y));
          float which=floor(stackAt.x), dyed=step(mod(which,${paint_[0].toFixed(1)}),${(paint_[1] - 0.5).toFixed(1)});
          float r=length(in_);
          float deep=above?smoothstep(.52,.60,r)*(1.-smoothstep(.94,1.02,r)):sqrt(max(0.,1.-in_.x*in_.x*.97))*smoothstep(1.,.62,abs(in_.y));
          deep=mix(deep,.55,above?plain:min(1.,plain+.35*flat_));
          vec3 rubber=mix(diffuseColor.rgb*(.8+.6*mid.r),dye*(.55+.55*mid.g)*(1.-.4*streak),dyed*smoothstep(.2,.5,deep)*.92);
          rubber=mix(rubber,vec3(.16,.125,.09),.22*big.g+foot*.6);
          diffuseColor.rgb=rubber*mix(.10,1.,deep);`,
        rough: "roughnessFactor=mix(.95,.72,dyed);",
        normal: "if(!above){ vec3 way=vec3(sign(vHomeNormal.x)*sqrt(max(.05,1.-in_.x*in_.x)),-in_.y*.55*(1.-flat_),in_.x); normal=normalize((viewMatrix*vec4(fromHome(mix(way,vHomeNormal,plain)),0.)).xyz); }",
      }),
    );

  /** Still water, that mirrors what stands behind it. */
  const water = () =>
    keep("water", () => {
      const material = site.sited(standard({ color: 0x1b2016, rough: 0.07 }), {
        key: "water",
        lies: "ground",
        head: "float gloss=0.;\n",
        color: "vec4 ripple=texture2D(noiseMap,vSite.xz*.043+clock*.006), ripple2=texture2D(noiseMap,vSite.zx*.31-clock*.02); diffuseColor.rgb*=.7+.6*ripple.r;",
        normal: "normal=normalize(normal+(viewMatrix*vec4((ripple.r-.5)*.05+(ripple2.r-.5)*.035,0.,(ripple.g-.5)*.05+(ripple2.g-.5)*.035,0.)).xyz);",
        out: "{ float level=saturate(dot(geometryViewDir,(viewMatrix*vec4(0.,1.,0.,0.)).xyz)); gloss=.03+.90*pow(1.-level,4.2); outgoingLight-=reflectedLight.indirectSpecular; }",
      });
      const compile = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a=1.-clamp(gloss,0.,.98);");
      };
      return material;
    });

  /** Woven wire, drawn once at the size of a few links: 2.6 of them to the metre. */
  const wire = () =>
    keep("wire", () => {
      const links = paint(256, 256, (c) => {
        c.clearRect(0, 0, 256, 256);
        c.lineWidth = 5;
        for (const [shade, d] of [["#242526", 2], ["#7d7f81", 0]] as const) {
          c.strokeStyle = shade;
          if (!d) c.lineWidth = 3;
          for (let i = -256; i <= 256; i += 64) {
            c.beginPath();
            c.moveTo(i + d, 0);
            c.lineTo(i + 256 + d, 256);
            c.moveTo(i + d, 256);
            c.lineTo(i + 256 + d, 0);
            c.stroke();
          }
        }
      });
      links.wrapS = links.wrapT = THREE.RepeatWrapping;
      // Far off the wires are finer than a pixel and only dim what is behind them.
      return site.sited(new THREE.MeshStandardMaterial({ map: links, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide, transparent: true, depthWrite: false }), {
        key: "wire",
        cars: false,
        color: "diffuseColor.a*=mix(.85,.5,smoothstep(.2,1.4,fwidth(vMapUv.x)+fwidth(vMapUv.y)));",
      });
    });

  const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
  return { painted, steel, sheeting, concrete, plank, windows, print, cloth, stacks, water, wire, glow };
}
export type Stuff = ReturnType<typeof makeStuff>;
