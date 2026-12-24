# World data

## Sources (supplied in `data/raw/nyc`, never modified, not in git)

| Source | Provider and terms | Date on file | Used for |
|---|---|---|---|
| `DA_WISE_GMLs/*.gml` (20 files, CityGML LoD2, EPSG:2263, feet) | NYC 3D Building Model, NYC DoITT/OTI, NYC Open Data | 2016-02 | Building shells and heights |
| `*.osm.pbf` | © OpenStreetMap contributors, ODbL 1.0 (attribution required) | see file | Roads, land use, water, trees, names |
| `images/` | User-supplied reference screenshots | 2026-12 | Visual reference only; nothing is extracted from them |

Terms above are as understood when the pipeline was written. **Confirm the current NYC Open Data terms and ODbL
obligations for derived databases before any public release.** Attribution is written into `manifest.json`.

## Build

`npm run world:build` runs `osm.py`, `gml.py`, `prep.py`, `routes.py`, `tiles.py`, `map.py` in `tools/world-build`.
`tiles.py <area> <levels> missing` bakes only absent tiles; `tiles.py <area> 2 finish` and `map.py <area> resume` complete an
interrupted build. The npm script builds Manhattan; use area `nyc` for all boroughs (about 2 GB output, about 25 minutes of tiles).

**Memory.** The full-city bake holds about 5 GB, plus 8 workers. On a 16 GB machine it was stopped once for low memory, at the skyline
stage. Close other programs, or bake `01` first and then `2 finish` (1.9 GB peak); the map stage peaks at 2.9 GB. Restart the server afterwards: Next lists public files at boot.

| Level | Tile | Content |
|---|---|---|
| 0 | 256 m | Buildings, colliders, grapple sockets, props, road graph, signs |
| 1 | 1,024 m | Simplified buildings |
| 2 | 4,096 m | Skyline |

## Limitations

- Buildings are a 2014-era survey: newer towers are absent. Not survey-accurate.
- Facades, shopfronts, signs and brands are invented. Windows do not match real buildings.
- Bridge alignments and widths are from OSM; **deck heights are inferred** (9 % of the crossing, 8-42 m) and towers and cables are generic.
  Carriageways mapped separately become separate decks. Bridges carry no traffic and are not drawn on the city map.
- New Jersey has no building data, so only a margin near the city limits is baked.
- Every cell in the build area is baked, including parks and open water. An earlier build skipped 595 empty cells, which
  left holes (including part of Central Park) where the hero hung in mid-air.
