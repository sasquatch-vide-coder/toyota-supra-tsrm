import * as THREE from "three";
import { across, FINISH, RETURN, type Side } from "./course";
import { box, mesh, PI, rod } from "./geometry";
import type { Site } from "./light";
import type { Seat } from "./raceway";
import type { Passing } from "./driven";
import type { Stuff } from "./stuff";

// What moves at the raceway besides the cars: those who watch, the flags and the boards with the times.

const PALETTE = {
  shirt: ["#b3261c", "#ece7db", "#1d2430", "#2f5c94", "#e0a021", "#4a4d50", "#d9d4c6", "#7c1f1a", "#6f8f9e", "#141518", "#c4b89c", "#3f6b48", "#c65a1c", "#8a8f96", "#efe9df", "#2a2c31"],
  legs: ["#27354a", "#3a4a62", "#1b1c1f", "#7f735c", "#4a4640", "#56657a"],
  skin: ["#e3b394", "#c98d68", "#a86e4b", "#7a4a31", "#dba283", "#56331f"],
  hair: ["#1a1310", "#3a2517", "#6b4a2a", "#8e8579", "#a5794a", "#b02a1f", "#e6e1d6", "#15181f"],
};
const list = (name: string, colors: string[]) =>
  `const vec3 ${name}[${colors.length}]=vec3[](${colors.map((c) => `vec3(${new THREE.Color(c).toArray().map((v) => v.toFixed(4)).join()})`).join()});\n`;

