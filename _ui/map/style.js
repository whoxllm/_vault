// Field Manual Vault map style. Original design on the Protomaps OpenStreetMap schema.
// Three palettes: light (screen), dark (screen), print (paper, higher contrast).

export const PAL = {
  light: {
    bg: "#F4F4F2", earth: "#F7F7F5", forest: "#cfe2bd", scrub: "#e1e8cc", grass: "#e4ecd0", farm: "#efe9d2",
    sand: "#efe3bd", rock: "#e3ddd2", wet: "#d3e5dd", urban: "#e8e3dc", indus: "#e1dbd6", park: "#d4e6c3",
    parkline: "#7fa86a", mil: "#f0dcd2", milline: "#b0573c", water: "#a8cde4", waterline: "#3f86b8",
    building: "#d5cbbf", contour: "#a8774a", contourIdx: "#8a5a2e", contourText: "#7a4f28",
    hsShadow: "#525a66", hsHigh: "#ffffff", hsAccent: "#737985", hsOpacity: 0.38,
    motorway: "#cf4a3c", motorwayCase: "#7d2219", trunk: "#e08a3c", trunkCase: "#8c4a16",
    major: "#f4d06a", majorCase: "#977a2a", minor: "#ffffff", minorCase: "#a49d92", track: "#8a5a2b", path: "#6d4f30",
    rail: "#55524c", ferry: "#3f86b8", runway: "#bdb6ab",
    bCountry: "#6a4b7c", bRegion: "#7e6390", bCounty: "#a998b5",
    text: "#2a2722", text2: "#5b564d", halo: "rgba(246,243,235,.92)", waterText: "#2b6a98", peak: "#3a2f25",
    grid: "#000000", gridMinor: "rgba(0,0,0,.42)", gridZone: "#000000", gridText: "#000000", gridHalo: "rgba(246,243,235,.95)",
  },
  dark: {
    bg: "#101010", earth: "#151515", forest: "#1B2D20", scrub: "#1C251C", grass: "#1B261E", farm: "#191C17",
    sand: "#28251A", rock: "#1F2120", wet: "#172628", urban: "#1B1E1C", indus: "#202321", park: "#1A2B1D",
    parkline: "#5E9A64", mil: "#251A18", milline: "#E5604F", water: "#10293A", waterline: "#63A6DC",
    building: "#262B28", contour: "#9C7046", contourIdx: "#D99A5E", contourText: "#E2B07F",
    hsShadow: "#000000", hsHigh: "#4E544F", hsAccent: "#000000", hsOpacity: 0.45,
    motorway: "#E5604F", motorwayCase: "#3A120C", trunk: "#D98A4A", trunkCase: "#3A2210",
    major: "#C9B26A", majorCase: "#2C2410", minor: "#5A605B", minorCase: "#1D201E", track: "#B08A5E", path: "#A08A6C",
    rail: "#9BA196", ferry: "#63A6DC", runway: "#3A3F3C",
    bCountry: "#C3A6D4", bRegion: "#A891B8", bCounty: "#6A5C76",
    text: "#E8EBE3", text2: "#C3C8BD", halo: "rgba(16,16,16,.9)", waterText: "#8CC2EA", peak: "#E8EBE3",
    grid: "#E8EBE3", gridMinor: "rgba(232,235,227,.36)", gridZone: "#F4F4F2", gridText: "#F4F4F2", gridHalo: "rgba(16,16,16,.92)",
  },
};
PAL.print = {
  ...PAL.light, earth: "#ffffff", bg: "#ffffff", farm: "#fbf8ee", urban: "#efebe5", grass: "#eef3e2",
  forest: "#cfe5bf", contour: "#a0683a", contourIdx: "#7d4a1f", hsOpacity: 0.3, halo: "rgba(255,255,255,.95)",
  gridHalo: "rgba(255,255,255,.95)",
};

