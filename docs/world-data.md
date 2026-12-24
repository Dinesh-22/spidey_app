# World data

## Sources (supplied in `data/raw/nyc`, never modified, not in git)

| Source | Provider and terms | Date on file | Used for |
|---|---|---|---|
| `DA_WISE_GMLs/*.gml` (20 files, CityGML LoD2, EPSG:2263, feet) | NYC 3D Building Model, NYC DoITT/OTI, NYC Open Data | 2016-02 | Building shells and heights |
| `*.osm.pbf` | © OpenStreetMap contributors, ODbL 1.0 (attribution required) | see file | Roads, land use, water, trees, names |
| `images/` | User-supplied reference screenshots | 2026-12 | Visual reference only; nothing is extracted from them |

Terms above are as understood when the pipeline was written. **Confirm the current NYC Open Data terms and ODbL
obligations for derived databases before any public release.** The packed files are committed, so pushing them to a public repository
is already a release. Attribution is written into `public/city/index.json` and shown in the game.

## Build

`npm run city:pack` (`tools/city-pack`, TypeScript) turns the raw files into `public/city`. It needs the `osmium` command-line tool. The full city took
65 seconds with cached inputs on the development machine; the first run also parses 14 GB of CityGML and takes longer. Intermediate files go to `tools/city-pack/.cache`.
`-- midtown` or `-- manhattan` packs a smaller area, `-- nyc --fresh` ignores the cache, `-- nyc --sizes` prints the size of each part. The output
replaces `public/city` only once complete. Restart the server afterwards: Next lists public files at boot.
`npm run city:routes` checks the time-trial gates against the streets; add `-- --write` to save them.

Raw files go in `data/raw/nyc`: `DA_WISE_GMLs/DA*_3D_Buildings_Merged.gml`, `new-york-latest.osm.pbf` and `data/raw/osm/new-jersey-latest.osm.pbf`.

The packed files hold source facts only (roof outlines and heights, street centre lines, parks, water, terrain). Web workers generate
everything else in `src/game/world/gen`:

| Level | Tile | Generated from | Content |
|---|---|---|---|
| 0 | 256 m | 1,024 m chunk (`c/`) and its neighbours | Buildings, colliders, grapple sockets, props, road graph, signs |
| 1 | 1,024 m | the same chunk | Simplified buildings |
| 2 | 4,096 m | skyline cell (`s/`) | Buildings of 48 m and over |

## Limitations

- Buildings are a 2014-era survey: newer towers are absent. Not survey-accurate.
- Facades, shopfronts, signs and brands are invented. Windows do not match real buildings.
- Bridge alignments and widths are from OSM; **deck heights are inferred** (9 % of the crossing, 8-42 m) and towers and cables are generic.
  Carriageways mapped separately become separate decks. Bridges carry no traffic and are not drawn on the city map.
- New Jersey has no building data, so only a margin near the city limits is included.
- Sloped roofs (about 4,100 polygons) are flattened to their mean height, and 5 malformed buildings are dropped.
- Every cell in the build area is playable, including parks and open water. An earlier build skipped 595 empty cells, which
  left holes (including part of Central Park) where the hero hung in mid-air.