/** People as pictures that turn to the eye, showing the side they would show, and lit where they are. */
export function crowd(group: THREE.Group, site: Site, sheet: THREE.Texture, seats: Seat[]) {
  let state = 97;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const shape = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  shape.index = card.index;
  Object.assign(shape.attributes, card.attributes);
  shape.setAttribute("place", new THREE.InstancedBufferAttribute(new Float32Array(seats.flatMap(({ at, turn }) => [...at, turn])), 4));
  // Four throws of the dice each. The first is below zero for those who stand.
  shape.setAttribute("luck", new THREE.InstancedBufferAttribute(new Float32Array(seats.flatMap(({ sits }) => [sits ? random() : -0.001 - random(), random(), random(), random()])), 4));
  shape.instanceCount = seats.length;
  sheet.anisotropy = 4;
  const material = site.sited(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.3 }), {
    key: "crowd",
    cars: false,
    lies: "plant",
    uniforms: { people: { value: sheet } },
    vertexHead: "attribute vec4 place,luck; uniform float clock,cheer; varying vec2 vCard; varying vec3 vLuck,vRight,vToward; varying float vFlash;",
    facing: "objectNormal=vec3(0.,1.,0.);",
    place: `
      vec2 c=normalize(cameraPosition.xz-place.xz);
      vec3 right=vec3(c.y,0.,-c.x), toward=vec3(c.x,0.,c.y);
      vec2 f=vec2(sin(place.w),cos(place.w));
      float turned=atan(dot(f,right.xz),dot(f,c));
      float way=turned<0.?-1.:1., side=floor(abs(turned)*1.27324+.5);
      bool sits=luck.x>=0.; float will=abs(luck.x);
      // Some leap up at the first sign of a race, others need a finish.
      float roused=smoothstep(will,will+.06,cheer*1.15-.06+.1*sin(clock*.31+luck.y*9.)*step(.05,cheer));
      bool up=roused>.5;
      float pose=sits?(up?(luck.z<.35?3.:luck.z<.72?6.:7.):floor(luck.z*3.4)):(up?(luck.z<.5?6.:7.):(luck.z<.55?4.:5.));
      if(sits&&pose==3.) up=false;
      float tall=2.2*(.90+.17*luck.w), beat=clock*(5.5+2.*luck.y)+luck.z*40.;
      float lift=sits&&up?-.44:sits?-.227*tall:-.009*tall;
      float hop=roused*abs(sin(beat))*(pose==3.?.025:.09), sway=sin(clock*(.5+luck.w)+luck.y*50.)*.012+roused*sin(beat*.5)*.05;
      vec3 foot=place.xyz+vec3(f.x,0.,f.y)*(sits&&up?.18:0.);
      transformed=foot+right*(position.x*tall+sway*position.y*2.)+vec3(0.,position.y*tall+lift+hop,0.);
      vCard=vec2((pose+clamp((way<0.?1.-uv.x:uv.x),.01,.99))/8.,(9.-side+clamp(uv.y,.01,.99))/10.);
      vLuck=vec3(luck.y,fract(luck.z*7.3+luck.y*3.1),luck.w); vRight=right*way; vToward=toward;
      vFlash=step(.9965,fract(sin(floor(clock*9.+luck.y*31.)*12.9898+luck.w*78.233)*43758.5))*step(.04,cheer)*(1.-smoothstep(.0,.08,length(uv-vec2(.5,.62))));`,
    head:
      "uniform sampler2D people; varying vec2 vCard; varying vec3 vLuck,vRight,vToward; varying float vFlash;\n" +
      Object.entries(PALETTE).map(([name, colors]) => list(name.toUpperCase(), colors)).join("") +
      "vec3 one(float at,vec3 a,vec3 b,vec3 c,vec3 d){ return at<.1667?a:at<.5?b:at<.8333?c:d; }",
    color: `
      vec4 bent=texture2D(people,vCard), what=texture2D(people,vCard-vec2(0.,.5));
      float mill=fract(vLuck.x*5.7+vLuck.z*2.3);
      diffuseColor.rgb=one(what.r,HAIR[int(mill*7.99)],LEGS[int(vLuck.z*5.99)],SHIRT[int(vLuck.y*15.99)],SKIN[int(vLuck.x*5.99)]);
      diffuseColor.rgb*=mix(.35,1.05,what.g);
      diffuseColor.a=smoothstep(.15,.6,bent.a);`,
    normal: `{ vec2 t=bent.xy*2.-1.; vec3 n=vRight*t.x+vec3(0.,t.y,0.)+vToward*sqrt(max(.05,1.-dot(t,t))); normal=normalize((viewMatrix*vec4(n,0.)).xyz); }`,
    light: "sky*=mix(.45,1.,what.g);",
    out: "outgoingLight+=vec3(9.,10.,12.)*vFlash;",
  });
  Object.assign(material, { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
  const people = mesh(group, shape, material);
  people.frustumCulled = false;
  people.receiveShadow = true;
}

/** Flags, sewn flat by the raceway and blown out along the wind by the graphics card. */
export function wave(group: THREE.Group, site: Site, flags: THREE.BufferGeometry[]) {
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, side: THREE.DoubleSide });
  site.sited(cloth, {
    key: "flags",
    lies: "plant",
    vertexHead: "attribute vec3 pole; uniform float clock;\nconst vec3 WIND=vec3(.62,0.,.785), ASIDE=vec3(.785,0.,-.62);\nfloat billow(float x,float y,float t){ return x*(.085*sin(x*2.9-t*6.1+y*.8)+.035*sin(x*6.1-t*9.7-y*1.9)+.05*sin(t*1.3)); }",
    facing: "float when=clock+pole.x*.37+pole.z*.11; objectNormal=normalize(ASIDE-WIND*(billow(position.x+.05,position.y,when)-billow(position.x-.05,position.y,when))*10.);",
    place: "float limp=.045*position.x*position.x*(1.2+.8*sin(when*.7)); transformed=pole+WIND*(position.x*(1.-.03*limp))+ASIDE*billow(position.x,position.y,when)+vec3(0.,position.y-limp,0.);",
    light: "reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*.24*saturate(-dot(geometryNormal,directLight.direction));",
  });
  for (const flag of flags) {
    const banner = mesh(group, flag, cloth);
    banner.frustumCulled = false;
    banner.receiveShadow = true;
  }
}

