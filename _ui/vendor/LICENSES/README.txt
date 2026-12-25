Third-party code bundled in _ui/vendor (all run offline, nothing is loaded from the internet)

maplibre-gl 6.20.0      maplibre-gl.mjs, maplibre-gl-worker.mjs, maplibre-gl.css   BSD-3-Clause   maplibre-gl.txt
pmtiles 4.5.0           pmtiles.js                                                BSD-3-Clause   (Protomaps; see below)
maplibre-contour 0.2.0  maplibre-contour.min.js                                   BSD-3-Clause   maplibre-contour.txt
mgrs 2.2.0              mgrs.min.js                                               MIT            mgrs.txt
jspdf 4.2.1             jspdf.umd.min.js                                          MIT            jspdf.txt

pmtiles: Copyright 2021 Protomaps LLC. Redistribution and use in source and binary forms, with or
without modification, are permitted under the BSD 3-Clause licence (https://opensource.org/license/bsd-3-clause).

Data and assets (in tiles/):
  Base map: OpenStreetMap data via the Protomaps basemap build. © OpenStreetMap contributors, ODbL 1.0.
  Terrain: AWS Terrain Tiles (Mapzen / Linux Foundation). Sources include USGS 3DEP, SRTM, GMTED, ETOPO1.
  Fonts: Noto Sans glyphs from protomaps/basemaps-assets, SIL Open Font License 1.1 (tiles/fonts/fonts_OFL.txt).
  Magnetic model: World Magnetic Model 2025, NOAA NCEI / BGS, public domain (_ui/map/wmm-coef.js).

Updating: npm install in _build/npm, then copy the dist files listed above (see _scripts/README-maps.md).
