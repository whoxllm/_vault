# Handoff: Field Manual Vault — offline maps, USB drive and Android

This file picks up the vault work from a Claude (Cowork) session so it can carry on in Claude Code from `C:\FMV`. It covers what exists now, the decisions already made, and the build plan for the next stage.

## 1. Goal

Turn the vault into a self-contained offline field library:

- **Manuals:** the existing 4,215-edition archive, already browsable.
- **Maps:** an offline topographic map tool for the **continental US** with an MGRS grid, contours and hillshade, plus print-to-PDF at true scale.
- **Three ways to run it, one shared web app:**
  1. **Plug-in USB drive:** an exFAT data partition plus launchers for Windows, Mac and Linux.
  2. **Bootable USB drive:** a minimal Linux that boots straight into a full-screen browser on the same data.
  3. **Android APK:** a thin wrapper that reads the data folder from USB OTG, SD card or phone storage.
- **Target drive:** 128 GB (the owner has several).

## 2. Hard rules (decided by the owner)

- **No T.REX ARMS branding.** No T.REX logos, icons, styling, map symbols or documents anywhere in the app or the map tool. The owner is not affiliated with them.
  - Do not reuse anything from maps.trex-arms.com: no style, sprites, legend, or their Legend, Printing guide and Terrain guide PDFs.
  - The map style is designed from scratch on open data.
  - The existing per-manual "Vault page ↗" link (record field `su`) comes from the data contract and stays as is.
- **Credit the open data,** as its licences require:
  - "© OpenStreetMap contributors" on the map and on every printed sheet.
  - A source line for the elevation data, e.g. "Terrain: Mapzen / AWS Terrain Tiles; USGS 3DEP, SRTM".
- **Drop EPUBs.**
  - Remove EPUB from the UI: the EPUB button, the "no EPUB" placeholder, and EPUB sizes.
  - Leave EPUBs out of the USB and Android data layout.
  - **Do not delete EPUB files from `C:\FMV` without asking the owner first.** Only the drive copy excludes them.
- **Offline first.** No CDNs, web fonts or network calls at runtime. Everything ships in the folder.
- **Windows is the main machine** (Edge/Chrome).
- **Light and dark themes.**
- **Must work at phone width with big touch targets.** The owner prefers big, uniform button navigation.

## 3. Current state of `C:\FMV`

```
index.html               current UI (v6, below)
index.previous.html      original UI from the first handoff
index.v2-pages.html      black/gold scrolling pages
index.v3-terminal.html   3-pane terminal with side rail
index.v4-menus.html      menu pages + list/detail split
index.v5-tiles.html      publication tiles, before Maps
_ui/data.js              window.FMV_DATA (4,215 records)
_ui/search.js            window.FMV_SEARCH (chapter-heading text, loaded after first paint)
_ui/toc/00.js … 31.js    FMV_TOC({...}) contents chunks, loaded per manual (record field k)
_ui/maps.js              window.FMV_MAPS = [...]  (written by _scripts/build_maps.py)
_scripts/build_ui.py     builds data.js / search.js / toc chunks (owner's script)
_scripts/build_maps.py   lists PDFs in maps\ into _ui/maps.js (stdlib only)
_scripts/*.ps1           owner's download and views scripts
maps/                    saved map-sheet PDFs (empty for now)
manuals/<id>/original.pdf | original.epub | metadata.json   (63 GB total incl. EPUB)
views/                   NTFS hard-link folders for Explorer, NOT for the drive copy (see 6)
catalog.csv
```

### UI v6 (`index.html`): one file, vanilla JS, no dependencies

