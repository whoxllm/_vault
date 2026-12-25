"""Build a terrain archive (Terrarium-encoded WebP in one .pmtiles) for a region.

Source: AWS Terrain Tiles (Mapzen / Linux Foundation; USGS 3DEP, SRTM, GMTED, ETOPO).
  https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png

  python _scripts/build_terrain.py --region _scripts/regions/conus.geojson --name conus
  python _scripts/build_terrain.py --region _scripts/regions/states.geojson --codes RI --name ri

Steps (resumable: rerun the same command after an interruption):
  1. list every tile z0..maxzoom touching the region polygon(s)
  2. download (threads), re-encode to lossless WebP (process pool; heights rounded to --step metres,
     --exact keeps them as-is)
  3. store in _build/work/terrain-<name>.mbtiles (tiles already there are skipped)
  4. `pmtiles convert` -> tiles/terrain-<name>.pmtiles

Needs Pillow (pip install pillow) and _build/tools/pmtiles(.exe).
"""
import argparse, concurrent.futures as cf, io, os, sqlite3, subprocess, sys, time, urllib.error, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fmv_geo import load_rings, covering_tiles, region_bbox  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
PMTILES = os.path.join(ROOT, "_build", "tools", "pmtiles.exe" if os.name == "nt" else "pmtiles")
MASKS = {0.25: 0xC0, 0.5: 0x80, 1.0: 0x00}


def fetch(t, tries=6):
    z, x, y = t
    url = SRC.format(z=z, x=x, y=y)
    err = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "fmv-map-build/1"}), timeout=60) as r:
                return t, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return t, None
            err = e
        except Exception as e:  # network hiccup: back off and retry
            err = e
        time.sleep(min(60, 2 ** i))
    raise RuntimeError(f"{url}: {err}")


def encode(png, mask):
    from PIL import Image
    im = Image.open(io.BytesIO(png)).convert("RGB")
    if mask != 0xFF:
        r, g, b = im.split()
        im = Image.merge("RGB", (r, g, b.point(lambda v: v & mask)))
    o = io.BytesIO()
    im.save(o, "WEBP", lossless=True, method=4)
    return o.getvalue()


def build(region, name, codes=None, maxzoom=12, step=0.25, exact=False, threads=24, procs=None, out=None, log=print):
    mask = 0xFF if exact else MASKS[step]
    out = out or os.path.join(ROOT, "tiles", f"terrain-{name}.pmtiles")
    work = os.path.join(ROOT, "_build", "work")
    os.makedirs(work, exist_ok=True)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    mbt = os.path.join(work, f"terrain-{name}.mbtiles")

    rings = load_rings(region, codes)
    t0 = time.time()
    todo = covering_tiles(rings, maxzoom)
    log(f"{len(todo)} tiles z0-{maxzoom} touch the region ({time.time() - t0:.1f} s to list)")

    db = sqlite3.connect(mbt)
    db.executescript("""
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB,
        PRIMARY KEY (zoom_level, tile_column, tile_row));
      CREATE TABLE IF NOT EXISTS missing (z INTEGER, x INTEGER, y INTEGER, PRIMARY KEY (z, x, y));""")
    prev = db.execute("SELECT value FROM metadata WHERE name='fmv_mask'").fetchone()
    if prev and int(prev[0]) != mask:
        sys.exit(f"{mbt} was started with a different height rounding; delete it or match --step/--exact")
    b = region_bbox(rings)
    meta = {
        "name": f"terrain-{name}", "format": "webp", "type": "baselayer", "minzoom": "0", "maxzoom": str(maxzoom),
        "bounds": ",".join(f"{v:.4f}" for v in b),
        "description": "Terrarium-encoded elevation (height = R*256 + G + B/256 - 32768 m)",
        "attribution": "Terrain Tiles: Mapzen/Linux Foundation, hosted by AWS; sources include USGS 3DEP, SRTM, GMTED, ETOPO1",
        "fmv_mask": str(mask), "fmv_step_m": "exact" if mask == 0xFF else str(step),
    }
    db.executemany("INSERT OR REPLACE INTO metadata VALUES (?,?)", meta.items())
    db.commit()

    have = {(z, x, (2 ** z - 1) - row) for z, x, row in db.execute("SELECT zoom_level, tile_column, tile_row FROM tiles")}
    have |= set(db.execute("SELECT z, x, y FROM missing").fetchall())
    left = [t for t in todo if t not in have]
    log(f"{len(todo) - len(left)} already done, {len(left)} to fetch")

    procs = procs or max(1, (os.cpu_count() or 4) - 1)
    t0, done, src_b, out_b = time.time(), 0, 0, 0
    last_commit = t0
    window = threads * 4
    it = iter(left)
    with cf.ThreadPoolExecutor(threads) as tp, cf.ProcessPoolExecutor(procs) as pp:
        dl, enc = set(), {}
        def top_up():
            while len(dl) + len(enc) < window:
                t = next(it, None)
                if t is None:
                    return
                dl.add(tp.submit(fetch, t))
        top_up()
        while dl or enc:
            finished, _ = cf.wait(dl | set(enc), return_when=cf.FIRST_COMPLETED)
            for f in finished:
                if f in dl:
                    dl.discard(f)
                    t, png = f.result()
                    if png is None:
                        db.execute("INSERT OR IGNORE INTO missing VALUES (?,?,?)", t)
                        done += 1
                    else:
                        src_b += len(png)
                        enc[pp.submit(encode, png, mask)] = t
                else:
                    z, x, y = enc.pop(f)
                    data = f.result()
                    db.execute("INSERT OR REPLACE INTO tiles VALUES (?,?,?,?)", (z, x, (2 ** z - 1) - y, data))
                    out_b += len(data)
                    done += 1
                    if time.time() - last_commit > 10:
                        db.commit(); last_commit = time.time()
                    if done % 2000 == 0:
                        el = time.time() - t0
                        rate = done / el
                        log(f"  {done}/{len(left)}  {rate:.0f} tiles/s  png {src_b / 2**30:.2f} GB -> webp {out_b / 2**30:.2f} GB  "
                            f"~{(len(left) - done) / max(rate, 0.1) / 3600:.1f} h left")
            top_up()
    db.commit()
    db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    db.close()

    tmp = out + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    subprocess.run([PMTILES, "convert", mbt, tmp], check=True)
    os.replace(tmp, out)
    log(f"wrote {out}  {os.path.getsize(out) / 2**20:.1f} MB  ({time.time() - t0:.0f} s)")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", required=True, help="GeoJSON Polygon/MultiPolygon (FeatureCollection ok)")
    ap.add_argument("--codes", help="comma list of properties.code to use from the region file (e.g. CA,NV)")
    ap.add_argument("--name", required=True, help="archive name, e.g. california or conus")
    ap.add_argument("--maxzoom", type=int, default=12)
    ap.add_argument("--step", type=float, default=0.25, choices=[0.25, 0.5, 1.0], help="height rounding in metres")
    ap.add_argument("--exact", action="store_true", help="keep Terrarium heights unrounded (about 2x bigger)")
    ap.add_argument("--threads", type=int, default=24, help="parallel downloads")
    ap.add_argument("--procs", type=int, help="encoder processes (default: CPU count - 1)")
    ap.add_argument("--out", help="output .pmtiles (default tiles/terrain-<name>.pmtiles)")
    a = ap.parse_args()
    build(a.region, a.name, a.codes.split(",") if a.codes else None, a.maxzoom, a.step, a.exact, a.threads, a.procs, a.out)


if __name__ == "__main__":
    main()
