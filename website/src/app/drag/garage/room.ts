import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { noiseTile } from "../light";
import { loadModel } from "./car";

// The workshop from scripts/supra_model/room.py, with its light already traced onto it: the floor's and the
// walls' into a picture, the rest into its points. What a surface is made of is drawn here, by its place in the
// room, and it mirrors a view of the room taken from the middle. The headlights add the only light that changes.
const HALF = { x: 7.4, z: 8.2, height: 4.3 };

/** What gives light, and how bright it looks. */
const POWER: Record<string, number> = { lamp: 5.5, led: 4.2, neon: 5, neonb: 4.2, neonc: 3.4, exit: 2.2 };
/** How rough a surface is, how much of a metal, and the pattern it is drawn with. */
const FINISH: Record<string, [rough: number, metal: number, kind?: "FLOOR" | "WALL" | "WOOD" | "PEG" | "CARD" | "DECK" | "ZINC" | "PANE" | "WORN"]> = {
  floor: [0.3, 0, "FLOOR"],
  wall: [0.5, 0, "WALL"],
  line: [0.34, 0, "WORN"],
  deck: [0.55, 0, "DECK"],
  girder: [0.5, 0],
  duct: [0.36, 0.85, "ZINC"],
  metal: [0.34, 0.85, "ZINC"],
  chrome: [0.24, 1],
  alloy: [0.24, 0.9],
  cast: [0.42, 0.75],
  iron: [0.42, 0.7],
  gold: [0.2, 1],
  wood: [0.42, 0, "WOOD"],
  peg: [0.5, 0, "PEG"],
  card: [0.85, 0, "CARD"],
  tape: [0.3, 0],
  tire: [0.62, 0],
  rubber: [0.6, 0],
  black: [0.32, 0],
  dark: [0.34, 0],
  print: [0.05, 0],
  pane: [0.35, 0, "PANE"],
  white: [0.35, 0],
};
const PAINT: (typeof FINISH)[string] = [0.2, 0];

const surface = /* glsl */ `
uniform sampler2D noise;
const vec3 BOX = vec3(${HALF.x.toFixed(2)}, ${HALF.height.toFixed(2)}, ${HALF.z.toFixed(2)});

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
/** How much of a line of this half width shows at this distance from its middle. */
float stroke(float off, float half_) { float w = fwidth(off) * .75 + 1e-5; return smoothstep(half_ + w, half_ - w, abs(off)) * min(1., half_ / w * 1.6 + .0); }

/** Polished concrete with saw cuts, the marks of tires on their way in, and what has dripped on it. */
vec3 concrete(vec2 p, vec3 tone, out float rough, out vec2 bump) {
  vec4 wide = texture2D(noise, p * .047), mid = texture2D(noise, p * .21 + .3), fine = texture2D(noise, p * 1.7);
  float cloud = wide.r * .55 + mid.r * .45, vein = mid.g * .6 + fine.r * .4;
  vec3 look = tone * (.62 + .78 * cloud) * (.86 + .28 * vein) * mix(vec3(1.03, 1., .95), vec3(.95, 1., 1.05), wide.g);
  float grit = texture2D(noise, p * 6.3).b;
  look *= 1. + (grit - .5) * .16;
  look = mix(look, tone * 1.5, smoothstep(.93, .98, texture2D(noise, p * 3.1).b) * .3);
  rough = .15 + .26 * smoothstep(.36, .68, mid.g * .55 + wide.r * .45) + .06 * (grit - .5);
  bump = (vec2(fine.r, fine.g) - .5) * .011 + (vec2(mid.g, mid.r) - .5) * .008;
  // hairline cracks
  float web = texture2D(noise, p * .06 + (mid.rg - .5) * .02).a;
  float crack = smoothstep(.034, .0, web) * smoothstep(.5, .62, wide.g);
  look *= 1. - .45 * crack;
  // saw cuts
  vec2 cut = abs(fract(p / vec2(3.7, 4.1) + .5) - .5) * vec2(3.7, 4.1);
  float joint = max(stroke(cut.x, .0035), stroke(cut.y, .0035)), near = min(cut.x, cut.y);
  look *= 1. - .8 * joint;
  look *= 1. - .12 * exp(-near * 26.);
  rough = mix(rough, .8, joint);
  // two dark tracks from the door to where the car stands
  float sway = .05 * sin(p.y * .9) * smoothstep(2., 6., p.y);
  float tread = abs(abs(p.x + sway) - .755);
  float marks = smoothstep(.125, .07, tread) * smoothstep(-2.4, -1., p.y) * (.45 + .55 * smoothstep(.35, .6, texture2D(noise, vec2(p.x * 2.6, p.y * .13)).r));
  look *= 1. - .34 * marks * (.75 + .25 * stroke(abs(tread - .04) - .012, .008));
  rough += .12 * marks;
  // oil under the engine stand, the hoist and the cans
  vec2 drip = vec2(1e3);
  float oil = 0.;
  vec3 spots[5] = vec3[5](vec3(-4.75, -6.4, .34), vec3(-4.35, -6.75, .16), vec3(6.05, 5.3, .22), vec3(4.6, -7.1, .3), vec3(.25, -1.35, .13));
  for (int i = 0; i < 5; i++) {
    float d = length(p - spots[i].xy) + (mid.r - .5) * .5 + (fine.r - .5) * .16;
    oil = max(oil, smoothstep(spots[i].z, spots[i].z - .16, d));
  }
  look *= 1. - .62 * oil;
  rough = mix(rough, .12, oil * .8);
  return look;
}
`;

