"""Build the offline map data for the vault: base map, terrain, place names, index, region packs.

  python _scripts/build_map_data.py                      # continental US (default)
  python _scripts/build_map_data.py --codes RI --name ri # any states from _scripts/regions/states.geojson
  python _scripts/build_map_data.py --cut CA,NV          # also make phone-sized region packs from the CONUS archives
  python _scripts/build_map_data.py --only cut --cut WA  # region packs only (archives already built)

Resumable: rerun the same command after an interruption. Finished steps are skipped; the terrain
download picks up where it stopped; the base map extract restarts (it is one ~9 GB pull for CONUS).
The base map build date is chosen on the first run and kept in _build/work/state-<name>.json so a
resumed run uses the same data. --date YYYYMMDD picks one; --refresh starts the base map and
place names again from a new build.

Output in tiles/:  base-<name>.pmtiles  terrain-<name>.pmtiles  places-<name>.json  tiles.json
Region packs in tiles/regions/<code>/: the same three files cut to that area, plus their own tiles.json.
Copy a pack's files into a phone's (or a smaller drive's) tiles folder to use only that area.

Needs: Python 3.8+ with Pillow, Node 18+ (place names), internet. Downloads the pmtiles tool (go-pmtiles,
GitHub release) and the Node packages on first use.
"""
import argparse, json, os, shutil, subprocess, sys, time, urllib.request, zipfile, io, platform

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import build_terrain  # noqa: E402
import build_tiles_index  # noqa: E402
from fmv_geo import load_rings, Region  # noqa: E402

TILES = os.path.join(ROOT, "tiles")
WORK = os.path.join(ROOT, "_build", "work")
TOOLS = os.path.join(ROOT, "_build", "tools")
NPM = os.path.join(ROOT, "_build", "npm")
PMTILES_VERSION = "1.31.2"
PMTILES = os.path.join(TOOLS, "pmtiles.exe" if os.name == "nt" else "pmtiles")
REGIONS = os.path.join(HERE, "regions")
BUILDS = "https://build-metadata.protomaps.dev/builds.json"
PLANET = "https://build.protomaps.com/{date}.pmtiles"

LOG = None
UA = {"User-Agent": "fmv-map-build/1 (offline map data script)"}


def fetch(url, timeout=120):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()


def log(msg):
    line = time.strftime("%H:%M:%S ") + msg
    print(line, flush=True)
    if LOG:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def run(cmd, **kw):
    log("$ " + " ".join(f'"{c}"' if " " in str(c) else str(c) for c in cmd))
    subprocess.run(cmd, check=True, **kw)


# ---------- tools ----------
def ensure_pmtiles():
    if os.path.isfile(PMTILES):
        return
    os.makedirs(TOOLS, exist_ok=True)
    sysname = {"Windows": "Windows", "Darwin": "Darwin", "Linux": "Linux"}[platform.system()]
    arch = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x86_64"
    sep = "-" if sysname == "Darwin" else "_"
    ext = "tar.gz" if sysname == "Linux" else "zip"
    url = f"https://github.com/protomaps/go-pmtiles/releases/download/v{PMTILES_VERSION}/go-pmtiles{sep}{PMTILES_VERSION}_{sysname}_{arch}.{ext}"
    log(f"downloading pmtiles {PMTILES_VERSION}: {url}")
    data = fetch(url)
    if ext == "zip":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            name = [n for n in z.namelist() if os.path.basename(n).startswith("pmtiles")][0]
            open(PMTILES, "wb").write(z.read(name))
    else:
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(data)) as t:
            m = [m for m in t.getmembers() if os.path.basename(m.name) == "pmtiles"][0]
            open(PMTILES, "wb").write(t.extractfile(m).read())
    os.chmod(PMTILES, 0o755)


