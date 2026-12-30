import * as THREE from "three";
import type { Site } from "./light";

// What the raceway is built of. Nothing here needs unwrapping: grain, dirt and wear are laid out in metres,
// from where a surface is and which way it faces.

const head = `
vec3 facing=vec3(0.,1.,0.); float upright=0.;
vec2 wallAt(){ vec3 a=abs(vSiteNormal); upright=1.-smoothstep(.5,.8,a.y); return a.y>.7?vSite.xz:(a.x>a.z?vSite.zy:vSite.xy); }
vec3 alongWall(){ vec3 a=abs(vSiteNormal); return a.x>a.z?vec3(0.,0.,1.):vec3(1.,0.,0.); }
`;
const base = `
  vec2 wall=wallAt();
  vec4 big=texture2D(noiseMap,wall*.071), mid=texture2D(noiseMap,wall*.47), tiny=texture2D(noiseMap,wall*4.3);
  float run=texture2D(noiseMap,vec2(wall.x*.9,wall.y*.045)).g*upright;
  float streak=smoothstep(.50,.78,run+big.r*.12);
  float foot=exp(-max(vSite.y,0.)*2.6)*upright*(.55+.7*mid.r);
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
        normal: "normal=normalize(normal+(viewMatrix*vec4(alongWall(),0.)).xyz*cos(rib)*.52*crisp*upright*(1.-smoothstep(.2,.9,abs(bend))));",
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
          float wipe=${scuffed.toFixed(2)}*upright*smoothstep(.60,.72,texture2D(noiseMap,vec2(wall.x*.055,wall.y*1.9)).r+.12*mid.g)*smoothstep(.75,.45,abs(vSite.y-.42)*2.);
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
          float brush=texture2D(noiseMap,vec2(vSite.x*3.1+vSite.y*2.7,vSite.z*.06)).b;
          diffuseColor.rgb*=.72+.36*brush*.6+.22*big.r; diffuseColor.rgb*=1.-.35*smoothstep(.55,.85,mid.r*.6+big.g*.5);`,
        rough: "roughnessFactor=clamp(.34+brush*.24+mid.r*.16,.2,.9);",
        normal: "float groove=(vSite.x)*150.; normal=normalize(normal+(viewMatrix*vec4(1.,0.,0.,0.)).xyz*cos(groove)*.16*(1.-smoothstep(.5,1.8,fwidth(groove)))*step(.7,abs(vSiteNormal.y)));",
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
            vec3 away=normalize(vSite-cameraPosition), n=normalize(vSiteNormal);
            bool side=abs(n.x)>abs(n.z);
            vec3 d=side?vec3(away.z,away.y,-away.x*sign(n.x)):vec3(away.x,away.y,-away.z*sign(n.z));
            vec2 at=side?vec2(vSite.z,vSite.y):vec2(vSite.x,vSite.y);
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

  const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
  return { painted, steel, sheeting, concrete, plank, windows, print, cloth, glow };
}
export type Stuff = ReturnType<typeof makeStuff>;
