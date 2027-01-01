import * as THREE from "three";

/** Turns a car into a pale shape that the road shows through. Returns what sets how much of it there is, from 0 to 1. */
export function phantom(car: THREE.Object3D, eye: Record<"depth" | "near" | "far" | "pixel", THREE.IUniform>) {
  const there = { value: 0 };
  const skin = new THREE.ShaderMaterial({
    uniforms: { ...eye, there },
    vertexShader: /* glsl */ `
      varying vec3 facing, sight;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.);
        facing = normalMatrix * normal;
        sight = -at.xyz;
        gl_Position = projectionMatrix * at;
      }`,
    // It is laid over the finished picture, so it has to find out itself what stands in front of it.
    fragmentShader: /* glsl */ `
      uniform sampler2D depth; uniform float near, far, there; uniform vec2 pixel;
      varying vec3 facing, sight;
      void main() {
        float seen = near * far / (far - textureLod(depth, gl_FragCoord.xy * pixel, 0.).r * (far - near));
        float shown = smoothstep(-.1, .0, seen - sight.z + .02 * sight.z);
        if (shown < .01) discard;
        float edge = 1. - abs(dot(normalize(facing), normalize(sight)));
        float glow = edge * edge;
        float a = (.3 + .55 * glow) * there * shown;
        gl_FragColor = vec4(mix(vec3(.42, .68, .95), vec3(.85, .96, 1.), glow) * a, a);
      }`,
    // Only what lies nearest shows, so nothing inside the car does.
    blending: THREE.NoBlending,
  });
  car.traverse((item) => {
    item.layers.set(0);
    if (!(item instanceof THREE.Mesh)) return;
    item.castShadow = item.receiveShadow = false;
    item.material = skin;
  });
  return (share: number) => {
    there.value = share;
    car.visible = share > 0.01;
  };
}