// Over imagery: dark-halo labels, bright thin lines
PAL.sat = {
  ...PAL.dark, contour: "#ffd9a0", contourIdx: "#ffc46b", contourText: "#ffe2b8", waterline: "#7cc4f0", waterText: "#bfe4ff",
  motorway: "#ff7a5c", trunk: "#ffa95c", major: "#ffe08a", minor: "#ffffff", track: "#ffcf8f", path: "#ffe9c4", rail: "#e4e4e8",
  milline: "#ff8f6e", parkline: "#8fe09a", bRegion: "#e2c9f2", bCountry: "#f0d8ff", bCounty: "#c9b8d6",
  text: "#ffffff", text2: "#f0eee8", peak: "#ffffff", halo: "rgba(0,0,0,.82)",
  grid: "#ffd700", gridMinor: "rgba(255,215,0,.45)", gridText: "#fff0a8", gridHalo: "rgba(0,0,0,.85)",
};

const NAME = ["coalesce", ["get", "name:en"], ["get", "name"]];
const FONT = ["Noto Sans Regular"], FONT_M = ["Noto Sans Medium"], FONT_I = ["Noto Sans Italic"];
const lin = (pairs) => ["interpolate", ["exponential", 1.6], ["zoom"], ...pairs.flat()];
const isLine = ["==", ["geometry-type"], "LineString"];
const isPoly = ["==", ["geometry-type"], "Polygon"];
const kind = (...k) => ["in", ["get", "kind"], ["literal", k]];
const detail = (...k) => ["in", ["get", "kind_detail"], ["literal", k]];

/**
 * opts: { theme: "light"|"dark"|"print", base: url, dem: url (raster-dem tiles), contours: url,
 *         glyphs: url, show: {hillshade, contours, grid, buildings, roads}, units: "m"|"ft", scale: number (print text size factor),
 *         imagery: [{ url, minzoom, maxzoom, bounds }] (satellite view: drawn over the map fills, under lines and labels),
 *         imageryTile: 256 (smaller = sharper imagery on paper) }
 * Where there is no imagery the topographic fills show through.
 */
