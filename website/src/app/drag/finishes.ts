import * as THREE from "three";
import type { Car } from "./cars";
import { DENT_HEAD, DENT_LOOK, DENT_MAIN, DENT_SURFACE, dentCorners, dentDefines } from "./dents";
import { onCars } from "./light";
import { pigment, SHEENS } from "./look";

// The car arrives with the light of the track already traced onto every vertex:
// rgb holds what it receives from the sky, the road and its own panels, alpha how
// much open sky it sees. These finishes add the direct sun with a live shadow and
// reflections that find the road at its true distance, shaded by the car itself.

type Rgb = [number, number, number];
export type Finish = {
  color: Rgb;
  rough: number;
  metal?: number;
  coat?: number; // roughness of a clear layer
  grain?: [tiles: number, depth: number, lod?: number];
  lamp?: Rgb;
  glass?: number; // how much of the view behind it is blocked
  uses?: string[];
};

const FINISHES: Record<string, Finish> = {
  paint: { color: [0.8, 0.8, 0.775], rough: 0.42, coat: 0.03, uses: ["PEEL"] },
  flare: { color: [0.021, 0.021, 0.022], rough: 0.4, uses: ["PEBBLE .1"] },
  trim: { color: [0.018, 0.018, 0.019], rough: 0.46, uses: ["PEBBLE .14"] },
  gloss: { color: [0.01, 0.01, 0.012], rough: 0.14 },
  rubber: { color: [0.014, 0.014, 0.014], rough: 0.7 },
  void: { color: [0.004, 0.004, 0.004], rough: 0.95 },
  under: { color: [0.03, 0.029, 0.028], rough: 0.62, metal: 0.3 },
  chrome: { color: [0.8, 0.8, 0.8], rough: 0.1, metal: 1 },
  // Bright plating that keeps some colour of its own, or a flat face turns black against a dark wall.
  emblem: { color: [0.84, 0.84, 0.84], rough: 0.2, metal: 0.55 },
  mirror: { color: [0.8, 0.83, 0.86], rough: 0.02, metal: 1, uses: ["SIDE_MIRROR"] },
  rearview: { color: [0.8, 0.83, 0.86], rough: 0.02, metal: 1, uses: ["REAR_MIRROR"] },
  windshield: { color: [0.012, 0.02, 0.016], rough: 0.02, glass: 0.13 },
  glass: { color: [0.01, 0.013, 0.014], rough: 0.02, glass: 0.36 },
  lens: { color: [0.02, 0.02, 0.02], rough: 0.03, glass: 0.03, uses: ["SHELTERED"] },
  heater: { color: [0.1, 0.045, 0.02], rough: 0.5, glass: 0.55 },
  cover: { color: [0.03, 0.032, 0.034], rough: 0.03, glass: 0.05 }, // smooth clear plastic over a whole lamp
  housing: { color: [0.115, 0.13, 0.145], rough: 0.35 },
  clearlens: { color: [0.62, 0.64, 0.64], rough: 0.05, glass: 0.24, uses: ["RIBS 210."] },
  amber: { color: [0.72, 0.13, 0.006], rough: 0.3, coat: 0.03, lamp: [1, 0.22, 0.01], uses: ["RIBS 190."] },
  redlens: { color: [0.3, 0.004, 0.005], rough: 0.3, coat: 0.03, lamp: [1, 0.018, 0.012], uses: ["RIBS 190."] },
  redpanel: { color: [0.3, 0.004, 0.005], rough: 0.3, coat: 0.03, uses: ["RIBS 190."] },
  reflector: { color: [0.75, 0.75, 0.74], rough: 0.24, metal: 0.9, uses: ["FORWARD"] },
  bowl: { color: [0.75, 0.75, 0.74], rough: 0.24, metal: 0.9, lamp: [1, 0.86, 0.62] }, // lit from inside in the garage
  projector: { color: [0.02, 0.022, 0.025], rough: 0.06, coat: 0.03, lamp: [1, 0.9, 0.72] },
  camgreen: { color: [0.016, 0.026, 0.021], rough: 0.34, coat: 0.2 },
  amberback: { color: [0.7, 0.25, 0.03], rough: 0.35, metal: 0.3 },
  redback: { color: [0.45, 0.01, 0.01], rough: 0.35, metal: 0.3 },
  bulb: { color: [0.9, 0.85, 0.75], rough: 0.12, uses: ["FORWARD"] },
  gold: { color: [0.55, 0.4, 0.16], rough: 0.3, metal: 0.8 },
  decal: { color: [0.12, 0.12, 0.115], rough: 0.45 },
  decalfill: { color: [0.72, 0.71, 0.66], rough: 0.4 },
  plate: { color: [0.86, 0.86, 0.86], rough: 0.42, uses: ["PRINT"] },
  badge: { color: [1, 1, 1], rough: 0.25, coat: 0.05, uses: ["PRINT"] },
  decal2: { color: [1, 1, 1], rough: 0.5, uses: ["PRINT", "BACKLIT .16"] },
  tire: { color: [0.034, 0.034, 0.035], rough: 0.68, grain: [9, 1.6] },
  tirewhite: { color: [0.86, 0.86, 0.83], rough: 0.6 },
  tireyellow: { color: [0.92, 0.54, 0.02], rough: 0.6 },
  machined: { color: [0.9, 0.9, 0.885], rough: 0.26, metal: 1, uses: ["TURNED"] },
  alloy: { color: [0.55, 0.55, 0.54], rough: 0.44, metal: 0.75 },
  groove: { color: [0.012, 0.012, 0.012], rough: 0.4 },
  steel: { color: [0.3, 0.29, 0.28], rough: 0.38, metal: 0.9 },
  // Wheels and brakes that go on instead of the factory ones; their colors are the player's.
  rimcoat: { color: [0.55, 0.55, 0.54], rough: 0.32, metal: 0.75 },
  disc: { color: [0.6, 0.59, 0.57], rough: 0.34, metal: 0.35, lamp: [1, 0.16, 0.02], uses: ["TURNED"] },
  bell: { color: [0.06, 0.06, 0.065], rough: 0.4, metal: 0.5 },
  caliper: { color: [0.6, 0.02, 0.014], rough: 0.34, coat: 0.05 },
  dash: { color: [0.034, 0.034, 0.037], rough: 0.58, grain: [11, 4.2] },
  hard: { color: [0.024, 0.024, 0.026], rough: 0.5, uses: ["PEBBLE .22"] },
  insert: { color: [0.105, 0.105, 0.115], rough: 0.85, grain: [16, 2], uses: ["WEAVE"] },
  leather: { color: [0.045, 0.046, 0.052], rough: 0.46, grain: [7.5, 4.6] },
  rimleather: { color: [0.022, 0.022, 0.025], rough: 0.4, grain: [13, 4] },
  carpet: { color: [0.06, 0.06, 0.068], rough: 1, grain: [24, 5], uses: ["PILE"] },
  headliner: { color: [0.4, 0.385, 0.35], rough: 0.92, grain: [20, 2] },
  pillar: { color: [0.032, 0.032, 0.034], rough: 0.64, uses: ["PEBBLE .3"] },
  stitch: { color: [0.16, 0.16, 0.165], rough: 0.75 },
  piping: { color: [0.42, 0.42, 0.42], rough: 0.62 },
  belt: { color: [0.026, 0.026, 0.028], rough: 0.7, uses: ["WEAVE"] },
  // Under the hood and behind the panels, seen only in the garage.
  cast: { color: [0.46, 0.46, 0.45], rough: 0.5, metal: 0.6, uses: ["PEBBLE .3"] },
  alu: { color: [0.66, 0.66, 0.65], rough: 0.34, metal: 0.9 },
  valve: { color: [0.02, 0.02, 0.021], rough: 0.52, uses: ["PEBBLE .3"] },
  cad: { color: [0.52, 0.42, 0.22], rough: 0.36, metal: 0.8 },
  iron: { color: [0.1, 0.075, 0.06], rough: 0.75, metal: 0.4 },
  shield: { color: [0.42, 0.41, 0.39], rough: 0.42, metal: 0.85 },
  hose: { color: [0.024, 0.024, 0.025], rough: 0.62 },
  lead: { color: [0.075, 0.077, 0.085], rough: 0.52 },
  tank: { color: [0.56, 0.62, 0.42], rough: 0.42 },
  plastic: { color: [0.62, 0.61, 0.54], rough: 0.45 },
  tan: { color: [0.4, 0.31, 0.15], rough: 0.5 },
  green: { color: [0.03, 0.3, 0.14], rough: 0.5 },
  pad: { color: [0.03, 0.03, 0.031], rough: 0.95, uses: ["PILE"] },
  wire: { color: [0.35, 0.02, 0.015], rough: 0.5 },
  red: { color: [0.5, 0.018, 0.014], rough: 0.45 },
  yellow: { color: [0.75, 0.42, 0.02], rough: 0.45 },
  // Aftermarket parts.
  camcover: { color: [0.02, 0.02, 0.021], rough: 0.5, uses: ["PEBBLE .3"] }, // repainted with the cams
  polish: { color: [0.82, 0.82, 0.82], rough: 0.12, metal: 1 },
  silicone: { color: [0.012, 0.07, 0.36], rough: 0.4 },
  anod: { color: [0.42, 0.014, 0.022], rough: 0.26, metal: 0.8 },
  filter: { color: [0.42, 0.02, 0.018], rough: 0.85 },
  titan: { color: [0.4, 0.34, 0.39], rough: 0.24, metal: 0.95 },
  wrap: { color: [0.3, 0.25, 0.17], rough: 0.95, uses: ["WEAVE"] },
  carbon: { color: [0.022, 0.022, 0.024], rough: 0.42, coat: 0.04, uses: ["TWILL"] },
  headlamp: { color: [0.75, 0.76, 0.76], rough: 0.2, metal: 0.5, lamp: [1, 0.93, 0.78], uses: ["BEAM"] },
  needle: { color: [0.95, 0.42, 0.03], rough: 0.4, lamp: [1, 0.3, 0.02] },
};

