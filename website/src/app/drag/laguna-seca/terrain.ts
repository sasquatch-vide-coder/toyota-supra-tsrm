import * as THREE from "three";
import { LAYER, now, type Field, type Site } from "../light";
import type { Lie } from "../plants";
import { VERGE, type Circuit } from "./circuit";

// The land and the road on it: their shape, their colour from photographs taken from the air, what grows and lies
// there, and the light of the evening behind the hills.

const { smoothstep } = THREE.MathUtils;
const SUNK = 0.35; // m the land lies under the road, which is drawn by itself
const [NEAR, FAR] = [2048, 12288]; // m, sides of the surveyed squares

type Sheet = { cells: number; step: number; height: Float32Array };
/**
 * Triangles over a square of 2^k cells, large where the land is even: each is halved as long as the middle of its
 * long side misses the land by more than `coarse` times what `worth` says of the place.
 */
function triangles({ cells, step, height }: Sheet, worth: (x: number, z: number) => number, coarse: number) {
  const size = cells + 1;
  const errors = new Float32Array(size * size);
  const count = cells * cells * 2 - 2,
    parents = count - cells * cells;
  for (let i = count - 1; i >= 0; i--) {
    // Where the corners of triangle i are, from its place in the tree of halves.
    let id = i + 2, ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
    if (id & 1) bx = by = cx = cells;
    else ax = ay = cy = cells;
    while ((id >>= 1) > 1) {
      const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1];
      if (id & 1) [bx, by, ax, ay] = [ax, ay, cx, cy];
      else [ax, ay, bx, by] = [bx, by, cx, cy];
      [cx, cy] = [mx, my];
    }
    const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1];
    const m = my * size + mx;
    const miss = Math.abs((height[ay * size + ax] + height[by * size + bx]) / 2 - height[m]) * worth((mx - cells / 2) * step, (my - cells / 2) * step);
    errors[m] = Math.max(errors[m], miss);
    if (i < parents) {
      const [l, r] = [((ay + cy) >> 1) * size + ((ax + cx) >> 1), ((by + cy) >> 1) * size + ((bx + cx) >> 1)];
      errors[m] = Math.max(errors[m], errors[l], errors[r]);
    }
  }
  const out: number[] = [];
  const halve = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1];
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * size + mx] > coarse) {
      halve(cx, cy, ax, ay, mx, my);
      halve(bx, by, cx, cy, mx, my);
    } else out.push(ay * size + ax, by * size + bx, cy * size + cx);
  };
  halve(0, 0, cells, cells, cells, 0);
  halve(cells, cells, 0, 0, 0, cells);
  return out;
}

/** Meshes of blocks of land, so that what is out of sight is not drawn. They all share one list of corners. */
function blocks(sheet: Sheet, index: number[], block: number, at: (x: number, z: number, h: number) => number, keep: (x: number, z: number) => boolean) {
  const { cells, step, height } = sheet, size = cells + 1;
  const names = new Map<number, number>();
  const places: number[] = [], ups: number[] = [];
  const h = (i: number, j: number) => height[Math.max(0, Math.min(cells, j)) * size + Math.max(0, Math.min(cells, i))];
  const name = (v: number) => {
    let n = names.get(v);
    if (n === undefined) {
      const [i, j] = [v % size, Math.floor(v / size)];
      const [x, z] = [(i - cells / 2) * step, (j - cells / 2) * step];
      n = names.size;
      names.set(v, n);
      places.push(x, at(x, z, height[v]), z);
      const [sx, sz] = [(h(i + 1, j) - h(i - 1, j)) / 2 / step, (h(i, j + 1) - h(i, j - 1)) / 2 / step];
      const long = Math.hypot(sx, 1, sz);
      ups.push(-sx / long, 1 / long, -sz / long);
    }
    return n;
  };
  const parts = new Map<string, number[]>();
  for (let t = 0; t < index.length; t += 3) {
    const [x, z] = [0, 1].map((k) => ([0, 1, 2].reduce((sum, c) => sum + (k ? Math.floor(index[t + c] / size) : index[t + c] % size), 0) / 3 - cells / 2) * step);
    if (!keep(x, z)) continue;
    const key = Math.floor(x / block) + "/" + Math.floor(z / block);
    if (!parts.has(key)) parts.set(key, []);
    const corners = [name(index[t]), name(index[t + 1]), name(index[t + 2])];
    // All facing up.
    const [a, b, c] = corners.map((n) => [places[n * 3], places[n * 3 + 2]]);
    if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) corners.reverse();
    parts.get(key)!.push(...corners);
  }
  const position = new THREE.Float32BufferAttribute(places, 3),
    normal = new THREE.Float32BufferAttribute(ups, 3);
  return [...parts.values()].map((list) => pieceOf({ position, normal }, list));
}

/** Part of a larger surface: its own triangles, over corners that it shares with the others. */
function pieceOf(attributes: Record<string, THREE.BufferAttribute>, index: number[]) {
  const shape = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes)) shape.setAttribute(name, attribute);
  shape.setIndex(index);
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (const i of index) box.expandByPoint(point.fromBufferAttribute(attributes.position, i));
  shape.boundingBox = box;
  shape.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return shape;
}

