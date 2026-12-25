// Print sheets: pick scale + paper, tap the map to place frames, export a true-scale PDF.
import * as G from "./geo.js";
import { geomag, WMM_MODEL, decimalYear } from "./wmm.js";
import { contourThresholds } from "./style.js";

const PAPER = { Letter: [215.9, 279.4], A4: [210, 297], Legal: [215.9, 355.6], A3: [297, 420] };
const SCALES = [10000, 25000, 50000];
const MARGIN = 8, TOP = 12, BOTTOM = 36; // mm
const DPI = 300, CSS_DPI = 96;
const R = 6378137;

let M, H, P; // map ctx, helpers, print state

export function openPrint(m, helpers) {
  M = m; H = helpers;
  if (M.print) return panel();
  P = M.print = {
    scale: H.store.get("p-scale", 25000), paper: H.store.get("p-paper", "Letter"), orient: H.store.get("p-orient", "portrait"), look: "topo",
    frames: [], busy: false, onClick: (e) => addFrame(e.lngLat.lng, e.lngLat.lat), close: () => closePrint(),
  };
  M.map.on("style.load", ensureLayers);
  ensureLayers();
  document.querySelector('[data-mt="print"]')?.setAttribute("aria-pressed", "true");
  panel();
}
function closePrint() {
  if (!P) return;
  M.map.off("style.load", ensureLayers);
  for (const id of ["pf-fill", "pf-line", "pf-label"]) if (M.map.getLayer(id)) M.map.removeLayer(id);
  if (M.map.getSource("print-frames")) M.map.removeSource("print-frames");
  document.querySelector('[data-mt="print"]')?.setAttribute("aria-pressed", "false");
  const s = document.getElementById("mSheet"); if (s) s.onclick = null;
  M.print = P = null;
  if (s && s.dataset.kind === "print") H.closeSheet();
}

