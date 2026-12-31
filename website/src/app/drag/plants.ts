import * as THREE from "three";
import { mesh, PI } from "./geometry";
import { LAYER, SUN, type Site } from "./light";

// Trees, bushes and grass: pictures taken from four sides of the sun by scripts/drag_scenery/plants.py, on cards that
// turn to the eye.

/**
 * The ground they stand on, as shader code: `landAt(vec2)` is its height, and `grownAt(vec2)` how high grass grows and
 * how bare it is. With `tint` the grass takes the colour of the ground, `groundAt(vec2)`, and `trees` changes theirs.
 * `sunk` is the share of a tree that is hidden in the ground.
 */
export type Lie = { head: string; uniforms?: Record<string, THREE.IUniform>; tint?: { trees: string; grass: string }; sunk?: number };
export type Caster = { x: number; y: number; z: number; size: number; kind: number };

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

export function randomSource(state: number) {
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

const outOfLight = `
  float leafLight=mix(.30,1.,lit);
  vec3 leafShade=mix(vec3(.80,.94,1.22),vec3(1.),lit);`;

/** Trees and bushes at `spots` (x, z, size, luck), of the `kinds` in the sheet, and the shadows of those in `cast`. */
export function grove(scene: THREE.Object3D, site: Site, lie: Lie, sheet: THREE.Texture, spots: number[], kinds: number[], cast: Caster[]) {
  const trees = leafy(new THREE.MeshStandardMaterial({ roughness: 1 }));
  sheet.anisotropy = 4;
  site.sited(trees, {
    key: "trees",
    cars: false,
    lies: "plant",
    uniforms: { plants: { value: sheet }, ...lie.uniforms },
    vertexHead: "uniform float clock; varying float vTone;\n" + lie.head + FACE,
    facing: "objectNormal=vec3(0.,1.,0.);",
    place: `
      vec3 foot=vec3(spot.x,landAt(spot.xy),spot.y);
      picture(foot+vec3(0.,spot.z*.5,0.));
      vec2 away=normalize(foot.xz-cameraPosition.xz);
      // Leaning over gently, each in its own time.
      float gust=sin(clock*.9+spot.x*.13+spot.y*.09)+.5*sin(clock*2.3+spot.w*40.);
      float bend=(kind>3.5?.022:.007)*gust*uv.y*uv.y;
      transformed=foot+vec3(-away.y,0.,away.x)*(position.x+bend)*spot.z+vec3(0.,position.y*spot.z-${(lie.sunk ?? 0.02).toFixed(3)}*spot.z,0.);
      vTone=spot.w;`,
    // Past its own shadow card.
    shaded: `worldPosition.xyz+=vec3(${SUN.toArray().map((n) => n.toFixed(4)).join()})*(spot.z*.62+.3);`,
    head: "varying float vTone;\n" + MIX(4, 6),
    color: "vec4 leaf=plant(); diffuseColor=vec4(leaf.rgb,smoothstep(.12,.62,leaf.a));",
    light: outOfLight,
    out: `outgoingLight=diffuseColor.rgb*2.*leafLight*leafShade*mix(vec3(.80,.88,.84),vec3(1.16,1.08,.94),vTone);${lie.tint?.trees ?? ""}`,
  });
  const wood = mesh(scene, instanced(spots, kinds), trees);
  wood.frustumCulled = false;
  wood.receiveShadow = true;
  // What throws their shadows: cards that face the sun, and that only the sun sees.
  const shadows = cast.map(({ x, y, z, size, kind }) => {
    const shade = new THREE.PlaneGeometry(size, size).translate(0, size * (0.5 - (lie.sunk ?? 0.02)), 0).rotateY(Math.atan2(SUN.x, SUN.z)).translate(x, y, z);
    const uv = shade.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (0.004 + uv.getX(i) * 0.992) / 4, (5 - kind + 0.004 + uv.getY(i) * 0.992) / 6);
    return shade;
  });
  // In stretches, so that the sun only draws the ones near by.
  const dark = new THREE.MeshBasicMaterial({ map: sheet, alphaTest: 0.45, side: THREE.DoubleSide });
  const stretches = new Map<string, THREE.BufferGeometry[]>();
  shadows.forEach((shade, i) => {
    const key = [cast[i].x, cast[i].z].map((p) => Math.floor(p / 120)).join();
    if (!stretches.has(key)) stretches.set(key, []);
    stretches.get(key)!.push(shade);
  });
  for (const near of stretches.values()) {
    const caster = mesh(scene, mergeAll(near), dark);
    caster.castShadow = true;
    caster.layers.set(LAYER.trees);
  }
  shadows.forEach((shade) => shade.dispose());

  return wood;
}

/** Grass, in a field that travels with the eye: `count` tufts, `reach` metres each way, and none closer than the share `inner` of that. */
export function meadow(scene: THREE.Object3D, site: Site, lie: Lie, sheet: THREE.Texture, count: number, reach: number, tall: number, inner: number, seed: number) {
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
    lies: "plant",
    uniforms: { plants: { value: sheet }, ...lie.uniforms },
    vertexHead: "uniform float clock; uniform sampler2D noiseMap; varying float vTone; varying vec3 vGround;\n" + lie.head + FACE,
    facing: "objectNormal=vec3(0.,1.,0.);",
    place: `
      const float REACH=${reach.toFixed(1)};
      vec2 p=cameraPosition.xz+mod(spot.xy-cameraPosition.xz,2.*REACH)-REACH;
      p=cameraPosition.xz+mod(p-cameraPosition.xz+REACH,2.*REACH)-REACH;
      float gone=length(p-cameraPosition.xz)/REACH;
      vec4 broad=textureLod(noiseMap,p*.0085,0.), mid=textureLod(noiseMap,p*.063,0.);
      vec2 grown=grownAt(p);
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
      vTone=mid.g*.55+spot.w*.45;
      ${lie.tint ? "vGround=groundAt(p);" : ""}`,
    head: "varying float vTone; varying vec3 vGround;\n" + MIX(4, 4),
    color: "vec4 leaf=plant(); diffuseColor=vec4(leaf.rgb,smoothstep(.10,.55,leaf.a));",
    light: outOfLight,
    out: "outgoingLight=diffuseColor.rgb*2.*leafLight*leafShade*mix(vec3(.72,.82,.62),vec3(1.22,1.06,.84),vTone)*mix(.55,1.05,vCard.y);" + (lie.tint?.grass ?? ""),
  });
  const grass = mesh(scene, instanced(at, sort), material);
  grass.frustumCulled = false;
  grass.receiveShadow = true;
  return grass;
}

function mergeAll(shapes: THREE.BufferGeometry[]) {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) merged.setAttribute(name, new THREE.Float32BufferAttribute(shapes.flatMap((s) => Array.from(s.attributes[name].array)), size));
  merged.setIndex(shapes.flatMap((s, n) => Array.from(s.index!.array, (i) => i + n * 4)));
  return merged;
}