const data = (array: Uint8Array | Float32Array, size: number, format: THREE.PixelFormat, type: THREE.TextureDataType, smooth: boolean) => {
  const map = new THREE.DataTexture(array as Uint8Array<ArrayBuffer>, size, size, format, type);
  map.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  map.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  map.needsUpdate = true;
  return map;
};

// From the photograph to the colour of the ground: late in summer the hills are straw, what looks grey from the air is
// dry stalks too, and shade that lay there at noon is not the ground's own.
const GROUND = `
float light_(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
vec3 soil(vec3 c,float grass,float paved){
  // Painted ground is bright. What is dark and green or blue only lay in the shade, or under a tree.
  float lum=light_(c), bright=smoothstep(.09,.15,lum), paint=smoothstep(.02,.05,min(c.g,c.b)-c.r)*bright;
  c=mix(c,lum*vec3(1.08,1.,.72),smoothstep(.0,.22,(c.g-c.r)/(lum+.02))*(1.-bright));
  float lifted=mix(lum,max(lum,.055+lum*.62),1.-paved);
  float green=smoothstep(.0,.06,(c.g-c.r)/(lum+.02));
  vec3 own=lifted*mix(mix(vec3(1.27,.97,.62),vec3(1.40,1.02,.48),grass),vec3(.98,1.10,.50),green*.6);
  return mix(c*lifted/(lum+.001),own,max(grass,.78*(1.-paved))*(1.-paint));
}`;

export const CARS = 6; // most on the circuit at once