// ---------- geometry ----------
function mapAreaMM() {
  let [w, h] = PAPER[P.paper];
  if (P.orient === "landscape") [w, h] = [h, w];
  return { pw: w, ph: h, w: w - 2 * MARGIN, h: h - 2 * MARGIN - TOP - BOTTOM };
}
function frameRing(lon, lat) {
  const a = mapAreaMM(), gw = a.w / 1000 * P.scale, gh = a.h / 1000 * P.scale; // ground metres
  const k = 1 / Math.cos(lat * Math.PI / 180);
  const mx = lon * Math.PI / 180 * R, my = R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const inv = (x, y) => [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
  const dx = gw / 2 * k, dy = gh / 2 * k;
  return [inv(mx - dx, my - dy), inv(mx + dx, my - dy), inv(mx + dx, my + dy), inv(mx - dx, my + dy), inv(mx - dx, my - dy)];
}
function framesGeo() {
  return { type: "FeatureCollection", features: P.frames.map((f, i) => ({ type: "Feature", properties: { n: String(i + 1) },
    geometry: { type: "Polygon", coordinates: [frameRing(f.lon, f.lat)] } })) };
}
function ensureLayers() {
  if (!P) return;
  try { addFrameLayers(); } catch (e) { M.map.once("idle", ensureLayers); }
}
function addFrameLayers() {
  if (!M.map.getSource("print-frames")) M.map.addSource("print-frames", { type: "geojson", data: framesGeo() });
  else M.map.getSource("print-frames").setData(framesGeo());
  if (!M.map.getLayer("pf-fill")) M.map.addLayer({ id: "pf-fill", type: "fill", source: "print-frames", paint: { "fill-color": "#2F72AE", "fill-opacity": 0.12 } });
  if (!M.map.getLayer("pf-line")) M.map.addLayer({ id: "pf-line", type: "line", source: "print-frames", paint: { "line-color": "#2F72AE", "line-width": 2.5 } });
  if (!M.map.getLayer("pf-label")) M.map.addLayer({ id: "pf-label", type: "symbol", source: "print-frames",
    layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Medium"], "text-size": 28, "text-allow-overlap": true },
    paint: { "text-color": "#1F5A8E", "text-halo-color": "#fff", "text-halo-width": 2 } });
}
function redraw() { if (M.map.getSource("print-frames")) M.map.getSource("print-frames").setData(framesGeo()); panel(); }
function addFrame(lon, lat) {
  if (P.busy) return;
  if (P.frames.length >= 12) return M.app.toast("Up to 12 sheets per PDF.");
  P.frames.push({ lon, lat }); redraw();
}

// ---------- panel ----------
function seg(name, vals, cur, label) {
  return `<div class="mseg" role="group" aria-label="${label}">` + vals.map(([v, t]) => `<button type="button" data-pp="${name}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${t}</button>`).join("") + "</div>";
}
function panel() {
  const a = mapAreaMM();
  const km = (mm) => (mm / 1000 * P.scale / 1000).toFixed(1);
  const html = H.head("Print sheets") + `<div class="mpr">
    <div class="mcap">Scale</div>${seg("scale", SCALES.map((s) => [s, "1:" + s / 1000 + "k"]), P.scale, "Scale")}
    ${H.hasImagery() ? `<div class="mcap">Background</div>${seg("look", [["topo", "Topo"], ["sat", "Satellite"]], P.look, "Background")}` : ""}
    <div class="mcap">Paper</div>${seg("paper", Object.keys(PAPER).map((p) => [p, p]), P.paper, "Paper")}
    ${seg("orient", [["portrait", "Portrait"], ["landscape", "Landscape"]], P.orient, "Orientation")}
    <p class="mnote" style="margin-bottom:4px">Each sheet covers ${km(a.w)} × ${km(a.h)} km. Tap the map to place sheets, or add one at the crosshair.</p>
    <div class="mframes">${P.frames.map((f, i) => `<div class="mframe"><span><b>${i + 1}</b> · ${G.toMGRS(f.lon, f.lat, 3)}</span><button type="button" class="msx" data-pp="rm" data-v="${i}" aria-label="Remove sheet ${i + 1}">${H.icon("close", 16)}</button></div>`).join("")}</div>
    <div class="mrow2"><button type="button" class="mbtn" data-pp="add">Add at crosshair</button>${P.frames.length ? '<button type="button" class="mbtn" data-pp="clear">Clear</button>' : ""}</div>
    <div class="mrow2"><button type="button" class="mbtn go" data-pp="export" ${P.frames.length && !P.busy ? "" : "disabled"}>Export PDF${P.frames.length ? ` · ${P.frames.length} page${P.frames.length > 1 ? "s" : ""}` : ""}</button></div>
    <div class="mprog ${P.busy ? "" : "hide"}"><i id="pProg"></i></div><p class="mnote" id="pMsg">${P.msg ? H.esc(P.msg) : "Print at 100% (actual size, no “fit to page”). The PDF says how long the 1 km bar should measure."}</p>
  </div>`;
  H.sheet(html, "print");
  const s = document.getElementById("mSheet");
  s.onclick = (e) => {
    if (!P || s.dataset.kind !== "print") return;
    const b = e.target.closest("[data-pp],[data-mt=close]"); if (!b) return;
    if (b.dataset.mt === "close") { e.stopPropagation(); closePrint(); return; }
    if (P.busy) return;
    const k = b.dataset.pp, v = b.dataset.v;
    if (k === "scale") { P.scale = +v; H.store.set("p-scale", P.scale); redraw(); }
    else if (k === "paper") { P.paper = v; H.store.set("p-paper", v); redraw(); }
    else if (k === "orient") { P.orient = v; H.store.set("p-orient", v); redraw(); }
    else if (k === "look") { P.look = v; panel(); }
    else if (k === "rm") { P.frames.splice(+v, 1); redraw(); }
    else if (k === "clear") { P.frames = []; redraw(); }
    else if (k === "add") { const c = M.map.getCenter(); addFrame(c.lng, c.lat); }
    else if (k === "export") exportPdf();
  };
}

// ---------- render ----------
async function renderFrame(f, units) {
  const a = mapAreaMM();
  const wCss = Math.round(a.w / 25.4 * CSS_DPI), hCss = Math.round(a.h / 25.4 * CSS_DPI);
  const div = document.createElement("div");
  div.style.cssText = `position:fixed;left:-20000px;top:0;width:${wCss}px;height:${hCss}px;`;
  document.body.appendChild(div);
  const ring = frameRing(f.lon, f.lat);
  const w = ring[0][0], s = ring[0][1], e = ring[2][0], n = ring[2][1];
  const grid = G.gridFeatures(w, s, e, n, 1000, { squares: false });
  // drop edge numbers that would crowd the corners
  const mx = (e - w) * 0.04, my = (n - s) * 0.04;
  grid.labels = grid.labels.filter((l) => { const [x, y] = l.geometry.coordinates; return l.properties.kind === "e" ? x > w + mx && x < e - mx : y > s + my && y < n - my; });
  const fc = (x) => ({ type: "FeatureCollection", features: x });
  // ground metres per CSS pixel, from the rounded canvas width so the image maps exactly onto a.w mm
  const mppCss = a.w / 1000 * P.scale / wCss;
  const zoom = Math.log2(2 * Math.PI * R * Math.cos(f.lat * Math.PI / 180) / (512 * mppCss));
  const ci = printInterval(units);
  const thresholds = { 0: ci };
  const style = H.currentStyleFor({ sat: P.look === "sat", units, thresholds, grid: { lines: fc(grid.lines), labels: fc(grid.labels) }, textScale: 0.95 });
  const map = new H.maplibregl.Map({
    container: div, style, center: [f.lon, f.lat], zoom, interactive: false, attributionControl: false,
    pixelRatio: DPI / CSS_DPI, maxCanvasSize: [12000, 12000], canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true }, fadeDuration: 0,
  });
  map.on("styleimagemissing", () => import("./style.js").then((m) => m.addIcons(map, DPI / CSS_DPI)));
  map.on("style.load", () => import("./style.js").then((m) => m.addIcons(map, DPI / CSS_DPI)));
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error("timed out waiting for map tiles (was the tab in the background?)")), 90000);
      map.once("idle", () => { clearTimeout(t); res(); });
      map.on("error", (ev) => { if (ev.error && /WebGL|context/i.test(ev.error.message || "")) { clearTimeout(t); rej(ev.error); } });
    });
    const canvas = map.getCanvas();
    return { img: canvas.toDataURL("image/jpeg", 0.9), px: [canvas.width, canvas.height], zoom };
  } finally { map.remove(); div.remove(); }
}
function printInterval(units) {
  // contour interval for the sheet scale: [minor, index]
  if (units === "ft") return P.scale <= 10000 ? [20, 100] : P.scale <= 25000 ? [40, 200] : [80, 400];
  return P.scale <= 10000 ? [10, 50] : P.scale <= 25000 ? [20, 100] : [40, 200];
}

