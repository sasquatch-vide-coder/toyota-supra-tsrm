import * as THREE from "three";
import type { Driven } from "./driven";

const COUNT = 1600; // stretches of rubber, before the oldest is taken up again

/** Black lines where a tire slides over the road, and how far above it they are drawn. */
export function makeMarks(scene: THREE.Scene, lift = 0.006) {
  const places = new Float32Array(COUNT * 12),
    strengths = new Float32Array(COUNT * 4),
    strips = new Float32Array(COUNT * 8); // across the tire from -1 to 1, and how far along in metres
  const index: number[] = [];
  for (let i = 0; i < COUNT; i++) index.push(...[0, 2, 1, 1, 2, 3].map((n) => i * 4 + n));
  const shape = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(places, 3).setUsage(THREE.DynamicDrawUsage),
    strength = new THREE.BufferAttribute(strengths, 1).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute("position", position);
  shape.setAttribute("strength", strength);
  const strip = new THREE.BufferAttribute(strips, 2).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute("strip", strip);
  shape.setIndex(index);
  const material = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float strength; attribute vec2 strip;
      varying float dark; varying vec2 vStrip;
      void main() {
        dark = strength;
        vStrip = strip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying float dark; varying vec2 vStrip;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f *= f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
      }
      void main() {
        // The shoulders press hardest, the grooves leave gaps, and the rubber smears in streaks along the way.
        float across = vStrip.x, w = fwidth(across);
        float body = 1. - smoothstep(.86 - w, 1., abs(across));
        float ribs = 1. - .42 * smoothstep(.55, .95, cos(across * 11.)) * (1. - smoothstep(.12, .4, w));
        float shoulder = .78 + .3 * smoothstep(.35, .85, abs(across));
        float streaks = mix(.62, 1.2, .6 * grain(vec2(across * 13., vStrip.y * 1.3)) + .4 * grain(vec2(across * 31., vStrip.y * 5.)));
        float rubber = clamp(dark * .92 * body * ribs * shoulder * mix(streaks, .92, smoothstep(.15, .5, w)), 0., .9);
        gl_FragColor = vec4(mix(vec3(1.), vec3(.17, .165, .16), rubber), 1.);
      }`,
    // Darkens the road, so that light, shade and haze stay on it.
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  scene.add(mesh);
  let next = 0;

  /** The marks one car leaves. */
  return function trail() {
    const lines = [0, 1, 2, 3].map(() => ({ edge: undefined as number[][] | undefined, x: 0, z: 0, dark: 0, way: 0 }));
    return (run: Driven, shown: { x: number; z: number }) => {
      let laid = false;
      run.vehicle.wheels.forEach((wheel, i) => {
        const line = lines[i];
        const rub = Math.hypot(wheel.slide, wheel.vSide);
        const dark = wheel.slip > 1.3 && rub > 0.7 && wheel.load > 200 && !wheel.ground.surface.wet ? Math.min(0.62, 0.16 + rub * 0.045) : 0;
        const [x, z] = [wheel.x + shown.x, wheel.z + shown.z];
        const gone = Math.hypot(x - line.x, z - line.z);
        if (line.edge && gone < 0.12) return;
        // Across the way the tire went, or across the car if it spins in place.
        const [dx, dz] = line.edge ? [(x - line.x) / gone, (z - line.z) / gone] : [-run.vehicle.back[0], -run.vehicle.back[2]];
        const { height, normal } = wheel.ground;
        const edge = [-0.1, 0.1].map((out) => [x + dz * out, height - ((normal[0] * dz - normal[2] * dx) * out) / normal[1] + lift, z - dx * out]);
        if (line.edge && gone < 4 && (dark || line.dark)) {
          const at = next * 12;
          [...line.edge, ...edge].forEach((point, n) => places.set(point, at + n * 3));
          strengths.set([line.dark, line.dark, dark, dark], next * 4);
          strips.set([-1, line.way, 1, line.way, -1, line.way + gone, 1, line.way + gone], next * 8);
          position.addUpdateRange(at, 12);
          strip.addUpdateRange(next * 8, 8);
          strength.addUpdateRange(next * 4, 4);
          next = (next + 1) % COUNT;
          laid = true;
        }
        Object.assign(line, { edge, x, z, dark, way: (line.way + (gone < 4 ? gone : 0)) % 512 });
      });
      if (laid) position.needsUpdate = strength.needsUpdate = strip.needsUpdate = true;
    };
  };
}
