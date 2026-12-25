# Field Manual Vault

An offline browser for a large archive of U.S. military publications (field manuals, technical manuals, doctrine, histories), with an offline topographic map of the continental US. It runs from a folder or a USB drive with no internet connection.

This repository holds the app and the scripts that build its data. The publications and map data themselves are not stored here; they total roughly 80 GB.

## Running it

- **Manuals only:** open `index.html` in Chrome, Edge or Firefox.
- **With the map:** start the local server with **Start FMV.bat** (Windows), **Start FMV.command** (Mac) or `sh start-fmv.sh` (Linux). It needs Python 3.8+ and opens the vault at `http://127.0.0.1:8642/`.

The interface has a light and a dark theme; it follows the device setting until you pick one.

## Folder layout

| Path | What |
|---|---|
| `index.html` | the whole interface (single file, no build step) |
| `_ui/map/` | map view: MapLibre style, MGRS grid, printing true-scale sheets, magnetic declination (WMM) |
| `_ui/vendor/` | MapLibre GL JS, PMTiles, maplibre-contour, mgrs, jsPDF (licences in `_ui/vendor/LICENSES`) |
| `_ui/fonts/` | interface typeface (see `_ui/fonts/README.txt`) |
| `server/fmv_server.py` | local web server with HTTP Range support (the map needs it) |
| `_scripts/` | builders for the catalogue, map data, satellite imagery and drive copies |
| `HANDOFF-offline-maps.md` | design notes and plan for the map, USB and Android work |

## Data (not in the repository)

| Path | Built by |
|---|---|
| `manuals/<id>/original.pdf` | `_scripts/fmv_download.ps1` downloads and verifies the archive release |
| `_ui/data.js`, `_ui/search.js`, `_ui/toc/` | `python _scripts/build_ui.py _meta/index.json .` |
| `tiles/` (base map, terrain, place names) | `python _scripts/build_map_data.py`; see `_scripts/README-maps.md` |
| `tiles/imagery-*.pmtiles` | in the app (Map, Layers, Satellite data) or `python _scripts/build_imagery.py US` |
| `maps/` | map sheets you print from the map |

## Credits and licences

- Map data © OpenStreetMap contributors (ODbL). Terrain: Mapzen / AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED). Imagery: USDA, USGS The National Map (public domain). Magnetic model: WMM (NOAA / BGS).
- Fonts: SIL Open Font License; libraries: their own licences in `_ui/vendor/LICENSES`.
- The publications are U.S. government works released for public distribution; check each one's distribution statement.