/** The land as pictures for the graphics card, what sees the sky and the sun on it, and where grass grows. */
export function survey(circuit: Circuit, photo: THREE.Texture) {
  const { near, kind, kinds, sun, sky, hills } = circuit;
  // Bare earth, gravel, paving and how high grass stands, metre by metre.
  const size = 2048, cover = new Uint8Array(size * size * 4);
  let state = 5;
  for (let i = 0; i < kind.length; i++) {
    const k = kind[i];
    state = (state * 16807) % 2147483647;
    cover[i * 4] = k === kinds.dirt ? 255 : 0;
    cover[i * 4 + 1] = k === kinds.gravel ? 255 : 0;
    cover[i * 4 + 2] = k === kinds.paved ? 255 : 0;
    cover[i * 4 + 3] = k === kinds.grass ? 175 : k === kinds.scrub ? 235 : k === kinds.dirt && state % 100 < 34 ? 120 : 0; // and a tuft here and there
  }
  // None on the road, and next to it only short and thin.
  const { n, x, z, left, right, tx, tz } = circuit;
  for (let s = 0; s < n; s++)
    for (let off = -right[s] - 9; off < left[s] + 9; off += 0.6)
      for (const along of [0, 1]) {
        const [px, pz] = [x[s] + tz[s] * off + tx[s] * along, z[s] - tx[s] * off + tz[s] * along];
        const out = off > 0 ? off - left[s] : -off - right[s];
        const at = (Math.floor(pz + size / 2) * size + Math.floor(px + size / 2)) * 4 + 3;
        cover[at] = Math.min(cover[at], 235 * smoothstep(out, 1.9, 9));
      }
  // From the world to each car's own axes, the player's first, and how bright its brake lights are.
  const cars = {
    carAt: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) },
    stopLight: { value: new Array<number>(CARS).fill(0) },
    carCount: { value: 1 },
  };
  const maps = {
    landNear: data(near.height, near.cells + 1, THREE.RedFormat, THREE.FloatType, false),
    cover: data(cover, size, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    sunOver: data(sun, Math.sqrt(sun.length), THREE.RedFormat, THREE.UnsignedByteType, true),
    skyOver: data(sky, Math.sqrt(sky.length), THREE.RedFormat, THREE.UnsignedByteType, true),
    hillOver: data(hills, Math.sqrt(hills.length), THREE.RedFormat, THREE.UnsignedByteType, true),
  };
  maps.cover.generateMipmaps = true;
  maps.cover.minFilter = THREE.LinearMipmapLinearFilter;
  const uniforms = Object.fromEntries(Object.entries(maps).map(([name, value]) => [name, { value }]));
  const { cells, step } = near;
  const head = `
    uniform highp sampler2D landNear; uniform sampler2D cover;
    float landAt(vec2 p){
      vec2 g=clamp(p/${step.toFixed(1)}+${(cells / 2).toFixed(1)},0.,${(cells - 0.001).toFixed(3)}); ivec2 i=ivec2(g); vec2 f=g-vec2(i);
      return mix(mix(texelFetch(landNear,i,0).r,texelFetch(landNear,i+ivec2(1,0),0).r,f.x),mix(texelFetch(landNear,i+ivec2(0,1),0).r,texelFetch(landNear,i+ivec2(1),0).r,f.x),f.y);
    }
  `;
  const lie: Lie = {
    sunk: 0.13,
    head: head + `uniform sampler2D aerial;\n${GROUND}\nvec3 groundAt(vec2 p){ return soil(textureLod(aerial,p.yx/${NEAR.toFixed(1)}+.5,1.).rgb,1.,0.); }
    vec2 grownAt(vec2 p){ vec4 c=textureLod(cover,p/${NEAR.toFixed(1)}+.5,0.); return vec2(c.a,clamp(c.g+c.b,0.,1.)); }\n`,
    uniforms: { landNear: uniforms.landNear, cover: uniforms.cover, aerial: { value: photo } },
    // Evergreen oaks and coyote brush, and grass that has been straw since May.
    tint: {
      trees: "{ float red=max(0.,outgoingLight.r-outgoingLight.g*1.06); outgoingLight+=vec3(-.82,.04,-.02)*red; outgoingLight*=vec3(.94,.97,.84); }",
      grass: "{ float lum=dot(outgoingLight,vec3(.3,.59,.11)); outgoingLight=lum*vGround*8.6*mix(vec3(1.),vec3(1.12,1.,.72),vTone); }",
    },
  };
  const field: Field = {
    key: "laguna",
    suns: 1,
    uniforms: { sunOver: uniforms.sunOver, skyOver: uniforms.skyOver, hillOver: uniforms.hillOver, carAt: cars.carAt, carCount: cars.carCount },
    head: `
      uniform sampler2D sunOver,skyOver,hillOver;
      uniform mat4 carAt[${CARS}]; uniform int carCount;
      // How much of the sun gets past a box, from a place in front of it; softer the further away it stands.
      float pastBox(vec3 p,vec3 d,vec3 middle,vec3 half_){
        p-=middle; vec3 a=(-half_-p)/d, b=(half_-p)/d, from=min(a,b), to=max(a,b);
        float in_=max(max(from.x,from.y),from.z), out_=min(min(to.x,to.y),to.z);
        if(out_<0.) return 1.;
        float soft=.05+.05*max(in_,0.);
        return 1.-smoothstep(-soft,soft,out_-max(in_,0.));
      }
      // The shadows of the other cars. The player's own is drawn from its real shape, and so are theirs where they come that close.
      float carsShade(vec3 p){
        float free=1.;
        for(int i=1;i<carCount;i++){
          vec3 at=(carAt[i]*vec4(p,1.)).xyz;
          if(abs(at.y)>2.5||dot(at.xz,at.xz)>200.) continue;
          vec3 d=mat3(carAt[i])*SUNWAY; d+=vec3(1e-4);
          at+=d*.02;
          free=min(free,pastBox(at,d,vec3(0.,.52,.02),vec3(.80,.33,2.12)));
          free=min(free,pastBox(at,d,vec3(0.,1.02,.36),vec3(.60,.20,.86)));
        }
        return free;
      }
      float nearBy(vec2 p){ vec2 q=abs(p); return 1.-smoothstep(985.,1015.,max(q.x,q.y)); }
      vec4 seenAt(vec3 p,vec3 n){
        float open=mix(1.,texture2D(skyOver,p.xz/${NEAR.toFixed(1)}+.5).r,nearBy(p.xz));
        // Higher up there is more of it.
        open=mix(open,1.,LIES==1?0.:LIES==2?.45:smoothstep(0.,9.,vHome.y));
        return vec4(0.,.5*open,0.,open);
      }
      float farSun(vec3 p){
        float over=texture2D(hillOver,p.xz/${FAR.toFixed(1)}+.5).r;
        float close_=texture2D(sunOver,p.xz/${NEAR.toFixed(1)}+.5).r;
        // Trees and walls stand out of the shade that lies on the ground, not out of that of the hills.
        return mix(over,LIES==1?close_:max(close_,over*(LIES==2?.85:smoothstep(.5,5.,vHome.y))),nearBy(p.xz));
      }`,
    far: `{
      vec3 box_=vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w; vec2 rim=abs(box_.xy-.5);
      lit=mix(farSun(vSite),lit,1.-smoothstep(.455,.495,max(rim.x,rim.y)));
      if(carCount>1) lit*=carsShade(vSite);
    }`,
  };
  return { maps, uniforms, lie, field, cars, dispose: () => Object.values(maps).forEach((map) => map.dispose()) };
}
export type Survey = ReturnType<typeof survey>;

export type GroundMaps = Record<"ground" | "hills" | "road" | "normal" | "verge", THREE.Texture>;

