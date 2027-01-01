import * as THREE from "three";
import type { Damage } from "./physics/damage";
import { PART_COUNT } from "./wreck";

// Shows what a crash did to a car. A coarse block of places round it says how far the metal there has moved,
// and every corner of the model moves along with what lies around it. A sound car pays nothing for this.

const LOW = [-1.1, 0, -2.6], WIDE = [2.2, 1.4, 5.2], COUNT = [12, 7, 28];
const { smoothstep, clamp, lerp } = THREE.MathUtils;
const vec = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(3)).join()})`;

/** Sheet metal folds along straight lines with flat faces between them. Heights at the corners of tetrahedra, and
 straight in between: gives the slope and the height, and how close the nearest fold is. */
const CREASES = `
float pick(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z) * 2. - 1.; }
vec4 creased(vec3 p, out float rim) {
  vec3 s = p + dot(p, vec3(1. / 3.)), i = floor(s);
  s -= i;
  i += 200.;
  vec3 g = step(s.yzx, s), l = 1. - g, one = min(g, l.zxy), two = max(g, l.zxy);
  float most = max(s.x, max(s.y, s.z)), least = min(s.x, min(s.y, s.z)), mid = s.x + s.y + s.z - most - least;
  float a = pick(i), b = pick(i + one), c = pick(i + two), d = pick(i + 1.);
  vec3 slope = one * (b - a) + (two - one) * (c - b) + (1. - two) * (d - c);
  rim = min(min(1. - most, most - mid), min(mid - least, least));
  return vec4(slope + dot(slope, vec3(1. / 3.)), a + (b - a) * most + (c - b) * mid + (d - c) * least);
}
/** No two folds run alike: this bends the grid they would otherwise follow. */
vec3 astray(vec3 p) { return p + .05 * sin(p.yzx * 7.3 + 1.) + .022 * sin(p.zxy * 19. + 2.); }
/** Some places are creased all over, others stay smooth. */
float creasy(vec3 p) { return smoothstep(-.35, .75, sin(p.x * 6.1 + 2. * sin(p.z * 3.7)) * sin(p.z * 5.3 + p.y * 7. + 1.3)); }
const float WIDE_FOLD = 4.6, FINE_FOLD = 14.; // folds in a metre
const float WIDE_DEEP = .027, FINE_DEEP = .0055; // and how deep they are, m
`;
/** Declares what the corners need. */
export const DENT_HEAD = `
uniform highp sampler3D dents;
uniform float hurt;
uniform mat4 bodyAt; // from the world to the body on its springs
uniform mat4 loose[${PART_COUNT}]; // how each part hangs
uniform vec3 middle[${PART_COUNT}];
uniform vec4 hoodAt; // z of its back and of its front
attribute float what; // the part it belongs to
varying vec4 vDent; // m it has moved, share of the paint gone, how much it is crumpled, the part
varying vec3 vBody;
${CREASES}
vec4 dentAt(vec3 p) { return textureLod(dents, (p - ${vec(LOW)}) / ${vec(WIDE)}, 0.); }
vec3 goes(vec3 p, int part) {
  // Lamps and mirrors are too stiff to bend.
  vec3 d = dentAt(part >= 4 && part <= 7 ? middle[part] : p).xyz;
  if (part == 8) d *= vec3(1., .3, .94);
  else if (part == 1) {
    // The hood stands between the hinges and what hit it, and breaks upwards across its middle.
    float s = clamp((hoodAt.x - p.z) / (hoodAt.x - hoodAt.y), 0., 1.);
    vec3 nose = dentAt(vec3(p.x * .94, .62, hoodAt.y)).xyz;
    // Hit hard enough, the cabin itself moves back.
    float base = dentAt(vec3(p.x * .94, .8, hoodAt.x)).z;
    float gone = max(nose.z - base, 0.), at = .5 + .1 * p.x;
    float rise = min(.46, .6 * sqrt(gone * (hoodAt.x - hoodAt.y) * .5) * smoothstep(.015, .16, gone));
    float second = at * .45, third = at + (1. - at) * .62;
    float tent = min(s / at, (1. - s) / (1. - at));
    float buckle = max(0., 1. - abs(s - second) / .13) * -.16 + max(0., 1. - abs(s - third) / .12) * .14;
    d = vec3(nose.x * s + d.x * .25, (tent + buckle) * rise + gone * .1 * s + min(d.y, 0.) * (1. - s), mix(base, nose.z, s));
  } else if (part == 9 || part == 10) {
    // A fender bows out over the wheel.
    float gone = max(dentAt(vec3(p.x, .55, -2.1)).z, 0.), s = clamp((-.55 - p.z) / 1.35, 0., 1.);
    float bow = min(s / .58, (1. - s) / .42) * gone;
    d += vec3(sign(p.x) * .26 * bow, .14 * bow * smoothstep(.55, .8, p.y), 0.);
  }
  return d;
}
`;
/** Finds out how far this corner goes, and which way it then faces. */
export const DENT_MAIN = `
  vec3 lift = vec3(0.), tilt = normal;
  vDent = vec4(0.);
  vBody = (bodyAt * (modelMatrix * vec4(position, 1.))).xyz;
  if (hurt > .5) {
    mat3 own = mat3(bodyAt) * mat3(modelMatrix);
    float size = dot(own[0], own[0]);
    int part = int(what + .5);
    float S = part == 1 ? .012 : .05;
    vec3 here = goes(vBody, part);
    vec3 a = (goes(vBody + vec3(S, 0., 0.), part) - here) / S, b = (goes(vBody + vec3(0., S, 0.), part) - here) / S, c = (goes(vBody + vec3(0., 0., S), part) - here) / S;
    vec3 n = normalize(own * normal);
    float moved = length(here), bent = length(a) + length(b) + length(c);
    // Plastic springs back, and castings do not fold.
    float gives = part >= 4 && part <= 7 ? 0. : part == 8 ? .35 : part == 2 || part == 3 ? .55 : 1.;
    float worn = gives * min(1., smoothstep(.02, .9, bent) + .8 * smoothstep(.04, .45, moved));
    if (worn > 0.) {
      float rim;
      vec3 q = astray(vBody);
      here += n * worn * (WIDE_DEEP * creased(q * WIDE_FOLD, rim).w + FINE_DEEP * creasy(vBody) * creased(q * FINE_FOLD + 7., rim).w);
    }
    n = normalize(n - vec3(dot(a, n), dot(b, n), dot(c, n)));
    here = (loose[part] * vec4(vBody + here, 1.)).xyz - vBody;
    n = mat3(loose[part]) * n;
    lift = transpose(own) * here / size;
    tilt = normalize(transpose(own) * n);
    vDent = vec4(moved, dentAt(vBody).a, worn, what);
  }