const vertexHead = `
attribute vec4 color;
varying vec4 vBaked;
varying vec3 vPart, vPartNormal, vCar;
uniform mat4 carAt;
#ifdef PRINT
  uniform vec4 crop;
  varying vec2 vPrint;
#endif
#ifdef REAR_MIRROR
  varying vec2 vPrint;
#endif
void main() {
  vBaked = color;
  vPart = position * length(modelMatrix[0].xyz);
  vPartNormal = normal;
  // Along the car's own axes, whichever way it is headed.
  vCar = (carAt * (modelMatrix * vec4(position, 1.))).xyz;
  #ifdef PRINT
    vPrint = crop.xy + uv * crop.zw;
  #endif
  #ifdef REAR_MIRROR
    vPrint = vec2(uv.x, 1. - uv.y);
  #endif
`;
const dentedHead = vertexHead.replace("void main() {", DENT_HEAD + "void main() {" + DENT_MAIN);

const fragmentHead = `
varying vec4 vBaked;
varying vec3 vPart, vPartNormal, vCar;
uniform highp mat4 modelViewMatrix;
uniform sampler2D grain, shade;
uniform vec3 sunColor, probe;
uniform vec4 shadeArea;
#if defined(PRINT) || defined(REAR_MIRROR)
  varying vec2 vPrint;
  uniform sampler2D print;
#endif
#ifdef SIDE_MIRROR
  uniform sampler2D print;
  uniform mat4 behind;
  uniform vec3 aim[2];
#endif
uniform float seated, aligned, skyShare;
#ifdef GLASS
  uniform float film; // how much of the view behind it is blocked
#endif
#ifdef PEEL
  uniform float flop; // how far the color turns towards the edges
#endif
uniform mat4 carAt; // from the world to the car
vec3 toCar(vec3 v) { return mat3(carAt) * v; }
vec3 toWorld(vec3 v) { return v * mat3(carAt); }
vec3 partGrain(float scale, float lod) {
  vec3 p = vPart * scale, w = abs(normalize(vPartNormal));
  w *= w * w; w /= w.x + w.y + w.z;
  vec2 a = texture2D(grain, p.zy, lod).xy * 2. - 1.;
  vec2 b = texture2D(grain, p.xz, lod).xy * 2. - 1.;
  vec2 c = texture2D(grain, p.xy, lod).xy * 2. - 1.;
  return vec3(w.y * b.x + w.z * c.x, w.x * a.y + w.z * c.y, w.x * a.x + w.y * b.y);
}
#ifdef PEBBLE
  float lump(vec3 c) { return fract(sin(dot(c, vec3(127.1, 311.7, 74.7))) * 43758.5); }
  // Gradient of smooth value noise.
  vec3 pebble(vec3 p) {
    vec3 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
    float a = lump(i), b = lump(i + vec3(1, 0, 0)), c = lump(i + vec3(0, 1, 0)), d = lump(i + vec3(1, 1, 0));
    float e = lump(i + vec3(0, 0, 1)), g = lump(i + vec3(1, 0, 1)), h = lump(i + vec3(0, 1, 1)), k = lump(i + vec3(1));
    return du * vec3(
      mix(mix(b - a, d - c, u.y), mix(g - e, k - h, u.y), u.z),
      mix(mix(c - a, d - b, u.x), mix(h - e, k - g, u.x), u.z),
      mix(mix(e - a, g - b, u.x), mix(h - c, k - d, u.x), u.y));
  }
#endif
vec3 toView(vec3 v) {
  return (modelViewMatrix * vec4(v, 0.)).xyz / length(modelViewMatrix[0].xyz);
}
`;