def ensure_node_packages():
    need = ["pmtiles", "@mapbox/vector-tile", "pbf"]
    if all(os.path.isdir(os.path.join(NPM, "node_modules", p)) for p in need):
        return
    os.makedirs(NPM, exist_ok=True)
    shutil.copyfile(os.path.join(HERE, "npm-package.json"), os.path.join(NPM, "package.json"))
    run(["npm", "install", "--no-audit", "--no-fund", "--ignore-scripts"], cwd=NPM, shell=os.name == "nt")


# ---------- steps ----------
def latest_build():
    builds = json.loads(fetch(BUILDS, 60))
    keys = sorted(b["key"] for b in builds if b["key"].endswith(".pmtiles") and b["key"][:8].isdigit())
    return keys[-1][:8]


def step_base(st, name, region_file, codes):
    out = os.path.join(TILES, f"base-{name}.pmtiles")
    if os.path.isfile(out) and st.get("base_done") == st["date"]:
        log(f"base map: already built from {st['date']} ({os.path.getsize(out) / 2**30:.2f} GB)")
        return out
    region = region_geojson(region_file, codes, name)
    part = out + ".part"
    if os.path.exists(part):
        os.remove(part)
    t0 = time.time()
    run([PMTILES, "extract", PLANET.format(date=st["date"]), part, f"--region={region}", "--maxzoom=14", "--download-threads=8"])
    os.replace(part, out)
    st["base_done"] = st["date"]
    save_state(st, name)
    log(f"base map: {os.path.getsize(out) / 2**30:.2f} GB in {(time.time() - t0) / 60:.1f} min")
    return out


def step_terrain(st, name, region_file, codes, args):
    out = os.path.join(TILES, f"terrain-{name}.pmtiles")
    if os.path.isfile(out) and st.get("terrain_done"):
        log(f"terrain: already built ({os.path.getsize(out) / 2**30:.2f} GB)")
        return out
    build_terrain.build(region_file, name, codes, step=args.step, exact=args.exact, threads=args.threads, log=log)
    st["terrain_done"] = True
    save_state(st, name)
    return out


def step_places(st, name):
    out = os.path.join(TILES, f"places-{name}.json")
    if os.path.isfile(out) and st.get("places_done") == st["date"]:
        log("place names: already built")
        return out
    ensure_node_packages()
    run(["node", os.path.join(HERE, "build_gazetteer.mjs"), os.path.join(TILES, f"base-{name}.pmtiles"), name])
    st["places_done"] = st["date"]
    save_state(st, name)
    return out


def step_cut(name, codes):
    """region packs: pmtiles extract from the local archives + filtered place names"""
    src_base = os.path.join(TILES, f"base-{name}.pmtiles")
    src_terr = os.path.join(TILES, f"terrain-{name}.pmtiles")
    src_places = os.path.join(TILES, f"places-{name}.json")
    states = os.path.join(REGIONS, "states.geojson")
    for code in codes:
        code = code.strip().upper()
        if not code:
            continue
        low = code.lower()
        d = os.path.join(TILES, "regions", low)
        os.makedirs(d, exist_ok=True)
        region = region_geojson(states, [code], low)
        for src, kind, extra in ((src_base, "base", ["--maxzoom=14"]), (src_terr, "terrain", [])):
            if not os.path.isfile(src):
                log(f"cut {code}: no {os.path.basename(src)} yet, skipped {kind}")
                continue
            out = os.path.join(d, f"{kind}-{low}.pmtiles")
            if os.path.isfile(out) and os.path.getmtime(out) > os.path.getmtime(src):
                continue
            run([PMTILES, "extract", src, out + ".part", f"--region={region}"] + extra)
            os.replace(out + ".part", out)
        if os.path.isfile(src_places):
            reg = Region(load_rings(states, [code]))
            p = json.load(open(src_places, encoding="utf-8"))
            rows = [r for r in p["rows"] if reg.contains(r[2], r[3])]
            json.dump({**p, "name": low, "rows": rows}, open(os.path.join(d, f"places-{low}.json"), "w", encoding="utf-8"), separators=(",", ":"))
        idx = build_tiles_index.index_dir(d, log=lambda m: None)
        total = sum(x["bytes"] for k in idx for x in idx[k])
        log(f"cut {code}: tiles/regions/{low}/  {total / 2**20:.0f} MB")


