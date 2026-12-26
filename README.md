# >_vault

An offline browser for a large archive of multiple publications with an offline topographic map of the continental US. Runs from a folder or a USB drive with no internet connection.

This repository holds the app, its catalogue and the scripts that build its data. The manuals and map files are downloads (see below); together they come to about 65 GB.

Free to use/modify as needed to tailor to your use case. 

## Screenshots

| | Light | Dark |
|---|---|---|
| Home | ![Home, light](docs/screenshots/desktop-home-light.jpg) | ![Home, dark](docs/screenshots/desktop-home-dark.jpg) |
| A manual | ![A manual, light](docs/screenshots/desktop-manual-light.jpg) | ![A manual, dark](docs/screenshots/desktop-manual-dark.jpg) |
| Search | ![Search, light](docs/screenshots/desktop-search-light.jpg) | ![Search, dark](docs/screenshots/desktop-search-dark.jpg) |
| Map, whole US | ![Map of the whole US, light](docs/screenshots/desktop-us-light.jpg) | ![Map of the whole US, dark](docs/screenshots/desktop-us-dark.jpg) |
| Map, a town | ![Map of Palo Alto, light](docs/screenshots/desktop-town-light.jpg) | ![Map of Palo Alto, dark](docs/screenshots/desktop-town-dark.jpg) |
| Map, terrain | ![Map, light](docs/screenshots/desktop-map-light.jpg) | ![Map, dark](docs/screenshots/desktop-map-dark.jpg) |

On a phone:

<p>
  <img src="docs/screenshots/phone-home-light.jpg" width="190" alt="Home on a phone, light">
  <img src="docs/screenshots/phone-manual-light.jpg" width="190" alt="A manual on a phone, light">
  <img src="docs/screenshots/phone-search-light.jpg" width="190" alt="Search on a phone, light">
  <img src="docs/screenshots/phone-map-light.jpg" width="190" alt="Map on a phone, light">
  <br>
  <img src="docs/screenshots/phone-home-dark.jpg" width="190" alt="Home on a phone, dark">
  <img src="docs/screenshots/phone-manual-dark.jpg" width="190" alt="A manual on a phone, dark">
  <img src="docs/screenshots/phone-search-dark.jpg" width="190" alt="Search on a phone, dark">
  <img src="docs/screenshots/phone-map-dark.jpg" width="190" alt="Map on a phone, dark">
</p>

## Get started

### What you need

| Piece | Size | Needed for |
|---|---|---|
| This repository | about 80 MB | everything |
| Manuals (5,400 PDFs) | about 50 GB | reading the manuals |
| Map of the whole US | about 14 GB | the map |
| Map of one state instead | 0.5 GB (Washington) or 0.9 GB (California) | the map, for that state only |

You can start with just the repository and some of the manuals: the whole catalogue shows, and the manuals you haven't downloaded yet just don't open. The map needs its own files.

### 1. Download the app

On the repository page, click **Code**, then **Download ZIP**, and unzip it where there is room, for example `D:\Vault`. Use a short path. (Or `git clone https://github.com/whoxllm/_vault.git`.)

### 2. Download the manuals (Windows)

Open the vault folder, click the address bar, type `powershell` and press Enter. Then run:

```powershell
powershell -ExecutionPolicy Bypass -File _scripts\fmv_download.ps1
```

It downloads the manuals in 98 zip files, checks every file against its checksum, unpacks it into `manuals\` and deletes the zip. It takes hours; you can stop it (close the window) and run it again later, and it carries on where it stopped. `_meta\STATUS.txt` shows how far it is. The EPUB copies are skipped; add `-WithEpub` to keep them (about 27 GB more).

On a Mac or Linux there is no script yet: download the zip files from the two releases below and unzip them all into the vault folder (each one holds a `manuals/` folder). The source archive zips also hold EPUB copies; you can delete the `.epub` files afterwards, the app doesn't use them.

- [Source archive](https://github.com/mobius29er/militaryManuals/releases/tag/vault-2026-11-09): 4,215 manuals (`manuals-*.zip`; ignore `index.json` and the `manifest` files)
- [Additional manuals](https://github.com/whoxllm/_vault/releases/tag/manuals-additions-2026-12): the other 1,185 (`manuals-additions-part-*.zip`)

### 3. Download the map

From the [maps release](https://github.com/whoxllm/_vault/releases/tag/maps-2026-12):

- **Whole US:** download the 8 parts (`base-conus.pmtiles.part0` to `part3` and `terrain-conus.pmtiles.part0` to `part3`), `SHA256SUMS.txt`, and `join-maps.bat` (Windows) or `join-maps.sh` (Mac/Linux), all into one folder. Run the join script: it puts the parts back together and shows checksums to compare with `SHA256SUMS.txt`. Move `base-conus.pmtiles` and `terrain-conus.pmtiles` into the vault's `tiles` folder. You can then delete the parts.
- **One state instead:** download that state's two files (for Washington `base-wa.pmtiles` and `terrain-wa.pmtiles`) into the vault's `tiles` folder. Then copy `tiles.json` and the places file from `tiles\regions\wa\` into `tiles`, replacing the `tiles.json` there. The map then covers only that state.

### 4. Open it on a computer

- **With the map:** double-click **Start FMV.bat** (Windows), **Start FMV.command** (Mac; the first time, right-click it and choose Open) or run `sh start-fmv.sh` (Linux). It needs [Python 3](https://www.python.org/downloads/) (on Windows tick "Add python.exe to PATH" when installing). The vault opens in your browser at `http://127.0.0.1:8642/`; keep the black window open while you use it.
- **Manuals only:** double-click `index.html`. It works without Python or a server, but the map doesn't.

