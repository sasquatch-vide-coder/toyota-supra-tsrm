import * as THREE from "three";
import { paceOf } from "./ace";
import type { Circuit } from "./circuit";
import type { Car } from "../cars";
import type { Circling } from "../driven";

/** How much of the racing line is painted on the road: all of it, only where to slow down, or nothing. */
export const GUIDES = ["full", "braking", "off"] as const;
export type Guide = (typeof GUIDES)[number];

const EFFORT = 0.84; // share of the tires' grip it asks for, which leaves some for mistakes
const HALF = 0.32; // m, half its width
const LIFT = 0.035; // m above the road

/** The line for a car, and how fast it may be at each place before the color changes. */
export const advised = (car: Car, circuit: Circuit) => paceOf(car, circuit, EFFORT);

/**
 * The fast line, painted on the road ahead of the car. It is green where the car can go on as it does,
 * yellow where it is a little too fast, and red from where it has to brake.
 */
export function makeGuide(scene: THREE.Scene, circuit: Circuit) {
  const { n, step, total } = circuit;
  // The last stretch ends where the first one starts.
  const places = new Float32Array((n + 1) * 6),
    strips = new Float32Array((n + 1) * 4), // across from -1 to 1, and how far round the lap in metres
    allowed = new Float32Array((n + 1) * 2);
  const index: number[] = [];
  for (let i = 0; i < n; i++) index.push(...[0, 2, 1, 1, 2, 3].map((k) => i * 2 + k));
  const shape = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(places, 3),
    most = new THREE.BufferAttribute(allowed, 1);
  shape.setAttribute("position", position);
  shape.setAttribute("strip", new THREE.BufferAttribute(strips, 2));
  shape.setAttribute("allowed", most);
  shape.setIndex(index);
  const uniforms = { here: { value: 0 }, speed: { value: 0 }, total: { value: total }, braking: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 strip; attribute float allowed;
      varying vec2 vStrip; varying float most;
      void main() {
        vStrip = strip;
        most = allowed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float here, speed, total, braking;
      varying vec2 vStrip; varying float most;
      void main() {
        float ahead = mod(vStrip.y - here, total);
        // As far as the next few seconds go.
        float far = 70. + 4.2 * speed;
        float shown = smoothstep(2.5, 7., ahead) * (1. - smoothstep(far * .6, far, ahead));
        if (shown < .004) discard;
        float over = speed / max(most, 1.) - 1.;
        vec3 color = mix(vec3(.03, .62, .12), vec3(.95, .55, .02), smoothstep(.015, .06, over));
        color = mix(color, vec3(.95, .035, .02), smoothstep(.08, .17, over));
        shown *= mix(1., smoothstep(.03, .07, over), braking);
        // Arrows that point the way, which run together far off where they would only flicker.
        float across = abs(vStrip.x), w = fwidth(vStrip.x), at = vStrip.y + across * .55, blur = fwidth(at);
        float beat = abs(fract(at / 4.) - .5) * 4.;
        float arrow = 1. - smoothstep(1.35 - blur, 1.35 + blur, beat);
        arrow = mix(arrow, .68, smoothstep(.5, 1.6, blur));
        float side = 1. - smoothstep(1. - min(w * 1.5, .6), 1., across);
        gl_FragColor = vec4(color, shown * arrow * side * .74);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  scene.add(mesh);

  let car: Car | undefined;
  /** Paints it for a car, which has corners of its own speed. */
  function fit(next: Car) {
    car = next;
    const { points, speed } = advised(next, circuit);
    for (let i = 0; i <= n; i++) {
      const [x, z] = points[i % n], [ax, az] = points[(i + n - 1) % n], [bx, bz] = points[(i + 1) % n];
      const long = Math.hypot(bx - ax, bz - az), [dx, dz] = [(bx - ax) / long, (bz - az) / long];
      [-1, 1].forEach((side, k) => {
        const [px, pz] = [x + dz * side * HALF, z - dx * side * HALF];
        places.set([px, circuit.height(px, pz) + LIFT, pz], i * 6 + k * 3);
        strips.set([side, i * step], i * 4 + k * 2);
        allowed[i * 2 + k] = speed[i % n];
      });
    }
    position.needsUpdate = most.needsUpdate = shape.attributes.strip.needsUpdate = true;
  }
  return (run: Circling, guide: Guide) => {
    mesh.visible = guide !== "off";
    if (!mesh.visible) return;
    if (run.car !== car) fit(run.car);
    uniforms.here.value = run.along;
    uniforms.speed.value = Math.max(0, run.vehicle.speed);
    uniforms.braking.value = guide === "braking" ? 1 : 0;
  };
}
