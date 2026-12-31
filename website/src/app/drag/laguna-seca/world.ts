import * as THREE from "three";
import { batch } from "../geometry";
import { LAYER, noiseTile, makeSite } from "../light";
import { crowd, wave } from "../life";
import { grove, meadow, type Caster } from "../plants";
import { loadMaps } from "../track";
import type { Seat } from "../raceway";
import { makeStuff } from "../stuff";
import { buildings } from "./buildings";
import type { Circuit } from "./circuit";
import { makeKit } from "./kit";
import { survey, terrain } from "./terrain";
import { trackside } from "./trackside";

export async function loadWorld() {
  const loader = new THREE.TextureLoader();
  const [maps, ground, hills] = await Promise.all([loadMaps(), ...["ground", "hills"].map((name) => loader.loadAsync(`/drag/laguna/${name}.webp`))]);
  for (const map of [ground, hills]) map.colorSpace = THREE.SRGBColorSpace;
  return { ...maps, ground, hills };
}
export type Maps = Awaited<ReturnType<typeof loadWorld>>;

/** Laguna Seca and the hills round it, on a summer evening. */
export function makeWorld(scene: THREE.Scene, maps: Maps, circuit: Circuit) {
  const noise = noiseTile();
  const land = survey(circuit, maps.ground);
  const site = makeSite(noise, land.field);
  const stuff = makeStuff(site, maps.wall);
  const lay = terrain(scene, site, circuit, land, maps);

  // Coast live oaks almost everywhere, some gums and pines between them, and brush.
  const spots: number[] = [], kinds: number[] = [];
  const cast: Caster[] = [];
  const { plants } = circuit;
  let state = 77;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < plants.length; i += 3) {
    const [x, z, r] = [plants[i] / 20, plants[i + 1] / 20, plants[i + 2] / 100];
    const by = circuit.locate(x, z);
    if (by && Math.abs(by.off) < circuit.edge(by.off, by.station, by.share) + Math.max(3.5, r)) continue;
    const luck = random();
    const brush = r < 1.6;
    const kind = brush ? (luck < 0.6 ? 4 : 5) : luck < 0.8 ? 0 : luck < 0.88 ? 2 : luck < 0.95 ? 1 : 3;
    const size = brush ? r * 2.3 : Math.min(15, r * (kind === 0 ? 2.25 : 2.5) + 0.6);
    spots.push(x, z, size, random());
    kinds.push(kind);
    if (size > 1.2) cast.push({ x, y: circuit.land(x, z), z, size, kind });
  }
  grove(scene, site, land.lie, maps.plants, spots, kinds, cast);
  meadow(scene, site, land.lie, maps.grass, 34000, 26, 0.5, 0, 91);
  meadow(scene, site, land.lie, maps.grass, 90000, 110, 0.72, 0.16, 92);

  // What people built. It is merged by material, in blocks that can be left out when they are out of sight.
  const group = new THREE.Group();
  scene.add(group);
  const seats: Seat[] = [];
  const kit = makeKit(group, circuit);
  buildings(kit, stuff, circuit, seats, random);
  const flags = trackside(group, kit, site, stuff, circuit, seats, random);
  kit.settle();
  batch(group, 150, true);
  for (const part of group.children) {
    if (!(part instanceof THREE.Mesh)) continue;
    const lit = part.material instanceof THREE.MeshStandardMaterial;
    const solid = lit && !part.material.transparent && part.material !== stuff.water();
    part.castShadow = solid;
    part.receiveShadow = lit;
    if (solid) part.layers.enable(LAYER.still);
  }
  crowd(group, site, maps.people, seats);
  wave(group, site, flags);
  site.uniforms.cheer.value = 0.1;

  return {
    site, land, lay,
    live(seconds: number) {
      site.uniforms.clock.value = seconds % 3600;
    },
    dispose() {
      for (const it of [noise, land, site, lay.wear, ...Object.values(maps)]) it.dispose();
    },
  };
}
