"""Build satellite / aerial imagery archives for the map (tiles/imagery-*.pmtiles).

  python _scripts/build_imagery.py US            # whole continental US, basic (z0-13, about 15 m per pixel)
  python _scripts/build_imagery.py US CA         # ... then California, sharp (z14-15, about 4 m per pixel)
  python _scripts/build_imagery.py --sample CA   # fetch 200 random tiles and print a size estimate, build nothing

The map can start the same downloads itself: Map -> Layers -> Satellite data.

Source: USGS The National Map "USGSImageryOnly" tile service. Mostly USDA NAIP aerial photos when zoomed in,
satellite mosaics when zoomed out. Public domain; credit "USDA, USGS The National Map: Orthoimagery".

Resumable: rerun the same command after an interruption. Tiles collect in _build/work/imagery-<code>.mbtiles
(saved every 10 s); the finished archive is written to tiles/ and the work file is then removed.

Python 3.8+, standard library. With Pillow installed tiles are re-encoded to WebP (smaller); without it the
original JPEGs are kept, which also works.
"""
import argparse, concurrent.futures as cf, gzip, hashlib, http.client, io, json, os, random, shutil, sqlite3, struct, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from fmv_geo import load_rings, covering_tiles, region_bbox  # noqa: E402
import build_tiles_index  # noqa: E402

HOST = "basemap.nationalmap.gov"
PATH = "/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"
CREDIT = "Imagery: USDA, USGS The National Map: Orthoimagery"
REGIONS = os.path.join(HERE, "regions")
AREAS = json.load(open(os.path.join(REGIONS, "imagery-areas.json"), encoding="utf-8"))
US_MAX, STATE_MAX = 13, 15
try:
    from PIL import Image
except ImportError:
    Image = None


def paths(code, root=ROOT):
    c = code.lower()
    work = os.path.join(root, "_build", "work")
    return {"out": os.path.join(root, "tiles", f"imagery-{c}.pmtiles"), "mbt": os.path.join(work, f"imagery-{c}.mbtiles"),
            "work": work, "avg": os.path.join(work, "imagery-avg.json")}


def wanted(code):
    """tiles an area needs: US = z0-13; a state = z14-15 only (it is drawn over the US layer)"""
    if code == "US":
        rings = load_rings(os.path.join(REGIONS, "conus.geojson"))
        return rings, covering_tiles(rings, US_MAX)
    rings = load_rings(os.path.join(REGIONS, "states.geojson"), [code])
    return rings, [t for t in covering_tiles(rings, STATE_MAX) if t[0] > US_MAX]


# ---------- download ----------
_local = threading.local()


