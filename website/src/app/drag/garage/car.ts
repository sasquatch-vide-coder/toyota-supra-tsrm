import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Car } from "../cars";
import { finishFor, wearLook, type Uniforms } from "../finishes";
import { makeRims } from "../rims";
import { hang, isTire, mount } from "../tires";
import { engineOf, shows } from "../upgrades";
import { ease, type Exhibit } from "./parts";

// The car with hinges, modelled and lit by scripts/supra_model/garage.py and garage_bake.py.
const SHADE = { x: -2.5, z: -3.2, width: 5, length: 6.6 };
const INSIDE = new Set(["cabin", "steering", "tach", "speedo", "boost"]);
const Z = new THREE.Vector3(0, 0, 1);
// The cam covers are painted to go with the cams. Unpainted, the 2JZ's are bare metal.
const BARE = new THREE.Color().setRGB(0.46, 0.46, 0.45);
const COVERS = [undefined, new THREE.Color().setRGB(0.36, 0.01, 0.011), new THREE.Color().setRGB(0.012, 0.05, 0.32)];

export const loadModel = (name: string) =>
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync("/drag/" + name + ".glb");

export async function loadCar({ id }: Car) {
  const textures = new THREE.TextureLoader();
  const [model, shade, sheet, grain] = await Promise.all([
    loadModel(id + "-garage"),
    ...[id + "-garage-shade", id + "-panel", "grain"].map((name) => textures.loadAsync("/drag/" + name + ".webp")),
  ] as const);
  return { model: model.scene, shade, sheet, grain };
}