const reflections = `
vec3 surroundings(vec3 viewDir, vec3 n, float rough, vec3 near, float open) {
  vec3 r = normalize(mix(reflect(-viewDir, n), n, pow4(rough)));
  r = transformDirectionByInverseViewMatrix(r, viewMatrix);
  vec3 dir = r;
  vec3 dim = vec3(1.);
  vec3 own = toCar(r);
  if (own.y < -.002) {
    float reach = max(0., vCar.y) / -own.y;
    vec3 hit = vCar + own * reach;
    dir = normalize(toWorld(hit) - probe);
    vec2 at = (hit.xz - shadeArea.xy) * shadeArea.zw;
    if (all(greaterThan(at, vec2(0.))) && all(lessThan(at, vec2(1.)))) {
      dim = textureLod(shade, at, log2(1. + reach * rough * rough * 160.)).rgb;
      dim *= dim;
    }
    // The traced shadow only holds while the car faces down the strip; elsewhere it is just dark underneath.
    vec2 past = max(abs(hit.xz) - vec2(.75, 2.1), 0.);
    dim = mix(vec3(1. - .8 * exp(-dot(past, past) * 9.)), dim, aligned);
  }
  vec3 far = textureLod(envMap, envMapRotation * dir, roughnessToMip(rough)).rgb * envMapIntensity * dim;
  float seen = computeSpecularOcclusion(saturate(dot(n, viewDir)), open, rough);
  return mix(near, far, seen);
}
`;

