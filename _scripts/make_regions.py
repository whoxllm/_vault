"""One-off: build the region outlines used by the map data scripts.

  PYTHONPATH=_build/pylib python _scripts/make_regions.py _build/dl/ne/admin1.geojson

Input: Natural Earth 10m admin-1 states/provinces (public domain), the version that includes lakes,
so the Great Lakes are inside the outline up to the border.
Output (small, kept with the scripts):
  _scripts/regions/conus.geojson   48 states + DC, merged, padded ~3 km, simplified ~1 km
  _scripts/regions/states.geojson  one feature per state (postal code, name), padded and simplified the same way
Needs shapely (pip install --target _build/pylib shapely). The build scripts themselves do not.
"""
import json, os, sys
from shapely.geometry import shape, mapping
from shapely.ops import unary_union

PAD, SIMPLIFY = 0.03, 0.01  # degrees (~3 km, ~1 km)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "regions")


def rounded(geom, nd=4):
    def r(c):
        if isinstance(c[0], (int, float)): return [round(c[0], nd), round(c[1], nd)]
        return [r(x) for x in c]
    g = mapping(geom)
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def main():
    src = json.load(open(sys.argv[1], encoding="utf-8"))
    states = {}
    for f in src["features"]:
        p = f["properties"]
        if p.get("adm0_a3") != "USA" or p.get("postal") in ("AK", "HI"):
            continue
        states[p["postal"]] = (p.get("name") or p["postal"], shape(f["geometry"]).buffer(0))
    print(len(states), "states + DC")
    os.makedirs(OUT, exist_ok=True)
    feats = []
    for code, (name, g) in sorted(states.items()):
        gg = g.buffer(PAD, quad_segs=2).simplify(SIMPLIFY, preserve_topology=True)
        feats.append({"type": "Feature", "properties": {"code": code, "name": name}, "geometry": rounded(gg)})
    json.dump({"type": "FeatureCollection", "features": feats}, open(os.path.join(OUT, "states.geojson"), "w"), separators=(",", ":"))
    conus = unary_union([g for _, g in states.values()]).buffer(PAD, quad_segs=2).simplify(SIMPLIFY, preserve_topology=True)
    # drop slivers / tiny far-off pieces under ~1 km²
    if conus.geom_type == "MultiPolygon":
        from shapely.geometry import MultiPolygon
        conus = MultiPolygon([p for p in conus.geoms if p.area > 1e-4])
    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"code": "CONUS", "name": "Continental United States"},
               "geometry": rounded(conus)}]}, open(os.path.join(OUT, "conus.geojson"), "w"), separators=(",", ":"))
    n = sum(len(p.exterior.coords) for p in (conus.geoms if conus.geom_type == "MultiPolygon" else [conus]))
    parts = len(conus.geoms) if conus.geom_type == "MultiPolygon" else 1
    print(f"conus: {parts} polygons, {n} vertices, bounds {tuple(round(v, 2) for v in conus.bounds)}")
    for f in ("conus.geojson", "states.geojson"):
        print(f, round(os.path.getsize(os.path.join(OUT, f)) / 1024), "KB")


if __name__ == "__main__":
    main()
