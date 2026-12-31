# Laguna Seca

Builds the race track at `/drag/laguna-seca` from public surveys, photographs and maps. The game only needs the three files
in `website/public/drag/laguna/`; run this again only to change them.

| File | What it does |
| --- | --- |
| `sources.cjs` | Reads the maps, heights and photographs, and turns latitude and longitude into the game's metres |
| `lap.cjs` | The road: its middle from the map, its edges from the photographs, its camber and curbs |
| `cover.cjs` | What covers the land: grass, dirt, gravel, pavement, brush, water, and where trees stand |
| `relief.cjs` | The shape of the land, even up to the foot of the walls, and where hills keep the evening sun away |
| `scenery.cjs` | Walls, tire walls, buildings, bridges, lakes, and the names of the corners |
| `line.cjs` | The fast line round the lap |
| `build.cjs` | Runs all of it and writes `circuit.bin`, `ground.webp` and `hills.webp` |

```bash
LAGUNA_DATA=/path/to/data node scripts/laguna/build.cjs            # everything
LAGUNA_DATA=/path/to/data node scripts/laguna/build.cjs numbers    # only circuit.bin, not the pictures
```

## The data

It is not kept in the repository (about 110 MB). All of it can be fetched again, in UTM zone 10 (EPSG:26910):

| File | Source |
| --- | --- |
| `laguna.osm` | [OpenStreetMap](https://www.openstreetmap.org), latitude 36.575 to 36.594, longitude -121.765 to -121.742 |
| `height.f32` | [USGS 3DEP](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer) `exportImage`, `bbox=610300,4048200,612700,4050600`, 2400 × 2400, `pixelType=F32`, as bare 32-bit floats |
| `hills.f32` | The same for `bbox=604500,4042500,618500,4056500`, 1750 × 1750 |
| `t/<east>_<north>.jpg` | [USGS NAIP Plus](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer) `exportImage`, squares of 300 m from 610800, 4048700 on, 1000 × 1000 each |
| `z16.png`, `z14.png` | [USGS Imagery Only](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) tiles of those zooms, stitched together, with the number of the first tile in `z16.json` and `z14.json` as `{ "x0": …, "y0": … }` |

The heights and photographs are in the public domain. The map is © OpenStreetMap contributors under the
[Open Database License](https://opendatacommons.org/licenses/odbl/), so `circuit.bin` is too, and the credit in
`website/public/drag/credits.txt` has to stay.