def step_index():
    build_tiles_index.index_dir(TILES, log=log)


# ---------- helpers ----------
def region_geojson(region_file, codes, name):
    """write the selected features to one GeoJSON file for `pmtiles extract --region`"""
    if not codes:
        return region_file
    gj = json.load(open(region_file, encoding="utf-8"))
    want = {c.upper() for c in codes}
    feats = [f for f in gj["features"] if str(f["properties"].get("code", "")).upper() in want]
    if not feats:
        sys.exit(f"no features {sorted(want)} in {region_file}")
    polys = []
    for f in feats:
        g = f["geometry"]
        polys += [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    out = os.path.join(WORK, f"region-{name}.geojson")
    json.dump({"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": polys}}, open(out, "w"))
    return out


def state_path(name):
    return os.path.join(WORK, f"state-{name}.json")


def save_state(st, name):
    tmp = state_path(name) + ".tmp"
    json.dump(st, open(tmp, "w"), indent=1)
    os.replace(tmp, state_path(name))


def main():
    global LOG
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", default="conus", help="archive name (default conus)")
    ap.add_argument("--region", help="region GeoJSON (default _scripts/regions/conus.geojson, or states.geojson with --codes)")
    ap.add_argument("--codes", help="state codes to build instead of CONUS, e.g. CA,NV")
    ap.add_argument("--date", help="Protomaps build date YYYYMMDD (default: newest, pinned on first run)")
    ap.add_argument("--refresh", action="store_true", help="use a new base map build (re-extract base and place names)")
    ap.add_argument("--only", choices=["base", "terrain", "places", "index", "cut"], help="run one step")
    ap.add_argument("--cut", help="comma list of state codes to make region packs for, or ALL")
    ap.add_argument("--step", type=float, default=0.25, choices=[0.25, 0.5, 1.0], help="terrain height rounding (m)")
    ap.add_argument("--exact", action="store_true", help="terrain heights unrounded (about 2x bigger)")
    ap.add_argument("--threads", type=int, default=24, help="parallel terrain downloads")
    a = ap.parse_args()

    os.makedirs(WORK, exist_ok=True); os.makedirs(TILES, exist_ok=True)
    LOG = os.path.join(WORK, f"build-{a.name}.log")
    codes = [c.strip().upper() for c in a.codes.split(",")] if a.codes else None
    region = a.region or os.path.join(REGIONS, "states.geojson" if codes else "conus.geojson")
    st = json.load(open(state_path(a.name))) if os.path.isfile(state_path(a.name)) else {}
    if a.date or a.refresh or not st.get("date"):
        st["date"] = a.date or latest_build()
        if a.refresh:
            st.pop("base_done", None); st.pop("places_done", None)
    st.update({"name": a.name, "region": os.path.relpath(region, ROOT), "codes": codes})
    save_state(st, a.name)
    log(f"=== map data '{a.name}' · base map build {st['date']} · region {st['region']}{' ' + ','.join(codes) if codes else ''}")
    ensure_pmtiles()

    steps = [a.only] if a.only else ["base", "terrain", "places", "index"] + (["cut"] if a.cut else [])
    t0 = time.time()
    for s in steps:
        if s == "base": step_base(st, a.name, region, codes)
        elif s == "terrain": step_terrain(st, a.name, region, codes, a)
        elif s == "places": step_places(st, a.name)
        elif s == "index": step_index()
        elif s == "cut":
            if not a.cut: sys.exit("--only cut needs --cut CODES")
            cut = a.cut.split(",")
            if cut == ["ALL"]:
                cut = [f["properties"]["code"] for f in json.load(open(os.path.join(REGIONS, "states.geojson")))["features"]]
            step_cut(a.name, cut)
    log(f"=== done in {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
