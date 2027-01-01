# Supra models

Builds the cars in the `/drag` game, each with its cabin, modelled in code and lit by
path tracing: a 1985 MK2 P-type, a 1989 MK3 Turbo and a 1994 MK4 Turbo. They are written to
`website/public/drag/` as `mk2.*`, `mk3.*` and `mk4.*`. The packed files are kept with the
website, so none of this is needed to run or deploy it.

| File | Job |
| --- | --- |
| `cars.py` | The cars: their modules, axles, wheel clearances, paint and interior colours |
| `surfaces.py`, `mk3_surfaces.py`, `mk4_surfaces.py` | Master body surfaces |
| `mk4_body.json` | The MK4's fitted surfaces and panel lines, which `mk4_surfaces.py` reads |
| `exterior.py`, `wheel.py`, `interior.py` | MK2 panels, trim, lamps, wheels and cabin |
| `mk3_exterior.py`, `mk3_wheel.py`, `mk3_interior.py` | The same for the MK3, sharing helpers and small parts with the MK2 |
| `mk4_exterior.py`, `mk4_wheel.py`, `mk4_interior.py` | The same for the MK4 |
| `lib.py` | Lofts, trimmed panels with rolled edges, sweeps and lathes |
| `decals.cjs`, `mk3_decals.cjs`, `mk4_decals.cjs` | Gauge faces, radio, climate control, plate and badges; the `.json` files hold their layout |
| `track_light.cjs` | Captures the light of the game's own track at the start line |
| `bake.py` | Path-traces that light onto every vertex, and the car's shadow onto the road |
| `pack.cjs` | Simplifies, quantises and compresses everything into the GLB |
| `preview.py` | Quick studio renders while modelling |
| `garage.py`, `mk3_garage.py`, `mk4_garage.py` | The cars for `/drag/garage`: panels on hinges, their linings, raised lamps |
| `garage_parts.py` | What those share: door edges and jambs, fuel filler, load bay, straight cuts |
| `bay.py`, `mk3_bay.py`, `mk4_bay.py` | Their engine bays with the 5M-GE, 7M-GTE and 2JZ-GTE, laid out from photos of unmodified cars |
| `tires.py` | The drag radials, slicks, front runners, track day tires and racing slicks in `<car>-tires.glb`, for the garage, the strip and the race track |
| `pipes.cjs` | Copies the aftermarket tailpipes out of `<car>-tuned.glb` into `<car>-pipes.glb`, for the car that is driven |
| `room.py` | The workshop it stands in; `profiles.json` holds the cars' outlines for its prints and neon |
| `garage_bake.py` | Lights the workshop, and the car both shut and open |

Coordinates are metres: x to the right, y up, z towards the tail, road at y = 0.

## Rebuild

Needs Blender 5.2 with an OptiX GPU, `numpy`, `scipy` and `shapely` on `PYTHONPATH`
(with this folder), plus `npm install meshoptimizer` outside the repository.

```bash
WORK=/path/to/work
CAR=mk4                 # or mk3, mk2
DECALS=mk4_decals       # or mk3_decals, decals
cd website
node ../scripts/supra_model/track_light.cjs $WORK/env.f32       # only to bake the cars for a changed track; what they carry now came from the first one
node ../scripts/supra_model/$DECALS.cjs $WORK/$DECALS.png
blender -b --factory-startup --python-use-system-env \
  --python ../scripts/supra_model/bake.py -- $WORK $WORK/$DECALS.png $WORK/env.f32 1024 $CAR
MESHOPT=file:///path/to/node_modules/meshoptimizer/index.js \
  node ../scripts/supra_model/pack.cjs $WORK $WORK/$DECALS.png public/drag $CAR
npm run test:drag
```

64 samples are enough for a draft. The bake stops if any fixed part reaches into the space
a wheel turns in. It also turns over sheets that were modelled inside out; mark a part
`sided` when its facing is certain.

## The garage

The garage has models of its own, so the drag strip keeps loading the lighter ones: `garage.glb`
(the room, with `garage-light.webp` for the light on its floor and walls) and one `<car>-garage.glb` for each car, with its floor shadow.

```bash
for PART in room car; do     # the room only after room.py has changed
  blender -b --factory-startup --python-use-system-env \
    --python ../scripts/supra_model/garage_bake.py -- $WORK $WORK/$DECALS.png - 512 $CAR $PART
done
for MODEL in garage $CAR-garage; do
  MESHOPT=file:///path/to/node_modules/meshoptimizer/index.js \
    node ../scripts/supra_model/pack.cjs $WORK - public/drag $MODEL
done
```

`tires.py` takes the same arguments, and its `<car>-tires` is packed the same way. Run it again
after a change to that car's rims.

The car that is driven must show the same upgrades as the one in the garage. After packing `<car>-tuned`, run
`node ../scripts/supra_model/pipes.cjs public/drag $CAR`. The carbon hood needs no file: `website/src/app/drag/dress.ts` cuts
the hood and the factory exhaust tips out of `<car>.glb` by where they are.

Use Blender 5.2: version 5.3.1 crashed during these bakes. Each garage module sorts the finished panels
into hinged nodes by material and position (`owner`), so check it after moving a shut line. The
hinges in `HINGES` travel inside the model; `website/src/app/drag/garage/parts.ts` holds the markers,
gas struts and descriptions. Nodes ending in `_in` use the cabin's finishes.

## Keep in step with the game

- The light bars of `room.py` must stay in place: the cars are lit by them. What the room's materials look like is in
  `website/src/app/drag/garage/room.ts`.
- Material names in a model must match a finish in `website/src/app/drag/finishes.ts`.
- `website/src/app/drag/cars.ts` repeats each car's axles, hubs, print layout, dial scales and
  interior colours.
- The sun in `bake.py` (`SUN`, `SUN_DIR`) must match `SUN` and `SUNLIGHT` in `light.ts`.