`;
export const dentCorners = (shader: string) =>
  shader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = tilt;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed += lift;");

/** What a surface needs to look bent, scraped or broken. */
export const DENT_LOOK = `
uniform float hurt;
uniform mat4 loose[${PART_COUNT}];
${CREASES}
uniform vec4 panes; // the windshield's cracks; the left, the right and the rear glass, 1 is gone
varying vec4 vDent;
varying vec3 vBody;
float chance(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float blotch(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3. - 2. * f);
  return mix(mix(chance(vec3(i, 1.)), chance(vec3(i + vec2(1., 0.), 1.)), f.x), mix(chance(vec3(i + vec2(0., 1.), 1.)), chance(vec3(i + 1., 1.)), f.x), f.y);
}
/** White lines that run out from where a windshield was hit, and round it. */
float cracks(vec2 p, vec2 middle, float reach, float seed) {
  vec2 q = p - middle;
  float r = length(q) + .0001, a = atan(q.y, q.x) / 6.28318;
  float line = max(fwidth(p.x), fwidth(p.y)) * .5 + .0001;
  float spoke = a * 27. + (blotch(vec2(r * 7. + floor(a * 27. + .5) * 3.1, seed)) - .5) * min(.25, .03 / r) + chance(vec3(floor(a * 27.), seed, 2.)) * .2;
  float ring = r * 21. + (blotch(vec2(a * 30., seed + 5.)) - .5) * .7;
  float size = reach * (.45 + .75 * chance(vec3(floor(spoke + .5), seed, 7.)));
  float on = (1. - smoothstep(line * .5, line * 1.6, abs(fract(spoke + .5) - .5) * r * .2327)) * step(r, size);
  on = max(on, (1. - smoothstep(line * .5, line * 1.6, abs(fract(ring) - .5) / 21.)) * step(r, reach * .5) * step(.45, chance(vec3(floor(ring), floor(a * 27.), seed))));
  // Too fine to see from afar.
  return max(on * .7 * min(1., .0014 / line), .75 * (1. - smoothstep(.02, .075 * reach + .03, r)) * (.5 + .5 * blotch(p * 260.)));
}
`;
export const DENT_SURFACE = `
#ifdef DENTED
  vec3 fold = vec3(0.);
  float bare = 0., crack = 0.;
  if (hurt > .5) {
    #ifdef PANE
      float fallen = PANE == 3 ? panes.w : abs(vPartNormal.x) > .6 ? (vBody.x < 0. ? panes.y : panes.z) : panes.w;
      if (PANE > 0) {
        // Crumbs of it stay in the frame.
        if (fallen > .5 && chance(floor(vBody * 70.)) > .035) discard;
      } else if (panes.x > .01) {
        vec2 p = vec2(vBody.x, (vBody.y - .8) * 1.5);
        crack = cracks(p, vec2(.31, .22), .25 + panes.x, 3.);
        if (panes.x > .4) crack = max(crack, cracks(p, vec2(-.34, .3), panes.x, 11.));
        crack = max(crack, step(.75, panes.x) * .25 * blotch(p * 90.));
      }
    #endif
    int part = int(vDent.w + .5);
    #ifdef HOLLOW
      // The black boxes that stand in for what is inside make room for it.
      if (vBody.z < -.72 && vBody.y > .2 && vDent.w < 7.5) discard;
    #endif
    #ifdef LAMP
      float broken = smoothstep(.04, .1, vDent.x);
      totalEmissiveRadiance *= 1. - broken;
      // What is left of it are splinters along its edges.
      float edge, splinter = creased(vBody * 19., edge).w;
      if (broken > .5 && splinter < (LAMP > 1 ? .5 + .5 * smoothstep(.1, .3, vDent.x) : -.7 + 1.9 * smoothstep(.1, .36, vDent.x))) discard;
      diffuseColor.rgb *= 1. - .5 * broken;
    #endif
    float folds = vDent.z, rim, rim2;
    vec3 q = astray(vBody);
    vec4 wide = creased(q * WIDE_FOLD, rim), fine = creased(q * FINE_FOLD + 7., rim2) * creasy(vBody);
    vec3 slope = mat3(loose[part]) * (wide.xyz * WIDE_DEEP * WIDE_FOLD + fine.xyz * FINE_DEEP * FINE_FOLD);
    slope = -toView(slope) * folds;
    fold = slope - normal * dot(slope, normal);
    // Low folds lie in the shade of the others.
    diffuseColor.rgb *= 1. - .3 * folds * smoothstep(.1, -.8, wide.w + .3 * fine.w);
    bool plastic = part == 2 || part == 3;
    #ifdef SHELL
      if (plastic) {
        // It breaks, and pieces are missing.
        float edge, tear = creased(vBody * 9. + 3., edge).w;
        float hole = smoothstep(.16, .62, vDent.x) * .75;
        if (hole > 0. && tear > 1.02 - hole) discard;
        bare = max(bare, step(1.0 - hole, tear) * step(.01, hole) * .9);
      }
    #endif
    normal = normalize(normal + faceDirection * fold);
    #ifdef SHELL
      // The inside of a panel is dull and dark.
      if (faceDirection < 0.) { diffuseColor.rgb = vec3(.012); roughnessFactor = .85; metalnessFactor = 0.; }
    #endif
    #ifdef PEEL
      float way = vBody.z + vBody.x * .8;
      // Scratches run along the car, some down to the metal, with the primer showing at their edges.
      float streak = .5 * blotch(vec2(vBody.y * 95., way * 1.7)) + .32 * blotch(vec2(vBody.y * 310., way * 5.)) + .18 * blotch(vec2(way * 9., vBody.y * 14.));
      float worn = min(vDent.y, .8) * (.55 + .75 * blotch(vec2(vBody.y * 7., way * 1.3))) - streak;
      float chip = blotch(vec2(way + vBody.y * .6, vBody.y - way * .7) * 75.) * .6 + blotch(vec2(way - vBody.y, vBody.y + way) * 190.) * .4;
      // Paint flakes off along the folds.
      float flaked = folds * (1. - smoothstep(0., .03, rim)) * smoothstep(.62, .85, blotch(vec2(way * 7., vBody.y * 7. + vBody.x * 5.)));
      worn = max(worn, flaked * .8 - chip);
      float primer = smoothstep(-.03, .03, worn) * step(.005, vDent.y + folds);
      bare = max(bare * (plastic ? 1. : 0.), smoothstep(.1, .2, worn));
      vec3 under = plastic ? vec3(.021, .021, .022) : mix(vec3(.4, .39, .38), vec3(.2, .19, .185), blotch(vec2(vBody.y * 160., way * 6.)));
      diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.25, .25, .24), primer * .85), under, bare);
      roughnessFactor = mix(mix(roughnessFactor, .7, primer), plastic ? .6 : .42, bare);
      metalnessFactor = mix(metalnessFactor * (1. - primer), plastic ? 0. : .5, bare);
      bare = max(bare, primer);
      // Dust and road dirt dull what is left.
      float dust = (.2 + .5 * blotch(vBody.xy * 9. + vBody.z * 7.)) * smoothstep(0., .6, folds + vDent.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .11, .095), dust * .22);
      roughnessFactor = mix(roughnessFactor, .75, dust * .5);
    #endif
  }