The interface follows your device's light or dark setting until you pick one with the switch at the top.

### 5. Use it on an Android phone

1. On the phone, open the [app release](https://github.com/whoxllm/_vault/releases/tag/app-latest), download the `.apk` file and open it. Allow installing from your browser when Android asks.
2. Copy the vault folder to the phone, an SD card or a USB drive. On Windows this copies the vault without EPUBs, unfinished downloads or git files (change `E:\` to the card or drive; add `-List` first to see what it would copy):
   ```powershell
   powershell -ExecutionPolicy Bypass -File _scripts\make_drive_copy.ps1 -Dest E:\
   ```
   To fit a phone, use a one-state map instead of the whole US.
3. Open **>_vault**, tap **Choose folder** and pick the vault folder (the one that holds `_ui`, `manuals` and `tiles`), then tap **Use this folder**.

PDFs open in the phone's PDF viewer. Printing map sheets and downloading satellite imagery are only on the computer version.

### If something doesn't work

- **"No map data found"** or a blank map: the `.pmtiles` files aren't in `tiles`, or the US parts weren't joined. On a computer, also check you started it with the launcher, not by opening `index.html`.
- **A manual is listed but won't open:** its PDF isn't downloaded yet. Run the download script again.
- **The download script stops with an error:** run it again; finished zips are kept. `_meta\download_log.txt` says which file failed.
- **"Python 3 was not found":** install it from python.org, then start the launcher again.

## Folder layout

| Path | What |
|---|---|
| `index.html` | the whole interface (single file, no build step) |
| `_ui/map/` | map view: MapLibre style, MGRS grid, printing true-scale sheets, magnetic declination (WMM) |
| `_ui/vendor/` | MapLibre GL JS, PMTiles, maplibre-contour, mgrs, jsPDF (licences in `_ui/vendor/LICENSES`) |
| `_ui/fonts/` | interface typeface (see `_ui/fonts/README.txt`) |
| `server/fmv_server.py` | local web server with HTTP Range support (the map needs it) |
| `_scripts/` | builders for the catalogue, map data, satellite imagery and drive copies |
| `offline_maps.md` | design notes and plan for the map, USB and Android work |
| `docs/screenshots/` | the screenshots in this README |

## Where each piece comes from

| What | Where to get it |
|---|---|
| Catalogue, search index, contents (`_ui/data.js`, `_ui/search.js`, `_ui/toc/`, `catalog.csv`) | in this repository |
| Place names and `tiles.json` for the US and the WA and CA packs | in this repository (`tiles/`) |
| Map tiles (`tiles/*.pmtiles`) | the [maps release](https://github.com/whoxllm/_vault/releases/tag/maps-2026-12): the US files come in parts, joined with `join-maps.bat` or `join-maps.sh`; WA and CA packs are single files |
| Manuals (`manuals/<id>/original.pdf`) | the [source archive release](https://github.com/mobius29er/militaryManuals/releases/tag/vault-2026-11-09) and the [additional manuals release](https://github.com/whoxllm/_vault/releases/tag/manuals-additions-2026-12); `_scripts/fmv_download.ps1` downloads and checks both |
| Satellite imagery (`tiles/imagery-*.pmtiles`) | built in the app (Map, Layers, Satellite data) or `python _scripts/build_imagery.py US` |
| Printed map sheets (`maps/`) | made from the map; stay on your own copy |

To rebuild the data yourself: `python _scripts/build_ui.py _meta/index.json .` for the catalogue, `python _scripts/build_map_data.py` for the maps (see `_scripts/README-maps.md`).

## Credits and licences

- Map data © OpenStreetMap contributors (ODbL). Terrain: Mapzen / AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED). Imagery: USDA, USGS The National Map (public domain). Magnetic model: WMM (NOAA / BGS).
- Fonts: SIL Open Font License; libraries: their own licences in `_ui/vendor/LICENSES`.
- The publications are U.S. government works released for public distribution; check each one's distribution statement.