async function exportPdf() {
  if (!P.frames.length || P.busy) return;
  P.busy = true; P.msg = "Loading the PDF tool…"; panel();
  const prog = (i, n, msg) => { P.msg = msg; const el = document.getElementById("pProg"); if (el) el.style.width = Math.round(i / n * 100) + "%"; const m = document.getElementById("pMsg"); if (m) m.textContent = msg; };
  try {
    await loadScript(H.url("_ui/vendor/jspdf.umd.min.js"));
    const { jsPDF } = window.jspdf;
    const a = mapAreaMM(), units = M.units;
    const doc = new jsPDF({ unit: "mm", format: [a.pw, a.ph], orientation: P.orient, compress: true });
    doc.setProperties({ title: "Map sheets", creator: "Field Manual Vault", subject: "Topographic map sheets 1:" + P.scale });
    const names = [];
    for (let i = 0; i < P.frames.length; i++) {
      prog(i, P.frames.length, `Rendering sheet ${i + 1} of ${P.frames.length}… keep this tab in front.`);
      const f = P.frames[i];
      const r = await renderFrame(f, units);
      if (i > 0) doc.addPage([a.pw, a.ph], P.orient);
      const place = await nearestPlace(f.lon, f.lat);
      names.push(place);
      drawSheet(doc, a, f, r, i, P.frames.length, place, units);
    }
    prog(P.frames.length, P.frames.length, "Saving…");
    const f0 = P.frames[0], sq = G.toMGRS(f0.lon, f0.lat, 1).split(" ").slice(0, 2).join(" ");
    const base = `${names[0] || "Map"} ${sq} 1-${P.scale / 1000}k ${P.look === "sat" ? "satellite " : ""}${P.paper}${P.frames.length > 1 ? " " + P.frames.length + " sheets" : ""}`.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
    const blob = doc.output("blob");
    let saved = null;
    try {
      const res = await fetch(H.url("api/sheets?name=" + encodeURIComponent(base + ".pdf")), { method: "POST", body: blob, headers: { "Content-Type": "application/pdf" } });
      if (res.ok) saved = (await res.json()).saved;
    } catch (e) { /* no save API (e.g. read-only drive): fall back to a download */ }
    if (saved) { P.msg = `Saved to ${saved}. It is listed under Maps → Saved map sheets.`; M.app.sheetsChanged && M.app.sheetsChanged(); window.open(H.url(saved.split("/").map(encodeURIComponent).join("/")), "_blank"); }
    else { doc.save(base + ".pdf"); P.msg = "Downloaded. Move the PDF into the vault's maps folder to list it under Saved map sheets."; }
  } catch (e) {
    console.error(e); P.msg = "Export failed: " + (e.message || e);
  } finally { P.busy = false; panel(); }
}
function loadScript(src) {
  return new Promise((res, rej) => { if (window.jspdf) return res(); const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("could not load " + src)); document.head.appendChild(s); });
}
async function nearestPlace(lon, lat) {
  try {
    const files = (M.tiles.places || []).map((p) => p.file);
    if (!files.length) return "";
    if (!P.gaz) { const parts = await Promise.all(files.map((f) => fetch(H.url("tiles/" + f)).then((r) => r.json()))); P.gaz = parts.flatMap((p) => p.rows.filter((r) => ["city", "town", "village", "hamlet", "locality", "peak", "lake", "reservoir"].includes(r[1]))); }
    let best = null, bd = 1e12;
    for (const r of P.gaz) { const w = ["city", "town"].includes(r[1]) ? 0.6 : r[1] === "peak" ? 0.9 : 1; const d = G.haversine([lon, lat], [r[2], r[3]]) * w; if (d < bd) { bd = d; best = r; } }
    return best && bd < 25000 ? best[0] : "";
  } catch (e) { return ""; }
}