export function makeCar(spec: Car, { panels, struts: supports }: Exhibit, { model, shade, sheet, grain }: Awaited<ReturnType<typeof loadCar>>, key: THREE.Color, probe: THREE.Vector3) {
  shade.flipY = sheet.flipY = false;
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = grain.anisotropy = 8;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  const shared: Uniforms = {
    seated: { value: 0 },
    grain: { value: grain },
    shade: { value: shade },
    sheet: { value: sheet },
    shadeArea: { value: new THREE.Vector4(SHADE.x, SHADE.z, 1 / SHADE.width, 1 / SHADE.length) },
    sunColor: { value: key },
    probe: { value: probe },
    // The mirrors show the reflected room; only on the strip do they get a view of their own.
    rearView: { value: sheet },
    sideView: { value: sheet },
    behind: { value: new THREE.Matrix4() },
    aim: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  };
  const group = new THREE.Group();
  const finishes = new Map<string, THREE.MeshPhysicalMaterial>();
  const finish = (name: string, node: string) => {
    const part = node === "wheel" || isTire(node) ? "wheel" : INSIDE.has(node) || node.endsWith("_in") ? "cabin" : "body";
    const id = part + "/" + name;
    if (!finishes.has(id)) finishes.set(id, finishFor(name, spec, shared, part));
    return finishes.get(id)!;
  };

  const nodes: Record<string, THREE.Object3D> = {};
  const swappable: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  function add(node: THREE.Object3D) {
    nodes[node.name] = node;
    if (node.name === "fan" || node.name.includes("=")) swappable.push(node);
    node.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      const name = item.material.name as string;
      item.material.dispose();
      item.material = finish(name, node.name);
      item.receiveShadow = true;
      item.castShadow = !item.material.transparent;
      if (item.material.transparent) item.renderOrder = name === "lens" ? 3 : 4;
    });
    if (isTire(node.name)) hang(wheels, node);
    else if (node.name !== "wheel") group.add(node);
  }
  for (const node of [...model.children]) add(node);
  spec.axles.forEach((z, i) =>
    [-1, 1].forEach((x) => {
      const wheel = nodes.wheel.clone();
      wheel.position.set(spec.hub[0] * x, spec.hub[1], z);
      wheel.rotation.set(0, (x * Math.PI) / 2, 0.35 + (i * 2 + (x + 1) / 2) * 1.9);
      group.add(wheel);
      wheels.push(wheel);
    }),
  );

  // Hinged nodes turn about a pivot that the model carries with it.
  type Hinge = { pivot: THREE.Vector3; axis: THREE.Vector3; angle: number };
  const hinges = new Map<string, Hinge>();
  for (const [name, node] of Object.entries(nodes)) {
    if (!node.userData.hinge) continue;
    const { at, axis, angle } = node.userData.hinge;
    hinges.set(name, {
      pivot: new THREE.Vector3(...at),
      axis: new THREE.Vector3(...axis).normalize(),
      angle: THREE.MathUtils.degToRad(angle),
    });
  }
  function turn(name: string, angle: number) {
    const node = nodes[name],
      hinge = hinges.get(name);
    if (!node || !hinge) return;
    node.quaternion.setFromAxisAngle(hinge.axis, angle);
    node.position.copy(hinge.pivot).applyQuaternion(node.quaternion).negate().add(hinge.pivot);
    node.updateMatrixWorld();
  }

  // Gas struts and prop rods follow the panels they hold up.
  const tube = (radius: number, name: string) => {
    const shape = new THREE.CylinderGeometry(radius, radius, 1, 14).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    const light = new Float32Array(shape.getAttribute("position").count * 4).fill(0.62);
    shape.setAttribute("color", new THREE.BufferAttribute(light, 4));
    const mesh = new THREE.Mesh(shape, finish(name, "body"));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const struts = supports.map((s) => {
    const body = new THREE.Vector3(...s.body),
      panel = new THREE.Vector3(...s.panel);
    const barrel = tube(s.prop ? 0.0034 : 0.0085, s.prop ? "steel" : "hard"),
      rod = tube(s.prop ? 0.0034 : 0.0055, s.prop ? "steel" : "chrome");
    barrel.scale.z = panel.distanceTo(body) * 0.94;
    barrel.position.copy(body);
    return { node: s.node, body, panel, barrel, rod };
  });

  /** Moves every panel to its share of open, 0 to 1. */
  function pose(shares: Record<string, number>) {
    for (const [id, panel] of Object.entries(panels))
      for (const name of panel.nodes)
        for (const half of [name, name + "_in"]) turn(half, ease(shares[id]) * (hinges.get(half)?.angle ?? 0));
    for (const { node, body, panel, barrel, rod } of struts) {
      const end = panel.clone().applyMatrix4(nodes[node].matrix);
      barrel.lookAt(end);
      rod.position.copy(body);
      rod.lookAt(end);
      rod.scale.z = end.distanceTo(body);
    }
  }

  const rest = new Map(["steering", ...Object.keys(spec.needles)].map((n) => [n, nodes[n].quaternion.clone()]));
  const roll = new THREE.Quaternion();
  const rotate = (name: string, degrees: number) =>
    nodes[name].quaternion.copy(rest.get(name)!).multiply(roll.setFromAxisAngle(Z, THREE.MathUtils.degToRad(degrees)));
  function engine(rpm: number, turnFan: number) {
    for (const [name, angle] of Object.entries(spec.needles)) rotate(name, angle({ rpm, mph: 0, boost: 0 }));
    turn("fan", turnFan);
  }
  const glow = (name: string, power: number) => {
    const lamp = finishes.get(name);
    if (lamp) lamp.emissiveIntensity = power;
  };
  function lights(level: number) {
    for (const name of ["headlamp", "bowl", "projector"]) glow("body/" + name, 2.6 * level);
    glow("body/redlens", 0.2 * level);
    glow("body/amber", 0.55 * level);
    glow("cabin/needle", 0.1 + 0.4 * level);
  }

  // The traced shadow darkens the floor beneath the car.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(SHADE.width, SHADE.length).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { shade: { value: shade } },
      vertexShader: "varying vec2 at; void main(){at=vec2(uv.x,1.-uv.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform sampler2D shade; varying vec2 at; void main(){vec3 s=texture2D(shade,at).rgb; gl_FragColor=vec4(s*s,1.);}",
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    }),
  );
  ground.position.set(SHADE.x + SHADE.width / 2, 0.004, SHADE.z + SHADE.length / 2);
  ground.renderOrder = 1;
  group.add(ground);

  const covers = finishes.get("body/camcover");
  const cast = covers?.color.clone();
  const skin: THREE.Mesh[] = [];
  nodes.hood.traverse((item) => {
    if (item instanceof THREE.Mesh && item.material.name === "paint") skin.push(item);
  });
  const rims = makeRims(spec.id, wheels, (name) => finish(name, "wheel"));
  const high = spec.hub[1];
  /** Shows the car with the upgrades and the looks it has. The aftermarket parts themselves come in through `add`. */
  function fit(whole: Car) {
    const { kit: levels = {}, look, tune } = whole;
    for (const node of swappable) node.visible = shows(node.name, levels);
    mount(wheels, levels.tires);
    if (covers) {
      const bare = !levels.cams && engineOf(spec.id, levels) === "mk4";
      covers.color.copy(COVERS[levels.cams ?? 0] ?? (bare ? BARE : cast!));
      covers.metalness = bare ? 0.6 : 0;
    }
    for (const mesh of skin) mesh.material = finish(levels.weight === 2 ? "carbon" : "paint", "hood");
    wearLook(finishes, whole);
    rims.show(look, levels.brakes);
    // The body comes down; the wheels and the floor stay where they are.
    const low = (tune?.ride ?? 0) / 1000;
    group.userData.low = low;
    group.position.y = -low;
    for (const wheel of wheels) wheel.position.y = high + low;
    ground.position.y = 0.004 + low;
    rims.follow();
  }

  return {
    group,
    fit,
    add(parts: THREE.Object3D) {
      for (const node of [...parts.children]) add(node);
    },
    nodes,
    ground,
    eye: new THREE.Vector3(...spec.eye),
    pose,
    engine,
    lights,
    seated: (yes: boolean) => void (shared.seated.value = yes ? 0.8 : 0),
    dispose() {
      group.traverse((item) => {
        if (item instanceof THREE.Mesh) item.geometry.dispose();
      });
      finishes.forEach((m) => m.dispose());
      ground.material.dispose();
      [shade, sheet, grain].forEach((t) => t.dispose());
    },
  };
}