const SEGMENTS: Record<string, string> = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g", " ": "" };
/** Digits of small lamps, the dark ones just visible. */
function digits(c: CanvasRenderingContext2D, text: string, right: number, top: number, high: number, color: string) {
  const wide = high * 0.56,
    thick = high * 0.13;
  let x = right;
  for (const letter of [...text].reverse()) {
    if (letter === ".") {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x - thick * 0.1, top + high - thick * 0.6, thick * 0.62, 0, 2 * PI);
      c.fill();
      x -= thick * 0.9;
      continue;
    }
    x -= wide + thick;
    const [w, h, t] = [wide, high, thick];
    const bars: Record<string, [number, number, number, number]> = { a: [t, 0, w - 2 * t, t], b: [w - t, t, t, h / 2 - t * 1.3], c: [w - t, h / 2 + t * 0.3, t, h / 2 - t * 1.3], d: [t, h - t, w - 2 * t, t], e: [0, h / 2 + t * 0.3, t, h / 2 - t * 1.3], f: [0, t, t, h / 2 - t * 1.3], g: [t, h / 2 - t / 2, w - 2 * t, t] };
    for (const [name, [bx, by, bw, bh]] of Object.entries(bars)) {
      c.fillStyle = SEGMENTS[letter]?.includes(name) ? color : "#1b1408";
      c.fillRect(x + bx, top + by, bw, bh);
    }
  }
}

/** The boards with the time and the speed of each lane: over the finish, and by the road back. */
export function boards(group: THREE.Group, site: Site, stuff: Stuff) {
  const frame = stuff.painted(0x1c2125, 0.42, 0.4),
    steel = stuff.steel(0x999c9f, 0.4);
  const lanes = [-1, 1].map((side) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [512, 176];
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const face = site.sited(new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.32, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 3.4 }), {
      key: "board",
      // A grid of lamps, seen from close by.
      rough: "vec2 dots=fract(vEmissiveMapUv*vec2(170.,58.))-.5; float near_=1.-smoothstep(.25,.7,fwidth(vEmissiveMapUv.x)*170.); float lampAt=mix(1.,1.75*smoothstep(.5,.28,length(dots)),near_);",
      light: "totalEmissiveRadiance*=lampAt;",
    });
    return { side: side as Side, canvas, map, face, shown: "" };
  });
  const write = (lane: (typeof lanes)[number], time: string, speed: string, won: boolean) => {
    const shown = [time, speed, won].join();
    if (shown === lane.shown) return;
    lane.shown = shown;
    const c = lane.canvas.getContext("2d")!;
    c.fillStyle = "#050505";
    c.fillRect(0, 0, 512, 176);
    c.fillStyle = "#b9b2a0";
    c.font = "bold 30px Arial";
    c.fillText("E.T.", 16, 56);
    c.fillText("MPH", 16, 142);
    digits(c, time, 494, 12, 70, "#ffab1f");
    digits(c, speed, 494, 96, 66, "#ffab1f");
    if (won) {
      c.fillStyle = "#35ff63";
      c.font = "900 30px Arial";
      c.fillText("WIN", 92, 56);
    }
    lane.map.needsUpdate = true;
  };
  for (const lane of lanes) {
    const { side, face } = lane;
    write(lane, "--.---", "---.--", false);
    mesh(group, new THREE.PlaneGeometry(6, 2.06), face, across(side, 6.1), 6.62, -FINISH + 0.6);
  }
  // The road back passes a pair of them, turned to whoever comes along it.
  for (const side of [-1, 1] as const) {
    const x = across(side, RETURN - 7.2),
      z = -236;
    for (const dx of [-1.5, 1.5]) rod(group, steel, 0.09, [x + dx, 0, z], [x + dx, 4.4, z], 12);
    box(group, frame, x, 3.05, z, 4.1, 2.95, 0.34, 0.04);
    lanes.forEach(({ face }, i) => (mesh(group, new THREE.PlaneGeometry(3.8, 1.3), face, x, 3.72 - i * 1.38, z - 0.18).rotation.y = PI));
  }
  return (runs: Passing[]) =>
    lanes.forEach((lane, i) => {
      const { phase, elapsed, trapSpeed } = runs[i],
        rival = runs[1 - i];
      if (phase === "finished") write(lane, elapsed.toFixed(3), trapSpeed.toFixed(2), rival.phase !== "finished" || rival.reaction + rival.elapsed > runs[i].reaction + elapsed);
      else if (phase === "countdown" || phase === "green") write(lane, "--.---", "---.--", false);
    });
}
