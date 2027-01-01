import * as THREE from "three";
import { barriers, floodlights, gantry } from "./barriers";
import { batch, paint } from "./geometry";
import { grounds, roads } from "./grounds";
import { land } from "./land";
import { boards, crowd, wave } from "./life";
import { LAYER, type Site } from "./light";
import { paddock } from "./paddock";
import { pavement } from "./pavement";
import { raceway } from "./raceway";
import { startLights } from "./startlights";
import { makeStuff } from "./stuff";
import type { Passing } from "./driven";

export { TREE } from "./startlights";

const NAMES = ["sky", "road", "normal", "wall", "verge", "plants", "grass", "people"] as const;
type Maps = Record<(typeof NAMES)[number], THREE.Texture>;
export async function loadMaps() {
  const loader = new THREE.TextureLoader();
  const loaded = await Promise.all(NAMES.map((name) => loader.loadAsync("/drag/" + name + ".webp")));
  const maps = Object.fromEntries(NAMES.map((name, i) => [name, loaded[i]])) as Maps;
  for (const [name, map] of Object.entries(maps)) if (name !== "normal" && name !== "people") map.colorSpace = THREE.SRGBColorSpace;
  for (const map of [maps.road, maps.normal, maps.wall, maps.verge]) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
  }
  maps.sky.wrapS = THREE.RepeatWrapping;
  return maps;
}

function randomSource() {
  let state = 1627;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Everything at the raceway but the cars. `live` moves what moves. */
export function makeTrack(scene: THREE.Scene, maps: Maps, site: Site) {
  const glow = paint(128, 128, (c) => {
    const fade = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, "white");
    fade.addColorStop(0.18, "#ffffff88");
    fade.addColorStop(0.48, "#ffffff20");
    fade.addColorStop(1, "#ffffff00");
    c.fillStyle = fade;
    c.fillRect(0, 0, 128, 128);
  });
  const stuff = makeStuff(site, maps.wall);
  const track = new THREE.Group();
  scene.add(track);
  const wear = pavement(track, site, maps.road, maps.normal, randomSource());
  roads(track, site, maps.road, maps.normal);
  const country = land(track, site, maps);
  // What stands still is merged by material, but not into pieces so long that they are always in view.
  const near = new THREE.Group(),
    far = new THREE.Group();
  track.add(near, far);
  const { seats, flags } = raceway(near, site, stuff);
  seats.push(...paddock(near, site, stuff));
  barriers(far, site, stuff);
  grounds(far, site, stuff);
  floodlights(far, site, stuff);
  gantry(far, site, stuff);
  const score = boards(far, site, stuff);
  for (const group of [near, far]) {
    batch(group, 130);
    group.children.forEach((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const solid = m.material instanceof THREE.MeshStandardMaterial && !m.material.transparent;
      m.castShadow = solid;
      m.receiveShadow = m.material instanceof THREE.MeshStandardMaterial;
      if (solid) m.layers.enable(LAYER.still);
    });
  }
  crowd(track, site, maps.people, seats);
  wave(track, site, flags);
  const lights = startLights(scene, site, stuff, glow);
  let before = 0;
  return {
    wear,
    ...lights,
    /** Wind, the crowd and the boards. */
    live(seconds: number, run: Passing, foe: Passing) {
      const { clock, cheer } = site.uniforms;
      clock.value = seconds % 3600;
      const passed = Math.min(0.1, Math.max(0, seconds - before));
      before = seconds;
      // Nobody sits still for a race, least of all when it is close.
      const racing = [run, foe].filter(({ phase }) => phase === "running" || phase === "green").length;
      const done = [run, foe].some(({ phase }) => phase === "finished") && Math.abs(run.vehicle.speed) > 4 && run.vehicle.z < -300;
      const loud = done ? 1 : racing ? 0.42 + 0.3 * THREE.MathUtils.smoothstep(run.distance, 60, 380) : run.spinning ? 0.5 : run.phase === "countdown" ? 0.16 : 0.05;
      cheer.value += (loud - cheer.value) * (1 - Math.exp(-passed * (loud > cheer.value ? 2.4 : 0.45)));
      score([run, foe]);
    },
    extra: [glow, country.map],
  };
}