/** What the ground looks like anywhere: the photograph from the air, with what the eye sees from close by worked into it. */
const COUNTRY = `
  #ifdef RAIN
    const bool rainy=true;
  #else
    const bool rainy=false;
  #endif
  uniform sampler2D aerial,ranges,turf,stones,dents;
  uniform float stopLight[${CARS}];
  float bumpy=.6, gloss=0.;
  // Rain darkens the ground and lies on it, deepest in its hollows. \`hard\` is how little of it soaks away.
  void soak(vec2 p,float hard,inout vec3 c,inout float rough){
    #ifdef RAIN
      vec4 a=texture2D(noiseMap,p*.043), b=texture2D(noiseMap,p*.29+a.rg*.3);
      float lies=a.r*.62+a.g*.30+b.r*.16, pool=smoothstep(.545,.635,lies)*hard;
      c*=mix(mix(.62,.50,hard),.36,pool);
      rough=mix(rough,mix(.34,.05,pool),hard*.9);
      gloss=hard*mix(.50+.28*b.g,1.,pool);
      bumpy*=mix(1.,mix(.5,.03,pool),hard);
    #endif
  }
  // What covers the ground is known to the metre. Taken from a few metres at once, its borders are no staircase.
  vec4 coverAt(vec2 p,vec2 stray){
    vec2 wide=max(abs(dFdx(p)),abs(dFdy(p)));
    return textureLod(cover,(p+stray)/${NEAR.toFixed(1)}+.5,max(1.6,log2(max(wide.x,wide.y)+.001)));
  }
  vec2 turned(vec2 p,float a){ return mat2(cos(a),sin(a),-sin(a),cos(a))*p; }
  vec4 stonesAt(vec2 p){
    float pick=smoothstep(.42,.58,texture2D(noiseMap,p*.013).r);
    return mix(texture2D(stones,p*.2),texture2D(stones,turned(p,1.1)*.187+.37),pick);
  }
  vec3 dentsAt(vec2 p){
    float pick=smoothstep(.42,.58,texture2D(noiseMap,p*.013).r);
    vec3 a=texture2D(dents,p*.2).xyz*2.-1., b=texture2D(dents,turned(p,1.1)*.187+.37).xyz*2.-1.;
    b.xy=turned(b.xy,-1.1);
    return mix(a,b,pick);
  }
  float cracksAt(vec2 p,float scale,float width){
    float c=texture2D(noiseMap,p*scale+(texture2D(noiseMap,p*.11).rg-.5)*.075).a;
    return 1.-smoothstep(width,width+fwidth(c)+.013,c);
  }
  ${GROUND}
  vec3 countryAt(vec2 p,out float rough){
    float inside=nearBy(p), away=length(vViewPosition);
    vec4 broad=texture2D(noiseMap,p*.0085), mid=texture2D(noiseMap,p*.063+broad.rg*.2), fine=texture2D(noiseMap,p*1.9);
    vec3 c=texture2D(ranges,p.yx/${FAR.toFixed(1)}+.5).rgb;
    if(inside>0.) c=mix(c,texture2D(aerial,p.yx/${NEAR.toFixed(1)}+.5).rgb,inside);
    vec4 on=coverAt(p,(fine.rg-.5)*1.2+(mid.rg-.5)*2.5)*inside; float grass=1.-clamp(on.r+on.g+on.b,0.,1.);
    // The cars and trucks of the day of the photograph, and their shadows, stay out of what is paved.
    if(on.b>.05){ vec2 q=p.yx/${NEAR.toFixed(1)}+.5; vec3 wide_=(textureLod(aerial,q,4.5).rgb+textureLod(aerial,q,6.).rgb)*.5;
      float there=light_(wide_), l=light_(c); vec3 plain=mix(wide_*l/(there+.001),c,.35)*clamp(l,there*.84,there*1.12)/(l+.001); c=mix(c,plain,clamp(on.b*1.6,0.,1.)); }
    c=soil(c,grass*.8,clamp(on.b*1.4,0.,1.));
    float lum=light_(c);
    // From close by, each kind of ground has a grain of its own, as bright on the whole as the photograph.
    float near_=1.-smoothstep(25.,140.,away);
    vec3 mean=textureLod(turf,vec2(.5),12.).rgb, blade=mix(texture2D(turf,p*.31).rgb,texture2D(turf,p*.071+.4).rgb,.35);
    float sward=light_(blade)/light_(mean);
    // Pebbles are only there for who stands on them; further off they would show how they repeat.
    float close_=1.-smoothstep(4.,16.,away);
    float pebble=mix(.5,texture2D(noiseMap,turned(p,.7)*2.9+.3).a,close_), stone=texture2D(noiseMap,turned(p,2.2)*.93).a;
    float grit=(.72+.5*smoothstep(.05,.7,pebble))*(.84+.3*smoothstep(.08,.6,stone))*(.78+.44*fine.r);
    vec4 tar=stonesAt(p); float tarMean=light_(textureLod(stones,vec2(.5),12.).rgb);
    float grain=grass*mix(1.,sward,.85)+on.r*mix(1.,mix(grit,sward,.35),.62)+on.g*grit+on.b*mix(1.,light_(tar.rgb)/tarMean,.38)*(.86+.28*fine.g);
    c*=mix(1.,grain,near_*.9)*(.86+.28*mid.r);
    c=mix(c,mix(c,vec3(.30,.245,.175)*(.6+.8*lum),.45),on.g);
    c*=mix(1.,mix(.55,1.1,broad.g),on.r*.25);
    // Cracks and seams in what is paved.
    c*=1.-.32*on.b*cracksAt(p,.055,.010)*near_*smoothstep(.45,.62,broad.g+.15*mid.r);
    bumpy=mix(1.,.8,on.b); rough=mix(.96,.86,on.b);
    return c;
  }
  // The dark under a car, and the red its lamps throw on the road.
  vec3 underCar(vec3 light,vec3 color){
    for(int i=0;i<carCount;i++){
      vec3 at=(carAt[i]*vec4(vSite,1.)).xyz;
      if(abs(at.x)>2.4||abs(at.z)>5.8||abs(at.y)>.6) continue;
      // Less so under one that jumps or has rolled over.
      float over=smoothstep(.4,.9,carAt[i][1].y)*(1.-smoothstep(.25,.6,abs(at.y)));
      vec2 past=max(abs(at.xz+vec2(0.,-.02))-vec2(.66,1.95),0.);
      light*=1.-.84*over*exp(-dot(past,past)*11.);
      vec2 p=vec2(at.x,at.z-2.26); float g=0.;
      for(int s=0;s<2;s++){ float x=p.x-(s==0?-.5:.5), d=p.y*p.y+x*x+.4; g+=max(p.y,0.)*.63/(d*d); }
      light+=color*vec3(.30,.009,.006)*g*over*stopLight[i]*smoothstep(3.4,1.4,p.y)*smoothstep(2.2,1.,abs(p.x));
    }
    return light;
  }
`;
const BUMPS = `{ vec3 dent=dentsAt(vSite.xz); normal=normalize(normal+(viewMatrix*vec4(vec3(dent.x,0.,dent.y)*bumpy*(1.-smoothstep(20.,90.,length(vViewPosition))),0.)).xyz); }`;

