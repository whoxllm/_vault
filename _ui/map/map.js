// >_vault: offline topographic map view.
// Loaded on demand by index.html (needs the local server: PMTiles uses HTTP range requests).
import * as maplibregl from "../vendor/maplibre-gl.mjs";
import { buildStyle, contourThresholds, addIcons } from "./style.js";
import * as G from "./geo.js";
import { geomag, WMM_MODEL, decimalYear } from "./wmm.js";

const ROOT = new URL("../../", import.meta.url);
const url = (p) => new URL(p, ROOT).href;
const GLYPHS = ROOT.href + "tiles/fonts/{fontstack}/{range}.pbf";
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtN = (n, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const store = { get(k, d) { try { const v = localStorage.getItem("fmv-map-" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("fmv-map-" + k, JSON.stringify(v)); } catch (e) {} } };

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement("script"); s.src = url(src); s.dataset.src = src;
    s.onload = res; s.onerror = () => rej(new Error("could not load " + src)); document.head.appendChild(s);
  });
}
function loadCss(href) {
  if (document.querySelector(`link[data-href="${href}"]`)) return;
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = url(href); l.dataset.href = href; document.head.appendChild(l);
}

const I = {
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', grid: '<path d="M9 4v16M15 4v16M4 9h16M4 15h16"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M7 14h10v7H7z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', back: '<path d="M15 5l-7 7 7 7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M4 16V4h12"/>', pin: '<path d="M12 21s-6-6.2-6-11a6 6 0 1112 0c0 4.8-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>',
};
const icon = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

let M = null; // the single map context

/**
 * host: element to fill. app: { theme(): "light"|"dark", setHash(str), toast(msg), back() }
 * view: { ll: [lat, lon, zoom] | null }
 */
