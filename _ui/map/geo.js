// UTM / MGRS maths and MGRS grid line generation. No dependencies.
// UTM: Karney/Krüger series to n^6 (sub-millimetre inside a zone).
const A_ = 6378137, F_ = 1 / 298.257223563, K0 = 0.9996;
const N_ = F_ / (2 - F_), E_ = Math.sqrt(F_ * (2 - F_));
const n2 = N_ * N_, n3 = n2 * N_, n4 = n3 * N_, n5 = n4 * N_, n6 = n5 * N_;
const AA = A_ / (1 + N_) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
const ALPHA = [0,
  N_ / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
  13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
  61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
  49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600,
  34729 * n5 / 80640 - 3418889 * n6 / 1995840,
  212378941 * n6 / 319334400];
const BETA = [0,
  N_ / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
  n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
  17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
  4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
  4583 * n5 / 161280 - 108847 * n6 / 3991680,
  20648693 * n6 / 638668800];
const RAD = Math.PI / 180, DEG = 180 / Math.PI;

export function zoneOf(lon, lat) {
  let z = Math.floor((lon + 180) / 6) + 1;
  if (z > 60) z = 60;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) z = 31; else if (lon >= 9 && lon < 21) z = 33;
    else if (lon >= 21 && lon < 33) z = 35; else if (lon >= 33 && lon < 42) z = 37;
  }
  return z;
}
export const cmOf = (zone) => (zone - 1) * 6 - 180 + 3;
const BANDS = "CDEFGHJKLMNPQRSTUVWXX";
export function bandOf(lat) { return BANDS[Math.max(0, Math.min(20, Math.floor((lat + 80) / 8)))]; }

/** lon/lat (deg) -> {zone, e, n, south, conv (deg, grid north clockwise from true north), k} */
export function toUTM(lon, lat, zone) {
  zone = zone || zoneOf(lon, lat);
  const lam = (lon - cmOf(zone)) * RAD, phi = lat * RAD;
  const cl = Math.cos(lam), sl = Math.sin(lam), tl = Math.tan(lam);
  const tau = Math.tan(phi), si = Math.sinh(E_ * Math.atanh(E_ * tau / Math.sqrt(1 + tau * tau)));
  const taup = tau * Math.sqrt(1 + si * si) - si * Math.sqrt(1 + tau * tau);
  const xip = Math.atan2(taup, cl), etap = Math.asinh(sl / Math.sqrt(taup * taup + cl * cl));
  let xi = xip, eta = etap, pp = 1, qp = 0;
  for (let j = 1; j <= 6; j++) {
    const c2 = Math.cos(2 * j * xip), s2 = Math.sin(2 * j * xip), ch = Math.cosh(2 * j * etap), sh = Math.sinh(2 * j * etap);
    xi += ALPHA[j] * s2 * ch; eta += ALPHA[j] * c2 * sh;
    pp += 2 * j * ALPHA[j] * c2 * ch; qp += 2 * j * ALPHA[j] * s2 * sh;
  }
  const e = K0 * AA * eta + 500000;
  let n = K0 * AA * xi;
  const south = lat < 0;
  if (south) n += 10000000;
  const gp = Math.atan(taup / Math.sqrt(1 + taup * taup) * tl), gpp = Math.atan2(qp, pp);
  const sp = Math.sin(phi);
  const kp = Math.sqrt(1 - E_ * E_ * sp * sp) * Math.sqrt(1 + tau * tau) / Math.sqrt(taup * taup + cl * cl);
  const kpp = AA / A_ * Math.sqrt(pp * pp + qp * qp);
  return { zone, e, n, south, conv: (gp + gpp) * DEG, k: K0 * kp * kpp };
}