export function buildStyle(o) {
  const sat = !!(o.imagery && o.imagery.length);
  const P = sat ? PAL.sat : PAL[o.theme] || PAL.light, show = o.show || {};
  const s = o.scale || 1, ts = (v) => v * s;
  const unit = o.units === "ft" ? " ft" : " m";
  const cw = o.theme === "print" ? 0.7 : 1;
  const layers = [
    { id: "bg", type: "background", paint: { "background-color": P.bg } },
    { id: "earth", type: "fill", source: "base", "source-layer": "earth", paint: { "fill-color": P.earth } },
    { id: "landcover", type: "fill", source: "base", "source-layer": "landcover", maxzoom: 8,
      paint: { "fill-color": ["match", ["get", "kind"], "forest", P.forest, "scrub", P.scrub, "grassland", P.grass, "farmland", P.farm,
        "barren", P.rock, "urban_area", P.urban, "glacier", "#f4f8fb", P.earth], "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 1, 8, 0] } },
    { id: "landuse", type: "fill", source: "base", "source-layer": "landuse",
      paint: { "fill-color": ["match", ["get", "kind"],
        ["forest", "wood"], P.forest, ["scrub", "heath"], P.scrub, ["grass", "grassland", "meadow", "village_green", "recreation_ground", "golf_course", "pitch", "playground", "dog_park"], P.grass,
        ["farmland", "farmyard", "orchard", "vineyard", "allotments", "plant_nursery"], P.farm, ["sand", "beach"], P.sand, ["bare_rock", "scree", "quarry"], P.rock,
        "wetland", P.wet, ["residential", "commercial", "retail", "school", "college", "university", "hospital", "cemetery", "pedestrian", "garden", "kindergarten", "zoo"], P.urban,
        ["industrial", "railway", "aerodrome", "airfield", "runway", "taxiway", "platform", "pier", "dam", "brownfield", "construction"], P.indus,
        ["park", "national_park", "nature_reserve", "protected_area"], P.park, "military", P.mil, P.earth],
        "fill-opacity": ["match", ["get", "kind"], ["national_park", "nature_reserve", "protected_area"], 0.35, 1] } },
    { id: "landuse-mil-line", type: "line", source: "base", "source-layer": "landuse", filter: kind("military"), minzoom: 8,
      paint: { "line-color": P.milline, "line-width": 1.2, "line-dasharray": [3, 2] } },
    { id: "landuse-park-line", type: "line", source: "base", "source-layer": "landuse", filter: kind("national_park", "nature_reserve", "protected_area"), minzoom: 7,
      paint: { "line-color": P.parkline, "line-width": lin([[7, 0.6], [14, 2]]), "line-opacity": 0.8 } },
  ];
  if (o.dem && show.hillshade !== false) {
    layers.push({ id: "hillshade", type: "hillshade", source: "dem", paint: {
      "hillshade-shadow-color": P.hsShadow, "hillshade-highlight-color": P.hsHigh, "hillshade-accent-color": P.hsAccent,
      "hillshade-exaggeration": P.hsOpacity, "hillshade-illumination-direction": 315 } });
  }
  layers.push(
    { id: "water", type: "fill", source: "base", "source-layer": "water", filter: isPoly, paint: { "fill-color": P.water } },
    ...(sat ? o.imagery.map((im, i) => ({ id: "imagery-" + i, type: "raster", source: "imagery-" + i, paint: { "raster-fade-duration": 0 } })) : []),
    { id: "water-line", type: "line", source: "base", "source-layer": "water", filter: ["all", isLine, kind("river", "stream", "canal", "ditch", "drain")],
      paint: { "line-color": P.waterline, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"],
        8, ["match", ["get", "kind"], "river", 0.6, 0.2], 12, ["match", ["get", "kind"], "river", 1.4, "canal", 1, 0.6],
        14, ["match", ["get", "kind"], "river", 2.4, "canal", 1.8, 0.9], 17, ["match", ["get", "kind"], "river", 5, "canal", 3.5, 2]] } },
  );
  if (o.contours && show.contours !== false) {
    layers.push(
      { id: "contour", type: "line", source: "contours", "source-layer": "contours", filter: ["!=", ["get", "level"], 1],
        paint: { "line-color": P.contour, "line-width": lin([[9, 0.35 * cw], [14, 0.7 * cw], [17, 1 * cw]]), "line-opacity": sat ? 0.4 : 0.85 } },
      { id: "contour-index", type: "line", source: "contours", "source-layer": "contours", filter: ["==", ["get", "level"], 1],
        paint: { "line-color": P.contourIdx, "line-width": lin([[9, 0.8 * cw], [14, 1.4 * cw], [17, 2 * cw]]), "line-opacity": sat ? 0.7 : 1 } },
    );
  }
  // re-draw water over contours so lakes and ocean stay clean
  if (!sat) layers.push({ id: "water-over", type: "fill", source: "base", "source-layer": "water", filter: isPoly, paint: { "fill-color": P.water } });
  if (show.buildings !== false && !sat) {
    layers.push({ id: "buildings", type: "fill", source: "base", "source-layer": "buildings", minzoom: 13,
      paint: { "fill-color": P.building, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 14, 0.9] } });
  }
  // roads: casing then fill, minor to major
  const W = {
    motorway: [[5, 0.6], [8, 1.4], [12, 3], [16, 10]],
    trunk: [[6, 0.5], [9, 1.2], [12, 2.6], [16, 9]],
    major: [[8, 0.4], [11, 1], [13, 2.2], [16, 7]],
    minor: [[12, 0.4], [14, 1.6], [17, 6]],
  };
  const casing = (w) => ["interpolate", ["exponential", 1.6], ["zoom"], ...w.flat().map((v, i) => (i % 2 ? v + 1.6 : v))];
  const roadsOf = (f) => ["all", ["!", ["to-boolean", ["get", "is_tunnel"]]], f];
  const MOTOR = ["==", ["get", "kind"], "highway"], TRUNK = ["all", ["==", ["get", "kind"], "major_road"], detail("trunk", "trunk_link", "primary", "primary_link")];
  const MAJOR = ["all", ["==", ["get", "kind"], "major_road"], ["!", detail("trunk", "trunk_link", "primary", "primary_link")]];
  const MINOR = ["all", kind("minor_road", "other"), ["!", detail("track")]];
  layers.push(
    { id: "road-tunnel", type: "line", source: "base", "source-layer": "roads", filter: ["all", ["to-boolean", ["get", "is_tunnel"]], kind("highway", "major_road", "minor_road")], minzoom: 11,
      paint: { "line-color": P.minorCase, "line-width": 1, "line-dasharray": [2, 2] } },
    { id: "road-path", type: "line", source: "base", "source-layer": "roads", minzoom: 12,
      filter: ["all", ["==", ["get", "kind"], "path"], ["!", detail("sidewalk", "crossing", "corridor")]],
      paint: { "line-color": P.path, "line-width": lin([[12, 0.6], [16, 1.6]]), "line-dasharray": [1.5, 1.5] } },
    { id: "road-track", type: "line", source: "base", "source-layer": "roads", minzoom: 11,
      filter: ["any", ["all", ["==", ["get", "kind"], "path"], detail("track")], ["all", ["==", ["get", "kind"], "minor_road"], detail("track")]],
      paint: { "line-color": P.track, "line-width": lin([[11, 0.7], [16, 2.2]]), "line-dasharray": [4, 2] } },
    { id: "road-minor-case", type: "line", source: "base", "source-layer": "roads", minzoom: 12, filter: roadsOf(MINOR),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.minorCase, "line-width": casing(W.minor) } },
    { id: "road-major-case", type: "line", source: "base", "source-layer": "roads", minzoom: 8, filter: roadsOf(MAJOR),
      layout: { "line-join": "round" }, paint: { "line-color": P.majorCase, "line-width": casing(W.major) } },
    { id: "road-trunk-case", type: "line", source: "base", "source-layer": "roads", minzoom: 6, filter: roadsOf(TRUNK),
      layout: { "line-join": "round" }, paint: { "line-color": P.trunkCase, "line-width": casing(W.trunk) } },
    { id: "road-motorway-case", type: "line", source: "base", "source-layer": "roads", filter: roadsOf(MOTOR),
      layout: { "line-join": "round" }, paint: { "line-color": P.motorwayCase, "line-width": casing(W.motorway) } },
    { id: "road-minor", type: "line", source: "base", "source-layer": "roads", minzoom: 12, filter: roadsOf(MINOR),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.minor, "line-width": lin(W.minor) } },
    { id: "road-major", type: "line", source: "base", "source-layer": "roads", minzoom: 8, filter: roadsOf(MAJOR),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.major, "line-width": lin(W.major) } },
    { id: "road-trunk", type: "line", source: "base", "source-layer": "roads", minzoom: 6, filter: roadsOf(TRUNK),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.trunk, "line-width": lin(W.trunk) } },
    { id: "road-motorway", type: "line", source: "base", "source-layer": "roads", filter: roadsOf(MOTOR),
      layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.motorway, "line-width": lin(W.motorway) } },
    { id: "rail", type: "line", source: "base", "source-layer": "roads", minzoom: 9, filter: ["all", ["==", ["get", "kind"], "rail"], detail("rail", "narrow_gauge", "light_rail")],
      paint: { "line-color": P.rail, "line-width": lin([[9, 0.6], [16, 2]]) } },
    { id: "rail-ties", type: "line", source: "base", "source-layer": "roads", minzoom: 12, filter: ["all", ["==", ["get", "kind"], "rail"], detail("rail", "narrow_gauge")],
      paint: { "line-color": P.rail, "line-width": lin([[12, 3], [16, 6]]), "line-dasharray": [0.15, 2.5] } },
    { id: "ferry", type: "line", source: "base", "source-layer": "roads", minzoom: 9, filter: ["==", ["get", "kind"], "ferry"],
      paint: { "line-color": P.ferry, "line-width": 1, "line-dasharray": [3, 3] } },
    { id: "runway", type: "line", source: "base", "source-layer": "roads", minzoom: 10, filter: ["all", ["==", ["get", "kind"], "aeroway"], detail("runway")],
      paint: { "line-color": P.runway, "line-width": lin([[10, 2], [16, 24]]) } },
    { id: "b-county", type: "line", source: "base", "source-layer": "boundaries", minzoom: 7, filter: kind("county"),
      paint: { "line-color": P.bCounty, "line-width": 1, "line-dasharray": [4, 2, 1, 2] } },
    { id: "b-region", type: "line", source: "base", "source-layer": "boundaries", filter: kind("region"),
      paint: { "line-color": P.bRegion, "line-width": lin([[3, 0.8], [12, 2.2]]), "line-dasharray": [6, 2, 1.5, 2] } },
    { id: "b-country", type: "line", source: "base", "source-layer": "boundaries", filter: kind("country"),
      paint: { "line-color": P.bCountry, "line-width": lin([[2, 1], [12, 3]]), "line-dasharray": [8, 3] } },
  );
  if (o.grid && show.grid !== false) {
    layers.push(
      { id: "grid-100", type: "line", source: "grid", filter: ["all", ["==", ["get", "kind"], "100"], ["!", ["get", "major"]]], paint: { "line-color": P.gridMinor, "line-width": 0.6 } },
      { id: "grid-1k", type: "line", source: "grid", filter: ["any", kind("1k", "10k"), ["all", ["==", ["get", "kind"], "100"], ["get", "major"]]], paint: { "line-color": P.grid, "line-width": ["case", ["==", ["get", "kind"], "10k"], 1.3, 0.8] } },
      { id: "grid-100k", type: "line", source: "grid", filter: kind("100k"), paint: { "line-color": P.grid, "line-width": 1.8 } },
      { id: "grid-zone", type: "line", source: "grid", filter: kind("zone"), paint: { "line-color": P.gridZone, "line-width": 2.6, "line-dasharray": [5, 2] } },
    );
  }
  // labels
  if (o.contours && show.contours !== false) {
    layers.push({ id: "contour-label", type: "symbol", source: "contours", "source-layer": "contours", filter: ["==", ["get", "level"], 1], minzoom: 11,
      layout: { "symbol-placement": "line", "text-field": ["concat", ["number-format", ["get", "ele"], {}], unit], "text-font": FONT, "text-size": ts(10.5), "symbol-spacing": 420, "text-max-angle": 30, "text-padding": 4 },
      paint: { "text-color": P.contourText, "text-halo-color": P.halo, "text-halo-width": 1.6 } });
  }
  layers.push(
    { id: "water-line-label", type: "symbol", source: "base", "source-layer": "water", filter: ["all", isLine, kind("river", "stream", "canal")], minzoom: 11,
      layout: { "symbol-placement": "line", "text-field": NAME, "text-font": FONT_I, "text-size": ts(11), "symbol-spacing": 350, "text-letter-spacing": 0.05 },
      paint: { "text-color": P.waterText, "text-halo-color": P.halo, "text-halo-width": 1.4 } },
    { id: "water-label", type: "symbol", source: "base", "source-layer": "water", filter: ["all", ["!", isLine], ["has", "name"], ["!=", ["get", "kind"], "swimming_pool"]],
      layout: { "text-field": NAME, "text-font": FONT_I, "text-size": ["match", ["get", "kind"], ["ocean", "sea"], ts(15), ["bay", "strait"], ts(12.5), ts(11.5)],
        "text-max-width": 7, "text-letter-spacing": ["match", ["get", "kind"], ["ocean", "sea"], 0.25, 0.04] },
      paint: { "text-color": P.waterText, "text-halo-color": P.halo, "text-halo-width": 1.4 } },
    { id: "road-label", type: "symbol", source: "base", "source-layer": "roads", minzoom: 12, filter: ["all", kind("highway", "major_road", "minor_road"), ["has", "name"]],
      layout: { "symbol-placement": "line", "text-field": NAME, "text-font": FONT, "text-size": ts(11), "symbol-spacing": 300, "text-max-angle": 35 },
      paint: { "text-color": P.text2, "text-halo-color": P.halo, "text-halo-width": 1.6 } },
    { id: "road-ref", type: "symbol", source: "base", "source-layer": "roads", minzoom: 7, maxzoom: 14, filter: ["all", kind("highway", "major_road"), ["has", "shield_text"]],
      layout: { "symbol-placement": "line", "text-field": ["get", "shield_text"], "text-font": FONT_M, "text-size": ts(10), "symbol-spacing": 500, "text-rotation-alignment": "viewport" },
      paint: { "text-color": P.text, "text-halo-color": P.halo, "text-halo-width": 2.2 } },
    { id: "trail-label", type: "symbol", source: "base", "source-layer": "roads", minzoom: 14, filter: ["all", kind("path"), ["has", "name"]],
      layout: { "symbol-placement": "line", "text-field": NAME, "text-font": FONT_I, "text-size": ts(10.5), "symbol-spacing": 300 },
      paint: { "text-color": P.path, "text-halo-color": P.halo, "text-halo-width": 1.6 } },
    { id: "peak", type: "symbol", source: "base", "source-layer": "pois", minzoom: 10, filter: kind("peak", "volcano"),
      layout: { "icon-image": "fmv-peak", "icon-size": s, "text-field": ["case", ["has", "elevation"],
          ["format", NAME, {}, "\n", {}, ["concat", ["number-format", ["round", ["*", ["to-number", ["get", "elevation"]], o.units === "ft" ? 3.28084 : 1]], {}], unit], { "font-scale": 0.85 }], NAME],
        "text-font": FONT_I, "text-size": ts(11), "text-offset": [0, 0.7], "text-anchor": "top", "text-max-width": 8, "text-optional": true },
      paint: { "text-color": P.peak, "text-halo-color": P.halo, "text-halo-width": 1.4, "icon-color": P.peak } },
    { id: "poi", type: "symbol", source: "base", "source-layer": "pois", minzoom: 13,
      filter: kind("camp_site", "alpine_hut", "shelter", "ranger_station", "drinking_water", "spring", "water_point", "hospital", "fire_station", "police", "trailhead", "viewpoint", "attraction", "aerodrome"),
      layout: { "icon-image": "fmv-dot", "icon-size": s, "text-field": NAME, "text-font": FONT, "text-size": ts(10.5), "text-offset": [0, 0.6], "text-anchor": "top", "text-max-width": 8, "text-optional": true },
      paint: { "text-color": P.text2, "text-halo-color": P.halo, "text-halo-width": 1.4, "icon-color": P.text2 } },
    { id: "place-hood", type: "symbol", source: "base", "source-layer": "places", minzoom: 12, filter: kind("neighbourhood", "macrohood"),
      layout: { "text-field": NAME, "text-font": FONT_M, "text-size": ts(11), "text-transform": "uppercase", "text-letter-spacing": 0.12, "text-max-width": 7 },
      paint: { "text-color": P.text2, "text-halo-color": P.halo, "text-halo-width": 1.6 } },
    { id: "place-locality", type: "symbol", source: "base", "source-layer": "places", filter: kind("locality"),
      layout: { "text-field": NAME, "text-font": FONT_M, "symbol-sort-key": ["get", "min_zoom"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 6, ["match", ["get", "kind_detail"], "city", ts(13), ts(11)], 12, ["match", ["get", "kind_detail"], "city", ts(18), "town", ts(15), ts(13)]],
        "text-max-width": 8 },
      paint: { "text-color": P.text, "text-halo-color": P.halo, "text-halo-width": 2 } },
    { id: "place-region", type: "symbol", source: "base", "source-layer": "places", maxzoom: 8, filter: kind("region"),
      layout: { "text-field": NAME, "text-font": FONT_M, "text-size": ts(13), "text-transform": "uppercase", "text-letter-spacing": 0.25 },
      paint: { "text-color": P.text2, "text-halo-color": P.halo, "text-halo-width": 2 } },
  );
  if (o.grid && show.grid !== false) {
    const gl = { "text-font": FONT_M, "text-allow-overlap": true, "text-ignore-placement": true };
    layers.push(
      { id: "grid-label-sq", type: "symbol", source: "grid-labels", filter: ["==", ["get", "kind"], "sq"],
        layout: { ...gl, "text-allow-overlap": false, "text-ignore-placement": false, "text-field": ["format", ["get", "sub"], { "font-scale": 0.7 }, " ", {}, ["get", "text"], {}], "text-size": ts(16), "text-letter-spacing": 0.06 },
        paint: { "text-color": P.gridText, "text-halo-color": P.gridHalo, "text-halo-width": 2.2, "text-opacity": 0.8 } },
      { id: "grid-label", type: "symbol", source: "grid-labels", filter: ["!=", ["get", "kind"], "sq"],
        layout: { ...gl, "text-field": ["format", ["get", "sub"], { "font-scale": 0.7 }, ["get", "text"], {}], "text-size": ts(12.5),
          "text-anchor": ["match", ["get", "edge"], "top", "top", "bottom", "bottom", "left", "left", "right"],
          "text-offset": ["match", ["get", "edge"], "top", ["literal", [0, 0.3]], "bottom", ["literal", [0, -0.3]], "left", ["literal", [0.35, 0]], ["literal", [-0.35, 0]]] },
        paint: { "text-color": P.gridText, "text-halo-color": P.gridHalo, "text-halo-width": 2 } },
    );
  }
  if (sat && show.roads === false) {
    // imagery with nothing but the grid and contours on it
    const first = layers.findIndex((l) => l.id === "imagery-0");
    for (let i = layers.length - 1; i > first; i--) if (layers[i].source === "base") layers.splice(i, 1);
  }
  const sources = {
    base: { type: "vector", url: o.base, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
  };
  if (sat) o.imagery.forEach((im, i) => { sources["imagery-" + i] = { type: "raster", tiles: [im.url + "/{z}/{x}/{y}"], tileSize: o.imageryTile || 256,
    minzoom: im.minzoom, maxzoom: im.maxzoom, bounds: im.bounds, attribution: "Imagery: USDA, USGS The National Map: Orthoimagery" }; });
  if (o.dem) sources.dem = { type: "raster-dem", tiles: [o.dem], encoding: "terrarium", tileSize: 256, maxzoom: 12, attribution: "Terrain: Mapzen / AWS Terrain Tiles; USGS 3DEP, SRTM" };
  if (o.contours) sources.contours = { type: "vector", tiles: [o.contours], maxzoom: 15 };
  if (o.grid) { sources.grid = { type: "geojson", data: o.grid.lines }; sources["grid-labels"] = { type: "geojson", data: o.grid.labels }; }
  return { version: 8, name: "FMV " + (o.theme || "light"), glyphs: o.glyphs, sources, layers };
}

