import * as THREE from "three";
import { AIR } from "./light";

const DROPS = 13000;
const BOX = [26, 13, 26]; // m round the camera in which it rains
const FALL = [1.3, -9.2, 0.5]; // m/s, with the wind

/** Rain round the camera, in streaks as long as an open shutter makes them. It stays out of the player's car. */
export function makeRain(scene: THREE.Scene, eye: Record<"depth" | "near" | "far" | "pixel", THREE.IUniform>) {
  const shape = new THREE.InstancedBufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  shape.setIndex([0, 1, 2, 2, 1, 3]);
  const seeds = Float32Array.from({ length: DROPS * 4 }, Math.random);
  shape.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  shape.instanceCount = DROPS;
  const vec = (v: number[]) => `vec3(${v.map((n) => n.toFixed(2)).join()})`;
  const uniforms = { ...eye, clock: { value: 0 }, going: { value: new THREE.Vector3() }, carAt: { value: new THREE.Matrix4() }, fogDensity: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec4 seed; uniform float clock; uniform vec3 going; uniform mat4 carAt;
      varying float vAcross,vFade,vDeep;
      void main(){
        const vec3 box=${vec(BOX)}, fall=${vec(FALL)};
        vec3 p=mod(seed.xyz*box+fall*clock*(.85+.3*seed.w)-cameraPosition,box)-box*.5+cameraPosition;
        // As long as it goes past the camera while the shutter is open.
        vec3 streak=(fall-going)*.016; float long_=length(streak); streak*=min(1.,.75/long_);
        vec3 to=p-cameraPosition; float away=length(to);
        vec3 side=normalize(cross(streak,to))*(.0010+.00052*away)*(.6+.8*seed.w);
        vec3 own=(carAt*vec4(p,1.)).xyz;
        float in_=step(abs(own.x),.95)*step(abs(own.z),2.3)*step(own.y,1.36)*step(-1.,own.y);
        vFade=smoothstep(.5,1.6,away)*(1.-smoothstep(8.,13.,away))*(1.-in_)*min(1.,.34/max(long_,.1)+.35);
        vAcross=position.x;
        vec4 seen=viewMatrix*vec4(p+side*position.x+streak*(position.y-.5),1.);
        vDeep=-seen.z;
        gl_Position=vFade<.01?vec4(0.,0.,2.,1.):projectionMatrix*seen;
      }`,
    fragmentShader: `
      uniform sampler2D depth; uniform float near,far,fogDensity; uniform vec2 pixel; varying float vAcross,vFade,vDeep;
      ${AIR}
      void main(){
        float behind=near*far/(far-textureLod(depth,gl_FragCoord.xy*pixel,0.).r*(far-near));
        if(behind<vDeep) discard;
        gl_FragColor=vec4(vec3(.66,.70,.75),(1.-vAcross*vAcross)*vFade*.25);
      }`,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  const drops = new THREE.Mesh(shape, material);
  drops.frustumCulled = false;
  drops.renderOrder = 8;
  scene.add(drops);
  const before = new THREE.Vector3(NaN);
  /** Lets it fall. `carAt` leads from the world to the car that keeps it out. */
  return (camera: THREE.Camera, carAt: THREE.Matrix4, time: number, seconds: number) => {
    uniforms.clock.value = (time / 1000) % 600;
    uniforms.carAt.value.copy(carAt);
    const { value: going } = uniforms.going;
    if (seconds > 0.001) going.subVectors(camera.position, before).divideScalar(seconds);
    // A cut to another view is no movement.
    if (!(going.length() < 110)) going.set(0, 0, 0);
    before.copy(camera.position);
  };
}