let opening = null;
export function open(host, app, view = {}) {
  if (!opening) opening = create(host, app, view).catch((e) => { opening = null; throw e; });
  else opening = opening.then((m) => {
    if (!m) return m;
    m.app = app;
    if (view.ll) {
      const c = m.map.getCenter();
      if (Math.abs(c.lat - view.ll[0]) > 1e-4 || Math.abs(c.lng - view.ll[1]) > 1e-4 || Math.abs(m.map.getZoom() - view.ll[2]) > 0.01)
        m.map.jumpTo({ center: [view.ll[1], view.ll[0]], zoom: view.ll[2] });
    }
    m.map.resize(); applyTheme(); return m;
  });
  return opening;
}
async function create(host, app, view) {
  loadCss("_ui/vendor/maplibre-gl.css"); loadCss("_ui/map/map.css");
  host.innerHTML = `<div class="mapwrap"><div class="mapc" id="fmvMap" aria-label="Topographic map"></div><div class="mload">loading map…</div></div>`;
  await Promise.all([loadScript("_ui/vendor/pmtiles.js"), loadScript("_ui/vendor/maplibre-contour.min.js")]);
  let tiles;
  try { tiles = await (await fetch(url("tiles/tiles.json"), { cache: "no-cache" })).json(); }
  catch (e) { host.querySelector(".mload").innerHTML = "No map data found. Expected <span class=mono>tiles/tiles.json</span> next to index.html (run the map data scripts)."; throw e; }
  M = { host, app, tiles, units: store.get("units", "m"), view: store.get("view", "topo"),
    show: { hillshade: true, contours: true, grid: true, buildings: true, roads: true, ...store.get("show", {}) } };
  M.base = (tiles.base || [])[0]; M.terrain = (tiles.terrain || [])[0];
  if (!M.base) { host.querySelector(".mload").textContent = "No base map archive listed in tiles/tiles.json."; return; }

  // PMTiles protocol for the base map; maplibre-contour reads the terrain archive directly
  const protocol = new window.pmtiles.Protocol({ metadata: true });
  maplibregl.addProtocol("pmtiles", protocol.tile);
  if (M.terrain) {
    const tpm = new window.pmtiles.PMTiles(url("tiles/" + M.terrain.file));
    M.dem = new window.mlcontour.DemSource({ url: "fmvdem://{z}/{x}/{y}", encoding: "terrarium", maxzoom: M.terrain.maxzoom || 12, worker: false, sparse: true, cacheSize: 200 });
    M.dem.manager.getTile = async (u, ac) => {
      const [, z, x, y] = u.match(/(\d+)\/(\d+)\/(\d+)$/).map(Number);
      const r = await tpm.getZxy(z, x, y, ac.signal);
      if (!r || !r.data) throw Object.assign(new Error("no terrain tile"), { status: 404 });
      return { data: new Blob([r.data], { type: M.terrain.type || "image/webp" }) };
    };
    M.dem.setupMaplibre(maplibregl);
  }

  const saved = view.ll || store.get("ll", null);
  const start = saved || [M.base.center[1], M.base.center[0], M.base.centerZoom || 7];
  // keep the view on the map data: zooming out stops where the whole area fits the screen,
  // and the middle of the screen cannot leave the data's bounds
  const bb = M.base.bounds, box = Array.isArray(bb) && bb.length === 4 ? [[bb[0], bb[1]], [bb[2], bb[3]]] : null;
  const clampLL = (c) => !box ? c : new maplibregl.LngLat(Math.min(box[1][0], Math.max(box[0][0], c.lng)), Math.min(box[1][1], Math.max(box[0][1], c.lat)));
  M.map = new maplibregl.Map({
    container: "fmvMap", style: currentStyle(), center: [start[1], start[0]], zoom: start[2], minZoom: 3, maxZoom: 17.5,
    transformCameraUpdate: box ? ({ center }) => ({ center: clampLL(center) }) : null,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
    fadeDuration: 150, localIdeographFontFamily: false, hash: false,
  });
  M.map.touchZoomRotate.disableRotation(); M.map.keyboard.disableRotation();
  M.map.on("styleimagemissing", () => addIcons(M.map));
  M.map.on("style.load", () => { addIcons(M.map); refreshGrid(); });
  buildChrome(); credits();
  const fitZoom = () => { if (!box) return; const cam = M.map.cameraForBounds(box, { padding: 8 }); if (cam) M.map.setMinZoom(Math.max(1, Math.min(cam.zoom, 6))); return cam; };
  const first = fitZoom(); if (!saved && first) M.map.jumpTo(first);
  M.map.on("resize", fitZoom);
  M.map.on("load", () => { host.querySelector(".mload")?.remove(); onMove(); });
  M.map.on("move", onMoveLive);
  M.map.on("moveend", onMove);
  M.map.on("click", (e) => { if (M.print && M.print.onClick) return M.print.onClick(e); showPoint(e.lngLat); });
  M.map.on("error", (e) => { if (e && e.error && !/no terrain tile|aborted/i.test(e.error.message || "")) console.warn("map:", e.error.message || e.error); });
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  window.addEventListener("resize", () => M.map.resize());
  return M;
}

export function isOpen() { return !!M; }
export function getMap() { return M && M.map; }
export function resize() { if (M) M.map.resize(); }

function themeNow() { return M.app.theme(); }
function contourUrl(units, thresholds) {
  if (!M.dem) return null;
  return M.dem.contourProtocolUrl({ multiplier: units === "ft" ? 3.28084 : 1, thresholds: thresholds || contourThresholds(units),
    elevationKey: "ele", levelKey: "level", contourLayer: "contours", overzoom: 1 });
}
function currentStyle(theme) {
  return buildStyle({
    theme: theme || themeNow(), base: "pmtiles://" + url("tiles/" + M.base.file), dem: M.dem ? M.dem.sharedDemProtocolUrl : null,
    contours: contourUrl(M.units), glyphs: GLYPHS,
    imagery: satOn() ? imagery() : null,
    show: M.show, units: M.units, grid: M.grid || { lines: fc([]), labels: fc([]) },
  });
}
/** satellite view on, and there is imagery to show */
const satOn = () => M.view === "sat" && (M.tiles.imagery || []).length > 0;
const imagery = () => M.tiles.imagery.map((a) => ({ url: "pmtiles://" + url("tiles/" + a.file), minzoom: a.minzoom, maxzoom: a.maxzoom, bounds: a.bounds }));
function credits() {
  $(".mcred").textContent = (satOn() ? "Imagery: USDA, USGS The National Map: Orthoimagery · " : "") + "© OpenStreetMap contributors · Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM)";
}
const fc = (f) => ({ type: "FeatureCollection", features: f });
function restyle() { credits(); M.map.setStyle(currentStyle(), { diff: false }); }
let lastTheme = null;
function applyTheme() { if (!M) return; const t = themeNow(); if (t !== lastTheme) { lastTheme = t; if (M.map.isStyleLoaded() || M.map.loaded()) restyle(); } }