- **Look:** a terminal-style dark theme with gold as the only accent, plus a light theme. Monospace for chrome and labels, Inter or Segoe UI for text.
- **Navigation:** big buttons, one level at a time, held in the URL hash so every page can be bookmarked:
  - **Home tiles:** Current doctrine, All publications, By subject, By service, By kind, By era, Vault shelf, Maps, and Recently opened (stored in localStorage).
  - **Category pages:** one tile per value, with publication counts and a Current/All toggle.
  - **Publication list:** a tile grid grouped one tile per number (editions merged). During a search it splits into "in number or title" and "in contents or summary", with the matching heading shown on the tile.
  - **Manual page:** prev/next stepping; Open PDF / EPUB / Copy path / Vault page buttons; Contents / Links / About tabs. Contents collapse, page jump, and search hits are pinned at the top.
  - **Maps page:** saved map-sheet tiles (from `_ui/maps.js`), an "Online map builder" link marked "needs internet", and a "Learn map reading" shelf (21 manuals picked by title or contents). Manuals about map reading get a "Maps →" button.
- **Hash keys:** `m`, `t` (trail), `q`, `sc=cur`, `s` (sort), `br`, `tp`, `kd`, `era`, `co`, `p` (menu page), `v=list`.
- **Keys:** `/` search, arrows move between tiles or step manuals, Enter opens the PDF, Esc goes up a level.
- **Speed:** tested against the full data. Searches take about 25 ms and render 60–80 tiles at a time. No console errors on desktop (1366×768) or phone (iPhone 13).
- **Grouping rules worth keeping:**
  - Editions group by designation with spaces, dashes and dots removed.
  - Designations with no digits (e.g. `CALL`) group by `id` instead, so unrelated lessons-learned papers aren't merged.
- **Plain-language kinds:** a lookup table in `index.html` (`KINDS`) maps the 61 `ty` codes to 7 kinds. MD/IT/TR/IS… (Army correspondence courses) count as Training. Unmapped codes fall into "Handbooks, regulations & other" (about 91 publications, mostly `ty: "Other"`).

The data contract is unchanged from the original handoff (see §8).

## 4. The map tool: design

The Maps page gains a **Map** tile that opens the interactive tool. It is a new view inside the same app, behind the same top bar and back button.

**Stack** (vendored into `_ui/vendor/`, no CDN):

| Piece | Library / data | Licence |
|---|---|---|
| Map engine | MapLibre GL JS (npm `maplibre-gl`) | BSD-3 |
| Tile archive reader | `pmtiles` JS (Protomaps) | BSD-3 |
| Contours from DEM | `maplibre-contour` (onthegomap) | BSD-3 |
| MGRS math | `mgrs` (proj4js) | MIT |
| PDF output | `jspdf` | MIT |
| Base map data | Protomaps OpenStreetMap basemap build, cut to CONUS | ODbL (OSM): credit required |
| Elevation | AWS Terrain Tiles (Terrarium PNG), `s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` | open; credit sources |
| Fonts / sprites | Protomaps basemaps-assets (Noto glyph PBFs) or self-built | OFL / own |

**First-release features:**

- Pan and zoom; search by MGRS, lat/lon or place name. Place search would use an offline gazetteer built from OSM place nodes during the CONUS build.
- An MGRS grid with grid numbers at every zoom, the 100 km square labels, and the grid-north and magnetic-north angles. Magnetic declination comes from WMM coefficients shipped in the bundle.
- Contours (interval set by zoom: 10/20/40 m, or ft in imperial) and hillshade from the one DEM. A metric/imperial toggle.
- A scale bar and the current zoom level.
- **Print sheets:**
  1. Pick a scale (1:10k, 1:25k, 1:50k).
  2. Pick paper (Letter/A4/Legal/A3) and orientation.
  3. Click the map to add page frames.
  4. Export a PDF, rendered off-screen at about 300 dpi and placed at exact physical size with a collar showing a scale bar, grid zone, declination diagram and data credits.
- The export saves into `maps/` (on desktop, via a download the user saves there), and `build_maps.py` lists it on the Saved sheets shelf.
- **Later, not in the first release:** layer toggles, a 3D view (from the same DEM), and Garmin/ATAK exports.

**The `file://` constraint.** MapLibre and PMTiles need HTTP range requests, which Chromium blocks from `file://`. The plan:

