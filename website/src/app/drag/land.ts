import * as THREE from "three";
import { across, APRON, EDGE, END, GRID, MIDDLE, RAILS, RETURN, ROAD, ROADS, type Side } from "./course";
import { mesh, PI } from "./geometry";
import { LAYER, SUN, type Site } from "./light";

// The country round the raceway: ground that rolls away from it, grass that stands on it and moves in the wind,
// and trees. Plants are pictures taken from four sides of the sun by scripts/drag_scenery/plants.py.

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

/** Turns a picture card so that it faces the eye, and says which pictures of it to mix for where the sun is. */
const FACE = `
attribute vec4 spot; // x, z, size, luck
attribute float kind;
varying vec3 vPick; varying vec2 vCard; varying float vKind,vSwap;
const float SUNWARD=${Math.atan2(SUN.x, -SUN.z).toFixed(5)};
void picture(vec3 at){
  vec3 way=at-cameraPosition;
  float turn=SUNWARD-atan(way.x,-way.z);
  turn=atan(sin(turn),cos(turn));
  float view=abs(turn)*${(3 / PI).toFixed(5)};
  vPick=vec3(min(floor(view),2.),0.,0.); vPick.y=vPick.x+1.; vPick.z=smoothstep(.12,.88,view-vPick.x);
  float edge=min(abs(turn),3.14159265-abs(turn));
  vSwap=turn>0.?.5*smoothstep(.12,0.,edge):1.-.5*smoothstep(.12,0.,edge);
  vCard=uv; vKind=kind;
}`;
const MIX = (columns: number, rows: number) => `
uniform sampler2D plants;
varying vec3 vPick; varying vec2 vCard; varying float vKind,vSwap;
vec4 shot(float view,vec2 q){ return texture2D(plants,(vec2(view,${(rows - 1).toFixed(1)}-vKind)+clamp(q,.004,.996))/vec2(${columns.toFixed(1)},${rows.toFixed(1)})); }
vec4 seenFrom(vec2 q){ return mix(shot(vPick.x,q),shot(vPick.y,q),vPick.z); }
vec4 plant(){
  vec2 q=vCard, m=vec2(1.-q.x,q.y);
  vec4 c=vec4(0.);
  if(vSwap<.999) c+=seenFrom(q)*(1.-vSwap);
  if(vSwap>.001) c+=seenFrom(m)*vSwap;
  return c;
}
`;
/** Plants bring their own light, traced with the sun out. In the shade most of it is missing. */
const leafy = (material: THREE.MeshStandardMaterial) =>
  Object.assign(material, {
    alphaToCoverage: true,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    // Coverage must not be taken for the shine of the road.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });

function randomSource(state: number) {
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
const card = () => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
function instanced(spots: number[], kinds: number[]) {
  const shape = new THREE.InstancedBufferGeometry();
  const base = card();
  shape.index = base.index;
  Object.assign(shape.attributes, base.attributes);
  shape.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  shape.setAttribute("kind", new THREE.InstancedBufferAttribute(new Float32Array(kinds), 1));
  shape.instanceCount = kinds.length;
  return shape;
}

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
  const cast: { x: number; z: number; size: number; kind: number }[] = [];
  const plantAt = (x: number, z: number, kind: number, grown: number) => {
    const size = SIZES[kind] * grown;
    spots.push(x, z, size, random());
    kinds.push(kind);
    if (kind < 5) cast.push({ x, z, size, kind });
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

  const outOfLight = `
    float leafLight=mix(.30,1.,lit);
    vec3 leafShade=mix(vec3(.80,.94,1.22),vec3(1.),lit);`;
  const trees = leafy(new THREE.MeshStandardMaterial({ roughness: 1 }));
  maps.plants.anisotropy = 4;
  site.sited(trees, {
    key: "trees",
    cars: false,
    uniforms: { plants: { value: maps.plants } },
    vertexHead: "uniform float clock; varying float vTone;\n" + HEIGHT + FACE,
    facing: "objectNormal=vec3(0.,1.,0.);",
    place: `
      vec3 foot=vec3(spot.x,landAt(spot.xy),spot.y);
      picture(foot+vec3(0.,spot.z*.5,0.));
      vec2 away=normalize(foot.xz-cameraPosition.xz);
      // Leaning over gently, each in its own time.
      float gust=sin(clock*.9+spot.x*.13+spot.y*.09)+.5*sin(clock*2.3+spot.w*40.);
      float bend=(kind>3.5?.022:.007)*gust*uv.y*uv.y;
      transformed=foot+vec3(-away.y,0.,away.x)*(position.x+bend)*spot.z+vec3(0.,position.y*spot.z-.02*spot.z,0.);
      vTone=spot.w;`,
    // Past its own shadow card.
    shaded: `worldPosition.xyz+=vec3(${SUN.toArray().map((n) => n.toFixed(4)).join()})*(spot.z*.62+.3);`,
    head: "varying float vTone;\n" + MIX(4, 6),
    color: "vec4 leaf=plant(); diffuseColor=vec4(leaf.rgb,smoothstep(.12,.62,leaf.a));",
    light: outOfLight,
    out: "outgoingLight=diffuseColor.rgb*2.*leafLight*leafShade*mix(vec3(.80,.88,.84),vec3(1.16,1.08,.94),vTone);",
  });
  const wood = mesh(scene, instanced(spots, kinds), trees);
  wood.frustumCulled = false;
  wood.receiveShadow = true;
  // What throws their shadows: cards that face the sun, and that only the sun sees.
  const shadows = cast.map(({ x, z, size, kind }) => {
    const shade = new THREE.PlaneGeometry(size, size).translate(0, size * 0.48, 0).rotateY(Math.atan2(SUN.x, SUN.z)).translate(x, height(x, z), z);
    const uv = shade.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (0.004 + uv.getX(i) * 0.992) / 4, (5 - kind + 0.004 + uv.getY(i) * 0.992) / 6);
    return shade;
  });
  // In stretches, so that the sun only draws the ones near by.
  const dark = new THREE.MeshBasicMaterial({ map: maps.plants, alphaTest: 0.45, side: THREE.DoubleSide });
  for (let z = 260; z > END - 220; z -= 120) {
    const near = shadows.filter((_, i) => cast[i].z <= z && cast[i].z > z - 120);
    if (!near.length) continue;
    const caster = mesh(scene, mergeAll(near), dark);
    caster.castShadow = true;
    caster.layers.set(LAYER.trees);
  }
  shadows.forEach((shade) => shade.dispose());

  // ---------------------------------------------------------------- grass, in a field that travels with the eye
  const field = (count: number, reach: number, tall: number, inner: number, seed: number) => {
    const draw = randomSource(seed);
    const at: number[] = [],
      sort: number[] = [];
    for (let i = 0; i < count; i++) {
      at.push(draw() * reach * 2, draw() * reach * 2, tall * (0.7 + 0.6 * draw()), draw());
      sort.push(Math.floor(draw() * 4));
    }
    const material = site.sited(leafy(new THREE.MeshStandardMaterial({ roughness: 1 })), {
      key: "grass" + reach,
      cars: false,
      uniforms: { plants: { value: maps.grass }, plan: { value: map } },
      vertexHead: "uniform float clock; uniform sampler2D plan; uniform sampler2D noiseMap; varying float vTone;\n" + HEIGHT + ON_PLAN + FACE,
      facing: "objectNormal=vec3(0.,1.,0.);",
      place: `
        const float REACH=${reach.toFixed(1)};
        vec2 p=cameraPosition.xz+mod(spot.xy-cameraPosition.xz,2.*REACH)-REACH;
        p=cameraPosition.xz+mod(p-cameraPosition.xz+REACH,2.*REACH)-REACH;
        float gone=length(p-cameraPosition.xz)/REACH;
        vec4 broad=textureLod(noiseMap,p*.0085,0.), mid=textureLod(noiseMap,p*.063,0.);
        vec2 grown=growth(plan,p);
        float tall=grown.x*(1.-smoothstep(.2,.7,grown.y));
        tall*=smoothstep(.02,.40,mid.r+broad.g*.3)*(.65+.7*mid.g);
        float size=spot.z*tall*(1.-smoothstep(.72,1.,gone))*${inner ? `smoothstep(${(inner * 0.6).toFixed(2)},${inner.toFixed(2)},gone)` : "1."};
        if(size<.05||tall<.1) size=0.;
        vec3 foot=vec3(p.x,landAt(p),p.y);
        picture(foot);
        vec2 away=normalize(p-cameraPosition.xz);
        // Gusts roll over the field.
        float gust=textureLod(noiseMap,p*.012+vec2(clock*.045,clock*.03),0.).r;
        float bend=(.10+.55*smoothstep(.35,.75,gust)+.08*sin(clock*5.+spot.w*50.))*uv.y*uv.y;
        // Seen from above the cards lie down a little, or they would show their edges.
        float down=clamp((cameraPosition.y-foot.y)/(length(p-cameraPosition.xz)+.3),0.,1.2);
        transformed=foot+vec3(-away.y,0.,away.x)*(position.x+(spot.w<.5?1.:-1.)*0.)*size*1.25+vec3(bend*.5,0.,bend*.3)*size+vec3(0.,position.y*size-.012,0.)+vec3(away.x,0.,away.y)*position.y*size*down*.55;
        vTone=mid.g*.55+spot.w*.45;`,
      head: "varying float vTone;\n" + MIX(4, 4),
      color: "vec4 leaf=plant(); diffuseColor=vec4(leaf.rgb,smoothstep(.10,.55,leaf.a));",
      light: outOfLight,
      out: "outgoingLight=diffuseColor.rgb*2.*leafLight*leafShade*mix(vec3(.72,.82,.62),vec3(1.22,1.06,.84),vTone)*mix(.55,1.05,vCard.y);",
    });
    const grass = mesh(scene, instanced(at, sort), material);
    grass.frustumCulled = false;
    grass.receiveShadow = true;
    return grass;
  };
  const fields = [field(20000, 24, 0.62, 0, 91), field(60000, 95, 1.1, 0.16, 92)];
  return { map, fields };
}

function mergeAll(shapes: THREE.BufferGeometry[]) {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) merged.setAttribute(name, new THREE.Float32BufferAttribute(shapes.flatMap((s) => Array.from(s.attributes[name].array)), size));
  merged.setIndex(shapes.flatMap((s, n) => Array.from(s.index!.array, (i) => i + n * 4)));
  return merged;
}