/** What is the same for all ground: the dark under the cars and, in the rain, how well it mirrors. The whole picture adds the mirror image itself. */
const FINISH = {
  out: `outgoingLight=underCar(outgoingLight,diffuseColor.rgb);
    #ifdef RAIN
      float level=saturate(dot(geometryViewDir,(viewMatrix*vec4(vSiteNormal,0.)).xyz));
      gloss*=.03+mix(.95,.25,smoothstep(.05,.6,roughnessFactor))*pow(1.-level,4.5);
      // Far off the haze lies over it.
      gloss*=exp(-length(vViewPosition)*.0042);
      outgoingLight-=reflectedLight.indirectSpecular*min(1.,gloss*3.);
    #endif`,
  get mirror() {
    return now().mood === "rain" ? "gloss" : undefined;
  },
};

const CLEAR = 4.4; // m beyond the edge of the road up to which the land lies sunk; a cell further out it has its own height
// The verge covers the slope between, and goes under where both lie level.
const OUTS = [CLEAR + 4, CLEAR + 3.4, CLEAR + 2, VERGE, 3.6, 2.6, 2.05, 1.7, 1.45, 1.2, 0.95, 0.6, 0.25, 0];
const SIDE = OUTS.length;
const LANE = 2 * SIDE + 4; // corners across the road, from one verge to the other

/** The road, its curbs and verges, metre by metre. */
function roadway(circuit: Circuit) {
  const { n, x, z, tx, tz, at, step, curbAt, curbHeight } = circuit;
  const rows = n * 2;
  const places: number[] = [], way: number[] = [], trim: number[] = [], worn: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const i = Math.floor(r / 2) % n, j = at(i + 1), share = (r % 2) / 2;
    const between = (row: ArrayLike<number>) => row[i] + (row[j] - row[i]) * share;
    const [mx, mz] = [between(tx), between(tz)], long = Math.hypot(mx, mz);
    // The middle of a piece of road lies on its curve, not on the chord.
    const bow = share ? ((tx[j] - tx[i]) * -mz + (tz[j] - tz[i]) * mx) * step / 8 : 0;
    const [cx, cz] = [between(x) + (mz / long) * bow, between(z) - (mx / long) * bow];
    const [l, w] = [circuit.edge(1, i, share), circuit.edge(-1, i, share)];
    const across = (k: number): [off: number, out: number, side: 1 | -1] => {
      if (k < SIDE) return [-w - OUTS[k], OUTS[k], -1];
      if (k >= LANE - SIDE) return [l + OUTS[LANE - 1 - k], OUTS[LANE - 1 - k], 1];
      const f = (k - SIDE + 1) / 5;
      return [-w + (l + w) * f, -1, f < 0.5 ? -1 : 1];
    };
    for (let k = 0; k < LANE; k++) {
      const [off, out, side] = across(k);
      const [px, pz] = [cx + (mz / long) * off, cz - (mx / long) * off];
      let y = circuit.roadHeight(i, share, off);
      if (out > 0) {
        const wild = smoothstep(out, 0.9, VERGE);
        y = y * (1 - wild) + circuit.land(px, pz) * wild + curbHeight(side, i, share, out);
      }
      if (k === 0 || k === LANE - 1) y -= 0.15; // tucked into the land
      else if (out > VERGE) y += 0.015;
      places.push(px, y, pz);
      way.push((r * step) / 2, off, l, w);
      const [here, next] = [curbAt(side, i), curbAt(side, j)];
      const flag = (bit: number) => ((here >> bit) & 1) * (1 - share) + ((next >> bit) & 1) * share;
      trim.push(flag(0), flag(1), flag(2));
      const lane = Math.max(0, Math.min(1, (off + w) / (l + w)));
      worn.push(lane);
    }
  }
  const ups = new Float32Array(places.length);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let r = 0; r <= rows; r++)
    for (let k = 0; k < LANE; k++) {
      const v = r * LANE + k;
      const p = (q: number, m: number) => ((q + rows) % rows) * LANE + Math.max(1, Math.min(LANE - 2, m));
      a.set(0, 0, 0); b.set(0, 0, 0);
      const m = Math.max(2, Math.min(LANE - 3, k));
      const [fore, aft, in_, out_] = [p(r + 1, k), p(r - 1, k), p(r, m + 1), p(r, m - 1)];
      for (const [to, s, t] of [[a, fore, aft], [b, in_, out_]] as const) to.set(places[s * 3] - places[t * 3], places[s * 3 + 1] - places[t * 3 + 1], places[s * 3 + 2] - places[t * 3 + 2]);
      a.cross(b).normalize();
      if (a.y < 0) a.negate();
      ups.set([a.x, a.y, a.z], v * 3);
    }
  const attributes = {
    position: new THREE.Float32BufferAttribute(places, 3), normal: new THREE.BufferAttribute(ups, 3),
    way: new THREE.Float32BufferAttribute(way, 4), trim: new THREE.Float32BufferAttribute(trim, 3), lane: new THREE.Float32BufferAttribute(worn, 1),
  };
  const pieces: THREE.BufferGeometry[] = [];
  const LONG = 80; // rows to a piece
  for (let from = 0; from < rows; from += LONG) {
    const index: number[] = [];
    for (let r = from; r < Math.min(rows, from + LONG); r++)
      for (let k = 0; k < LANE - 1; k++) {
        const v = r * LANE + k;
        index.push(v, v + LANE, v + 1, v + 1, v + LANE, v + LANE + 1);
      }
    // Facing up, whichever way round that is.
    const [p, q, s] = index.slice(SIDE * 6, SIDE * 6 + 3).map((v) => [places[v * 3], places[v * 3 + 2]]);
    if ((q[1] - p[1]) * (s[0] - p[0]) - (q[0] - p[0]) * (s[1] - p[1]) < 0) index.reverse();
    pieces.push(pieceOf(attributes, index));
  }
  return pieces;
}