const texture = `
#ifdef PEEL
  if (flop > 0.) {
    // Pearl: seen at a slant the paint leans to the next hue and grows lighter.
    float slant = 1. - saturate(abs(dot(normal, normalize(vViewPosition))));
    vec3 next = .6 * mix(diffuseColor.brg, diffuseColor.gbr, .3) + .55 * diffuseColor.rgb;
    diffuseColor.rgb = mix(diffuseColor.rgb, next * 1.2 + .012, flop * smoothstep(.15, .9, slant));
  }
#endif
#ifdef GRAIN
  {
    // Right beside the eye the creases of hide are finer and shallower than from across the cabin.
    float close = 1. - smoothstep(1.5, 4.5, length(fwidth(vPart)) * GRAIN.x * 512.);
    vec3 creases = partGrain(GRAIN.x, GRAIN.z);
    if (close > 0.) creases = mix(creases, .3 * creases + .4 * partGrain(GRAIN.x * 2.9, GRAIN.z), close);
    normal = normalize(normal + faceDirection * toView(creases) * GRAIN.y);
  }
#endif
#ifdef PEBBLE
  {
    // Fine even grain of moulded plastic.
    vec3 p = vPart * 620.;
    float fine = 1. - smoothstep(.25, .9, length(fwidth(p)));
    if (fine > 0.) normal = normalize(normal + toView(pebble(p)) * float(PEBBLE) * fine);
  }
#endif
#ifdef WEAVE
  {
    vec3 p = vPart * 2400.;
    vec3 wave = vec3(sin(p.x), sin(p.y), sin(p.z)) * (1. - smoothstep(.6, 2.2, length(fwidth(p))));
    normal = normalize(normal + toView(wave) * .16);
    diffuseColor.rgb *= 1. + .22 * wave.x * (wave.y + wave.z);
  }
#endif
#ifdef TWILL
  {
    // Carbon cloth under lacquer: strands over two, under two, each row a step along.
    vec2 p = (abs(vPartNormal.y) > .5 ? vPart.xz : abs(vPartNormal.x) > .5 ? vPart.zy : vPart.xy) * 210.;
    float crisp = 1. - smoothstep(.25, .9, length(fwidth(p)));
    vec2 cell = floor(p);
    float over = step(2., mod(cell.x + cell.y, 4.));
    vec2 strand = fract(p) - .5;
    float round_ = over > .5 ? strand.y : strand.x;
    diffuseColor.rgb *= 1. + crisp * (mix(-.5, .9, over) - 2. * round_ * round_);
    normal = normalize(normal + toView(over > .5 ? vec3(0., 0., round_) : vec3(round_, 0., 0.)) * .5 * crisp);
  }
#endif
#ifdef PILE
  {
    vec3 cell = floor(vPart * 900.);
    float tuft = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.5);
    diffuseColor.rgb *= mix(1., .55 + .9 * tuft, 1. - smoothstep(.4, 1.6, length(fwidth(vPart * 900.))));
  }
#endif
#ifdef TURNED
  {
    float ring = length(vPart.xy);
    float lathe = sin(ring * 5200.) + .6 * sin(ring * 1730. + 1.);
    lathe *= 1. - smoothstep(.5, 2.4, fwidth(ring * 5200.));
    normal = normalize(normal + toView(vec3(vPart.xy / max(ring, .001), 0.)) * lathe * .022);
  }
#endif
#ifdef FORWARD
  totalEmissiveRadiance *= step(vCar.z, 0.); // the headlamps only, not the backup lamps
#endif
#ifdef RIBS
  {
    // Moulded prisms behind the smooth face of a lamp, with the bulbs glowing through.
    vec2 cell = vec2(vCar.x, vCar.y * .5) * float(RIBS);
    vec2 prism = sin(cell * 6.2832) * (1. - smoothstep(vec2(.3), vec2(1.1), fwidth(cell)));
    normal = normalize(normal + toView(vec3(prism.x, prism.y, 0.)) * .42);
    diffuseColor.rgb *= 1. + .28 * prism.x + .2 * prism.y;
    float bulbs = 0.;
    for (int i = 0; i < 3; i++) {
      vec2 away = (vCar.xy * vec2(sign(vCar.x), 1.) - vec2(BULBS.x + BULBS.y * float(i), BULBS.z)) / vec2(.055, .05);
      bulbs += exp(-dot(away, away));
    }
    totalEmissiveRadiance *= (.42 + 1.5 * bulbs) * (1. + .45 * prism.x + .3 * prism.y);
  }
#endif
`;

