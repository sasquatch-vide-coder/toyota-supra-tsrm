import * as THREE from "three";
import { AIR, now, SUN, SUNLIGHT } from "./light";
import type { Driven } from "./driven";

const COUNT = 420;
type Puff = { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; thick: number; tone: number; spin: number; turn: number; floor: number; wide: number; dense: number };

/**
 * Smoke that boils off the rear tires while they spin, thicker the hotter they get, spray from the water and dust
 * from beside the road. Each puff is a ball of cloud that the sun reaches through the others, and that thins out where it
 * meets the car or the ground. `eye` tells how far away the picture behind it is.
 */
export function makeSmoke(scene: THREE.Scene, camera: THREE.Camera, eye: Record<"depth" | "near" | "far" | "pixel", THREE.IUniform>, fog = 0.00115) {
  const shape = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(2, 2);
  shape.index = card.index;
  shape.setAttribute("position", card.attributes.position);
  const [where, look, more] = [4, 4, 3].map((n) => new THREE.InstancedBufferAttribute(new Float32Array(COUNT * n), n).setUsage(THREE.DynamicDrawUsage));
  shape.setAttribute("where", where); // middle and radius
  shape.setAttribute("look", look); // thickness, share of its life, turn, tone
  shape.setAttribute("seed", more); // which picture, how much sun gets to it, and how high the ground is
  const material = new THREE.ShaderMaterial({
    uniforms: { ...eye, fogDensity: { value: fog }, puffs: { value: puffTile() } },
    vertexShader: `
      attribute vec4 where,look; attribute vec3 seed;
      varying vec2 vAt; varying vec4 vLook; varying vec3 vWorld,vRight,vUp; varying float vSeed,vRadius,vSun,vDeep,vFloor;
      void main(){
        vAt=position.xy; vLook=look; vSeed=seed.x; vSun=seed.y; vFloor=seed.z; vRadius=where.w;
        vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
        vec3 p=where.xyz+(right*position.x+up*position.y)*where.w;
        vWorld=p; vRight=right; vUp=up;
        vec4 seen=viewMatrix*vec4(p,1.); vDeep=-seen.z;
        gl_Position=projectionMatrix*seen;
      }`,
    fragmentShader: `
      uniform sampler2D puffs,depth; uniform float fogDensity,near,far; uniform vec2 pixel;
      varying vec2 vAt; varying vec4 vLook; varying vec3 vWorld,vRight,vUp; varying float vSeed,vRadius,vSun,vDeep,vFloor;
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
        float dense=smoothstep(.06,.62,(1.-r*r)*1.5-ragged*(.85+.75*vLook.y))*vLook.x;
        puff.rgb=mix(puff.rgb,frill.rgb,.45);
        dense*=smoothstep(-.02,.10+vRadius*.42,vWorld.y-vFloor);    // soft where it touches the ground
        dense*=smoothstep(1.5,5.8,length(vWorld-cameraPosition));    // where the eye is inside it
        float behind=near*far/(far-textureLod(depth,gl_FragCoord.xy*pixel,0.).r*(far-near))-vDeep;
        dense*=smoothstep(-.45,.6,behind/vRadius);                   // and round the car
        if(dense<.004) discard;
        vec2 slope=(puff.rg*2.-1.); slope=mat2(c,-s,s,c)*slope;
        vec3 n=normalize(vRight*(slope.x*1.5+vAt.x*.5)+vUp*(slope.y*1.5+vAt.y*.5)+cross(vRight,vUp)*.6);
        vec3 way=normalize(vWorld-cameraPosition);
        const vec3 sunny=vec3(${SUNLIGHT.toArray().map((v) => v.toFixed(3)).join()});
        // Sun on it, through it, and the sky all round.
        float on=clamp(dot(n,SUNWAY)*.6+.4,0.,1.), through=pow(max(dot(way,SUNWAY),0.),5.)*(1.-.55*puff.b);
        vec3 light=sunny*(on*.42+through*.30*(1.3-dense))*(1.-.6*puff.b)*vSun+${now().puffs}*(.62+.38*n.y)*(1.-.35*puff.b)*(.5+.5*vSun);
        vec3 color=vLook.w*light;
        float reach=length(vWorld-cameraPosition);
        color=mix(color,haze(way),veil(reach,cameraPosition.y,vWorld.y-cameraPosition.y));
        gl_FragColor=vec4(color,dense);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const cloud = new THREE.Mesh(shape, material);
  cloud.frustumCulled = false;
  cloud.renderOrder = 6;
  cloud.visible = false;
  scene.add(cloud);

  const alive: Puff[] = [];
  const dues = new WeakMap<Driven, { smoke: number; spray: number; dust: number; steam: number; energy: number }>(); // of each car
  let last = 0;
  const ahead = new THREE.Vector3();
  const { random } = Math;
  const add = (made: Omit<Puff, "wide" | "dense" | "floor">, floor: number) => {
    const puff = { ...made, y: made.y + floor, floor, wide: made.size, dense: 0 };
    if (alive.length >= COUNT) alive.shift();
    alive.push(puff);
  };

  /** What a car throws up. `x` and `z` are how far it is shown from where it is. */
  function rise(run: Driven, shown: { x: number; z: number }, dt: number) {
    let due = dues.get(run);
    if (!due) dues.set(run, (due = { smoke: 0, spray: 0, dust: 0, steam: 0, energy: run.vehicle.damage?.energy ?? 0 }));
    const { vehicle, slip, heat } = run;
    const { right, back } = vehicle;
    const hot = THREE.MathUtils.smoothstep(heat, 35, 95);
    const [rear, others] = [vehicle.wheels.slice(2), vehicle.wheels];
    const wet = rear.some((wheel) => wheel.ground.surface.wet && wheel.load > 100);
    const moving = Math.abs(vehicle.speed);

    // A car on the move draws its smoke out: more puffs, wider and thinner, so that they still make one trail.
    const boils = (24 + 6 * Math.min(8, slip)) * (0.5 + 0.5 * hot);
    const past = Math.hypot(vehicle.speed, vehicle.sideways);
    const trail = Math.max(0, past - 3) * 3.4;
    const thin = (boils / (boils + trail)) ** 0.8;
    const way = [-back[0] * vehicle.speed + right[0] * vehicle.sideways, -back[2] * vehicle.speed + right[2] * vehicle.sideways];
    due.smoke = run.spinning && !wet && rear.some((wheel) => wheel.load > 0) ? due.smoke + dt * (boils + trail) : 0;
    for (; due.smoke >= 1; due.smoke--) {
      const side = random() < 0.5 ? -1 : 1;
      const wheel = vehicle.wheels[side > 0 ? 3 : 2];
      const [behind, aside, out, away] = [0.12 + 0.3 * random(), side * 0.12 * random(), side * (0.9 - 1.7 * random() ** 1.5), 1.2 + (2.2 + Math.min(12, slip) * 0.3) * random()];
      const ago = random() * dt; // anywhere along the way since the last picture
      add({
        x: wheel.x + shown.x + right[0] * aside + back[0] * behind - way[0] * ago, y: 0.1 + 0.16 * random(), z: wheel.z + shown.z + right[2] * aside + back[2] * behind - way[1] * ago,
        // The air behind a moving car takes some of it along.
        vx: right[0] * out + back[0] * away + way[0] * (1 - thin) * 0.3 * random(), vy: 0.25 + 1.0 * random() ** 2, vz: right[2] * out + back[2] * away + way[1] * (1 - thin) * 0.3 * random(),
        age: 0, life: (1.3 + 2.4 * random() * (0.4 + 0.6 * hot)) * (0.6 + 0.4 * thin), size: 0.2 + 0.14 * random() + 0.14 * (1 - thin), grow: 0.7 + 1.1 * random() + 0.7 * (1 - thin),
        thick: Math.min(0.95, 0.4 + slip / 14) * (0.4 + 0.6 * hot) * thin, tone: 0.70 + 0.16 * random(), spin: (random() - 0.5) * 1.5, turn: random() * 6.28,
      }, wheel.ground.height);
    }
    // Water thrown up by the tires, and what they still carry a moment later.
    const rainy = wet && vehicle.wheels[0].ground.surface.wet && now().mood === "rain";
    if (rainy) {
      // On a wet road a car draws a whole cloud of it along.
      due.spray = moving > 7 ? due.spray + dt * Math.min(58, moving * 1.5) : 0;
      for (; due.spray >= 1; due.spray--) {
        const wheel = vehicle.wheels[Math.floor(random() * 4)], ago = random() * dt, fast = Math.min(1, moving / 45);
        const out = (random() - 0.5) * 2.4;
        add({
          x: wheel.x + back[0] * 0.5 + right[0] * out * 0.1 - way[0] * ago, y: 0.1 + 0.2 * random(), z: wheel.z + back[2] * 0.5 + right[2] * out * 0.1 - way[1] * ago,
          vx: way[0] * (0.25 + 0.3 * random()) + right[0] * out, vy: 0.5 + 1.9 * random() * fast, vz: way[1] * (0.25 + 0.3 * random()) + right[2] * out,
          age: 0, life: 0.6 + 0.8 * random(), size: 0.34 + 0.34 * random(), grow: 1.9 + 1.9 * random(), thick: 0.05 + 0.2 * fast, tone: 0.8, spin: random() - 0.5, turn: random() * 6.28,
        }, wheel.ground.height);
      }
    } else due.spray = wet && (run.spinning || moving > 3) ? due.spray + dt * (30 + 8 * Math.min(10, slip + moving * 0.4)) : 0;
    for (; !rainy && due.spray >= 1; due.spray--) {
      const wheel = rear[random() < 0.5 ? 0 : 1];
      const [out, away] = [(random() - 0.5) * 1.3, 1 + (2 + slip * 0.35) * random()];
      add({
        x: wheel.x + shown.x + back[0] * 0.3 + right[0] * out * 0.12, y: 0.06 + 0.1 * random(), z: wheel.z + shown.z + back[2] * 0.3 + right[2] * out * 0.12,
        vx: right[0] * out + back[0] * away, vy: 0.7 + 1.5 * random(), vz: right[2] * out + back[2] * away,
        age: 0, life: 0.45 + 0.5 * random(), size: 0.07 + 0.1 * random(), grow: 0.8 + 0.6 * random(), thick: 0.26, tone: 0.62, spin: 0, turn: random() * 6.28,
      }, wheel.ground.height);
    }
    const { damage } = vehicle;
    if (damage) {
      const floor = vehicle.wheels[0].ground.height, high = vehicle.position[1] - floor;
      const lost = Math.max(damage.steam, damage.fumes);
      due.steam = lost > 0.03 ? due.steam + dt * (10 + 26 * lost) * Math.max(0.5, Math.min(2, moving / 12)) : 0;
      for (; due.steam >= 1; due.steam--) {
        // Out of the gaps round the hood: white from the radiator, dark from an engine that burns its oil.
        const dark = random() * (damage.steam + damage.fumes) < damage.fumes, out = (random() - 0.5) * 1.1, far = 1.1 + 0.9 * random(), ago = random() * dt;
        add({
          x: vehicle.x + shown.x + right[0] * out - back[0] * far - way[0] * ago, y: high + 0.3, z: vehicle.z + shown.z + right[2] * out - back[2] * far - way[1] * ago,
          vx: way[0] * 0.5 + random() - 0.5, vy: 0.9 + 1.2 * random(), vz: way[1] * 0.5 + random() - 0.5,
          age: 0, life: 1.1 + 1.7 * random(), size: 0.13 + 0.12 * random(), grow: 1 + 1.1 * random(), thick: (dark ? 0.42 : 0.17) * (0.4 + 0.6 * lost), tone: dark ? 0.1 : 1, spin: (random() - 0.5) * 1.4, turn: random() * 6.28,
        }, floor);
      }
      // Dust and powdered plastic out of the crash itself.
      const burst = Math.min(9, (damage.energy - due.energy) / 9000);
      due.energy = damage.energy;
      for (let n = burst; n > random(); n--) {
        const { touch } = damage, a = touch.x + (random() - 0.5) * 1.1, b = touch.z + (random() - 0.5) * 0.7;
        add({
          x: vehicle.x + shown.x + right[0] * a + back[0] * b, y: 0.2 + 0.5 * random(), z: vehicle.z + shown.z + right[2] * a + back[2] * b,
          vx: way[0] * 0.25 + (random() - 0.5) * 5, vy: 0.5 + 1.6 * random(), vz: way[1] * 0.25 + (random() - 0.5) * 5,
          age: 0, life: 0.9 + 1.3 * random(), size: 0.18 + 0.2 * random(), grow: 1.3 + random(), thick: 0.34, tone: 0.48, spin: random() - 0.5, turn: random() * 6.28,
        }, floor);
      }
    }
    // Dust and grass off the road, and grit that a fast car lifts.
    const off = others.filter((wheel) => wheel.ground.surface.drag > 3 && wheel.load > 100);
    due.dust = off.length && !wet && moving > 2 ? due.dust + dt * Math.min(60, moving * 3) : 0;
    for (; due.dust >= 1; due.dust--) {
      const wheel = off[Math.floor(random() * off.length)];
      add({
        x: wheel.x + shown.x, y: 0.08, z: wheel.z + shown.z, vx: back[0] * moving * 0.12 + random() - 0.5, vy: 0.4 + random() * 0.9, vz: back[2] * moving * 0.12 + random() - 0.5,
        age: 0, life: 1.4 + 1.6 * random(), size: 0.2 + 0.2 * random(), grow: 1.1 + random(), thick: 0.3, tone: 0.42, spin: random() - 0.5, turn: random() * 6.28,
      }, wheel.ground.height);
    }
  }

  /** Returns whether any smoke is left. The other cars are where they are shown. */
  return function update(run: Driven, shown: { x: number; z: number }, time: number, others: readonly Driven[] = []) {
    const dt = Math.min(0.05, Math.max(0, (time - last) / 1000));
    last = time;
    rise(run, shown, dt);
    for (const other of others) rise(other, { x: 0, z: 0 }, dt);

    let n = 0;
    for (let i = alive.length; i--; ) {
      const puff = alive[i];
      puff.age += dt;
      if (puff.age >= puff.life) alive.splice(i, 1);
    }
    const gone = (puff: Puff) => puff.x * -ahead.x + puff.y * -ahead.y + puff.z * -ahead.z;
    camera.getWorldDirection(ahead);
    for (const puff of alive) {
      const share = puff.age / puff.life,
        slow = Math.exp(-1.5 * dt);
      // It is carried off by the wind once it has lost its own way.
      puff.vx = (puff.vx - 0.95) * slow + 0.95;
      puff.vz = (puff.vz - 0.3) * slow + 0.3;
      puff.vy = (puff.vy - 0.16) * slow + 0.16;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      const size = puff.size + puff.grow * Math.sqrt(share) * Math.min(1, puff.life / 2);
      puff.wide = size;
      // The same smoke in a bigger ball is thinner.
      puff.dense = puff.thick * Math.min(1, share * 16) * (1 - share) ** 1.2 * Math.min(1, (0.42 / size) ** 1.25);
    }
    // The farthest first, as each is laid over those behind it.
    const order = [...alive].sort((a, b) => gone(a) - gone(b));
    for (const puff of order) {
      let shade = 0;
      for (const other of alive) {
        const [x, y, z] = [other.x - puff.x, other.y - puff.y, other.z - puff.z];
        const along = x * SUN.x + y * SUN.y + z * SUN.z;
        if (along <= 0.05) continue;
        const off = (x * x + y * y + z * z - along * along) / (other.wide * other.wide);
        if (off < 1) shade += other.dense * (1 - off) * Math.min(1, along / other.wide);
      }
      where.setXYZW(n, puff.x, Math.max(puff.y, puff.floor + puff.wide * 0.42), puff.z, puff.wide);
      look.setXYZW(n, puff.dense, puff.age / puff.life, puff.turn + puff.spin * puff.age, puff.tone);
      more.setXYZ(n, (puff.turn * 7.31) % 1, Math.exp(-0.42 * shade), puff.floor);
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