// ---------- sheet collar (vector) ----------
function drawSheet(doc, a, f, r, idx, total, place, units) {
  const x0 = MARGIN, y0 = MARGIN + TOP, ink = [25, 23, 20], grey = [95, 92, 86];
  const u = G.toUTM(f.lon, f.lat), gm = geomag(f.lon, f.lat, 0, decimalYear());
  const yr = new Date().getFullYear();
  doc.setTextColor(...ink); doc.setDrawColor(...ink);
  // title row
  doc.setFont("helvetica", "bold"); doc.setFontSize(13);
  doc.text(place || "Topographic sheet", x0, MARGIN + 6);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...grey);
  doc.text(`Sheet ${idx + 1} of ${total}  ·  centre ${G.toMGRS(f.lon, f.lat, 5)}  ·  ${G.fmtLatLon(f.lon, f.lat).replace(/\s+/g, " ")}`, x0, MARGIN + 10.5);
  doc.setTextColor(...ink); doc.setFont("helvetica", "bold"); doc.setFontSize(15);
  doc.text("1:" + P.scale.toLocaleString("en-US"), a.pw - MARGIN, MARGIN + 6.5, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...grey);
  doc.text("UTM / MGRS grid · WGS 84 · 1,000 m squares", a.pw - MARGIN, MARGIN + 10.5, { align: "right" });
  // map image + neatline
  doc.addImage(r.img, "JPEG", x0, y0, a.w, a.h, undefined, "FAST");
  doc.setLineWidth(0.35); doc.setDrawColor(...ink); doc.rect(x0, y0, a.w, a.h);

  // bottom collar
  const yb = y0 + a.h + 4, col2W = a.w * 0.4;
  let colW = a.w * 0.3;
  // 1) scale bars
  const mmPerKm = 1e6 / P.scale;
  const kmBar = pickBar(mmPerKm, colW - 6), miBar = pickBar(mmPerKm * 1.609344, colW - 6);
  doc.setTextColor(...ink); doc.setFontSize(7);
  scaleBar(doc, x0, yb + 3, kmBar, mmPerKm, "km", "Kilometres");
  scaleBar(doc, x0, yb + 13, miBar, mmPerKm * 1.609344, "mi", "Miles");
  const ci = printInterval(units), cu = units === "ft" ? "ft" : "m";
  doc.setFontSize(7); doc.setTextColor(...grey);
  doc.text(doc.splitTextToSize(`Contour interval ${ci[0]} ${cu}, index every ${ci[1]} ${cu}. Elevations in ${units === "ft" ? "feet" : "metres"}. ` +
    `Check: 1 km on the bar = ${mmPerKm.toFixed(1)} mm. Print at 100 % (actual size).`, colW - 4), x0, yb + 22);

  // 2) declination diagram (angles not to scale)
  const cx = x0 + colW + 9, by = yb + 25, len = 20;
  const conv = u.conv, dec = gm.dec, gmA = dec - conv;
  const showAng = (v) => Math.sign(v || 1) * Math.max(6, Math.min(25, Math.abs(v) * 1.6)); // exaggerate small angles for legibility
  const ray = (deg, l) => [cx + Math.sin(deg * Math.PI / 180) * l, by - Math.cos(deg * Math.PI / 180) * l];
  doc.setDrawColor(...ink); doc.setLineWidth(0.3);
  const tn = ray(0, len); doc.line(cx, by, tn[0], tn[1]); star(doc, tn[0], tn[1] - 1.6, 1.4);
  const gAng = Math.abs(conv) < 0.05 ? 0 : showAng(conv) * 0.6, gn = ray(gAng, len);
  doc.line(cx, by, gn[0], gn[1]); doc.setFontSize(6.5);
  doc.text("GN", gn[0] + (gAng < 0 ? -1.2 : 1.2), gn[1] + 2.5, { align: gAng < 0 ? "right" : "left" });
  const mAng = showAng(dec), mn = ray(mAng, len);
  doc.line(cx, by, mn[0], mn[1]); halfArrow(doc, mn, mAng); doc.text("MN", mn[0] + (mAng > 0 ? 1.5 : -1.5), mn[1] + 1, { align: mAng > 0 ? "left" : "right" });
  doc.setFontSize(6.5); doc.text("TN", tn[0], tn[1] - 3.6, { align: "center" });
  const ew = (v) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? "E" : "W"}`;
  const tx = cx + 17;
  doc.setFontSize(6.8); doc.setTextColor(...ink);
  doc.text([`Declination ${ew(dec)} (${yr})`, `  changes ${Math.abs(gm.annual).toFixed(2)}° ${gm.annual >= 0 ? "E" : "W"} per year`,
    `Grid convergence ${ew(conv)}`, `G-M angle ${ew(gmA)}`,
    gmA >= 0 ? "Magnetic to grid: add G-M angle." : "Magnetic to grid: subtract G-M angle.",
    gmA >= 0 ? "Grid to magnetic: subtract G-M angle." : "Grid to magnetic: add G-M angle."], tx, yb + 4);
  doc.setTextColor(...grey); doc.setFontSize(6);
  doc.text(`${WMM_MODEL}, sheet centre. Diagram angles not to scale.`, tx, yb + 26);

  // 3) grid + credits
  const x3 = x0 + colW + col2W + 3; colW = a.w - colW - col2W - 3;
  const zones = new Set(), sqs = new Set();
  for (const p of frameRing(f.lon, f.lat).slice(0, 4).concat([[f.lon, f.lat]])) { const t = G.toMGRS(p[0], p[1], 1).split(" "); zones.add(t[0]); sqs.add(t[0] + " " + t[1]); }
  doc.setFontSize(7); doc.setTextColor(...ink);
  doc.text(doc.splitTextToSize(`Grid zone ${[...zones].join(", ")} · 100 km square${sqs.size > 1 ? "s" : ""} ${[...sqs].join(", ")}`, colW - 4), x3, yb + 4);
  doc.setTextColor(...grey); doc.setFontSize(6.2);
  doc.text(doc.splitTextToSize((P.look === "sat" ? "Imagery: USDA, USGS The National Map: Orthoimagery. " : "") + "Map data © OpenStreetMap contributors (ODbL), openstreetmap.org/copyright. Terrain: Mapzen / AWS Terrain Tiles; sources include USGS 3DEP, SRTM, GMTED. Declination: World Magnetic Model (NOAA / BGS).", colW - 4), x3, yb + 10);
  doc.text(`Printed ${new Date().toISOString().slice(0, 10)} · Field Manual Vault`, x3, yb + 27);
}
function pickBar(mmPerUnit, maxMM) {
  for (const n of [10, 5, 4, 3, 2, 1, 0.5, 0.25]) if (n * mmPerUnit <= maxMM) return n;
  return 0.1;
}
function scaleBar(doc, x, y, units, mmPerUnit, u, label) {
  const segs = units >= 2 ? Math.round(units) : units === 1 ? 4 : 2, total = units * mmPerUnit, sw = total / segs;
  doc.setLineWidth(0.2);
  for (let i = 0; i < segs; i++) { doc.setFillColor(i % 2 ? 255 : 25, i % 2 ? 255 : 23, i % 2 ? 255 : 20); doc.rect(x + i * sw, y, sw, 1.6, "FD"); }
  doc.setFontSize(6.5); doc.setTextColor(25, 23, 20);
  for (let i = 0; i <= segs; i++) { const v = units / segs * i; doc.text(String(+v.toFixed(2)), x + i * sw, y + 4.4, { align: "center" }); }
  doc.text(`${label}`, x + total + 2, y + 1.6);
}
function star(doc, x, y, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
  doc.setFillColor(25, 23, 20);
  doc.lines(pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], "F", true);
}
function halfArrow(doc, tip, ang) {
  const a = ang * Math.PI / 180, back = 3, wide = 1.3;
  const bx = tip[0] - Math.sin(a) * back, by = tip[1] + Math.cos(a) * back;
  const px = Math.cos(a) * wide, py = Math.sin(a) * wide;
  doc.setFillColor(25, 23, 20);
  doc.triangle(tip[0], tip[1], bx, by, bx + px, by + py, "F");
}
