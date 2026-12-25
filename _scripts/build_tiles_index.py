"""Write tiles/tiles.json: the list of map archives the map view loads. Standard library only.

  python _scripts/build_tiles_index.py            (vault folder = the folder above _scripts)
  python _scripts/build_tiles_index.py E:\\        (e.g. a drive copy)

Picks up every tiles/*.pmtiles (vector = base map, imagery-* = satellite, other raster = terrain) and tiles/places-*.json (gazetteer).
Re-run after adding or removing an archive. Larger archives (e.g. conus) are listed first and used first.
"""
import gzip, json, os, struct, sys

TYPES = {1: "mvt", 2: "image/png", 3: "image/jpeg", 4: "image/webp", 5: "image/avif"}


def header(path):
    with open(path, "rb") as f:
        h = f.read(127)
        if len(h) < 127 or h[:7] != b"PMTiles" or h[7] != 3:
            return None
        meta_off, meta_len = struct.unpack_from("<QQ", h, 24)
        icomp, tcomp, ttype, minz, maxz = h[97], h[98], h[99], h[100], h[101]
        minlon, minlat, maxlon, maxlat = (v / 1e7 for v in struct.unpack_from("<iiii", h, 102))
        cz = h[118]
        clon, clat = (v / 1e7 for v in struct.unpack_from("<ii", h, 119))
        f.seek(meta_off)
        raw = f.read(meta_len)
    try:
        meta = json.loads(gzip.decompress(raw) if icomp == 2 else raw)
    except Exception:
        meta = {}
    return {
        "file": os.path.basename(path), "bytes": os.path.getsize(path), "type": TYPES.get(ttype, str(ttype)),
        "minzoom": minz, "maxzoom": maxz, "bounds": [minlon, minlat, maxlon, maxlat],
        "center": [clon, clat], "centerZoom": cz, "name": meta.get("name") or os.path.splitext(os.path.basename(path))[0],
        "attribution": meta.get("attribution", ""),
    }


def main():
    vault = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    index_dir(os.path.join(vault, "tiles"))


def index_dir(tdir, log=print):
    """write <tdir>/tiles.json for the archives in tdir (not its subfolders)"""
    out = {"base": [], "terrain": [], "places": [], "imagery": []}
    for name in sorted(os.listdir(tdir)) if os.path.isdir(tdir) else []:
        p = os.path.join(tdir, name)
        if name.endswith(".pmtiles"):
            h = header(p)
            if not h:
                log("skip (not PMTiles v3): " + name); continue
            if h["type"] == "mvt":
                # use the middle of the bounds as the start view (header centre is often 0,0)
                b = h["bounds"]; h["center"] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; h["centerZoom"] = 6
                out["base"].append(h)
            elif name.startswith("imagery-"):
                out["imagery"].append(h)
            else:
                out["terrain"].append(h)
        elif name.startswith("places-") and name.endswith(".json"):
            out["places"].append({"file": name, "bytes": os.path.getsize(p)})
    for k in ("base", "terrain", "places", "imagery"):
        out[k].sort(key=lambda x: -x["bytes"])
    out["imagery"].sort(key=lambda x: x["maxzoom"])  # sharper archives are drawn last, on top
    dest = os.path.join(tdir, "tiles.json")
    with open(dest + ".tmp", "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    os.replace(dest + ".tmp", dest)
    for k in ("base", "terrain", "places", "imagery"):
        for x in out[k]:
            log(f"{k:8s} {x['file']:32s} {x['bytes'] / 2**20:9.1f} MB")
    return out


if __name__ == "__main__":
    main()
