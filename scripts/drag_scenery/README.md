# Scenery of the drag strip

Pictures the strip in `website/src/app/drag/` is dressed with. Everything else out there is built by the game itself.

| File | What it makes |
| --- | --- |
| `sky.cjs` | `sky.webp`: the clouds and mountains all the way round, from two CC0 photographs |
| `skylight.cjs` | That sky as light for the plants |
| `plants.py` | Trees, bushes and tufts of grass, grown in Blender and lit by that sky from four sides |
| `people.py` | The crowd: which way each point of a person faces and what it is, so the game can light and dress them |
| `sheet.cjs` | Packs the pictures of either into one sheet |

Run these from the repository root. `$WORK` is any empty folder; Blender 5.2 or newer.

```bash
node scripts/drag_scenery/sky.cjs industrial_sunset_puresky.jpg kiara_8_sunset.jpg website/public/drag/sky.webp

# after the sky has changed, or for other plants
node scripts/drag_scenery/skylight.cjs $WORK/sky.f32
blender -b --factory-startup --python-use-system-env --python scripts/drag_scenery/plants.py -- $WORK/sky.f32 $WORK 96
node scripts/drag_scenery/sheet.cjs $WORK website/public/drag/plants.webp 512 4 82 {oak,gum,ash,pine,bush,clump}-{0,1,2,3}
node scripts/drag_scenery/sheet.cjs $WORK website/public/drag/grass.webp 256 4 84 grass{0,1,2,3}-{0,1,2,3}
```

The order of the pictures in a sheet is repeated in `land.ts` and `life.ts`, and the sun in `light.ts`.
