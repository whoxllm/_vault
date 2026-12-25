# Offline maps: how the pieces fit

## Using the map
Double-click **Start FMV.bat** (Windows), **Start FMV.command** (Mac) or run `sh start-fmv.sh` (Linux).
It starts `server/fmv_server.py` on 127.0.0.1 and opens the vault. Maps → Open the map.
Manuals still open by double-clicking `index.html`; only the map needs the server.

## Map data (tiles/)
| File | What |
|---|---|
| `base-<name>.pmtiles` | OpenStreetMap vector base map, z0–14 (Protomaps daily build, cut to the region) |
| `terrain-<name>.pmtiles` | Terrarium elevation, lossless WebP, z0–12 (~30 m) |
| `places-<name>.json` | place-name search index (towns, peaks, lakes, parks, field POIs) |
| `fonts/` | Noto Sans glyphs (OFL) |
| `imagery-us.pmtiles` | satellite view, whole US, z0–13 (~15 m per pixel) |
| `imagery-<state>.pmtiles` | satellite view, one state, z14–15 (~4 m per pixel), drawn over the US layer |
| `tiles.json` | list of the above, read by the map; the largest archives are used |
| `regions/<code>/` | region packs: the same three files cut to one state, with their own `tiles.json` |

## Building it: one command (Windows PC, from C:\FMV)
```powershell
python _scripts\build_map_data.py                 # continental US -> tiles\*-conus.*
python _scripts\build_map_data.py --cut CA,NV     # ... plus region packs in tiles\regions\ca, \nv
python _scripts\build_map_data.py --only cut --cut ALL   # packs for all 48 states + DC (after the main build)
python _scripts\build_map_data.py --codes CO --name colorado   # just one or more states instead of CONUS
```
Steps: pmtiles tool (downloaded on first use) → base map extract → terrain download + WebP + pack →
place names (Node) → `tiles.json` → region packs. Log: `_build\work\build-<name>.log`.

**Resumable.** Rerun the same command after a crash, reboot or lost connection. Finished steps are
skipped. The terrain download keeps every tile it already has (saved every 10 s). The base map extract
is one pull (~9 GB for CONUS) and restarts if interrupted. The base map build date is pinned on the
first run (`_build\work\state-<name>.json`); `--refresh` moves to the newest build.

**Requirements:** Python 3.8+ with Pillow, Node 18+ (for place names; packages are installed into
`_build\npm` from `_scripts\npm-package.json` on first use), internet, ~45 GB free during the CONUS build
(about 16 GB stays in `tiles\`; `_build\work\` can be deleted afterwards).

Terrain heights are rounded to 0.25 m by default (about half the size of exact WebP; the source data is
accurate to a few metres). `--exact` keeps them unrounded.

## Satellite imagery
In the map: Layers → Satellite data → Download (whole US, then any state). It can be paused and resumed; when a
download finishes the imagery appears by itself. This is the only part of the vault that uses the internet, and only when asked.
Same thing from a prompt: `python _scripts\build_imagery.py US CA`. `--sample CA` measures 200 tiles and prints a size estimate.

Source: USGS The National Map, USGSImageryOnly (USDA NAIP aerial photos when zoomed in). Public domain, credited on the map
and on printed sheets. Tiles collect in `_build\work\imagery-<code>.mbtiles`; building needs about twice the final size free.
With Pillow installed tiles are stored as WebP, otherwise as the original (larger) JPEGs.
To free space delete `tiles\imagery-<state>.pmtiles` and run `python _scripts\build_tiles_index.py`.
Where there is no imagery, the topographic map shows through.

## Phone or small-drive copies
Copy a pack's files (`tiles\regions\<code>\*`) into the `tiles` folder of the copy, together with
`tiles\fonts\`. The map then shows only that state. A drive can hold CONUS and any packs side by side.

## Region outlines (_scripts/regions)
`conus.geojson` and `states.geojson` come from Natural Earth 10m states (public domain), padded ~3 km,
simplified ~1 km, Great Lakes included up to the border. They are rebuilt only with
`_scripts\make_regions.py` (needs shapely, one-off).

## Measured
| | California test | Rhode Island test | CONUS |
|---|---|---|---|
| Base map z0–14 | 510 MB | 36 MB | 8.9 GB (dry run) |
| Terrain z0–12 | 399 MB (11,269 tiles) | 4.8 MB (174 tiles) | 194,288 tiles, ~6.7 GB (est.) |
| Place index | 1.8 MB (32,770 names) | 0.1 MB (1,519 names) | |

## Printing
Map → print button → scale (1:10k/25k/50k), paper, orientation → tap the map to place sheets → Export PDF.
Pages render at 300 dpi at exact scale; the collar carries scale bars, contour interval, declination
diagram (WMM2025), grid zone and data credits. With the server running the PDF is saved into `maps\`
and listed under Saved map sheets; otherwise it downloads. Keep the tab in front while it renders.
Print at 100 % / Actual size. Check: the 1 km bar measures 40.0 mm at 1:25,000.
