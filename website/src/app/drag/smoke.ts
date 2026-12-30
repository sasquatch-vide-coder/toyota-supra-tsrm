import * as THREE from "three";
import { AIR, SUN, SUNLIGHT } from "./light";
import type { Run } from "./simulation";

const COUNT = 420;
type Puff = { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; thick: number; tone: number; spin: number; turn: number };

/**
 * Smoke that boils off the rear tires while they spin, thicker the hotter they get, spray from the water and dust
 * from beside the road. Each puff is a ball of cloud with the sun behind or on it, and thins out where it meets the ground.
 */
export function makeSmoke(scene: THREE.Scene) {
  const shape = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(2, 2);
  shape.index = card.index;
  shape.setAttribute("position", card.attributes.position);
  const [where, look, more] = [4, 4, 1].map((n) => new THREE.InstancedBufferAttribute(new Float32Array(COUNT * n), n).setUsage(THREE.DynamicDrawUsage));
  shape.setAttribute("where", where); // middle and radius
  shape.setAttribute("look", look); // thickness, share of its life, turn, tone
  shape.setAttribute("seed", more);
  const material = new THREE.ShaderMaterial({
    uniforms: { fogDensity: { value: 0.00115 }, puffs: { value: puffTile() } },
    vertexShader: `
      attribute vec4 where,look; attribute float seed;
      varying vec2 vAt; varying vec4 vLook; varying vec3 vWorld,vRight,vUp; varying float vSeed,vRadius;
      void main(){
        vAt=position.xy; vLook=look; vSeed=seed; vRadius=where.w;
        vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec3 p=where.xyz+(right*position.x+up*position.y)*where.w;
        // Drawn a little towards the eye, so that the car does not cut it like paper.
        vec3 back=normalize(cameraPosition-p);
        vWorld=p; vRight=right; vUp=up;
        gl_Position=projectionMatrix*viewMatrix*vec4(p+back*min(where.w*.35,.5*length(cameraPosition-p)),1.);
      }`,
    fragmentShader: `
      uniform sampler2D puffs; uniform float fogDensity;
      varying vec2 vAt; varying vec4 vLook; varying vec3 vWorld,vRight,vUp; varying float vSeed,vRadius;
      ${AIR}
      void main(){
        float r=length(vAt); if(r>1.) discard;
        float a=vLook.z, c=cos(a), s=sin(a);
        vec2 q=mat2(c,s,-s,c)*vAt;
        vec2 cell=vec2(mod(floor(vSeed*4.),2.),floor(vSeed*2.));
        vec4 puff=texture2D(puffs,(cell+clamp(q*.5+.5,.01,.99))*.5);
        // Older smoke tears open.
        vec4 frill=texture2D(puffs,(vec2(1.)-cell+clamp(q.yx*vec2(.42,-.42)+.5,.01,.99))*.5);
        float ragged=1.-puff.a*.62-frill.a*.38;
        float dense=smoothstep(.02,.85,(1.-r*r)*1.45-ragged*(.55+.75*vLook.y))*vLook.x;
        puff.rgb=mix(puff.rgb,frill.rgb,.3);
        dense*=smoothstep(-.02,.10+vRadius*.42,vWorld.y);           // soft where it touches the ground
        dense*=smoothstep(.25,1.6,length(vWorld-cameraPosition));    // and where the eye is inside it
        if(dense<.004) discard;
        vec2 slope=(puff.rg*2.-1.); slope=mat2(c,-s,s,c)*slope;
        vec3 n=normalize(vRight*(slope.x+vAt.x*.7)+vUp*(slope.y+vAt.y*.7)+cross(vRight,vUp)*.75);
        vec3 way=normalize(vWorld-cameraPosition);
        const vec3 sunny=vec3(${SUNLIGHT.toArray().map((v) => v.toFixed(3)).join()});
        // Sun on it, through it, and the sky all round.
        float on=clamp(dot(n,SUNWAY)*.6+.4,0.,1.), through=pow(max(dot(way,SUNWAY),0.),5.)*(1.-.55*puff.b);
        vec3 light=sunny*(on*.20+through*.38)*(1.-.45*puff.b)+vec3(.30,.33,.41)*(.72+.28*n.y);
        vec3 color=vLook.w*light;
        float reach=length(vWorld-cameraPosition);
        color=mix(color,haze(way),veil(reach,cameraPosition.y,vWorld.y-cameraPosition.y));
        gl_FragColor=vec4(color,dense);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const cloud = new THREE.Mesh(shape, material);
  cloud.frustumCulled = false;
  cloud.renderOrder = 6;
  cloud.visible = false;
  scene.add(cloud);

  const alive: Puff[] = [];
  const due = { smoke: 0, spray: 0, dust: 0 };
  let last = 0;
  const { random } = Math;
  const add = (puff: Puff) => {
    if (alive.length >= COUNT) alive.shift();
    alive.push(puff);
  };

  /** `x` and `z` are how far the car is shown from where it is. Returns whether any smoke is left. */
  return function update(run: Run, shown: { x: number; z: number }, time: number) {
    const dt = Math.min(0.05, Math.max(0, (time - last) / 1000));
    last = time;
    const { vehicle, slip, heat } = run;
    const { right, back } = vehicle;
    const hot = THREE.MathUtils.smoothstep(heat, 35, 95);
    const [rear, others] = [vehicle.wheels.slice(2), vehicle.wheels];
    const wet = rear.some((wheel) => wheel.ground.surface.wet && wheel.load > 100);
    const moving = Math.abs(vehicle.speed);

    due.smoke = run.spinning && !wet ? due.smoke + dt * (44 + 19 * Math.min(8, slip)) * (0.5 + 0.5 * hot) : 0;
    for (; due.smoke >= 1; due.smoke--) {
      const side = random() < 0.5 ? -1 : 1;
      const wheel = vehicle.wheels[side > 0 ? 3 : 2];
      const [behind, aside, out, away] = [0.12 + 0.3 * random(), side * 0.12 * random(), side * (0.9 - 1.7 * random() ** 1.5), 0.6 + (1.2 + slip * 0.16) * random()];
      add({
        x: wheel.x + shown.x + right[0] * aside + back[0] * behind, y: 0.1 + 0.16 * random(), z: wheel.z + shown.z + right[2] * aside + back[2] * behind,
        vx: right[0] * out + back[0] * away, vy: 0.35 + 0.75 * random(), vz: right[2] * out + back[2] * away,
        age: 0, life: 1.7 + 2.6 * random() * (0.4 + 0.6 * hot), size: 0.17 + 0.16 * random(), grow: 1.0 + 1.5 * random(),
        thick: Math.min(0.78, 0.26 + slip / 18) * (0.4 + 0.6 * hot), tone: 0.70 + 0.16 * random(), spin: (random() - 0.5) * 1.5, turn: random() * 6.28,
      });
    }
    // Water thrown up by the tires, and what they still carry a moment later.
    due.spray = wet && (run.spinning || moving > 3) ? due.spray + dt * (30 + 8 * Math.min(10, slip + moving * 0.4)) : 0;
    for (; due.spray >= 1; due.spray--) {
      const wheel = rear[random() < 0.5 ? 0 : 1];
      const [out, away] = [(random() - 0.5) * 1.3, 1 + (2 + slip * 0.35) * random()];
      add({
        x: wheel.x + shown.x + back[0] * 0.3 + right[0] * out * 0.12, y: 0.06 + 0.1 * random(), z: wheel.z + shown.z + back[2] * 0.3 + right[2] * out * 0.12,
        vx: right[0] * out + back[0] * away, vy: 0.7 + 1.5 * random(), vz: right[2] * out + back[2] * away,
        age: 0, life: 0.45 + 0.5 * random(), size: 0.07 + 0.1 * random(), grow: 0.8 + 0.6 * random(), thick: 0.26, tone: 0.62, spin: 0, turn: random() * 6.28,
      });
    }
    // Dust and grass off the road, and grit that a fast car lifts.
    const off = others.filter((wheel) => wheel.ground.surface.drag > 3 && wheel.load > 100);
    due.dust = off.length && moving > 2 ? due.dust + dt * Math.min(60, moving * 3) : 0;
    for (; due.dust >= 1; due.dust--) {
      const wheel = off[Math.floor(random() * off.length)];
      add({
        x: wheel.x + shown.x, y: 0.08, z: wheel.z + shown.z, vx: back[0] * moving * 0.12 + random() - 0.5, vy: 0.4 + random() * 0.9, vz: back[2] * moving * 0.12 + random() - 0.5,
        age: 0, life: 1.4 + 1.6 * random(), size: 0.2 + 0.2 * random(), grow: 1.1 + random(), thick: 0.3, tone: 0.42, spin: random() - 0.5, turn: random() * 6.28,
      });
    }

    let n = 0;
    for (let i = alive.length; i--; ) {
      const puff = alive[i];
      puff.age += dt;
      if (puff.age >= puff.life) alive.splice(i, 1);
    }
    for (const puff of alive) {
      const share = puff.age / puff.life,
        slow = Math.exp(-1.5 * dt);
      // It is carried off by the wind once it has lost its own way.
      puff.vx = (puff.vx - 0.45) * slow + 0.45;
      puff.vz = (puff.vz - 0.55) * slow + 0.55;
      puff.vy = (puff.vy - 0.16) * slow + 0.16;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      const size = puff.size + puff.grow * Math.sqrt(share) * Math.min(1, puff.life / 2);
      where.setXYZW(n, puff.x, Math.max(puff.y, size * 0.42), puff.z, size);
      look.setXYZW(n, puff.thick * Math.min(1, share * 16) * (1 - share) ** 1.4, share, puff.turn + puff.spin * puff.age, puff.tone);
      more.setX(n, (puff.turn * 7.31) % 1);
      n++;
    }
    shape.instanceCount = n;
    cloud.visible = n > 0;
    if (n) for (const attribute of [where, look, more]) attribute.needsUpdate = true;
    return n > 0;
  };
}

let tile: THREE.DataTexture | undefined;
/** Four billows: the way they face, how deep their folds are and how thick they stand. */
function puffTile() {
  if (tile) return tile;
  const size = 88,
    data = new Uint8Array(size * size * 16);
  let state = 5;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const half = size;
  for (let cy = 0; cy < 2; cy++)
    for (let cx = 0; cx < 2; cx++) {
      // Balls on balls, seen from the front.
      const balls = Array.from({ length: 46 }, () => {
        const [a, r] = [random() * 6.283, 0.66 * Math.sqrt(random())];
        const reach = 0.14 + 0.24 * random() * (1.15 - r);
        return [Math.cos(a) * r, Math.sin(a) * r, 0.5 * Math.sqrt(Math.max(0, 0.6 - r * r)) + 0.2 * random(), reach];
      });
      const high = new Float32Array(half * half),
        many = new Float32Array(half * half);
      for (let y = 0; y < half; y++)
        for (let x = 0; x < half; x++) {
          const [u, v] = [(x + 0.5) / half * 2 - 1, (y + 0.5) / half * 2 - 1];
          let top = 0,
            sum = 0;
          for (const [bx, by, bz, r] of balls) {
            const d = r * r - (u - bx) ** 2 - (v - by) ** 2;
            if (d <= 0) continue;
            const rise = bz + Math.sqrt(d);
            top = Math.max(top, rise) + 0.12 * Math.max(0, Math.min(top, rise) - Math.max(top, rise) + 0.15);
            sum += Math.sqrt(d);
          }
          high[y * half + x] = top;
          many[y * half + x] = sum;
        }
      // Soft edges: a small blur of the heights.
      const at = (field: Float32Array, x: number, y: number) => field[Math.min(half - 1, Math.max(0, y)) * half + Math.min(half - 1, Math.max(0, x))];
      const blur = (field: Float32Array) => field.map((_, i) => {
        const [x, y] = [i % half, Math.floor(i / half)];
        let sum = 0;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) sum += at(field, x + a, y + b);
        return sum / 25;
      });
      const [h, m] = [blur(blur(high)), blur(blur(many))];
      for (let y = 0; y < half; y++)
        for (let x = 0; x < half; x++) {
          const [dx, dy] = [(at(h, x + 1, y) - at(h, x - 1, y)) * half * 0.22, (at(h, x, y + 1) - at(h, x, y - 1)) * half * 0.22];
          const long = Math.hypot(dx, dy, 1);
          const hollow = Math.min(1, Math.max(0, (at(h, x + 7, y) + at(h, x - 7, y) + at(h, x, y + 7) + at(h, x, y - 7)) / 4 - h[y * half + x]) * 5);
          const to = ((cy * half + y) * size * 2 + cx * half + x) * 4;
          data.set([(-dx / long * 0.5 + 0.5) * 255, (-dy / long * 0.5 + 0.5) * 255, hollow * 255, Math.min(255, m[y * half + x] * 330)], to);
        }
    }
  tile = new THREE.DataTexture(data, size * 2, size * 2);
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}