/** UTM -> [lon, lat] */
export function fromUTM(zone, e, n, south) {
  const x = e - 500000, y = south ? n - 10000000 : n;
  const xi = y / (K0 * AA), eta = x / (K0 * AA);
  let xip = xi, etap = eta;
  for (let j = 1; j <= 6; j++) {
    xip -= BETA[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etap -= BETA[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const she = Math.sinh(etap), sx = Math.sin(xip), cx = Math.cos(xip);
  const taup = sx / Math.sqrt(she * she + cx * cx);
  let ti = taup;
  for (let k = 0; k < 20; k++) {
    const si = Math.sinh(E_ * Math.atanh(E_ * ti / Math.sqrt(1 + ti * ti)));
    const tip = ti * Math.sqrt(1 + si * si) - si * Math.sqrt(1 + ti * ti);
    const d = (taup - tip) / Math.sqrt(1 + tip * tip) * (1 + (1 - E_ * E_) * ti * ti) / ((1 - E_ * E_) * Math.sqrt(1 + ti * ti));
    ti += d;
    if (Math.abs(d) < 1e-12) break;
  }
  return [Math.atan2(she, cx) * DEG + cmOf(zone), Math.atan(ti) * DEG];
}

// ---------- MGRS ----------
const SET_COL = ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"];
const ROW = "ABCDEFGHJKLMNPQRSTUV";
/** 100 km square id (two letters) for a UTM zone + e/n */
export function squareId(zone, e, n) {
  const col = SET_COL[(zone - 1) % 3][Math.floor(e / 100000) - 1];
  const r = (Math.floor(n / 100000) + (zone % 2 === 0 ? 5 : 0)) % 20;
  return (col || "?") + ROW[r];
}
/** lon/lat -> "11S KU 12345 67890" (digits per axis: 1..5) */
export function toMGRS(lon, lat, digits = 5) {
  if (lat < -80 || lat > 84) return "";
  const u = toUTM(lon, lat);
  const d = 10 ** (5 - digits);
  const e = Math.floor((u.e % 100000) / d), n = Math.floor((u.n % 100000) / d);
  const pad = (v) => String(v).padStart(digits, "0");
  return `${u.zone}${bandOf(lat)} ${squareId(u.zone, u.e, u.n)} ${pad(e)} ${pad(n)}`;
}
/** "11SKU1234567890", "11S KU 123 456" -> {lon, lat, prec (m)} or null */
export function parseMGRS(s) {
  const m = String(s).toUpperCase().replace(/\s+/g, "").match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
  if (!m || m[5].length % 2) return null;
  const zone = +m[1], band = m[2], half = m[5].length / 2;
  if (zone < 1 || zone > 60 || half > 5) return null;
  const colSet = SET_COL[(zone - 1) % 3], ci = colSet.indexOf(m[3]);
  if (ci < 0) return null;
  const prec = 10 ** (5 - half);
  const e = (ci + 1) * 100000 + (half ? +m[5].slice(0, half) * prec : 0) + (half ? prec / 2 : 50000);
  let rowN = (ROW.indexOf(m[4]) - (zone % 2 === 0 ? 5 : 0) + 20) % 20 * 100000;
  const sub = (half ? +m[5].slice(half) * prec : 0) + (half ? prec / 2 : 50000);
  // pick the 2,000 km cycle that lands inside the latitude band
  const bandLat = (BANDS.indexOf(band) * 8 - 80) + 4;
  const south = bandLat < 0;
  const target = toUTM(cmOf(zone), bandLat, zone).n;
  let best = null;
  for (let cyc = -1; cyc <= 6; cyc++) {
    const n = cyc * 2000000 + rowN + sub;
    if (n < 0 || n > 10000000) continue;
    if (!best || Math.abs(n - target) < Math.abs(best - target)) best = n;
  }
  if (best == null) return null;
  const [lon, lat] = fromUTM(zone, e, best, south);
  return { lon, lat, prec, zone };
}
/** "37.7749, -122.4194", "37.7749 N 122.4194 W", "37°46'30\"N 122°25'10\"W" */
export function parseLatLon(s) {
  s = String(s).trim().toUpperCase();
  const num = "(-?\\d+(?:\\.\\d+)?)";
  const dms = s.match(/^(\d+)[°\s]+(\d+)['′\s]+(\d+(?:\.\d+)?)["″]?\s*([NS])[,\s]+(\d+)[°\s]+(\d+)['′\s]+(\d+(?:\.\d+)?)["″]?\s*([EW])$/);
  if (dms) {
    let lat = +dms[1] + dms[2] / 60 + dms[3] / 3600, lon = +dms[5] + dms[6] / 60 + dms[7] / 3600;
    if (dms[4] === "S") lat = -lat; if (dms[8] === "W") lon = -lon;
    return ok(lat, lon);
  }
  const hem = s.match(new RegExp("^" + num + "°?\\s*([NS])[,\\s]+" + num + "°?\\s*([EW])$"));
  if (hem) return ok(hem[2] === "S" ? -hem[1] : +hem[1], hem[4] === "W" ? -hem[3] : +hem[3]);
  const pl = s.match(new RegExp("^" + num + "\\s*[,\\s]\\s*" + num + "$"));
  if (pl) return ok(+pl[1], +pl[2]);
  return null;
  function ok(lat, lon) { return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null; }
}

// ---------- grid lines ----------
/**
 * MGRS grid for a lon/lat box. Returns {lines, labels} GeoJSON features.
 * spacing: metres (100000, 10000, 1000 or 100). Lines are clipped to their UTM zone.
 * lines: properties {kind: "zone"|"100k"|"10k"|"1k"|"100", major: bool}
 * labels: {kind: "e"|"n"|"sq", text, sub}
 */
export function gridFeatures(west, south, east, north, spacing, opts = {}) {
  const lines = [], labels = [];
  south = Math.max(south, -80); north = Math.min(north, 84);
  if (east <= west || north <= south) return { lines, labels };
  const kindOf = (v) => (v % 100000 === 0 ? "100k" : v % 10000 === 0 ? "10k" : v % 1000 === 0 ? "1k" : "100");
  // zone and band boundaries
  for (let lon = Math.ceil((west + 180) / 6) * 6 - 180; lon <= east; lon += 6) lines.push(line([[lon, south], [lon, north]], { kind: "zone" }));
  for (let lat = Math.ceil((south + 80) / 8) * 8 - 80; lat <= north && lat <= 72; lat += 8) lines.push(line([[west, lat], [east, lat]], { kind: "zone" }));
  if (!spacing) return { lines, labels };
  const z0 = zoneOf(west + 1e-9, (south + north) / 2), z1 = zoneOf(east - 1e-9, (south + north) / 2);
  for (let zone = z0; zone <= z1; zone++) {
    const zw = Math.max(west, cmOf(zone) - 3), ze = Math.min(east, cmOf(zone) + 3);
    if (ze <= zw) continue;
    const hems = [];
    if (north > 0) hems.push([Math.max(south, 0), north, false]);
    if (south < 0) hems.push([south, Math.min(north, 0), true]);
    for (const [hs, hn, sth] of hems) {
      // UTM extent of this zone piece (sample the box edges)
      let emin = Infinity, emax = -Infinity, nmin = Infinity, nmax = -Infinity;
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        if (i > 0 && i < 8 && j > 0 && j < 8) continue;
        const u = toUTM(zw + (ze - zw) * i / 8, hs + (hn - hs) * j / 8, zone);
        emin = Math.min(emin, u.e); emax = Math.max(emax, u.e); nmin = Math.min(nmin, u.n); nmax = Math.max(nmax, u.n);
      }
      const inside = (p) => p[0] >= zw - 1e-9 && p[0] <= ze + 1e-9 && p[1] >= hs - 1e-9 && p[1] <= hn + 1e-9;
      const steps = 24;
      // easting lines (run north-south)
      for (let e = Math.ceil(emin / spacing) * spacing; e <= emax; e += spacing) {
        const segs = trace((t) => fromUTM(zone, e, nmin + (nmax - nmin) * t, sth), inside, steps);
        const k = kindOf(e);
        segs.forEach((c) => lines.push(line(c, { kind: k, major: k !== "100" || spacing === 100 && e % 1000 === 0 })));
        if (segs.length && opts.labels !== false) {
          const top = segs.reduce((a, s) => (s[s.length - 1][1] > a[1] ? s[s.length - 1] : a), [0, -90]);
          const bot = segs.reduce((a, s) => (s[0][1] < a[1] ? s[0] : a), [0, 90]);
          const txt = gridText(e, spacing);
          if (txt) {
            labels.push(pt(top, { kind: "e", edge: "top", text: txt.big, sub: txt.small, zone }));
            labels.push(pt(bot, { kind: "e", edge: "bottom", text: txt.big, sub: txt.small, zone }));
          }
        }
      }
      // northing lines (run west-east)
      for (let n = Math.ceil(nmin / spacing) * spacing; n <= nmax; n += spacing) {
        const segs = trace((t) => fromUTM(zone, emin + (emax - emin) * t, n, sth), inside, steps);
        const k = kindOf(n);
        segs.forEach((c) => lines.push(line(c, { kind: k, major: k !== "100" || spacing === 100 && n % 1000 === 0 })));
        if (segs.length && opts.labels !== false) {
          const left = segs.reduce((a, s) => (s[0][0] < a[0] ? s[0] : a), [999, 0]);
          const right = segs.reduce((a, s) => (s[s.length - 1][0] > a[0] ? s[s.length - 1] : a), [-999, 0]);
          const txt = gridText(n, spacing);
          if (txt) {
            labels.push(pt(left, { kind: "n", edge: "left", text: txt.big, sub: txt.small, zone }));
            labels.push(pt(right, { kind: "n", edge: "right", text: txt.big, sub: txt.small, zone }));
          }
        }
      }
      // 100 km square labels at the middle of each visible square piece
      if (opts.squares !== false) {
        for (let e = Math.floor(emin / 1e5) * 1e5; e < emax; e += 1e5) for (let n = Math.floor(nmin / 1e5) * 1e5; n < nmax; n += 1e5) {
          const ea = Math.max(e, emin), eb = Math.min(e + 1e5, emax), na = Math.max(n, nmin), nb = Math.min(n + 1e5, nmax);
          const c = fromUTM(zone, (ea + eb) / 2, (na + nb) / 2, sth);
          if (!inside(c) || e < 100000 || e >= 900000) continue;
          labels.push(pt(c, { kind: "sq", text: squareId(zone, e + 1, n + 1), sub: `${zone}${bandOf(c[1])}`, zone }));
        }
      }
    }
  }
  return { lines, labels };
}
function gridText(v, spacing) {
  // Military style: the two "principal digits" (km) large, the leading digits small.
  if (spacing >= 100000) return null;
  const km = Math.floor(v / 1000);
  if (spacing >= 10000) return { big: String(Math.floor(km / 10) % 10) + "0", small: String(Math.floor(v / 100000)) };
  if (spacing === 100 && v % 1000 !== 0) return { big: String(Math.floor(v / 100) % 10), small: "" };
  return { big: String(km % 100).padStart(2, "0"), small: String(Math.floor(v / 100000)) };
}
/** follow a parametric curve f(t), t in 0..1, keep the parts where inside(p); bisect the cut points */
function trace(f, inside, steps) {
  const segs = []; let cur = null, prevT = 0, prevP = f(0), prevIn = inside(prevP);
  if (prevIn) cur = [prevP];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, p = f(t), isIn = inside(p);
    if (isIn !== prevIn) {
      let a = prevT, b = t;
      for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (inside(f(m)) === prevIn) a = m; else b = m; }
      const edge = f(prevIn ? a : b);
      if (prevIn) { cur.push(edge); segs.push(cur); cur = null; } else cur = [edge];
    }
    if (isIn) cur.push(p);
    prevT = t; prevP = p; prevIn = isIn;
  }
  if (cur && cur.length > 1) segs.push(cur);
  return segs.filter((s) => s.length > 1);
}
const line = (c, p) => ({ type: "Feature", properties: p, geometry: { type: "LineString", coordinates: c } });
const pt = (c, p) => ({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: c } });

// ---------- distance / format ----------
export function haversine(a, b) {
  const R = 6371008.8, dl = (b[1] - a[1]) * RAD, dn = (b[0] - a[0]) * RAD;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function fmtLatLon(lon, lat) {
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}  ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? "E" : "W"}`;
}