- **Plug-in drive and NAS:** a tiny local web server. Python is already required by `build_ui.py`, so a stdlib `http.server` subclass with Range support works, as would a small static binary for machines without Python. Launchers (`Start FMV.bat`, `Start FMV.command`, `start-fmv.sh`) start the server on 127.0.0.1 and open the browser.
- **Manuals still open by double-click** with no server, as today. Only the map view needs the server. When the page detects `file://`, the Map tile should say "Start the vault with the launcher to use the map" instead of failing.

## 5. Map data for CONUS: estimates to verify

Bounding box: about `-125.0,24.3,-66.9,49.5`. Cut extra-wide and clip with a CONUS polygon if needed.

**Base map:** take today's Protomaps daily build (`https://build.protomaps.com/YYYYMMDD.pmtiles`) and extract only the CONUS range, without downloading the planet:

```
pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles conus.pmtiles --bbox=-125.0,24.3,-66.9,49.5 --maxzoom=14
```

The `pmtiles` CLI comes from the go-pmtiles GitHub releases. Run it on the Windows PC: the Cowork sandbox couldn't reach GitHub releases and has too little disk. Size estimate: roughly 15–25 GB. Measure with a small state first.

**Elevation:** Terrarium tiles at zoom 0–12 (about 30–38 m per pixel, matching 3DEP 1 arc-second). That's on the order of 150–250k tiles at z12 alone. Size: at roughly 60–100 KB per PNG, about **10–25 GB**, which is the biggest unknown.

Ways to cut the elevation size, best first:

1. Re-encode to lossless WebP (Terrarium survives lossless only).
2. Pack into one `terrain.pmtiles` (`pmtiles convert` from an MBTiles built with a small script).
3. Cap at z11 (60 m) outside the areas the owner cares about.

Credit line: "Terrain Tiles: Mapzen/Linux Foundation, hosted by AWS; sources include USGS 3DEP, SRTM, GMTED".

**Drive budget (128 GB, exFAT):**

| Item | Size |
|---|---|
| Manuals, PDF only (EPUB dropped) | 63 GB minus the EPUB share. **Not yet measured:** the measurement was interrupted. Run the size check below first. |
| CONUS base map z0–14 | ~15–25 GB (estimate) |
| CONUS terrain z0–12 | ~10–25 GB (estimate) |
| Bootable Linux partition | ~3–4 GB |
| UI, scripts, gazetteer | < 0.5 GB |

Measure the PDF and EPUB totals on the PC:

```powershell
Get-ChildItem C:\FMV\manuals -Recurse -Filter original.pdf  | Measure-Object Length -Sum
Get-ChildItem C:\FMV\manuals -Recurse -Filter original.epub | Measure-Object Length -Sum
```

**Never copy `views/` to exFAT.** It is NTFS hard links, and exFAT would turn them into full copies, roughly doubling the manuals. The app's browse pages replace it.

## 6. Distribution layouts

### USB drive

Two partitions:

```
P1  FMV-DATA   exFAT, ~120 GB   readable on Windows / Mac / Linux / Android
    index.html, _ui/, manuals/<id>/original.pdf + metadata.json (no EPUB, no views/)
    maps/, tiles/conus.pmtiles, tiles/terrain.pmtiles, tiles/fonts/, tiles/sprites/
    Start FMV.bat | Start FMV.command | start-fmv.sh | server/ (local Range-capable server)
P2  FMV-BOOT   ~4 GB          Debian-based live system (Secure Boot via shim)
    boots → mounts FMV-DATA read-only + FMV-SAVE read/write → starts the local server → Chromium/Firefox kiosk at 127.0.0.1
P3  FMV-SAVE   ~1 GB          persistent save area for the boot system (map sheets, bookmarks, recents)
```

- **Partition order:** put FMV-DATA first. Windows only auto-mounts the first partition on many removable drives.
- **Build:** use `live-build` or a Debian netinst-based image script, kept in `_scripts/usb/`. Writing the drive should be one documented step (Rufus or `dd` for P2, plus a robocopy/rsync of P1).