/** contour intervals [minor, index] by zoom, in the display unit */
export function contourThresholds(units) {
  return units === "ft"
    ? { 8: [500, 2500], 10: [200, 1000], 11: [100, 500], 12: [80, 400], 13: [40, 200], 14: [20, 100] }
    : { 8: [200, 1000], 10: [100, 500], 11: [50, 250], 12: [40, 200], 13: [20, 100], 14: [10, 50] };
}
/** runtime icons (no sprite file): peak triangle and small dot, as SDF so the style colours them */
export function addIcons(map, pixelRatio = 2) {
  const mk = (w, h, draw) => {
    const c = document.createElement("canvas"); c.width = w * pixelRatio; c.height = h * pixelRatio;
    const x = c.getContext("2d"); x.scale(pixelRatio, pixelRatio); x.fillStyle = "#000"; draw(x);
    return { width: c.width, height: c.height, data: new Uint8Array(x.getImageData(0, 0, c.width, c.height).data.buffer) };
  };
  const add = (id, img) => { if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio, sdf: true }); };
  add("fmv-peak", mk(12, 11, (x) => { x.beginPath(); x.moveTo(6, 0.5); x.lineTo(11.5, 10.5); x.lineTo(0.5, 10.5); x.closePath(); x.fill(); }));
  add("fmv-dot", mk(8, 8, (x) => { x.beginPath(); x.arc(4, 4, 3, 0, Math.PI * 2); x.fill(); }));
}