// ---------- chrome ----------
function buildChrome() {
  const w = M.host.querySelector(".mapwrap");
  w.insertAdjacentHTML("beforeend", `
    <div class="mcross" aria-hidden="true"></div>
    <div class="mhud${store.get("hud", true) ? "" : " off"}" id="mHud" aria-live="off">
      <div class="mg" id="mMgrs">—</div>
      <div class="mrow"><span id="mLL"></span><span id="mEl"></span></div>
      <div class="mrow mdec" id="mDec"></div>
    </div>
    <div class="mtools" role="toolbar" aria-label="Map tools">
      <button type="button" data-mt="in" aria-label="Zoom in">${icon("plus")}</button>
      <button type="button" data-mt="out" aria-label="Zoom out">${icon("minus")}</button>
      <button type="button" data-mt="layers" aria-label="Layers and units">${icon("layers")}</button>
      <button type="button" data-mt="locate" aria-label="My location">${icon("locate")}</button>
      <button type="button" data-mt="print" aria-label="Print map sheets">${icon("print")}</button>
      <button type="button" data-mt="hud" aria-label="Grid reference box" aria-pressed="${store.get("hud", true)}" title="Show or hide the grid reference">${icon("grid")}</button>
    </div>
    <div class="msheet hide" id="mSheet" role="dialog" aria-modal="false"></div>
    <div class="mfoot">
      <div class="mscale" id="mScale"><span class="bar"></span><span class="lab"></span></div>
      <span class="mz" id="mZoom"></span><span class="grow"></span>
      <span class="mcred">© OpenStreetMap contributors · Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM)</span>
    </div>`);
  w.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mt]"); if (!b) return;
    const a = b.dataset.mt;
    if (a === "in") M.map.zoomIn(); else if (a === "out") M.map.zoomOut();
    else if (a === "layers") toggleSheet("layers", layersPanel);
    else if (a === "locate") locate();
    else if (a === "print") openPrint();
    else if (a === "hud") { const on = !store.get("hud", true); store.set("hud", on); $("#mHud").classList.toggle("off", !on); b.setAttribute("aria-pressed", String(on)); }
    else if (a === "close") closeSheet();
    else if (a === "copy") copyText(b.dataset.v, b);
    else if (a === "goto") { const [lon, lat, z] = b.dataset.v.split(",").map(Number); flyTo(lon, lat, z); closeSheet(); }
    else if (a === "toggle") { M.show[b.dataset.k] = !M.show[b.dataset.k]; store.set("show", M.show); restyle(); layersPanel(); }
    else if (a === "view") {
      M.view = b.dataset.v; store.set("view", M.view);
      if (M.view === "sat" && !satOn()) return satPanel();
      restyle(); layersPanel();
    }
    else if (a === "satdata") satPanel();
    else if (a === "tolayers") layersPanel();
    else if (a === "satget") satPost("start?code=" + b.dataset.v);
    else if (a === "satstop") satPost("stop");
    else if (a === "units") { M.units = b.dataset.v; store.set("units", M.units); restyle(); layersPanel(); onMove(); }
  });
}
function toggleSheet(kind, fn) { if (M.print && !M.print.busy) M.print.close(); const s = $("#mSheet"); if (!s.classList.contains("hide") && s.dataset.kind === kind) return closeSheet(); s.dataset.kind = kind; fn(); }
function sheet(html, kind) { const s = $("#mSheet"); s.dataset.kind = kind || s.dataset.kind; s.innerHTML = html; s.classList.remove("hide"); }
export function closeSheet() { const s = $("#mSheet"); if (s) { s.classList.add("hide"); s.innerHTML = ""; s.dataset.kind = ""; } if (M && M.marker) { M.marker.remove(); M.marker = null; } }
const head = (t) => `<div class="mshd"><b>${esc(t)}</b><button type="button" class="msx" data-mt="close" aria-label="Close">${icon("close", 18)}</button></div>`;