### Android APK

- **Wrapper:** Capacitor, or a minimal Kotlin WebView app using `WebViewAssetLoader`.
  - Bundle the web UI inside the APK.
  - The data folder stays outside it: on first run the user picks it once through the Storage Access Framework (USB OTG, SD card, or internal storage copy).
  - A small native request handler serves `/data/...` from that folder with **Range support**, so PMTiles and PDFs work. PDFs open through an Android `ACTION_VIEW` intent to the system PDF viewer, using a page parameter where the viewer supports it.
- **Phone layout:** the UI already works at phone width. Keep all touch targets at 44 px or more.

## 7. Build order (each step ends with a test on the real data)

1. **EPUB removal and a size check.**
   - Remove EPUB from the UI.
   - Run the PowerShell size check above and record the real PDF total.
   - Add `_scripts/make_drive_copy.ps1` (robocopy excluding `*.epub` and `views\`). It can run before any map work.
2. **Map tool on the California test area** (decided, see §9), to prove the stack and measure sizes. This is the real design work.
   - Vendor the libraries and build a local Range-capable server plus launchers.
   - Fetch a test-area `pmtiles extract` and the Terrarium tiles for that area.
   - Design an original map style, light and dark, plus a print style.
   - MGRS grid layer, contours (maplibre-contour), hillshade, search, scale bar.
   - Print-sheet picker and true-scale PDF export. Check it by printing at 100 % and measuring the scale bar.
   - Measure bytes per km² for the base map and terrain, then project the CONUS sizes.
3. **CONUS data script** (`_scripts/build_conus_maps.ps1` or `.py`), run on the Windows PC:
   - `pmtiles extract` for the base map.
   - Terrain download, re-encode and pack.
   - The OSM place gazetteer.
   - The script must resume after interruptions.
4. **USB plug-in layout and launchers.** Test on Windows, plus Mac or Linux if available.
5. **Bootable partition image.**
6. **Android APK.**

## 8. Data contract reminder (unchanged)

One record in `FMV_DATA`:

| Key | Meaning |
|---|---|
| `id` | folder id |
| `d` | designation |
| `t` | title |
| `ty` | type code |
| `b` | service |
| `st` | Current / Superseded |
| `co` | collection |
| `dt` / `y` | date / year (0 = undated) |
| `ch` | change level |
| `tp` | topic |
| `ec` | echelon |
| `pr` | proponent |
| `pg` | pages |
| `ps` / `es` | PDF / EPUB bytes (`es` becomes irrelevant) |
| `pu` | purpose text |
| `ds` | distribution |
| `rf` | `[[index, count]]` in-vault references |
| `ru` | out-of-vault references |
| `cb` | cited-by indexes |
| `nt` | TOC entry count |
| `k` | TOC chunk |
| `su` | vault page URL |

Data loads only through `<script src>`: `data.js` at start, `search.js` lazily, `toc/NN.js` per manual. PDF links are relative: `manuals/<id>/original.pdf#page=N`.

## 9. Decisions (answered by the owner)

- **Test area for step 2: the whole state of California.** Use it to prove the stack end to end and to project CONUS sizes (California is roughly 7–9 % of CONUS area). Bounding box about `-124.5,32.5,-114.1,42.1`; clip to the state outline.
- **Detail level: z14 base map everywhere.** No z15 areas.
- **Terrain: 30 m everywhere** (Terrarium z0–12). No 10 m 3DEP areas.
- **Android data sources: all three.** USB drive over OTG, SD card, and a copy on phone storage. The phone-storage option should allow a partial copy (e.g. one region's map tiles plus PDFs), so build region-cut tile archives into the data script.
- **Bootable drive: writable save area.** The data partition stays read-only at boot; add a small separate persistent partition (or persistence file) for saved map sheets, bookmarks and recents, kept between boots.