def fetch(t, tries=7):
    """tile bytes, or None where the service has no imagery"""
    z, x, y = t
    err = None
    for i in range(tries):
        try:
            c = getattr(_local, "conn", None)
            if c is None:
                c = _local.conn = http.client.HTTPSConnection(HOST, timeout=60)
            c.request("GET", PATH.format(z=z, x=x, y=y), headers={"User-Agent": "fmv-map-build/1 (personal offline map)"})
            r = c.getresponse()
            data = r.read()
            if r.status == 404:
                return None
            if r.status == 200 and (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n"):
                return data
            err = f"HTTP {r.status}" + (" (not an image)" if r.status == 200 else "")
        except (OSError, http.client.HTTPException) as e:
            err = e or type(e).__name__
        if getattr(_local, "conn", None):
            _local.conn.close(); _local.conn = None
        if i < tries - 1:
            time.sleep(min(60, 2 ** i))
    raise RuntimeError(f"could not download imagery tile {z}/{x}/{y}: {err}. Progress is kept; start again to continue.")


def shrink(data, quality):
    if Image is None:
        return data
    im = Image.open(io.BytesIO(data))
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
    o = io.BytesIO()
    im.save(o, "WEBP", quality=quality, method=4)
    return min(o.getvalue(), data, key=len)


def get(t, quality):
    d = fetch(t)
    return t, None if d is None else shrink(d, quality)


# ---------- PMTiles v3 writer ----------
def tile_id(z, x, y):
    """position on the Hilbert curve, after all tiles of the lower zooms"""
    acc = ((1 << (2 * z)) - 1) // 3
    d, s = 0, (1 << z) >> 1
    while s > 0:
        rx, ry = (1 if x & s else 0), (1 if y & s else 0)
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                x, y = s - 1 - (x & (s - 1)), s - 1 - (y & (s - 1))
            else:
                x, y = x & (s - 1), y & (s - 1)
            x, y = y, x
        else:
            x, y = x & (s - 1), y & (s - 1)
        s >>= 1
    return acc + d


def _varint(o, n):
    while n > 0x7F:
        o.append((n & 0x7F) | 0x80); n >>= 7
    o.append(n)


def _directory(entries):
    """entries: (tile_id, offset, length, run_length)"""
    o = bytearray()
    _varint(o, len(entries))
    last = 0
    for e in entries:
        _varint(o, e[0] - last); last = e[0]
    for e in entries: _varint(o, e[3])
    for e in entries: _varint(o, e[2])
    for i, e in enumerate(entries):
        p = entries[i - 1] if i else None
        _varint(o, 0 if p and e[1] == p[1] + p[2] else e[1] + 1)
    return gzip.compress(bytes(o), 6, mtime=0)


def write_pmtiles(db, out, name, bounds, ttype, tick=lambda done, total: None):
    order = sorted((tile_id(z, x, (1 << z) - 1 - row), rid) for rid, z, x, row in
                   db.execute("SELECT rowid, zoom_level, tile_column, tile_row FROM tiles"))
    if not order:
        raise RuntimeError("no imagery was found for this area")
    zmin, zmax = db.execute("SELECT min(zoom_level), max(zoom_level) FROM tiles").fetchone()
    entries, seen, pos, START = [], {}, 0, 16384
    tmp = out + ".part"
    with open(tmp, "wb") as f:
        f.write(b"\0" * START)
        for n, (tid, rid) in enumerate(order):
            data = db.execute("SELECT tile_data FROM tiles WHERE rowid=?", (rid,)).fetchone()[0]
            k = hashlib.blake2b(data, digest_size=16).digest()
            if k in seen:  # identical tiles (open water) are stored once
                off, ln = seen[k]
                e = entries[-1]
                if e[1] == off and e[0] + e[3] == tid:
                    entries[-1] = (e[0], e[1], e[2], e[3] + 1)
                else:
                    entries.append((tid, off, ln, 1))
            else:
                f.write(data)
                seen[k] = (pos, len(data))
                entries.append((tid, pos, len(data), 1))
                pos += len(data)
            if n % 5000 == 0:
                tick(n, len(order))
        root, leaves = _directory(entries), b""
        size = 4096
        while len(root) > START - 127:
            parts, blob = [], bytearray()
            for i in range(0, len(entries), size):
                d = _directory(entries[i:i + size])
                parts.append((entries[i][0], len(blob), len(d), 0)); blob += d
            root, leaves, size = _directory(parts), bytes(blob), size * 2
        meta = gzip.compress(json.dumps({"name": name, "description": "USGS The National Map imagery", "attribution": CREDIT, "type": "baselayer"}).encode(), mtime=0)
        mo = START + pos; lo = mo + len(meta)
        f.write(meta); f.write(leaves)
        e7 = lambda v: int(round(v * 1e7))
        h = b"PMTiles\x03" + struct.pack("<11Q", 127, len(root), mo, len(meta), lo, len(leaves), START, pos, len(order), len(entries), len(seen))
        h += struct.pack("<6B", 1, 2, 1, ttype, zmin, zmax) + struct.pack("<4i", *(e7(v) for v in bounds))
        h += struct.pack("<B2i", zmin, e7((bounds[0] + bounds[2]) / 2), e7((bounds[1] + bounds[3]) / 2))
        assert len(h) == 127
        f.seek(0); f.write(h + root)
        f.flush(); os.fsync(f.fileno())
    os.replace(tmp, out)


# ---------- build ----------
def averages(root=ROOT):
    try:
        return json.load(open(paths("US", root)["avg"], encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def build(code, threads=12, quality=72, report=lambda **k: None, log=print):
    p = paths(code)
    if os.path.isfile(p["out"]):
        log(f"{code}: already built ({os.path.getsize(p['out']) / 2**30:.2f} GB)"); return
    os.makedirs(p["work"], exist_ok=True); os.makedirs(os.path.dirname(p["out"]), exist_ok=True)
    report(code=code, phase="listing", done=0, total=AREAS[code]["tiles"], bytes=0)
    rings, todo = wanted(code)
    db = sqlite3.connect(p["mbt"], timeout=30)
    db.executescript("""PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB,
        PRIMARY KEY (zoom_level, tile_column, tile_row));
      CREATE TABLE IF NOT EXISTS missing (z INTEGER, x INTEGER, y INTEGER, PRIMARY KEY (z, x, y));""")
    have = {(z, x, (1 << z) - 1 - r) for z, x, r in db.execute("SELECT zoom_level, tile_column, tile_row FROM tiles")}
    size = db.execute("SELECT coalesce(sum(length(tile_data)),0) FROM tiles").fetchone()[0]
    ntiles = len(have)
    have |= set(db.execute("SELECT z, x, y FROM missing"))
    left = [t for t in todo if t not in have]
    total, done = len(todo), len(todo) - len(left)
    log(f"{code}: {total} tiles, {done} already here, {len(left)} to download")
    avg = averages(); kind = "us" if code == "US" else "state"
    guess = len(left) * (size / ntiles if ntiles > 500 else avg.get(kind, 15000))
    free = shutil.disk_usage(p["work"]).free
    if free < (guess + size + guess) * 1.05:
        raise RuntimeError(f"not enough free disk space: about {(2 * guess + size) / 2**30:.0f} GB is needed while building, {free / 2**30:.0f} GB is free")
    t0 = last = time.time(); start = done
    ex = cf.ThreadPoolExecutor(threads)
    try:
        it, live = iter(left), set()
        while True:
            while len(live) < threads * 4:
                t = next(it, None)
                if t is None: break
                live.add(ex.submit(get, t, quality))
            if not live: break
            fin, live = cf.wait(live, return_when=cf.FIRST_COMPLETED)
            for f in fin:
                (z, x, y), data = f.result()
                if data is None:
                    db.execute("INSERT OR IGNORE INTO missing VALUES (?,?,?)", (z, x, y))
                else:
                    db.execute("INSERT OR REPLACE INTO tiles VALUES (?,?,?,?)", (z, x, (1 << z) - 1 - y, data))
                    size += len(data); ntiles += 1
                done += 1
            now = time.time()
            if now - last > 2:
                rate = (done - start) / (now - t0)
                report(code=code, phase="downloading", done=done, total=total, bytes=size, rate=round(rate, 1), left=round((total - done) / max(rate, .1)))
                if int(now / 10) != int(last / 10): db.commit()
                if int(now / 60) != int(last / 60): log(f"  {done}/{total}  {rate:.0f}/s  {size / 2**30:.2f} GB  ~{(total - done) / max(rate, .1) / 3600:.1f} h left")
                last = now
    except BaseException:
        ex.shutdown(wait=False, cancel_futures=True) if sys.version_info >= (3, 9) else ex.shutdown(wait=False)
        db.commit()
        raise
    ex.shutdown(); db.commit()
    log(f"{code}: writing {os.path.basename(p['out'])}")
    tick = lambda n, tot: report(code=code, phase="writing", done=n, total=tot, bytes=size)
    write_pmtiles(db, p["out"], "imagery-" + code.lower(), region_bbox(rings), 4 if Image else 3, tick)
    db.close()
    avg[kind] = round(size / max(1, ntiles)); json.dump(avg, open(p["avg"], "w", encoding="utf-8"))
    for s in ("", "-wal", "-shm"):  # everything is in the archive now
        if os.path.exists(p["mbt"] + s): os.remove(p["mbt"] + s)
    build_tiles_index.index_dir(os.path.join(ROOT, "tiles"), log=lambda m: None)
    log(f"{code}: done, {os.path.getsize(p['out']) / 2**30:.2f} GB")


def sample(code, n=200, quality=72):
    _, todo = wanted(code)
    pick = random.sample([t for t in todo if t[0] >= (12 if code == "US" else 14)], min(n, len(todo)))
    with cf.ThreadPoolExecutor(8) as ex:
        got = [len(d) for _, d in ex.map(lambda t: get(t, quality), pick) if d]
    a = sum(got) / max(1, len(got))
    print(f"{code}: {len(todo)} tiles, {len(got)}/{len(pick)} sampled, {a / 1024:.1f} KB average -> about {a * len(todo) / 2**30:.1f} GB")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("codes", nargs="+", help="US and/or state codes (CA, NV, ...)")
    ap.add_argument("--sample", action="store_true", help="only measure and print a size estimate")
    ap.add_argument("--threads", type=int, default=12, help="parallel downloads")
    ap.add_argument("--quality", type=int, default=72, help="WebP quality (needs Pillow)")
    ap.add_argument("--status", help=argparse.SUPPRESS)  # progress file for the local server
    a = ap.parse_args()
    codes = [c.upper() for c in a.codes]
    bad = [c for c in codes if c not in AREAS]
    if bad: sys.exit("unknown area: " + ", ".join(bad))
    def report(**k):
        if not a.status: return
        try:
            with open(a.status + ".tmp", "w", encoding="utf-8") as f: json.dump(k, f)
            os.replace(a.status + ".tmp", a.status)
        except OSError: pass  # being read right now: the next update follows in 2 s
    for c in codes:
        try:
            sample(c, quality=a.quality) if a.sample else build(c, a.threads, a.quality, report)
        except (RuntimeError, OSError, sqlite3.Error) as e:
            report(code=c, phase="failed", error=str(e)); print(f"{c}: {e}", file=sys.stderr, flush=True); os._exit(1)


if __name__ == "__main__":
    main()