function layersPanel() {
  const t = (k, label, hint) => `<button type="button" class="mopt" data-mt="toggle" data-k="${k}" aria-pressed="${!!M.show[k]}"><span><b>${label}</b><span>${hint}</span></span><i></i></button>`;
  const sat = satOn();
  sheet(head("Layers") + `<div class="mseg" role="group" aria-label="Map view" style="margin-top:12px">
    <button type="button" data-mt="view" data-v="topo" aria-pressed="${!sat}">Topo</button>
    <button type="button" data-mt="view" data-v="sat" aria-pressed="${sat}">Satellite</button></div>
    <div class="mopts">
    <button type="button" class="mbig" data-mt="satdata">${icon("down", 20)}<span><b>Satellite data</b><span>${satSummary()}</span></span></button>
    ${t("grid", "MGRS grid", "Grid lines, numbers and 100 km squares")}
    ${t("contours", "Contours", M.units === "ft" ? "Every 20–500 ft by zoom" : "Every 10–200 m by zoom")}
    ${sat ? t("roads", "Roads and names", "Roads, trails, water and place names over the imagery")
      : t("hillshade", "Hillshade", "Shaded relief from the same terrain") + t("buildings", "Buildings", "Footprints at street zoom")}
    </div><div class="mcap">Units</div><div class="mseg" role="group" aria-label="Units">
    <button type="button" data-mt="units" data-v="m" aria-pressed="${M.units === "m"}">Metric</button>
    <button type="button" data-mt="units" data-v="ft" aria-pressed="${M.units === "ft"}">Imperial</button></div>
    <p class="mnote">Data: ${esc(M.base.name || M.base.file)}${M.terrain ? " · " + esc(M.terrain.name || M.terrain.file) : " · no terrain archive found"}.</p>`, "layers");
}