const beams = /* glsl */ `
uniform float beam;
uniform vec3 lamp;
vec3 headlights(vec3 p, vec3 n) {
  float light = 0.;
  for (int i = 0; i < 2; i++) {
    vec3 way = p - vec3(i == 0 ? -lamp.x : lamp.x, lamp.yz);
    float far = length(way);
    way /= far;
    vec2 off = vec2(way.x * .55, way.y + .035) / max(-way.z, .001);
    light += step(way.z, 0.) * exp(-dot(off, off) * 26.) / (1. + .055 * far * far) * mix(.35, 1., clamp(-dot(way, n) * 1.4, 0., 1.));
  }
  return vec3(1., .9, .72) * light * beam;
}
`;

const vertexShader = /* glsl */ `
attribute vec4 color;
varying vec3 vRoom, vGiven;
centroid varying vec3 vFace; // thin rounded edges would glitter otherwise
varying vec2 vPlace;
void main() {
  vec4 at = modelMatrix * vec4(position, 1.);
  vRoom = at.xyz;
  vFace = normalize(normal);
  vGiven = color.rgb;
  vPlace = vec2(uv.x, 1. - uv.y); // the packer turns them over
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

const fragmentShader = /* glsl */ `
uniform vec3 tone;
uniform float rough, metal, ready;
uniform samplerCube around;
uniform sampler2D light;
varying vec3 vRoom, vGiven;
centroid varying vec3 vFace;
varying vec2 vPlace;
${surface}
${beams}
/** What this point mirrors, from the view of the room taken a metre above its middle. */
vec3 mirrored(vec3 p, vec3 d, float blur) {
  vec3 reach = max((BOX - p) / d, (vec3(-BOX.x, 0., -BOX.z) - p) / d);
  vec3 to = p + d * min(min(reach.x, reach.y), reach.z) - vec3(0., 1., 0.);
  return min(textureLod(around, to, sqrt(blur) * 7.2).rgb, vec3(7.));
}
void main() {
  vec3 n = normalize(vFace), sight = normalize(vRoom - cameraPosition);
  float off = dot(n, sight);
  n = off > .4 ? -n : normalize(n - sight * max(0., off + .02)); // round edges just past the outline
  vec3 look = tone, traced = vGiven * vGiven, glow = vec3(0.);
  // A bend smaller than a pixel mirrors all it sweeps over at once.
  vec3 across_ = dFdx(n), down_ = dFdy(n);
  float bend = dot(across_, across_) + dot(down_, down_);
  float gloss = sqrt(min(1., rough * rough + min(.5, 1.4 * bend))), hollow = 1.;
  #if defined(FLOOR) || defined(WALL)
    traced = texture2D(light, vPlace).rgb;
    traced *= traced * 2.25;
  #endif
  #ifdef FLOOR
    vec2 bump;
    look = concrete(vRoom.xz, tone, gloss, bump);
  #endif
  #ifdef WALL
  {
    // Concrete block, painted: dark below, the stripes, light above.
    bool side = abs(n.x) > .5;
    vec2 p = vec2(side ? vRoom.z : vRoom.x, vRoom.y);
    vec2 cell = vec2(p.x / .4 + .5 * mod(floor(p.y / .2), 2.), p.y / .2), id = floor(cell), f = fract(cell) - .5;
    vec2 edge = (.5 - abs(f)) * vec2(.4, .2);
    float px = fwidth(p.y) + fwidth(p.x), detail = 1. - smoothstep(.004, .022, px);
    float joint = min(edge.x, edge.y), deep = 1. - smoothstep(.0035, .0095, joint);
    vec4 wide = texture2D(noise, p * .09 + .1), mid = texture2D(noise, p * .7), fine = texture2D(noise, p * 4.6);
    float pits = smoothstep(.40, .30, fine.r) * .8;
    vec2 tilt = (vec2(hash(id), hash(id + 7.)) - .5) * .07 + (fine.rg - .5) * .34 * detail;
    float slope = smoothstep(.001, .005, joint) * (1. - smoothstep(.006, .012, joint)) * detail;
    tilt += (edge.x < edge.y ? vec2(sign(f.x), 0.) : vec2(0., sign(f.y))) * slope * .85;
    hollow = 1. - (.42 * deep + .3 * pits * detail) * (.35 + .65 * detail);
    float y = p.y + (mid.r - .5) * .004, w = fwidth(p.y) * .7 + .0008;
    #define BAND(a, b) (smoothstep(a - w, a + w, y) * (1. - smoothstep(b - w, b + w, y)))
    float worn = smoothstep(.76, .82, mid.g + .2 * fine.r) * .5;
    vec3 upper = tone * (.92 + .16 * wide.r), lower = vec3(.050, .053, .060) * (.8 + .5 * wide.g);
    look = mix(lower, upper, smoothstep(1.08 - w, 1.08 + w, y));
    look = mix(look, vec3(.40, .018, .010), BAND(1.10, 1.24) * (1. - worn));
    look = mix(look, vec3(.62, .125, .012), BAND(1.27, 1.41) * (1. - worn));
    look = mix(look, vec3(.72, .37, .030), BAND(1.44, 1.58) * (1. - worn));
    look *= .95 + .10 * hash(id + 3.);
    // splashes low down, soot high up, and streaks
    float streak = texture2D(noise, vec2(p.x * 1.3, p.y * .05)).r;
    look *= 1. - .35 * smoothstep(.42, .0, p.y) * (.5 + wide.r) - .10 * smoothstep(.5, .72, streak) - .18 * smoothstep(3.2, 4.3, p.y);
    look = mix(look, look.ggg * 1.2 + .012, .5 * smoothstep(.985, .999, mid.b) * step(p.y, 1.6));
    gloss = mix(.32, .62, step(1.6, p.y)) + .2 * deep + .12 * (mid.g - .5);
    vec3 across = side ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
    n = normalize(n + (across * tilt.x + vec3(0., 1., 0.) * tilt.y) * .12);
    traced *= 1. + .95 * tilt.y;
  }
  #endif
  #ifdef DECK
  {
    float rib = abs(fract(vRoom.x / .19) - .5) * 2., crisp = 1. - smoothstep(.1, .5, fwidth(vRoom.x / .19));
    float slope = (smoothstep(.36, .42, rib) - smoothstep(.56, .62, rib)) * sign(fract(vRoom.x / .19) - .5) * crisp;
    n = normalize(n + vec3(slope * .9, 0., 0.));
    look *= mix(1., mix(.45, 1.15, smoothstep(.45, .6, rib)), crisp) * (.85 + .3 * texture2D(noise, vRoom.xz * .13).r);
    look *= 1. - .5 * stroke(abs(fract(vRoom.z / 3.) - .5) * 3., .006);
  }
  #endif
  #ifdef WOOD
  {
    // Strips glued side by side, with the grain along them.
    vec2 p = abs(n.y) > .5 ? vRoom.zx : abs(n.x) > .5 ? vRoom.zy : vRoom.xy;
    float strip = p.y / .043, k = floor(strip);
    float run = p.x + hash(vec2(k, 1.)) * 7., board = floor(run / .62);
    vec4 grain = texture2D(noise, vec2(run * .35, p.y * 5. + hash(vec2(k, board)) * .7)), hair = texture2D(noise, vec2(run * 1.6, p.y * 31.));
    look *= (.62 + .5 * hash(vec2(k, board + 5.))) * (.62 + .75 * grain.r) * (.86 + .28 * hair.r);
    look = mix(look, look * vec3(1.15, .94, .8), hash(vec2(board, k + 2.)));
    look *= 1. - .4 * max(stroke(abs(fract(strip) - .5) * .043 - .0215, .0008), stroke(abs(fract(run / .62) - .5) * .62 - .31, .0008));
    float stain = texture2D(noise, p * .8 + .2).g;
    look *= 1. - .45 * smoothstep(.54, .72, stain);
    gloss += .2 * (grain.g - .4) + .15 * smoothstep(.5, .7, stain);
  }
  #endif
  #ifdef PEG
  {
    vec2 f = (fract(vRoom.zy / .0254) - .5) * .0254;
    float size = fwidth(vRoom.z) + fwidth(vRoom.y);
    look *= 1. - .85 * mix(smoothstep(.0034, .0026, length(f)), .045, smoothstep(.003, .012, size)) * step(.5, abs(n.x));
  }
  #endif
  #ifdef CARD
  {
    vec2 p = abs(n.y) > .5 ? vRoom.xz : abs(n.x) > .5 ? vRoom.zy : vRoom.xy;
    look *= .80 + .4 * texture2D(noise, p * .9).r;
    look *= 1. + .05 * sin(p.x * 900.) * (1. - smoothstep(.001, .003, fwidth(p.x)));
    look *= .82 + .36 * hash(floor(vec2(vRoom.z * 2.3, vRoom.y * 2.)));
  }
  #endif
  #ifdef ZINC
  {
    vec2 p = abs(n.y) > .5 ? vRoom.xz : abs(n.x) > .5 ? vRoom.zy : vRoom.xy;
    vec4 leaf = texture2D(noise, p * .6);
    look *= .86 + .22 * leaf.r;
    gloss += .08 * (leaf.g - .45);
  }
  #endif
  #ifdef WORN
  {
    vec4 rub = texture2D(noise, vRoom.xz * .9), fine = texture2D(noise, vRoom.xz * 5.);
    float gone = smoothstep(.60, .72, rub.r * .6 + fine.r * .4 + .06 * smoothstep(-.2, .1, .13 - abs(abs(vRoom.x) - .755)));
    look = mix(look * (.8 + .35 * rub.g), vec3(.15), gone * .8);
    gloss += .1 * rub.g;
  }
  #endif
  #ifdef PANE
  {
    // Frosted glass with the last light behind it, and the trees across the yard.
    float up = abs(n.x) > .5 ? 1. : clamp(vRoom.y / 3.25, 0., 1.), along = abs(n.x) > .5 ? vRoom.z : vRoom.x;
    float soft = texture2D(noise, vec2(along * .055, .3)).r + .35 * texture2D(noise, vec2(along * .21, .7)).r;
    vec3 low = vec3(1.55, .66, .22), high = vec3(.34, .40, .52);
    vec3 sky = mix(low, mix(vec3(1.02, .60, .38), high, smoothstep(.5, 1.05, up)), smoothstep(.16, .62, up));
    if (abs(n.x) > .5) sky = mix(vec3(.88, .56, .39), high, smoothstep(2.8, 3.9, vRoom.y));
    float trees = smoothstep(-.09, .09, .27 + .75 * (soft - .68) - up);
    glow = mix(sky, vec3(.10, .085, .075), trees * .9);
    // clouds, blurred by the frosting, and the grain of the frosting itself
    glow *= .72 + .56 * smoothstep(.3, .7, texture2D(noise, vec2(along * .045, vRoom.y * .13)).r);
    glow *= .95 + .10 * texture2D(noise, vec2(along, vRoom.y) * 3.).b;
    look = vec3(.05);
  }
  #endif
  float occluded = clamp(dot(traced, vec3(.33)) * 3.2 + .04, 0., 1.);
  float facing = clamp(-dot(n, sight), 0., 1.), rim = pow(1. - facing, 5.);
  vec3 shine = mix(vec3(.04), look, metal);
  shine += (max(vec3(1. - gloss), shine) - shine) * rim * .8;
  vec3 sheen = min(mirrored(vRoom, reflect(sight, n), gloss), vec3(7. / (1. + 40. * bend))) * shine * occluded * ready;
  #ifdef FLOOR
    sheen *= 0.; // it has a mirror of its own
  #endif
  vec3 falls = traced + headlights(vRoom, n) * 1.;
  gl_FragColor = vec4(look * (1. - metal * .82) * falls * hollow + sheen * hollow + glow, 1.);
}`;

export async function loadRoom() {
  const [model, light] = await Promise.all([loadModel("garage"), new THREE.TextureLoader().loadAsync("/drag/garage-light.webp")]);
  light.flipY = false;
  light.generateMipmaps = true;
  light.minFilter = THREE.LinearMipmapLinearFilter;
  return { model: model.scene, light };
}

export function makeRoom({ model, light }: Awaited<ReturnType<typeof loadRoom>>) {
  const beam = { value: 0 },
    lamp = { value: new THREE.Vector3() },
    ready = { value: 0 },
    around = { value: null as THREE.CubeTexture | null },
    noise = { value: noiseTile() };
  const group = new THREE.Group();
  group.add(model);
  let tone = new THREE.Color();
  model.traverse((item) => {
    if (!(item instanceof THREE.Mesh)) return;
    const { name, color } = item.material as THREE.MeshStandardMaterial;
    item.material.dispose();
    const power = POWER[name];
    if (power) {
      item.material = new THREE.MeshBasicMaterial({ name, color: color.clone().multiplyScalar(power) });
      return;
    }
    const [rough, metal, kind] = FINISH[name] ?? PAINT;
    if (name === "floor") tone = color.clone();
    item.material = new THREE.ShaderMaterial({
      name,
      uniforms: { tone: { value: color.clone() }, rough: { value: rough }, metal: { value: metal }, light: { value: light }, beam, lamp, ready, around, noise },
      defines: kind ? { [kind]: 1 } : {},
      side: THREE.DoubleSide,
      vertexShader,
      fragmentShader,
    });
  });

  // What the floor mirrors, as sharp as its polish is at that place.
  const size = 1024;
  const mirror = new Reflector(new THREE.PlaneGeometry(HALF.x * 2, HALF.z * 2), {
    textureWidth: size,
    textureHeight: size,
    clipBias: 0.001,
    multisample: 2,
    shader: {
      name: "Floor",
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, noise: { value: null }, tone: { value: null } },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vAt; varying vec3 vWay, vRoom;
        void main() {
          vAt = textureMatrix * vec4(position, 1.);
          vec4 world = modelMatrix * vec4(position, 1.);
          vRoom = world.xyz;
          vWay = cameraPosition - world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec3 tone;
        varying vec4 vAt; varying vec3 vWay, vRoom;
        ${surface}
        void main() {
          float rough; vec2 bump;
          concrete(vRoom.xz, tone, rough, bump);
          float up = normalize(vWay).y;
          float fresnel = .042 + .74 * (1. - rough * .9) * pow(1. - up, 4.6);
          vec2 at = vAt.xy / vAt.w + bump * vec2(1., 1.6);
          float spin = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283, wide = .0022 + .050 * rough * rough;
          vec3 sum = vec3(0.);
          for (int i = 0; i < 16; i++) {
            float r = sqrt((float(i) + .5) / 16.), a = spin + float(i) * 2.4;
            sum += min(texture2D(tDiffuse, at + r * wide * vec2(cos(a), 2.1 * sin(a))).rgb, vec3(3.));
          }
          gl_FragColor = vec4(sum / 16. * fresnel, 1.);
        }`,
    },
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.006;
  mirror.renderOrder = 2;
  const polish = mirror.material as THREE.ShaderMaterial;
  polish.uniforms.noise = noise;
  polish.uniforms.tone = { value: tone };
  Object.assign(polish, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  group.add(mirror);
  return {
    group,
    mirror,
    lamp,
    beam,
    /** Lets everything in the room mirror this view of it. */
    reflect(view: THREE.CubeTexture) {
      around.value = view;
      ready.value = 1;
    },
    dispose() {
      mirror.dispose();
      light.dispose();
      noise.value.dispose();
    },
  };
}
