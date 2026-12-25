// Build an offline place-name index (tiles/places-<name>.json) from a Protomaps base archive.
//
//   node _scripts/build_gazetteer.mjs tiles/base-california.pmtiles california
//   node _scripts/build_gazetteer.mjs tiles/base-conus.pmtiles conus
//
// Reads every tile at the archive's max zoom and keeps named places, peaks, water bodies and
// a short list of field-relevant points. Needs `npm install` in _build/npm (pmtiles, @mapbox/vector-tile, pbf).
// Output rows: [name, kind, lon, lat, rank, extra]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NM = path.join(ROOT, "_build", "npm", "node_modules");
const imp = (p) => import(pathToFileURL(path.join(NM, p)).href);
const { PMTiles } = await imp("pmtiles/dist/esm/index.js");
const { VectorTile } = await imp("@mapbox/vector-tile/index.js");
const { PbfReader } = await imp("pbf/index.js");

const [, , archive, name] = process.argv;
if (!archive || !name) { console.error("usage: node build_gazetteer.mjs <base.pmtiles> <name>"); process.exit(1); }

class FileSource {
  constructor(p) { this.fd = fs.openSync(p, "r"); this.p = p; }
  getKey() { return this.p; }
  async getBytes(off, len) { const b = Buffer.alloc(len); fs.readSync(this.fd, b, 0, len, off); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + len) }; }
}
const pm = new PMTiles(new FileSource(path.resolve(ROOT, archive)));
const hdr = await pm.getHeader();
const Z = hdr.maxZoom;

// walk the directory to list every tile id at zoom Z
function zxyFromId(id) {
  let acc = 0, z = 0;
  for (; z < 32; z++) { const n = (1 << z) * (1 << z); if (acc + n > id) break; acc += n; }
  // Hilbert d -> (x, y)
  let t = id - acc, x = 0, y = 0; const n = 1 << z;
  for (let s = 1; s < n; s *= 2) {
    const rx = 1 & (t / 2), ry = 1 & (t ^ rx);
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
    x += s * rx; y += s * ry; t = Math.floor(t / 4);
  }
  return [z, x, y];
}
const ids = [];
async function walk(offset, length) {
  const dir = await pm.cache.getDirectory(pm.source, offset, length, hdr);
  for (const e of dir) {
    if (e.runLength === 0) await walk(hdr.leafDirectoryOffset + e.offset, e.length);
    else for (let i = 0; i < e.runLength; i++) { const zxy = zxyFromId(e.tileId + i); if (zxy[0] === Z) ids.push(zxy); }
  }
}
await walk(hdr.rootDirectoryOffset, hdr.rootDirectoryLength);
console.log(`${ids.length} tiles at z${Z}`);

const POI = new Set(["peak", "volcano", "saddle", "spring", "camp_site", "alpine_hut", "shelter", "trailhead", "viewpoint", "ranger_station",
  "aerodrome", "hospital", "fire_station", "police", "dam", "lighthouse", "waterfall", "cave_entrance", "military", "national_park", "nature_reserve", "park"]);
const out = new Map(); // key -> row
function add(nm, kind, lon, lat, rank, extra, mergeKm) {
  if (!nm) return;
  const cell = Math.round(lat / (mergeKm / 111)) + ":" + Math.round(lon / (mergeKm / 88));
  const key = nm + "|" + kind + "|" + cell;
  if (!out.has(key)) out.set(key, [nm, kind, +lon.toFixed(5), +lat.toFixed(5), rank, extra || ""]);
}
const t0 = Date.now(); let done = 0;
for (const [z, x, y] of ids) {
  const r = await pm.getZxy(z, x, y);
  done++;
  if (!r || !r.data) continue;
  let d = Buffer.from(r.data); if (d[0] === 0x1f) d = zlib.gunzipSync(d);
  const vt = new VectorTile(new PbfReader(d));
  const toLL = (f, px, py) => { const n = 2 ** z, ext = f.extent; const lon = (x + px / ext) / n * 360 - 180; const yy = (y + py / ext) / n; return [lon, Math.atan(Math.sinh(Math.PI * (1 - 2 * yy))) * 180 / Math.PI]; };
  const centre = (f) => {
    const g = f.loadGeometry(); let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (const ring of g) for (const p of ring) { if (p.x < minx) minx = p.x; if (p.y < miny) miny = p.y; if (p.x > maxx) maxx = p.x; if (p.y > maxy) maxy = p.y; }
    if (f.type === 1) return toLL(f, g[0][0].x, g[0][0].y);
    if (maxx < 0 || maxy < 0 || minx > f.extent || miny > f.extent) return null;
    return toLL(f, (minx + maxx) / 2, (miny + maxy) / 2);
  };
  const L = vt.layers;
  if (L.places) for (let i = 0; i < L.places.length; i++) {
    const f = L.places.feature(i), p = f.properties; if (!p.name || f.type !== 1) continue;
    const k = p.kind === "locality" ? (p.kind_detail || "locality") : p.kind === "neighbourhood" || p.kind === "macrohood" ? "neighbourhood" : p.kind;
    if (k === "country" || k === "region") continue;
    const c = centre(f); add(p.name, k, c[0], c[1], Math.min(15, p.population_rank || 0), "", 3);
  }
  if (L.pois) for (let i = 0; i < L.pois.length; i++) {
    const f = L.pois.feature(i), p = f.properties; if (!p.name || !POI.has(p.kind)) continue;
    const c = centre(f); if (!c) continue;
    const extra = p.elevation ? Math.round(+p.elevation) + " m" : "";
    add(p.name, p.kind, c[0], c[1], p.kind === "peak" ? 2 : 0, extra, p.kind === "national_park" || p.kind === "park" ? 25 : 1);
  }
  if (L.water) for (let i = 0; i < L.water.length; i++) {
    const f = L.water.feature(i), p = f.properties; if (!p.name || f.type === 2) continue;
    if (!["water", "lake", "reservoir", "bay", "strait", "ocean", "sea"].includes(p.kind)) continue;
    const c = centre(f); if (!c) continue;
    add(p.name, p.kind_detail === "reservoir" ? "reservoir" : p.kind === "water" ? "lake" : p.kind, c[0], c[1], 1, "", 8);
  }
  if (done % 5000 === 0) console.log(`  ${done}/${ids.length}  ${out.size} names  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
const rows = [...out.values()].sort((a, b) => a[0].localeCompare(b[0]));
const file = path.join(ROOT, "tiles", `places-${name}.json`);
fs.writeFileSync(file, JSON.stringify({ name, source: path.basename(archive), attribution: "© OpenStreetMap contributors", rows }));
const kinds = {}; for (const r of rows) kinds[r[1]] = (kinds[r[1]] || 0) + 1;
console.log(`wrote ${file}: ${rows.length} names, ${(fs.statSync(file).size / 2 ** 20).toFixed(1)} MB`);
console.log(Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + " " + n).join(", "));