export function terrain(scene: THREE.Object3D, site: Site, circuit: Circuit, { uniforms, lie, cars }: Survey, maps: GroundMaps) {
  const { near, far } = circuit;
  // How far any place is from the road, roughly.
  const CELL = 32, WIDE = NEAR / CELL;
  const away = new Float32Array(WIDE * WIDE).fill(1e9);
  for (let j = 0; j < WIDE; j++) for (let i = 0; i < WIDE; i++) for (let s = 0; s < circuit.n; s += 6) away[j * WIDE + i] = Math.min(away[j * WIDE + i], Math.hypot((i + 0.5) * CELL - NEAR / 2 - circuit.x[s], (j + 0.5) * CELL - NEAR / 2 - circuit.z[s]));
  const cell = (v: number) => Math.max(0, Math.min(WIDE - 1, Math.floor((v + NEAR / 2) / CELL)));
  const outOf = (px: number, pz: number) => {
    const by = circuit.locate(px, pz);
    return by ? Math.abs(by.off) - circuit.edge(by.off, by.station, by.share) : Infinity;
  };
  // Every corner counts where the land meets the edge of the road.
  const rim = new Uint8Array((near.cells + 1) ** 2);
  for (let j = 0; j <= near.cells; j++)
    for (let i = 0; i <= near.cells; i++) {
      const [px, pz] = [(i - near.cells / 2) * near.step, (j - near.cells / 2) * near.step];
      if (away[cell(pz) * WIDE + cell(px)] > 60) continue;
      const out = outOf(px, pz);
      rim[j * (near.cells + 1) + i] = out < CLEAR ? (out > -1.5 ? 2 : 1) : out < CLEAR + 6 ? 2 : 0;
    }
  const rimAt = (px: number, pz: number) => rim[(pz / near.step + near.cells / 2) * (near.cells + 1) + px / near.step + near.cells / 2];
  const worth = (px: number, pz: number) => (rimAt(px, pz) === 2 ? 1e3 : 1 / (1 + Math.max(0, away[cell(pz) * WIDE + cell(px)] - 30) / 45));

  const shared = {
    ...uniforms, ...lie.uniforms,
    aerial: { value: maps.ground }, ranges: { value: maps.hills }, turf: { value: maps.verge }, stones: { value: maps.road }, dents: { value: maps.normal },
    stopLight: cars.stopLight,
  };
  for (const map of [maps.ground, maps.hills]) {
    map.flipY = false;
    map.anisotropy = 8;
  }
  const land = site.sited(new THREE.MeshStandardMaterial({ roughness: 0.95 }), {
    key: "land",
    lies: "ground",
    uniforms: shared,
    head: "uniform sampler2D cover;\n" + COUNTRY,
    color: "float rough_=.95; diffuseColor.rgb=countryAt(vSite.xz,rough_); if(rainy) { vec4 on=coverAt(vSite.xz,vec2(0.))*nearBy(vSite.xz); soak(vSite.xz,clamp(on.b+on.r*.45,0.,1.),diffuseColor.rgb,rough_); }",
    rough: "roughnessFactor=rough_;",
    normal: BUMPS,
    ...FINISH,
  });
  const group = new THREE.Group();
  scene.add(group);
  const lay = (shape: THREE.BufferGeometry, material: THREE.Material, casts = true) => {
    const part = new THREE.Mesh(shape, material);
    part.receiveShadow = true;
    part.castShadow = casts;
    if (casts) part.layers.enable(LAYER.still);
    group.add(part);
  };
  const index = triangles(near, worth, 0.07);
  for (const shape of blocks(near, index, 128, (px, pz, h) => (rimAt(px, pz) && outOf(px, pz) < CLEAR ? circuit.height(px, pz) - SUNK : h), () => true)) lay(shape, land);
  // The hills beyond, which dip under the edge of what is known more finely.
  const deep = (px: number, pz: number, margin: number) => Math.max(Math.abs(px), Math.abs(pz)) < NEAR / 2 - margin;
  const wide = triangles(far, (px, pz) => 1 / Math.max(1, Math.hypot(px, pz) / 900), 1.6);
  for (const shape of blocks(far, wide, 2048, (px, pz, h) => (deep(px, pz, 2) ? h - 14 : h), (px, pz) => !deep(px, pz, 60))) lay(shape, land);

  // How the road is worn, from its right edge to the left and all the way round.
  const { lanes, n, groove } = circuit;
  const wear = new THREE.DataTexture(groove as Uint8Array<ArrayBuffer>, lanes, n, THREE.RedFormat);
  wear.minFilter = wear.magFilter = THREE.LinearFilter;
  wear.wrapT = THREE.RepeatWrapping;
  wear.unpackAlignment = 1;
  wear.needsUpdate = true;
  const { total } = circuit;
  const road = site.sited(new THREE.MeshStandardMaterial({ roughness: 0.8 }), {
    key: "road",
    lies: "ground",
    uniforms: { ...shared, wear: { value: wear } },
    vertexHead: "attribute vec4 way; attribute vec3 trim; attribute float lane; varying vec4 vWay; varying vec3 vTrim; varying float vLane;",
    place: "vWay=way; vTrim=trim; vLane=lane;",
    head: "uniform sampler2D cover,wear; varying vec4 vWay; varying vec3 vTrim; varying float vLane;\n" + COUNTRY + paint(total),
    color: `
      vec2 at=vSite.xz; float along=vWay.x, off=vWay.y, rough_=.95;
      float side=off<0.?-1.:1., out_=off<0.?-off-vWay.w:off-vWay.z;
      vec4 broad=texture2D(noiseMap,at*.021), fine=texture2D(noiseMap,at*.37), speck=texture2D(noiseMap,at*2.7);
      float px=max(fwidth(off),.004), alongPx=max(fwidth(along),.004); if(alongPx>50.) alongPx=.1;
      vec3 land=countryAt(at,rough_); float landRough=rough_;
      // Beside the road the earth is swept bare, except where it is paved.
      float paved=coverAt(at,(broad.rg-.5)*2.).b;
      float bare=(1.-smoothstep(1.2,3.6+(broad.r-.5)*3.,out_+(fine.g-.5)*1.2))*(1.-smoothstep(.3,.7,paved));
      vec3 earth=vec3(.205,.158,.108)*(.72+.6*broad.g)*(.75+.5*fine.r)*(.8+.35*texture2D(noiseMap,turned(at,.7)*2.9+.3).a);
      land=mix(land,earth,bare*.8);

      // The road itself: grey, fine-grained, darker where the cars run and black where they brake.
      vec4 stone=stonesAt(at);
      float worn=texture2D(wear,vec2((vLane*${(lanes - 1).toFixed(1)}+.5)/${lanes.toFixed(1)},along/${total.toFixed(3)})).r*2.-1.;
      vec3 tar=vec3(.158,.153,.148)*(.62+stone.g*3.7)*(.90+.22*broad.r);
      float run=smoothstep(.02,-.42,worn+(fine.r-.5)*.10);
      tar*=1.+.30*clamp(worn,-.2,1.); tar*=mix(vec3(1.),vec3(.60,.60,.62),run);
      // Lengths of rubber along the way the cars go.
      float streak=texture2D(noiseMap,vec2(off*.83,along*.013)).r*.6+texture2D(noiseMap,vec2(off*2.9+.3,along*.021)).g*.4;
      tar*=1.-.30*smoothstep(.52,.74,streak)*(.35+.65*run);
      float web=cracksAt(at,.045,.010)*smoothstep(.50,.62,broad.g);
      tar*=1.-.40*web;
      float seam=1.-smoothstep(.012,.02+px,abs(off-.35-(broad.b-.5)*.05)); tar*=1.-.28*seam;
      float road_=1.-smoothstep(.10-px*.5,.16+px*.5,out_-(fine.g-.5)*.04);
      // Crumbs of rubber and dust gather off the line, next to the edge.
      tar=mix(tar,vec3(.20,.165,.125)*(.7+.6*speck.b),smoothstep(-1.7,.1,out_+(broad.r-.5)*1.4)*.30*(1.-run));
      vec3 c=mix(land,tar,road_);
      float dull=mix(landRough,mix(.84,.62,run)+(speck.g-.5)*.12,road_);
      bumpy=mix(bumpy,.55-.2*run,road_);

      // Concrete the curbs are cast in, the painted runoff, and the curbs with their blocks of red and white.
      float ends=smoothstep(.02,.12,max(vTrim.x,vTrim.y)), top=smoothstep(.45,.55,vTrim.x);
      vec3 cement=vec3(.36,.345,.315)*(.72+.5*broad.g)*(.72+.45*fine.r+.15*speck.b);
      float slab=ends*band(out_,.05,1.72,px); c=mix(c,cement,slab); dull=mix(dull,.9,slab);
      float wash=smoothstep(.45,.55,vTrim.z)*band(out_,.08,2.9+(fine.g-.5)*.3,px)*(1.-ends*step(out_,1.2));
      float chipped=smoothstep(.16,.44,stone.g*2.1+fine.r*.40+speck.g*.2);
      c=mix(c,vec3(.055,.20,.165)*(.8+.4*broad.r),wash*mix(.72,1.,chipped)*.9); dull=mix(dull,.8,wash);
      float block=smoothstep(-.5,.5,(abs(fract(along/2.+.25)-.5)-.25)*2./alongPx); block=mix(block,.5,smoothstep(.5,2.,alongPx));
      vec3 blocks=mix(vec3(.63,.61,.57),vec3(.46,.030,.022),block);
      float curb=top*band(out_,.10,1.12,px);
      float scuff=smoothstep(.46,.78,texture2D(noiseMap,vec2(out_*.9,along*.05)).r+.2*fine.r);
      blocks*=(.80+.3*broad.g)*mix(1.,.45,scuff*.75);
      c=mix(c,blocks,curb*mix(.86,1.,chipped)); dull=mix(dull,.62,curb);
      float hump=smoothstep(.45,.55,vTrim.y)*band(out_,1.0,2.0,px);
      c=mix(c,vec3(.62,.40,.045)*(.8+.35*broad.g)*mix(1.,.5,scuff*.6),hump); dull=mix(dull,.6,hump);
      bumpy=mix(bumpy,.35,max(slab,max(curb,hump)));

      // White lines: along both edges, across the road, and the boxes of the grid.
      float line=band(out_,-.13,-.01,px)*(1.-.55*run);
      line=max(line,across(along,off,out_,alongPx,px));
      float flakes=smoothstep(.14,.40,stone.g*2.3+fine.r*.36+speck.g*.2-run*.22);
      c=mix(c,vec3(.62,.615,.59)*(.72+.3*broad.g),line*flakes*.95); dull=mix(dull,.7,line*flakes);
      diffuseColor.rgb=c;
      if(rainy) soak(at,mix(clamp(paved+.35*bare,0.,1.),1.,max(road_,max(slab,max(curb,hump)))),diffuseColor.rgb,dull);`,
    rough: "roughnessFactor=clamp(dull,.05,1.);",
    normal: BUMPS,
    ...FINISH,
  });
  for (const shape of roadway(circuit)) lay(shape, road, false);
  return { wear, count: index.length / 3 };
}