// ---------- satellite data ----------
const GB = (b) => (b >= 1e9 ? fmtN(b / 1e9, 1) + " GB" : fmtN(Math.max(1, b / 1e6)) + " MB");
function satSummary() {
  const im = M.tiles.imagery || []; if (!im.length) return "Nothing downloaded yet";
  const st = im.filter((a) => a.file !== "imagery-us.pmtiles").map((a) => a.file.slice(8, -8).toUpperCase());
  return [st.length < im.length ? "Whole US" : "", st.length ? st.join(", ") + " sharp" : ""].filter(Boolean).join(" · ") + " · " + GB(im.reduce((s, a) => s + a.bytes, 0));
}
let satTimer = 0;
async function satPost(what) {
  let msg = "The local server did not answer.";
  try { const r = await fetch(url("api/imagery/" + what), { method: "POST" }); msg = r.ok ? "" : (await r.json()).error; } catch (e) {}
  if (msg) M.app.toast(msg);
  satPanel();
}
async function satPanel() {
  const title = head("Satellite data"), back = `<button type="button" class="mbtn" style="margin:12px 12px 0" data-mt="tolayers">${icon("back", 18)}Layers</button>`;
  const open = () => $("#mSheet").dataset.kind === "satdata" && !$("#mSheet").classList.contains("hide");
  if (!open()) sheet(title + `<p class="mnote" style="margin-top:14px">Checking…</p>`, "satdata");
  clearTimeout(satTimer);
  let d;
  try { const r = await fetch(url("api/imagery"), { cache: "no-store" }); if (!r.ok) throw 0; d = await r.json(); }
  catch (e) { if (open()) sheet(title + back + `<p class="mnote" style="margin-top:14px">Downloads need the vault's own launcher. Close its window, then run Start FMV again.</p>`); return; }
  const j = d.job, busy = !!(j && j.running), ready = d.areas.filter((a) => a.state === "ready").length;
  if (ready !== (M.tiles.imagery || []).length) await imageryChanged();
  if (busy) satTimer = setTimeout(() => (open() ? satPanel() : satWatch()), 2000);
  if (!open()) return;
  const row = (a) => {
    const what = a.code === "US" ? "Basic detail, about 15 m per pixel" : "Sharp, about 4 m per pixel";
    if (busy && j.code === a.code) {
      const pct = j.total ? Math.min(100, 100 * j.done / j.total) : 0;
      const say = j.phase === "writing" ? "Finishing the file…" : j.phase === "listing" ? "Starting…" :
        `${fmtN(pct, pct < 10 ? 1 : 0)}% · ${GB(j.bytes)} so far${j.left > 90 ? " · about " + (j.left > 5400 ? fmtN(j.left / 3600, 1) + " h" : fmtN(j.left / 60) + " min") + " left" : ""}`;
      return `<div class="msat"><span><b>${esc(a.name)}</b><span>${say}</span></span>${j.phase === "writing" ? "" : `<button type="button" class="mbtn" data-mt="satstop">Pause</button>`}<div class="mprog"><i style="width:${pct}%"></i></div></div>`;
    }
    const failed = j && !busy && j.code === a.code && j.phase === "failed";
    return `<div class="msat"><span><b>${esc(a.name)}</b><span>${a.state === "ready" ? "Ready · " + GB(a.bytes) : (failed ? esc(j.error) : a.state === "partial" ? "Paused, progress is kept" : what) + " · about " + GB(a.bytes)}</span></span>` +
      (a.state === "ready" ? "" : `<button type="button" class="mbtn" data-mt="satget" data-v="${a.code}" ${busy ? "disabled" : ""} aria-label="${a.state === "partial" ? "Resume" : "Download"} ${esc(a.name)}">${a.state === "partial" ? "Resume" : "Download"}</button>`) + "</div>";
  };
  // downloaded and in-progress areas first, then the rest by name
  const top = (a) => a.code === "US" || a.code === "CA" || a.state !== "none" || (j && j.code === a.code);
  const s = $("#mSheet"), y = s.scrollTop, act = document.activeElement, fk = act && s.contains(act) ? act.dataset.mt + "|" + (act.dataset.v || "") : "";
  sheet(title + back + `<p class="mnote" style="margin:12px 14px 0">Get the whole US first, then any state you want sharper. Downloading uses the internet; after that it all works offline. ${GB(d.free)} free on this drive.</p>
    <div class="mopts">${d.areas.filter(top).map(row).join("")}</div><div class="mcap">Other states</div><div class="mopts">${d.areas.filter((a) => !top(a)).map(row).join("")}</div>
    <p class="mnote">Source: USGS The National Map (USDA NAIP aerial photos), public domain. Sizes are estimates until a download is finished.</p>`);
  s.scrollTop = y;
  if (fk) [...s.querySelectorAll("[data-mt]")].find((b) => b.dataset.mt + "|" + (b.dataset.v || "") === fk)?.focus({ preventScroll: true });
}
/** panel closed while downloading: keep an eye on it, quietly */
async function satWatch() {
  try {
    const d = await (await fetch(url("api/imagery"), { cache: "no-store" })).json(), n = d.areas.filter((a) => a.state === "ready").length;
    if (n !== (M.tiles.imagery || []).length) await imageryChanged();
    if (d.job && d.job.phase === "failed") M.app.toast("Satellite download stopped. See Layers → Satellite data.");
    if (d.job && d.job.running) satTimer = setTimeout(satWatch, 5000);
  } catch (e) {}
}
async function imageryChanged() {
  try { M.tiles.imagery = (await (await fetch(url("tiles/tiles.json"), { cache: "no-store" })).json()).imagery || []; } catch (e) { return; }
  if (M.tiles.imagery.length) M.app.toast("Satellite imagery is ready.");
  if (M.view === "sat") restyle();
}