#endif
`;

/** Which finishes are panes that break, and which are lamps; 2 are the clear faces of them. */
const PANES: Record<string, number> = { windshield: 0, glass: 1, heater: 3 };
const LAMPS: Record<string, number> = { clearlens: 2, cover: 2, redlens: 1, redpanel: 1, amber: 1, bulb: 1, reflector: 1, bowl: 1, projector: 1 };
export function dentDefines(name: string, defines: Record<string, string>) {
  defines.DENTED = "";
  if (name in PANES) defines.PANE = String(PANES[name]);
  if (name === "void") defines.HOLLOW = "";
  if (name === "paint" || name === "trim") defines.SHELL = "";
  if (name in LAMPS) defines.LAMP = String(LAMPS[name]);
}

/** The dents of one car. */
export function makeDents(wreck: Record<string, THREE.IUniform>) {
  const [nx, ny, nz] = COUNT;
  const data = new Uint16Array(nx * ny * nz * 4);
  const block = new THREE.Data3DTexture(data, nx, ny, nz);
  block.type = THREE.HalfFloatType;
  block.minFilter = block.magFilter = THREE.LinearFilter;
  block.needsUpdate = true;
  const uniforms = { dents: { value: block }, hurt: { value: 0 }, panes: { value: new THREE.Vector4() }, bodyAt: { value: new THREE.Matrix4() }, ...wreck };
  // Every crash folds the metal another way, but the same spot always the same.
  const uneven = Float32Array.from({ length: nx * ny * nz * 3 }, (_, i) => ((Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1));
  // Throws the shadow of the car as it is now.
  const shadow = new THREE.MeshDepthMaterial();
  shadow.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = dentCorners(shader.vertexShader.replace("void main() {", DENT_HEAD + "void main() {" + DENT_MAIN));
  };
  shadow.customProgramCacheKey = () => "dented";

  let shown: Damage | undefined, version = -1;
  const moved = [0, 0], edge = [0, 0], nosed = [0, 0];
  function fill(damage: Damage, outline: { x: ArrayLike<number>; z: ArrayLike<number> }) {
    const { roof, scuff, bend } = damage;
    const half = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        const x = LOW[0] + (WIDE[0] * (i + 0.5)) / nx, z = LOW[2] + (WIDE[2] * (k + 0.5)) / nz;
        const [ix, iz] = [clamp(x, -0.87, 0.87), clamp(z, -2.28, 2.28)];
        damage.at(ix, iz, moved);
        const far = Math.hypot(moved[0], moved[1]);
        // Shortened from an end, the sheet between there and the cabin has to go somewhere: up.
        const nose = ix, front = z < 0;
        damage.at(nose * 0.9, -2.24, nosed);
        damage.at(nose * 0.9, front ? -2.24 : 2.24, edge);
        const short = Math.max(0, front ? edge[1] : -edge[1]);
        const s = clamp(front ? (z + 2.28) / 1.5 : (2.28 - z) / 1.15, 0, 1);
        const rise = short * (front ? 0.1 : 0.2) * Math.sin(Math.PI * s);
        // With the front gone, the pillars lean back and the roof buckles up over the seats.
        const through = front || z < 1.1 ? Math.max(0, (nosed[1] - 0.9) * 1.4) : 0;
        const buckle = 0.3 * through * Math.max(0, 1 - Math.abs(z - 0.25) / 0.85);
        let paint = 0;
        for (let n = 0; n < scuff.length; n++) {
          if (!scuff[n] && !bend[n * 2] && !bend[n * 2 + 1]) continue;
          const near = 1 - Math.hypot(ix - outline.x[n], iz - outline.z[n]) / 0.34;
          if (near > 0) paint = Math.max(paint, near * Math.max(scuff[n], Math.min(0.42, 1.4 * damage.depth(n))));
        }
        const [a, b] = [clamp(x / 1.2 + 0.5, 0, 1), clamp((z + 0.45) / 1.9, 0, 1)];
        const caved = lerp(lerp(roof[0], roof[1], a), lerp(roof[2], roof[3], a), b) * smoothstep(z, -1.4, -0.4) * (1 - smoothstep(z, 1.5, 2.1));
        for (let j = 0; j < ny; j++) {
          const y = LOW[1] + (WIDE[1] * (j + 0.5)) / ny;
          // What one car hits another with ends below the windows.
          const level = smoothstep(y, -0.1, 0.3) * lerp(1, Math.min(0.85, 0.3 + through), smoothstep(y, 0.85, 1.25));
          const at = (k * ny + j) * nx + i, rough = Math.min(0.03, far * 0.12);
          const up = rise * smoothstep(y, 0.5, 0.78) * (1 - 0.7 * smoothstep(y, 0.95, 1.2)) - caved * smoothstep(y, 0.75, 1.15) - 0.1 * far * (1 - smoothstep(y, 0.3, 0.6)) + buckle * smoothstep(y, 0.9, 1.2);
          data[at * 4] = half(moved[0] * level + uneven[at * 3] * rough);
          data[at * 4 + 1] = half(up + uneven[at * 3 + 1] * rough * 0.7);
          data[at * 4 + 2] = half(moved[1] * level + uneven[at * 3 + 2] * rough);
          data[at * 4 + 3] = half(Math.max(paint * (1 - smoothstep(y, 0.8, 1.05)), smoothstep(y, 1, 1.2) * Math.min(0.75, caved * 4)));
        }
      }
    block.needsUpdate = true;
  }

  return {
    uniforms,
    shadow,
    /** Brings the shape up to date. */
    show(damage: Damage | undefined, body: THREE.Object3D, outline: { x: ArrayLike<number>; z: ArrayLike<number> }) {
      uniforms.bodyAt.value.copy(body.matrixWorld).invert();
      if (damage === shown && (!damage || damage.version === version)) return;
      shown = damage;
      version = damage?.version ?? -1;
      const worn = damage && (!damage.sound || damage.roof.some((v) => v > 0));
      uniforms.hurt.value = worn ? 1 : 0;
      if (!worn) return;
      uniforms.panes.value.fromArray(damage.glass);
      fill(damage, outline);
    },
    dispose() {
      block.dispose();
      shadow.dispose();
    },
  };
}