const lighting = `
#if defined(DENTED) && defined(PEEL)
  material.clearcoat *= 1. - bare;
#endif
vec3 traced = vBaked.rgb * vBaked.rgb;
float open = vBaked.a;
#ifdef SPINNING
  {
    // Turning parts carry only their own creases; the arch and road follow from position.
    vec3 up = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
    float inside = smoothstep(.36, .66, vCar.y);
    float room = mix(1. - .85 * inside, 1. - .2 * inside, abs(toCar(up).x));
    vec3 sky = getIBLIrradiance(geometryNormal) * RECIPROCAL_PI + .1;
    open *= room * mix(.72, 1., smoothstep(0., .45, vCar.y));
    traced = sky * open;
  }
#endif
#ifdef SHELTERED
  traced = vec3(.05); open = .1;
#endif
#ifdef PEEL
  // Behind the trim the body's bare inside stays in the dark.
  if (faceDirection < 0.) { traced = vec3(.004); open = 0.; material.clearcoat = 0.; material.diffuseColor *= .02; material.diffuseContribution *= .02; }
#endif
#ifdef SHELL
  if (hurt > .5 && faceDirection < 0.) { traced = vec3(.006); open = 0.; material.specularColor *= .15; }
#endif
#ifdef CABIN
  // Eyes inside the car adapt to its shade.
  traced *= mix(1., 3.4, seated);
  traced = mix(traced, vec3(dot(traced, vec3(.3, .55, .15))) * vec3(1.03, 1., .95), .45 * seated);
#endif
#ifdef ROAMING
  #ifndef CABIN
  {
    // Traced for a car that faces the sunset. Headed elsewhere, other sides of it look at the bright of the sky.
    vec3 way = toCar(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix));
    vec3 here = getIBLIrradiance(geometryNormal), there = getIBLIrradiance((viewMatrix * vec4(way, 0.)).xyz);
    traced *= clamp((here + .05) / (there + .05), .4, 2.5);
  }
  #endif
  // What stands beside a circuit takes some of the sky, and now and then the sun.
  traced *= skyShare;
  open *= mix(1., skyShare, .6);
#endif
#ifdef OUTDOORS
  {
    vec3 facing = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix), place = cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz;
    traced = nowOnCar(traced, place, facing, open);
  }
#endif
IncidentLight directLight;
directLight.direction = directionalLights[SUN].direction;
directLight.color = sunColor;
directLight.visible = true;
#ifdef CABIN
  directLight.color *= .8;
#endif
#ifdef USE_SHADOWMAP
  directLight.color *= getShadow(directionalShadowMap[SUN], directionalLightShadows[SUN].shadowMapSize, directionalLightShadows[SUN].shadowIntensity, directionalLightShadows[SUN].shadowBias, directionalLightShadows[SUN].shadowRadius, vDirectionalShadowCoord[SUN]);
  #ifdef ROAMING
    directLight.color *= getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, 1., directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
  #endif
#endif
RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
vec3 irradiance = traced * PI;
vec3 radiance = surroundings(geometryViewDir, geometryNormal, material.roughness, traced, open);
vec3 clearcoatRadiance = vec3(0.);
#ifdef USE_CLEARCOAT
  clearcoatRadiance = surroundings(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness, traced, open);
#endif
#if defined(TWILL) && defined(OUTDOORS)
  // A whole evening sky in its lacquer would make black cloth look painted blue.
  radiance = vec3(dot(radiance, vec3(.3, .59, .11))) * .45;
  clearcoatRadiance = mix(clearcoatRadiance, vec3(dot(clearcoatRadiance, vec3(.3, .59, .11))), .75) * .6;
#endif
`;

