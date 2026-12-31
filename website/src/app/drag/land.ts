import * as THREE from "three";
import { across, APRON, EDGE, END, GRID, MIDDLE, RAILS, RETURN, ROAD, ROADS, type Side } from "./course";
import { mesh, PI } from "./geometry";
import type { Site } from "./light";
import { grove, meadow, randomSource, type Caster, type Lie } from "./plants";

// The country round the raceway: ground that rolls away from it, grass that stands on it and moves in the wind,
// and trees.

const SIDES: Side[] = [-1, 1];
const { smoothstep } = THREE.MathUtils;

/** How high the ground lies: level where people drive, hills further out. */
export function height(x: number, z: number) {
  const out = Math.abs(x - MIDDLE);
  const away = Math.max(smoothstep(out, RETURN + 8, RETURN + 74), 0.7 * smoothstep(z, APRON.to + 22, APRON.to + 120), 0.9 * smoothstep(-z, -END + 14, -END + 150));
  const far = Math.max(smoothstep(out, 95, 330), smoothstep(z, 190, 460), smoothstep(-z, -END + 120, -END + 520));
  return -0.09 + away * (2.1 + 1.5 * Math.sin(x * 0.041 + 1.3) * Math.sin(z * 0.029) + 0.8 * Math.sin(x * 0.093 - z * 0.071)) + far * (7 + 5 * Math.sin(x * 0.013 + z * 0.008) + 3 * Math.sin(z * 0.021 - x * 0.006));
}
const HEIGHT = `
float landAt(vec2 p){
  float out_=abs(p.x-${MIDDLE.toFixed(1)});
  float away=max(smoothstep(${(RETURN + 8).toFixed(1)},${(RETURN + 74).toFixed(1)},out_),max(.7*smoothstep(${(APRON.to + 22).toFixed(1)},${(APRON.to + 120).toFixed(1)},p.y),.9*smoothstep(${(-END + 14).toFixed(1)},${(-END + 150).toFixed(1)},-p.y)));
  float far_=max(smoothstep(95.,330.,out_),max(smoothstep(190.,460.,p.y),smoothstep(${(-END + 120).toFixed(1)},${(-END + 520).toFixed(1)},-p.y)));
  return -.09+away*(2.1+1.5*sin(p.x*.041+1.3)*sin(p.y*.029)+.8*sin(p.x*.093-p.y*.071))+far_*(7.+5.*sin(p.x*.013+p.y*.008)+3.*sin(p.y*.021-p.x*.006));
}
`;

// A map of the raceway from above. Red: how high grass grows. Green: gravel and bare earth.
const PLAN = { x: [-61, 68], z: [-912, 136], wide: 516, high: 4192 } as const;
function plan() {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [PLAN.wide, PLAN.high];
  const c = canvas.getContext("2d")!;
  const scale = PLAN.wide / (PLAN.x[1] - PLAN.x[0]);
  c.setTransform(scale, 0, 0, scale, -PLAN.x[0] * scale, -PLAN.z[0] * scale);
  c.fillStyle = "rgb(200,0,0)";
  c.fillRect(-100, -1000, 300, 1400);
  const fill = (color: string, x: number, z: number, w: number, d: number) => {
    c.fillStyle = color;
    c.fillRect(x - w / 2, z - d / 2, w, d);
  };
  const [gravel, bare, short] = ["rgb(24,255,0)", "rgb(0,120,0)", "rgb(128,16,0)"];
  // Mown between the walls and the road back, and beside it.
  fill(short, MIDDLE, -400, (RETURN + 7.5) * 2, 900);
  const trace = (color: string, width: number, line: [number, number][], side: Side) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = "round";
    c.beginPath();
    for (const [out, z] of line) c.lineTo(across(side, out), z);
    c.stroke();
  };
  for (const side of SIDES) {
    for (const rail of RAILS) trace("rgb(235,30,0)", 1.3, rail, side);
    for (const road of ROADS) trace(gravel, ROAD + 1.5, road, side);
    for (const road of ROADS) trace(bare, ROAD + 0.2, road, side);
    // Trodden earth between the wall and the seats, and gravel round the buildings.
    fill(gravel, across(side, 11.7), -70, 7, 210);
    fill(gravel, across(side, 21), -66, 15, 168);
    fill(gravel, across(side, RETURN - 7), -300, 5.4, 9);
  }
  fill(bare, MIDDLE, (GRID + END) / 2, EDGE * 2 + 1.4, GRID - END + 8);
  fill(gravel, MIDDLE, 66, APRON.out * 2 + 6, 62);
  fill(bare, MIDDLE, (APRON.from + APRON.to) / 2 + 6, APRON.out * 2, APRON.to - APRON.from + 13);
  fill(gravel, -13, -6, 12, 28);
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.colorSpace = THREE.NoColorSpace;
  return map;
}

