"""Shared geometry for the map data scripts (standard library only).

load_rings(path, codes=None)  -> list of outer rings [[lon, lat], ...] from a GeoJSON file
                                 (codes: keep only features whose properties.code is in the list)
covering_tiles(rings, maxzoom) -> list of (z, x, y) for every tile z0..maxzoom touching the rings
contains(rings, lon, lat)      -> point in any ring
"""
import json, math


def load_rings(path, codes=None):
    gj = json.load(open(path, encoding="utf-8"))
    feats = gj["features"] if gj.get("type") == "FeatureCollection" else [gj]
    rings = []
    want = {c.upper() for c in codes} if codes else None
    for f in feats:
        if want and str(f.get("properties", {}).get("code", "")).upper() not in want:
            continue
        g = f.get("geometry", f)
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for p in polys:
            rings.append(p[0])  # outer rings only; holes are ignored (keeps tiles, never loses any)
    if not rings:
        raise SystemExit(f"no polygons{' for ' + ','.join(codes) if codes else ''} in {path}")
    return rings


def region_bbox(rings):
    xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
    return min(xs), min(ys), max(xs), max(ys)


class Region:
    """Rings with a coarse grid index of their edges for fast rectangle tests."""
    CELL = 0.5  # degrees

    def __init__(self, rings):
        self.rings = rings
        self.bbox = region_bbox(rings)
        self.grid = {}
        for ri, r in enumerate(rings):
            for i in range(len(r) - 1):
                a, b = r[i], r[i + 1]
                for cx in range(int(math.floor(min(a[0], b[0]) / self.CELL)), int(math.floor(max(a[0], b[0]) / self.CELL)) + 1):
                    for cy in range(int(math.floor(min(a[1], b[1]) / self.CELL)), int(math.floor(max(a[1], b[1]) / self.CELL)) + 1):
                        self.grid.setdefault((cx, cy), []).append((a, b))

    def contains(self, x, y):
        return any(_pt_in_ring(x, y, r) for r in self.rings)

    def classify(self, rect):
        """0 = outside, 1 = partly inside (an edge crosses it), 2 = fully inside"""
        x0, y0, x1, y1 = rect
        bx0, by0, bx1, by1 = self.bbox
        if x1 < bx0 or x0 > bx1 or y1 < by0 or y0 > by1:
            return 0
        seen = set()
        for cx in range(int(math.floor(x0 / self.CELL)), int(math.floor(x1 / self.CELL)) + 1):
            for cy in range(int(math.floor(y0 / self.CELL)), int(math.floor(y1 / self.CELL)) + 1):
                for seg in self.grid.get((cx, cy), ()):
                    k = id(seg)
                    if k in seen:
                        continue
                    seen.add(k)
                    if _seg_hits_rect(seg[0], seg[1], rect):
                        return 1
        return 2 if self.contains((x0 + x1) / 2, (y0 + y1) / 2) else 0


def contains(rings, lon, lat):
    return any(_pt_in_ring(lon, lat, r) for r in rings)


def _pt_in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _seg_hits_rect(a, b, r):
    x0, y0, x1, y1 = r
    dx, dy = b[0] - a[0], b[1] - a[1]
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, a[0] - x0), (dx, x1 - a[0]), (-dy, a[1] - y0), (dy, y1 - a[1])):
        if p == 0:
            if q < 0:
                return False
        else:
            t = q / p
            if p < 0:
                if t > t1: return False
                t0 = max(t0, t)
            else:
                if t < t0: return False
                t1 = min(t1, t)
    return True


def tile_bounds(z, x, y):
    n = 2 ** z
    lat = lambda t: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * t / n))))
    return x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)


def covering_tiles(rings, maxzoom, minzoom=0):
    """Quadtree descent: tiles fully inside need no more tests; only edge tiles are subdivided."""
    reg = Region(rings)
    out = []
    stack = [(0, 0, 0, 1)]  # z, x, y, state (1 = unknown/partial, 2 = known inside)
    while stack:
        z, x, y, s = stack.pop()
        if s != 2:
            s = reg.classify(tile_bounds(z, x, y))
            if s == 0:
                continue
        if z >= minzoom:
            out.append((z, x, y))
        if z < maxzoom:
            for dx in (0, 1):
                for dy in (0, 1):
                    stack.append((z + 1, 2 * x + dx, 2 * y + dy, s))
    out.sort()
    return out