// ---------- HUD ----------
let hudRaf = 0;
function onMoveLive() { if (!hudRaf) hudRaf = requestAnimationFrame(() => { hudRaf = 0; hud(false); }); }
function onMove() {
  hud(true); refreshGrid();
  const c = M.map.getCenter(), z = M.map.getZoom();
  const ll = [+c.lat.toFixed(5), +c.lng.toFixed(5), +z.toFixed(2)];
  store.set("ll", ll); M.app.setHash("ll=" + ll.join(","));
}
function hud(full) {
  const c = M.map.getCenter(), z = M.map.getZoom();
  $("#mMgrs").textContent = G.toMGRS(c.lng, c.lat, z >= 14 ? 5 : z >= 11 ? 4 : 3) || "outside MGRS";
  $("#mLL").textContent = G.fmtLatLon(c.lng, c.lat);
  $("#mZoom").textContent = "z " + z.toFixed(1);
  scaleBar();
  if (!full) return;
  const u = G.toUTM(c.lng, c.lat), gm = geomag(c.lng, c.lat, 0);
  const ew = (v) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? "E" : "W"}`;
  $("#mDec").innerHTML = `<span title="Grid north relative to true north">GN ${ew(u.conv)}</span><span title="Magnetic declination, ${WMM_MODEL}">MN ${ew(gm.dec)}</span><span title="Grid-magnetic angle (magnetic north relative to grid north)">G-M ${ew(gm.dec - u.conv)}</span>`;
  elevationAt(c.lng, c.lat).then((h) => { $("#mEl").textContent = h == null ? "" : "elev " + fmtElev(h); });
}
function fmtElev(m) { return M.units === "ft" ? fmtN(m * 3.28084) + " ft" : fmtN(m) + " m"; }
async function elevationAt(lon, lat) {
  if (!M.dem) return null;
  const z = Math.min(12, M.terrain.maxzoom || 12), n = 2 ** z;
  const xf = (lon + 180) / 360 * n, r = lat * Math.PI / 180, yf = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  const x = Math.floor(xf), y = Math.floor(yf);
  try {
    const t = await M.dem.getDemTile(z, x, y);
    const px = Math.min(t.width - 1, Math.floor((xf - x) * t.width)), py = Math.min(t.height - 1, Math.floor((yf - y) * t.height));
    const v = t.data[py * t.width + px];
    return Number.isFinite(v) ? v : null;
  } catch (e) { return null; }
}
function scaleBar() {
  const el = $("#mScale"); if (!el) return;
  const c = M.map.getCenter(), mpp = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / (512 * 2 ** M.map.getZoom());
  const maxPx = 120, imp = M.units === "ft";
  const unitM = imp ? 0.3048 : 1, maxU = maxPx * mpp / unitM;
  let nice, label;
  if (imp && maxU >= 5280) { const mi = maxU / 5280, p = 10 ** Math.floor(Math.log10(mi)); nice = [5, 2, 1].map((k) => k * p).find((v) => v <= mi) || p; label = fmtN(nice, nice < 1 ? 1 : 0) + " mi"; nice *= 5280; }
  else { const p = 10 ** Math.floor(Math.log10(maxU)); nice = [5, 2, 1].map((k) => k * p).find((v) => v <= maxU) || p; label = imp ? fmtN(nice) + " ft" : nice >= 1000 ? fmtN(nice / 1000) + " km" : fmtN(nice) + " m"; }
  el.querySelector(".bar").style.width = Math.round(nice * unitM / mpp) + "px";
  el.querySelector(".lab").textContent = label;
}

// ---------- grid ----------
export function gridSpacing(mpp, minPx = 70) {
  for (const s of [100, 1000, 10000, 100000]) if (s / mpp >= minPx) return s;
  return 0;
}
function refreshGrid() {
  if (!M || !M.map.getSource("grid")) return;
  if (!M.show.grid) return;
  const b = M.map.getBounds(), z = M.map.getZoom(), c = M.map.getCenter();
  const mpp = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / (512 * 2 ** z);
  const sp = gridSpacing(mpp);
  const w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth(), dx = (e - w) * 0.5, dy = (n - s) * 0.5;
  const lines = G.gridFeatures(w - dx, s - dy, e + dx, n + dy, sp, { labels: false, squares: false }).lines;
  // labels sit just inside the visible edges (clear of the top bar and footer)
  const cv = M.map.getCanvas(), H = cv.clientHeight, Wd = cv.clientWidth;
  const tl = M.map.unproject([4, 4]), br = M.map.unproject([Wd - 4, H - 40]);
  const labels = sp && sp <= 10000 ? G.gridFeatures(tl.lng, br.lat, br.lng, tl.lat, sp, { squares: sp >= 10000 }).labels : sp ? G.gridFeatures(w, s, e, n, sp, { labels: false }).labels : [];
  M.grid = { lines: fc(lines), labels: fc(labels) };
  M.map.getSource("grid").setData(M.grid.lines);
  M.map.getSource("grid-labels").setData(M.grid.labels);
}

// ---------- point info ----------
async function showPoint(ll) {
  if (M.marker) M.marker.remove();
  const el = document.createElement("div"); el.className = "mpin"; el.innerHTML = icon("pin", 30);
  M.marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(ll).addTo(M.map);
  const mg = G.toMGRS(ll.lng, ll.lat, 5), lat = ll.lat.toFixed(5), lon = ll.lng.toFixed(5);
  const c = M.map.getCenter(), d = G.haversine([c.lng, c.lat], [ll.lng, ll.lat]);
  const render = (h) => sheet(head("Point") + `<div class="mpt">
    <button type="button" class="mbig" data-mt="copy" data-v="${esc(mg)}">${icon("copy", 18)}<span><b>${esc(mg)}</b><span>MGRS · tap to copy</span></span></button>
    <button type="button" class="mbig" data-mt="copy" data-v="${lat}, ${lon}">${icon("copy", 18)}<span><b>${lat}, ${lon}</b><span>Lat, lon (WGS 84) · tap to copy</span></span></button>
    <div class="mkv"><span>Elevation</span><b>${h == null ? "—" : fmtElev(h)}</b><span>From crosshair</span><b>${d >= 1000 ? fmtN(d / 1000, 2) + " km" : fmtN(d) + " m"}</b></div>
    <button type="button" class="mbtn" data-mt="goto" data-v="${ll.lng},${ll.lat},${Math.max(M.map.getZoom(), 13)}">Center here</button></div>`, "point");
  render(null);
  const h = await elevationAt(ll.lng, ll.lat);
  if ($("#mSheet").dataset.kind === "point") render(h);
}
function copyText(t, btn) {
  const ok = () => { M.app.toast("Copied " + t); };
  try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(ok, () => prompt("Copy:", t)); } catch (e) {}
  prompt("Copy:", t);
}
function flyTo(lon, lat, z) { M.map.flyTo({ center: [lon, lat], zoom: z ?? Math.max(M.map.getZoom(), 13), speed: 1.6 }); }

function locate() {
  if (!navigator.geolocation) return M.app.toast("This browser can't read your location.");
  M.app.toast("Finding your location…");
  navigator.geolocation.getCurrentPosition((p) => {
    flyTo(p.coords.longitude, p.coords.latitude, 14);
    setTimeout(() => showPoint({ lng: p.coords.longitude, lat: p.coords.latitude }), 900);
  }, (e) => M.app.toast(e.code === 1 ? "Location permission was refused." : "No location fix (needs GPS or a network)."), { enableHighAccuracy: true, timeout: 20000 });
}

// ---------- search ----------
let GAZ = null, gazLoading = null;
function loadGazetteer() {
  if (GAZ) return Promise.resolve(GAZ);
  if (gazLoading) return gazLoading;
  const files = (M.tiles.places || []).map((p) => p.file);
  gazLoading = Promise.all(files.map((f) => fetch(url("tiles/" + f)).then((r) => r.json()).catch(() => ({ rows: [] })))).then((parts) => {
    GAZ = [];
    for (const p of parts) for (const r of p.rows || []) GAZ.push({ n: r[0], k: r[1], lon: r[2], lat: r[3], rk: r[4] || 0, x: r[5] || "", nl: norm(r[0]) });
    return GAZ;
  });
  return gazLoading;
}
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const KIND_W = { city: 60, town: 45, village: 30, hamlet: 15, locality: 15, neighbourhood: 12, peak: 30, volcano: 34, lake: 26, reservoir: 24, national_park: 40, park: 4, nature_reserve: 10, military: 26, aerodrome: 18, camp_site: 10, trailhead: 10, police: 2, fire_station: 2, hospital: 6 };
const KIND_LABEL = { city: "City", town: "Town", village: "Village", hamlet: "Hamlet", locality: "Place", neighbourhood: "Neighborhood", peak: "Peak", volcano: "Volcano", lake: "Lake", reservoir: "Reservoir",
  park: "Park", national_park: "National park", nature_reserve: "Reserve", military: "Military area", aerodrome: "Airfield", camp_site: "Campsite", trailhead: "Trailhead", spring: "Spring", saddle: "Pass" };

/** returns [{label, sub, lon, lat, zoom}] */
export async function search(q) {
  q = String(q || "").trim(); if (!q || !M) return [];
  const out = [];
  const c = M.map.getCenter();
  let m = G.parseMGRS(q);
  if (!m && /^[A-Z]{2}\s*\d*\s*\d*$/i.test(q.replace(/\s+/g, " "))) {
    // square + digits only: use the zone and band of the view centre
    const here = G.toMGRS(c.lng, c.lat, 1).split(" ")[0];
    m = G.parseMGRS(here + q);
  }
  if (m) out.push({ label: G.toMGRS(m.lon, m.lat, Math.min(5, Math.max(1, 5 - Math.log10(m.prec)))), sub: `MGRS · ${m.prec >= 1000 ? m.prec / 1000 + " km" : m.prec + " m"} square`, lon: m.lon, lat: m.lat, zoom: zoomForPrec(m.prec) });
  const ll = G.parseLatLon(q);
  if (ll) out.push({ label: `${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)}`, sub: "Lat, lon · " + G.toMGRS(ll.lon, ll.lat, 5), lon: ll.lon, lat: ll.lat, zoom: 14 });
  if (out.length) return out;
  const g = await loadGazetteer(), nq = norm(q);
  if (!nq) return out;
  const words = nq.split(" ");
  const scored = [];
  for (const r of g) {
    let s = 0;
    if (r.nl === nq) s = 100; else if (r.nl.startsWith(nq)) s = 70; else if (words.every((w) => r.nl.includes(w))) s = r.nl.includes(" " + words[0]) || r.nl.startsWith(words[0]) ? 45 : 25; else continue;
    s += (KIND_W[r.k] || 8) * 0.5 + r.rk;
    s -= Math.min(30, G.haversine([c.lng, c.lat], [r.lon, r.lat]) / 20000);
    scored.push([s, r]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const xtra = (x) => { const mm = /^(-?\d+) m$/.exec(x); return mm ? fmtElev(+mm[1]) : x; };
  for (const [, r] of scored.slice(0, 30)) out.push({ label: r.n, sub: [KIND_LABEL[r.k] || r.k.replace(/_/g, " "), xtra(r.x), G.toMGRS(r.lon, r.lat, 3)].filter(Boolean).join(" · "), lon: r.lon, lat: r.lat, zoom: r.k === "city" ? 11 : r.k === "town" ? 12 : 13.5 });
  return out;
}
const zoomForPrec = (p) => (p >= 100000 ? 8 : p >= 10000 ? 10.5 : p >= 1000 ? 13 : p >= 100 ? 15 : 16);
export async function showSearch(q) {
  const res = await search(q);
  if (!res.length) { sheet(head("Search") + `<p class="mnote">Nothing found for “${esc(q)}”. Try an MGRS grid (11S KB 768 806), a lat, lon (37.75, -119.53) or a place name.</p>`, "search"); return res; }
  if (res.length === 1 || /MGRS|Lat, lon/.test(res[0].sub)) { const r = res[0]; flyTo(r.lon, r.lat, r.zoom); setTimeout(() => showPoint({ lng: r.lon, lat: r.lat }), 700); return res; }
  sheet(head(`${res.length} places`) + `<div class="mres">` + res.map((r) => `<button type="button" class="mbig" data-mt="goto" data-v="${r.lon},${r.lat},${r.zoom}"><span><b>${esc(r.label)}</b><span>${esc(r.sub)}</span></span></button>`).join("") + "</div>", "search");
  return res;
}

// ---------- print ----------
async function openPrint() {
  const mod = await import("./print.js");
  mod.openPrint(M, { sheet, closeSheet, head, icon, esc, store, currentStyleFor, contourUrl, url, maplibregl, hasImagery: () => (M.tiles.imagery || []).length > 0 });
}
function currentStyleFor(opts) {
  return buildStyle({ theme: "print", imagery: opts.sat ? imagery() : null, imageryTile: 128, base: "pmtiles://" + url("tiles/" + M.base.file), dem: M.dem ? M.dem.sharedDemProtocolUrl : null,
    contours: contourUrl(opts.units, opts.thresholds), glyphs: GLYPHS,
    show: { hillshade: true, contours: true, grid: true, buildings: true }, units: opts.units, grid: opts.grid, scale: opts.textScale || 1 });
}
export { G, geomag, decimalYear };