const output = `
#ifdef GLASS
  {
    float bounce = .06 + .94 * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 5.);
    vec3 back = surroundings(geometryViewDir, geometryNormal, .045, vec3(.1), open);
    #ifdef SHELTERED
      // Over the dials it mirrors the dim cabin and the light from the rear window.
      vec3 r = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix);
      back = vec3(.05, .052, .055) * (1. + 2. * smoothstep(-.1, .7, r.y));
    #else
      // From the seat the glass mirrors only the dark dash, with a little film around the sun.
      if (faceDirection < 0.) {
        back = vec3(.03);
        float glare = saturate(dot(-geometryViewDir, directionalLights[SUN].direction));
        totalEmissiveRadiance += sunColor * (.0035 * pow(glare, 9.) + .012 * pow(glare, 90.));
      }
    #endif
    diffuseColor.a = mix(film, 1., bounce);
    outgoingLight = back * bounce + diffuse * traced * film + reflectedLight.directSpecular * .5 + totalEmissiveRadiance;
    #ifdef DENTED
      // Cracks catch the light that the rest lets through.
      outgoingLight = mix(outgoingLight, vec3(dot(traced * .5 + sunColor * .03, vec3(.3333)) + .02) * vec3(.94, 1., 1.03) * (faceDirection < 0. ? 1.5 : 1.), crack);
      diffuseColor.a = mix(diffuseColor.a, 1., crack * .8);
    #endif
  }
#endif
#ifdef BEAM
  {
    // A sealed beam: ribbed glass over a curved mirror with the bulb in front of it. The mesh is
    // centred on the lamp and modelled folded down 45 degrees, so these are its own axes.
    vec3 side = toView(vec3(1., 0., 0.)), up = toView(vec3(0., .7071, -.7071)), out_ = toView(vec3(0., -.7071, -.7071));
    vec2 at = vec2(vPart.x, dot(vPart, vec3(0., .7071, -.7071)));
    vec2 q = abs(at) - vec2(.072, .043);
    float inside = .028 - length(max(q, 0.)) - min(max(q.x, q.y), 0.); // distance in from the edge of the glass
    // Five rows of upright ribs, finer in the middle.
    float level = (at.y + .071) / .0284, row = floor(level);
    float line = (.5 - abs(fract(level) - .5)) * .0284;
    float pitch = abs(at.x) > .052 ? .0050 : mod(row, 2.) < .5 ? .0036 : .0029, rib = at.x / pitch;
    float crisp = 1. - smoothstep(.25, .8, fwidth(at.x) / pitch);
    float bend = (fract(rib) - .5) * 2. * crisp;
    vec3 look = vec3(dot(geometryViewDir, side), dot(geometryViewDir, up), dot(geometryViewDir, out_));
    vec3 d = normalize(vec3(-look.xy * .72 + vec2(bend * .3, (mod(row, 2.) - .5) * .14), -max(look.z, .3)));
    // Follow the sight line to the mirror, or to the flat shelf above or below it.
    const float K = 6.4, DEEP = .072;
    float a = K * dot(d.xy, d.xy) + 1e-4, b = 2. * K * dot(at, d.xy) - d.z, c = K * dot(at, at) - DEEP;
    float t = c > 0. ? 0. : (sqrt(max(b * b - 4. * a * c, 0.)) - b) / (2. * a);
    vec2 hit = at + d.xy * t;
    vec3 n = normalize(vec3(-2. * K * hit, 1.));
    if (abs(hit.y) > .065) {
      n = normalize(vec3(0., -sign(hit.y), .25));
      t = max(0., (sign(hit.y) * .065 - at.y) / d.y);
      hit = at + d.xy * t;
    }
    vec3 r = reflect(d, n);
    r.x += bend * .22;
    r.z = max(r.z, .06);
    vec3 way = normalize(side * r.x + up * r.y + out_ * r.z);
    vec3 view = surroundings(way, way, mix(.3, .14, crisp), traced, max(open, .7)) * vec3(.86, .87, .88);
    // The bulb and its shield, seen directly and once more in the mirror.
    vec3 bulb = vec3(0., 0., -.036), eye = vec3(at, 0.), back = vec3(hit, d.z * t);
    float near = length(cross(bulb - eye, d)), again = length(cross(bulb - back, normalize(r)));
    view *= mix(.35, 1., smoothstep(.006, .016, again));
    view = mix(view, traced * .55 + .02, 1. - smoothstep(.0085, .0115, near));
    view = mix(view, view * vec3(1.05, .8, .5), .6 * (1. - smoothstep(.012, .03, again)));
    // Creases between ribs and rows, then the thick clear rim.
    view *= 1. - .3 * crisp * smoothstep(.72, 1., abs(bend));
    float fine = 1. - smoothstep(.0008, .003, fwidth(at.y));
    view *= 1. - .4 * fine * (1. - smoothstep(.0003, .0011, line));
    view = view * 1.25 + traced * .1; // the glass itself scatters a little light
    float rim = 1. - smoothstep(.0055, .0070, inside);
    view = mix(view, traced * vec3(.46, .49, .47) + .012, rim * .8);
    view *= 1. - .45 * (1. - smoothstep(.0004, .0014, abs(inside - .0072)));
    float bounce = .045 + .9 * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 5.);
    vec2 hot = at / vec2(.05, .034);
    float glow = (.3 + 1.2 * exp(-dot(hot, hot))) * (1. + .3 * bend) * (1. - .7 * rim) * (1. - .25 * fine * (1. - smoothstep(.0003, .0011, line)));
    outgoingLight = view * (1. - bounce) + surroundings(geometryViewDir, geometryNormal, .04, traced, open) * bounce + totalEmissiveRadiance * glow;
  }
#endif
#ifdef SIDE_MIRROR
  if (seated > .9) {
    vec3 sight = normalize(vCar - (carAt * vec4(cameraPosition, 1.)).xyz);
    vec3 r = reflect(sight, vCar.x < 0. ? aim[0] : aim[1]);
    if (vCar.x > 0.) r.x = -r.x;
    vec4 at = behind * vec4(toWorld(r), 0.);
    outgoingLight = texture2D(print, at.xy / at.w * .5 + .5).rgb * diffuse;
  }
#endif
#ifdef REAR_MIRROR
  if (seated > .9) outgoingLight = texture2D(print, vPrint).rgb * diffuse;
#endif
`;

