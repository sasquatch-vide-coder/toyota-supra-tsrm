import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Car } from "./cars";
import { cutHood, cutTips } from "./dress";
import { finishFor, type Uniforms } from "./finishes";
import type { Driven } from "./driven";
import { MPH } from "./simulation";
import { hang, isTire, mount } from "./tires";
import { shows, type Levels } from "./upgrades";

// Each Supra is modelled and lit by scripts/supra_model.
const SHADE = { x: -3.4, z: -3.2, width: 5, length: 12.4 };

export async function loadSupra({ id }: Car) {
  const textures = new THREE.TextureLoader();
  const models = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [model, tires, pipes, shade, sheet, grain] = await Promise.all([
    models.loadAsync("/drag/" + id + ".glb"),
    models.loadAsync("/drag/" + id + "-tires.glb"),
    models.loadAsync("/drag/" + id + "-pipes.glb"),
    ...[id + "-shade", id + "-panel", "grain"].map((name) => textures.loadAsync("/drag/" + name + ".webp")),
  ] as const);
  return { model: model.scene, tires: tires.scene, pipes: pipes.scene, shade, sheet, grain };
}

export function makeSupra(
  spec: Car,
  { model, tires, pipes, shade, sheet, grain }: Awaited<ReturnType<typeof loadSupra>>,
  sunColor: THREE.Color,
  probe: THREE.Vector3,
  sun = 1,
  circuit = false, // hills, and a sun that comes from any side
) {
  shade.flipY = sheet.flipY = false;
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = grain.anisotropy = 8;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  const rearTarget = new THREE.WebGLRenderTarget(640, 176, { type: THREE.HalfFloatType, samples: 4 });
  const sideTarget = new THREE.WebGLRenderTarget(320, 240, { type: THREE.HalfFloatType, samples: 4 });
  const shared: Uniforms = {
    carAt: { value: new THREE.Matrix4() },
    aligned: { value: circuit ? 0 : 1 },
    skyShare: { value: 1 },
    seated: { value: 0 },
    grain: { value: grain },
    shade: { value: shade },
    sheet: { value: sheet },
    shadeArea: { value: new THREE.Vector4(SHADE.x, SHADE.z, 1 / SHADE.width, 1 / SHADE.length) },
    sunColor: { value: sunColor },
    probe: { value: probe },
    rearView: { value: rearTarget.texture },
    sideView: { value: sideTarget.texture },
    behind: { value: new THREE.Matrix4() },
    aim: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  };

  const car = new THREE.Group(),
    body = new THREE.Group();
  car.add(body);
  const finishes = new Map<string, THREE.MeshPhysicalMaterial>();
  const nodes: Record<string, THREE.Object3D> = {};
  let rearview!: THREE.Mesh, side!: THREE.Mesh;
  const finish = (name: string, part: string) => {
    const key = (part === "body" || part === "wheel" ? part : "cabin") + "/" + name;
    if (!finishes.has(key)) finishes.set(key, finishFor(name, spec, shared, part, sun, circuit));
    return finishes.get(key)!;
  };
  const tailpipes = [...pipes.clone().children];
  // The loaded model stays whole, for another car of the same kind.
  for (const node of [...model.clone().children, ...tires.clone().children, ...tailpipes]) {
    nodes[node.name] = node;
    node.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      const name = item.material.name as string;
      // The light of the garage is on the tailpipes, so they take that of the place they are in, as the wheels do.
      item.material = finish(name, isTire(node.name) || tailpipes.includes(node) ? "wheel" : node.name);
      item.receiveShadow = true;
      item.castShadow = !item.material.transparent;
      if (item.material.transparent) item.renderOrder = name === "lens" ? 3 : 4;
      if (name === "rearview") rearview = item;
      if (name === "mirror") side = item;
    });
    if (node.name !== "wheel" && !isTire(node.name)) body.add(node);
  }
  const wheels = spec.axles.flatMap((z) =>
    [-1, 1].map((x) => {
      const wheel = nodes.wheel.clone();
      wheel.position.set(spec.hub[0] * x, spec.hub[1], z);
      wheel.rotation.y = (x * Math.PI) / 2;
      car.add(wheel);
      return wheel;
    }),
  );
  for (const node of Object.values(nodes)) if (isTire(node.name)) hang(wheels, node);

  const painted = nodes.body.getObjectByProperty("material", finish("paint", "body")) as THREE.Mesh;
  const tips = ["chrome", "void"].map((name) => cutTips(nodes.body.getObjectByProperty("material", finish(name, "body")) as THREE.Mesh));
  let hood: THREE.Mesh | undefined;
  let worn = "";
  /** Shows what can be seen of the upgrades with the hood shut. */
  function wear({ tires = 0, exhaust = 0, weight = 0 }: Levels = {}) {
    const now = [tires, exhaust, weight].join();
    if (now === worn) return;
    worn = now;
    mount(wheels, tires);
    for (const pipe of tailpipes) pipe.visible = shows(pipe.name, { exhaust });
    for (const tip of tips) if (tip) tip.visible = !exhaust;
    if (weight === 2) hood ??= cutHood(painted);
    if (hood) hood.material = finish(weight === 2 ? "carbon" : "paint", "body");
  }
  wear(spec.kit);
  const needles = Object.entries(spec.needles);
  const rest = new Map(["steering", ...Object.keys(spec.needles)].map((n) => [n, nodes[n].quaternion.clone()]));
  const turn = new THREE.Quaternion(),
    axis = new THREE.Vector3(0, 0, 1);
  const rotate = (name: string, degrees: number) =>
    nodes[name].quaternion.copy(rest.get(name)!).multiply(turn.setFromAxisAngle(axis, THREE.MathUtils.degToRad(degrees)));

  // The traced shadow multiplies the road instead of a second, softer sun shadow.
  const catcher = new THREE.PlaneGeometry(SHADE.width, SHADE.length).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(
    catcher,
    new THREE.ShaderMaterial({
      uniforms: { shade: { value: shade }, aligned: shared.aligned },
      vertexShader: `varying vec2 at,place; void main(){at=vec2(uv.x,1.-uv.y); place=position.xz+vec2(${(SHADE.x + SHADE.width / 2).toFixed(3)},${(SHADE.z + SHADE.length / 2).toFixed(3)}); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      // Traced for a car that faces down the strip. Turned any other way it only stays dark underneath, and the live shadow takes over.
      fragmentShader:
        "uniform sampler2D shade; uniform float aligned; varying vec2 at,place; void main(){vec3 s=texture2D(shade,at).rgb; vec2 past=max(abs(place)-vec2(.68,2.),0.); gl_FragColor=vec4(mix(vec3(1.-.82*exp(-dot(past,past)*11.)),s*s,aligned),1.);}",
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    }),
  );
  ground.position.set(SHADE.x + SHADE.width / 2, 0.008, SHADE.z + SHADE.length / 2);
  ground.renderOrder = 1;
  // Red light the tail lamps throw on the road while the brakes hold the car.
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.6).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      vertexShader: "varying vec2 at; void main(){at=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "varying vec2 at; void main(){vec2 p=vec2((at.x-.5)*3.4,(1.-at.y)*2.6+.02); float g=0.; for(int s=0;s<2;s++){float x=p.x-(s==0?-.5:.5); float d=p.y*p.y+x*x+.4; g+=p.y*.63/(d*d);} float edge=smoothstep(2.6,1.4,p.y)*smoothstep(1.7,1.,abs(p.x)); gl_FragColor=vec4(vec3(1.,.03,.02)*g*edge*.022,0.);}",
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true, // leaves the alpha alone: it says how well the road mirrors
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  glow.position.set(0, 0.011, 3.45);
  glow.renderOrder = 2;
  if (!circuit) car.add(ground, glow);
  // Flat on the road around the car, for the shadow the sun throws when the traced one no longer fits.
  const cast = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  // Only the cars' own shadows: the road already shows those of the buildings, and in them a car casts none.
  cast.material.onBeforeCompile = (shader) => {
    const at = (i: number) => `getShadow(directionalShadowMap[${i}],directionalLightShadows[${i}].shadowMapSize,1.,directionalLightShadows[${i}].shadowBias,directionalLightShadows[${i}].shadowRadius,vDirectionalShadowCoord[${i}])`;
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", `float carShadow(){\n#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 2\nreturn mix(1.,${at(1)}*${at(2)},${at(0)});\n#else\nreturn 1.;\n#endif\n}\nvoid main() {`).replace("getShadowMask()", "carShadow()");
  };
  cast.position.y = 0.007;
  cast.receiveShadow = true;
  cast.renderOrder = 1;
  if (!circuit) car.add(cast);

  const brakes = finishes.get("body/redlens")!,
    markers = finishes.get("body/amber")!;
  markers.emissiveIntensity = 0.1;
  finishes.get("cabin/needle")!.emissiveIntensity = 0.3;

  // The mirror is a window: its corners frame what a camera behind it sees.
  const at = rearview.geometry.getAttribute("position"),
    uv = rearview.geometry.getAttribute("uv");
  const pick = (score: (i: number) => number) =>
    Array.from({ length: at.count }, (_, i) => i).reduce((a, b) => (score(b) > score(a) ? b : a));
  const three = [pick((i) => -uv.getX(i)), pick((i) => uv.getX(i)), pick((i) => uv.getY(i))];
  const [pa, pb, pc] = three.map((i) =>
    new THREE.Vector3().fromBufferAttribute(at as THREE.BufferAttribute, i).multiplyScalar(rearview.scale.x).add(rearview.position),
  );
  const [ua, ub, uc] = three.map((i) => new THREE.Vector2().fromBufferAttribute(uv as THREE.BufferAttribute, i));
  const solve = new THREE.Matrix3().set(1, ua.x, ua.y, 1, ub.x, ub.y, 1, uc.x, uc.y).invert().elements;
  const plane = [0, 1, 2].map((row) =>
    new THREE.Vector3()
      .addScaledVector(pa, solve[row])
      .addScaledVector(pb, solve[row + 3])
      .addScaledVector(pc, solve[row + 6]),
  );
  const [corner, across, down] = plane;
  const width = across.length(),
    height = down.length();
  const right = across.clone().divideScalar(width),
    up = down.clone().divideScalar(-height),
    back = right.clone().cross(up);
  const eye = new THREE.Vector3(...spec.eye),
    behindGlass = eye.clone().addScaledVector(back, -2 * eye.clone().sub(corner).dot(back));
  const reach = corner.clone().sub(behindGlass);
  const near = Math.abs(reach.dot(back));
  const farRight = reach.dot(right),
    farUp = reach.dot(up);
  const mirrorView = new THREE.PerspectiveCamera();
  mirrorView.projectionMatrix.makePerspective(farRight, farRight + width, farUp, farUp - height, near, 900);
  mirrorView.projectionMatrixInverse.copy(mirrorView.projectionMatrix).invert();
  mirrorView.position.copy(behindGlass);
  mirrorView.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
  body.add(mirrorView);
  const [mx, my, mz] = spec.mirror;
  const sideView = new THREE.PerspectiveCamera(46, 4 / 3, 0.08, 900);
  sideView.position.set(-mx - 0.09, my + 0.005, mz + 0.07);
  sideView.rotation.y = Math.PI;
  body.add(sideView);

  // Both door mirrors are set for the driver: horizon in the middle, a sliver of the flank inside.
  (shared.aim.value as THREE.Vector3[]).forEach((aim, i) => {
    const s = i ? 1 : -1;
    const sight = new THREE.Vector3(mx * s, my, mz).sub(eye).normalize();
    aim.set(0.17 * s, -0.035, 1).normalize().sub(sight).normalize();
  });

  let turnSide = false;
  /** Draws what the mirrors show; while racing they take turns. */
  function reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, both: boolean) {
    turnSide = !turnSide;
    rearview.visible = side.visible = false;
    if (both || turnSide) {
      renderer.setRenderTarget(sideTarget);
      renderer.render(scene, sideView);
      (shared.behind.value as THREE.Matrix4).multiplyMatrices(sideView.projectionMatrix, sideView.matrixWorldInverse);
    }
    if (both || !turnSide) {
      renderer.setRenderTarget(rearTarget);
      renderer.render(scene, mirrorView);
    }
    renderer.setRenderTarget(null);
    rearview.visible = side.visible = true;
  }

  const basis = [0, 1, 2].map(() => new THREE.Vector3());
  /** Stands the car on the ground under its wheels, however that slopes. */
  function stand({ x, z, yaw, wheels: [a, b, c, d], setup: { axles, track } }: Driven["vehicle"]) {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const [front, rear] = [(a.ground.height + b.ground.height) / 2, (c.ground.height + d.ground.height) / 2];
    const [right, up, back] = basis;
    back.set(sin, (rear - front) / (axles[1] - axles[0]), cos).normalize();
    right.set(cos, (b.ground.height + d.ground.height - a.ground.height - c.ground.height) / 2 / track, -sin);
    up.crossVectors(back, right).normalize();
    right.crossVectors(up, back);
    car.quaternion.setFromRotationMatrix(car.matrix.makeBasis(right, up, back));
    car.position.set(x, front + ((rear - front) * -axles[0]) / (axles[1] - axles[0]), z);
  }

  const DROOP = 0.08; // m a wheel hangs down once it is off the ground
  /** Shows a car that jumps or tumbles just as its body lies in the air, with the wheels hanging from it. */
  function fly({ position, right, up, back, wheels: four, setup: { center } }: Driven["vehicle"]) {
    car.quaternion.setFromRotationMatrix(car.matrix.makeBasis(basis[0].fromArray(right), basis[1].fromArray(up), basis[2].fromArray(back)));
    car.position.fromArray(position).addScaledVector(basis[1], -center.height).addScaledVector(basis[2], -center.z);
    body.rotation.set(0, 0, 0);
    body.position.y = 0;
    four.forEach(({ squash, travel }, i) => (wheels[i].position.y = spec.hub[1] - (squash > 0 ? THREE.MathUtils.clamp(travel, -0.1, DROOP) : DROOP)));
  }

  /** Shows the car as it stands and drives. `shown` is how far from where it is. */
  function update(run: Driven, shown: { x: number; z: number; yaw: number }, time: number, cockpit: boolean) {
    const { vehicle } = run;
    wear(run.car.kit);
    const flying = circuit && (vehicle.up[1] < 0.8 || vehicle.wheels.some((wheel) => wheel.squash <= 0));
    if (circuit && !flying) stand(vehicle);
    else if (!circuit) {
      car.position.x = vehicle.x + shown.x;
      car.position.z = vehicle.z + shown.z;
      const yaw = (car.rotation.y = vehicle.yaw + shown.yaw);
      const aligned = (shared.aligned.value = THREE.MathUtils.smoothstep(Math.cos(yaw), 0.984, 0.998));
      cast.rotation.y = -yaw;
      cast.visible = aligned < 1;
      cast.material.opacity = 0.62 * (1 - aligned);
    }
    shared.seated.value = cockpit ? 1 : 0;
    // The body rides on its springs: back on its haunches under power, nose down under braking.
    const { pitch, roll, rise } = vehicle.lean;
    body.rotation.set(pitch + (run.loaded ? Math.sin(time * 0.082) * 0.00045 : 0), 0, roll);
    body.position.y = rise;
    brakes.emissiveIntensity = run.braking ? 0.42 : 0.06;
    glow.visible = run.braking;
    const { steer } = vehicle.controls;
    // Each wheel rests at its own angle, as they do on a parked car.
    wheels.forEach((wheel, i) => {
      const side = Math.sign(wheel.position.x);
      wheel.rotation.z = 0.35 + i * 1.9 - side * vehicle.wheels[i].angle;
      wheel.rotation.y = (side * Math.PI) / 2 + (i < 2 ? steer * vehicle.setup.lock : 0);
      // Off the ground it hangs from the car.
      if (circuit) wheel.position.y = spec.hub[1] + Math.max(0, vehicle.wheels[i].travel - DROOP);
    });
    if (flying) fly(vehicle);
    car.updateMatrix();
    (shared.carAt.value as THREE.Matrix4).copy(car.matrix).invert();
    const dials = { rpm: run.rpm, mph: run.speed * MPH, boost: run.boost };
    for (const [name, angle] of needles) rotate(name, angle(dials));
    rotate("steering", steer * 400);
    car.updateMatrixWorld();
  }

  function repaint(color: [number, number, number]) {
    for (const [key, material] of finishes) if (key.endsWith("/paint")) material.color.setRGB(...color);
  }
  function dispose() {
    for (const t of [shade, sheet, grain, rearTarget, sideTarget]) t.dispose();
  }
  return { car, body, cast, eye, shared, wear, update, reflect, repaint, dispose };
}