const ON_PLAN = `vec2 onPlan(vec2 p){ return (p-vec2(${PLAN.x[0].toFixed(1)},${PLAN.z[0].toFixed(1)}))/vec2(${(PLAN.x[1] - PLAN.x[0]).toFixed(1)},${(PLAN.z[1] - PLAN.z[0]).toFixed(1)}); }
vec2 growth(sampler2D plan,vec2 p){ vec2 q=onPlan(p); vec2 g=textureLod(plan,q,0.).rg; vec2 off_=abs(q-.5); return max(off_.x,off_.y)>.499?vec2(.8,0.):g; }
`;

export function land(scene: THREE.Group, site: Site, maps: { verge: THREE.Texture; plants: THREE.Texture; grass: THREE.Texture }) {
  const map = plan();
  // ---------------------------------------------------------------- the ground, finer near the raceway
  const line = (from: number, to: number, fine: number, ends: [number, number]) => {
    const at: number[] = [];
    for (let p = from; p < to; p += p < ends[0] ? Math.max(fine, (ends[0] - p) * 0.16) : p > ends[1] ? Math.max(fine, (p - ends[1]) * 0.16) : fine) at.push(p);
    return [...at, to];
  };
  const xs = line(-760, 767, 7, [-110, 117]),
    zs = line(-1560, 900, 9, [-960, 170]);
  const places: number[] = [],
    ups: number[] = [],
    index: number[] = [];
  zs.forEach((z, j) =>
    xs.forEach((x, i) => {
      places.push(x, height(x, z), z);
      const slope = new THREE.Vector3(height(x - 1, z) - height(x + 1, z), 2, height(x, z - 1) - height(x, z + 1)).normalize();
      ups.push(slope.x, slope.y, slope.z);
      const n = j * xs.length + i;
      if (i && j) index.push(n - xs.length - 1, n - 1, n - xs.length, n - xs.length, n - 1, n);
    }),
  );
  const ground = new THREE.BufferGeometry();
  ground.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
  ground.setAttribute("normal", new THREE.Float32BufferAttribute(ups, 3));
  ground.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(xs.length * zs.length * 2), 2));
  ground.setIndex(index);
  const earth = site.sited(new THREE.MeshStandardMaterial({ roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 7, polygonOffsetUnits: 14 }), {
    key: "earth",
    cars: false,
    uniforms: { turf: { value: maps.verge }, plan: { value: map } },
    head: "uniform sampler2D turf,plan;\n" + ON_PLAN,
    color: `
      vec2 at=vSite.xz;
      vec4 broad=texture2D(noiseMap,at*.0085), mid=texture2D(noiseMap,at*.063+broad.rg*.2), fine=texture2D(noiseMap,at*1.9);
      vec3 near_=texture2D(turf,at*.31).rgb, wide_=texture2D(turf,at*.071+.4).rgb;
      vec2 grown=growth(plan,at+(mid.rg-.5)*1.6);
      vec3 sward=mix(near_,wide_,.42)*vec3(.84,.82,.60);
      // Greener in the hollows, bleached on the banks.
      sward*=mix(vec3(.70,.86,.46),vec3(1.22,1.04,.74),smoothstep(.32,.66,broad.r*.62+mid.g*.4));
      sward*=.74+.5*mid.r;
      float stones=texture2D(noiseMap,at*2.3).a, pebbles=texture2D(noiseMap,at*5.1+.3).a;
      vec3 gravel_=vec3(.215,.175,.135)*(.45+.55*smoothstep(.0,.45,stones)*(.6+.5*fine.b))*(.62+.5*smoothstep(0.,.5,pebbles))*(.8+.4*mid.r);
      vec3 dirt=vec3(.155,.115,.078)*(.7+.55*mid.r)*(.86+.28*fine.r);
      float worn=smoothstep(.35,.62,grown.g+(mid.g-.5)*.7);
      float patches=smoothstep(.60,.72,mid.r*.7+broad.g*.35);
      diffuseColor.rgb=mix(sward,dirt,max(patches*.55,smoothstep(.02,.4,.38-grown.r)*.7));
      diffuseColor.rgb=mix(diffuseColor.rgb,gravel_,worn);
      float lumps=mix(near_.g*.10+fine.g*.02,stones*.012+pebbles*.006,worn);`,
    normal: "normal=bumped(normal,lumps*(1.-smoothstep(30.,140.,length(vViewPosition))));",
  });
  const floor = mesh(scene, ground, earth);
  floor.receiveShadow = true;

  // ---------------------------------------------------------------- trees and bushes
  const random = randomSource(4711);
  // Metres across each picture, in the order of the sheet: oak, gum, ash, pine, bush, clump.
  const SIZES = [11, 15.4, 9.2, 13.4, 2.7, 1.5];
  const spots: number[] = [],
    kinds: number[] = [];
  const cast: Caster[] = [];
  const plantAt = (x: number, z: number, kind: number, grown: number) => {
    const size = SIZES[kind] * grown;
    spots.push(x, z, size, random());
    kinds.push(kind);
    if (kind < 5) cast.push({ x, y: height(x, z), z, size, kind });
  };
  for (const side of SIDES) {
    // Groves, each mostly of one sort, with a few strays among them.
    for (let grove = 0; grove < 46; grove++) {
      const z = 150 - grove * 25 + random() * 14,
        out = 62 + 58 * random() ** 1.3,
        sort = Math.floor(random() * 4),
        many = 3 + Math.floor(random() * 6);
      for (let i = 0; i < many; i++) {
        const [a, r] = [random() * 2 * PI, 4 + 13 * Math.sqrt(random())];
        const x = across(side, Math.max(53 + random() * 6, out + Math.cos(a) * r));
        plantAt(x, z + Math.sin(a) * r * 1.3, random() < 0.75 ? sort : Math.floor(random() * 4), 0.66 + 0.55 * random());
      }
    }
    // A belt behind, that closes the view.
    for (let i = 0; i < 150; i++) plantAt(across(side, 128 + 150 * random() ** 1.2), 240 - i * 9 + random() * 14, Math.floor(random() * 4), 0.75 + 0.6 * random());
    for (let i = 0; i < 330; i++) plantAt(across(side, 43.5 + 38 * random() ** 1.7), 140 - random() * 1080, 4, 0.5 + 0.75 * random());
    for (let i = 0; i < 900; i++) plantAt(across(side, 42 + 30 * random() ** 1.6), 140 - random() * 1060, 5, 0.6 + 0.6 * random());
    // Reeds of old grass along the rails where no mower goes.
    for (let i = 0; i < 420; i++) plantAt(across(side, (random() < 0.5 ? 28.7 : 39.4) + random() * 0.7), 40 - random() * 640, 5, 0.42 + 0.4 * random());
  }
  for (let i = 0; i < 70; i++) plantAt(MIDDLE + (random() - 0.5) * 230, APRON.to + 44 + random() * 90, Math.floor(random() * 4), 0.7 + 0.5 * random());
  for (let i = 0; i < 90; i++) plantAt(MIDDLE + (random() - 0.5) * 300, END - 42 - random() * 150, Math.floor(random() * 4), 0.7 + 0.6 * random());
  for (let i = 0; i < 60; i++) plantAt(MIDDLE + (random() - 0.5) * 60, END - 8 - random() * 24, random() < 0.4 ? 4 : 5, 0.7 + 0.6 * random());

  const lie: Lie = {
    head: "uniform sampler2D plan;\n" + HEIGHT + ON_PLAN + "vec2 grownAt(vec2 p){ return growth(plan,p); }\n",
    uniforms: { plan: { value: map } },
  };
  grove(scene, site, lie, maps.plants, spots, kinds, cast);
  const fields = [meadow(scene, site, lie, maps.grass, 20000, 24, 0.62, 0, 91), meadow(scene, site, lie, maps.grass, 60000, 95, 1.1, 0.16, 92)];
  return { map, fields };
}