export type Uniforms = Record<string, THREE.IUniform>;

const SHEET = 2048; // pixels along the side of a car's printed sheet

/** Builds a finish by its name in the model, in the car's own colours. `sun` is the light that carries the car's shadow. */
export function finishFor(name: string, car: Car, shared: Uniforms, node: string, sun = 1, roaming = false) {
  const f: Finish = { ...FINISHES[name], ...car.finishes?.[name] };
  const material = new THREE.MeshPhysicalMaterial({
    name,
    color: new THREE.Color().setRGB(...f.color),
    roughness: f.rough,
    metalness: f.metal ?? 0,
    clearcoat: f.coat === undefined ? 0 : 1,
    clearcoatRoughness: f.coat ?? 0,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  if (f.uses?.includes("PRINT")) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -900 });
  if (f.lamp) {
    material.emissive.setRGB(...f.lamp);
    material.emissiveIntensity = 0;
  }
  const defines = material.defines as Record<string, string>;
  const dented = "dents" in shared && node !== "wheel";
  if (dented) dentDefines(name, defines);
  defines.SUN = String(sun);
  if (roaming) defines.ROAMING = "";
  if ("skyShare" in shared) defines.OUTDOORS = ""; // the car that is driven
  for (const use of f.uses ?? []) {
    const [key, value] = use.split(" ");
    defines[key] = value ?? "";
  }
  if (f.grain) defines.GRAIN = `vec3(${f.grain[0].toFixed(2)}, ${f.grain[1].toFixed(2)}, ${(f.grain[2] ?? 0).toFixed(1)})`;
  if ("RIBS" in defines) defines.BULBS = `vec3(${car.bulbs.map((v) => v.toFixed(4)).join(", ")})`;
  if (node === "wheel") defines.SPINNING = "";
  if (node !== "wheel" && node !== "body") defines.CABIN = "";
  if (f.glass !== undefined) {
    defines.GLASS = "";
    Object.assign(material, {
      transparent: true,
      forceSinglePass: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  }
  const [x, y, w, h] = car.prints[name] ?? [0, 0, SHEET, SHEET];
  // A car that never moves, as in the garage, need not say so.
  const own: Uniforms = { carAt: { value: new THREE.Matrix4() }, aligned: { value: 1 }, skyShare: { value: 1 }, crop: { value: new THREE.Vector4(x, y, w, h).divideScalar(SHEET) }, film: { value: f.glass ?? 0 }, flop: { value: 0 } };
  material.userData = own;
  if (name === "mirror") own.print = shared.sideView;
  else if (name === "rearview") own.print = shared.rearView;
  else own.print = shared.sheet;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, shared);
    const begin = THREE.ShaderChunk.lights_fragment_begin;
    // Multisampled edge pixels can sit outside their triangle, where stretched light and
    // normals flash white along every seam. Centroid inputs stay on the surface.
    const centroid = (way: string) => `#undef varying\n#define varying centroid ${way}\n`;
    shader.vertexShader = centroid("out") + (dented ? dentCorners(shader.vertexShader.replace("void main() {", dentedHead)) : shader.vertexShader.replace("void main() {", vertexHead));
    shader.fragmentShader = (centroid("in") + shader.fragmentShader)
      .replace("void main() {", fragmentHead + (dented ? DENT_LOOK : "") + ("OUTDOORS" in defines ? onCars() : "") + reflections + "void main() {")
      .replace(
        "#include <map_fragment>",
        `#ifdef PRINT
          vec3 ink = texture2D(print, vPrint, -.6).rgb;
          diffuseColor.rgb *= ink;
          #ifdef BACKLIT
            totalEmissiveRadiance += ink * float(BACKLIT);
          #endif
        #endif`,
      )
      // Trust the modelled normals: a sheet only turns over when it is truly seen from behind.
      .replace(
        "#include <normal_fragment_begin>",
        THREE.ShaderChunk.normal_fragment_begin.replace(
          "gl_FrontFacing ? 1.0 : - 1.0",
          "dot(normalize(vNormal), normalize(vViewPosition)) < -.12 ? -1. : 1.",
        ),
      )
      .replace("#include <normal_fragment_maps>", texture + DENT_SURFACE)
      .replace(
        "#include <clearcoat_normal_fragment_maps>",
        `#ifdef PEEL
          clearcoatNormal = normalize(clearcoatNormal + faceDirection * toView(partGrain(5., 2.5)) * .035);
        #endif
        #if defined(DENTED) && defined(USE_CLEARCOAT)
          clearcoatNormal = normalize(clearcoatNormal + faceDirection * fold);
        #endif`,
      )
      .replace("#include <lights_fragment_begin>", begin.slice(0, begin.indexOf("IncidentLight directLight;")) + lighting)
      .replace("#include <lights_fragment_maps>", "")
      .replace("#include <opaque_fragment>", output + "\n// One glinting sample must not outshine its whole pixel when edges are resolved.\ngl_FragColor = vec4(min(outgoingLight, vec3(1.7)), diffuseColor.a);");
  };
  material.customProgramCacheKey = () => "supra";
  return material;
}

const TINTED = [0, 0.56, 0.76, 0.91]; // share of the view that each darkness of the film blocks

/** Paints a car and puts film on its windows, by its finishes as they are kept by part and name. */
export function wearLook(finishes: Map<string, THREE.MeshPhysicalMaterial>, car: Car) {
  const plain = { ...FINISHES.paint, ...car.finishes?.paint };
  const { look } = car;
  const sheen = look?.paint ? SHEENS[look.coat] : undefined;
  const color = look?.paint ? pigment(look.paint) : plain.color;
  for (const [key, material] of finishes) {
    const own = material.userData as Uniforms;
    if (key.endsWith("/paint")) {
      material.color.setRGB(...color);
      material.roughness = sheen?.rough ?? plain.rough;
      material.metalness = sheen?.metal ?? plain.metal ?? 0;
      material.clearcoatRoughness = sheen?.coat ?? plain.coat ?? 0;
      own.flop.value = sheen?.flop ?? 0;
    } else if (key.endsWith("/glass")) own.film.value = Math.max(FINISHES.glass.glass!, TINTED[look?.tint ?? 0]);
  }
}