/** Lines across the road, in metres round the lap, and the places on the grid. */
const ACROSS = [22, 39, 2848, 3512];
const paint = (total: number) => `
  float band(float v,float from,float to,float soft){ return smoothstep(from-soft*.5,from+soft*.5,v)*(1.-smoothstep(to-soft*.5,to+soft*.5,v)); }
  float across(float s,float off,float out_,float px,float pxOff){
    float on=1.-smoothstep(-.05,.05,out_), all=0.;
    // The start line, a chequered band.
    if(s<4.||s>3500.){
      float d=s<100.?s:s-${total.toFixed(3)};
      float check=step(.5,fract(floor(off/.5)*.5+floor(d/.5)*.5+.25));
      all=max(all,band(d,-.75,.75,px)*check);
      all=max(all,max(band(d,-1.0,-.85,px),band(d,.85,1.0,px)));
    }
    ${ACROSS.map((at) => `all=max(all,band(s,${(at - 0.1).toFixed(2)},${(at + 0.1).toFixed(2)},px)*.8);`).join("\n    ")}
    // Two to a row, the right one half a row behind.
    float back=${total.toFixed(3)}-s-7.;
    if(back>0.&&back<232.){
      for(int k=0;k<2;k++){
        float mid=k==0?2.4:-2.4, b=back-(k==0?0.:8.), row=mod(b,16.);
        float in_=step(0.,b);
        float x=abs(off-mid);
        all=max(all,in_*band(row,3.4,3.55,px)*(1.-smoothstep(1.15-pxOff,1.15+pxOff,x)));
        all=max(all,in_*band(row,3.4,4.5,px)*band(x,1.03,1.15,pxOff));
      }
    }
    return all*on;
  }
`;
