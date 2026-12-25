// Magnetic declination from the World Magnetic Model (spherical harmonics to degree 12).
// Port of the NOAA geomag algorithm (public domain). declination(lon, lat, altKm, decimalYear) -> degrees, east positive.
import { WMM } from "./wmm-coef.js";

const MAX = 12;
const mk = () => Array.from({ length: MAX + 1 }, () => new Float64Array(MAX + 1));
const c = mk(), cd = mk(), snorm = mk(), k = mk();
const fn = new Float64Array(MAX + 1), fm = new Float64Array(MAX + 1);
for (const [n, m, g, h, dg, dh] of WMM.rows) {
  if (m > n) continue;
  c[m][n] = g; cd[m][n] = dg;
  if (m !== 0) { c[n][m - 1] = h; cd[n][m - 1] = dh; }
}
snorm[0][0] = 1;
for (let n = 1; n <= MAX; n++) {
  snorm[0][n] = snorm[0][n - 1] * (2 * n - 1) / n;
  let j = 2;
  for (let m = 0; m <= n; m++) {
    k[m][n] = ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3));
    if (m > 0) {
      const flnmj = (n - m + 1) * j / (n + m);
      snorm[m][n] = snorm[m - 1][n] * Math.sqrt(flnmj);
      j = 1;
      c[n][m - 1] *= snorm[m][n]; cd[n][m - 1] *= snorm[m][n];
    }
    c[m][n] *= snorm[m][n]; cd[m][n] *= snorm[m][n];
  }
  fn[n] = n + 1; fm[n] = n;
}
k[1][1] = 0;

export const WMM_MODEL = WMM.model, WMM_EPOCH = WMM.epoch;

export function decimalYear(d = new Date()) {
  const y = d.getUTCFullYear(), s = Date.UTC(y, 0, 1), e = Date.UTC(y + 1, 0, 1);
  return y + (d.getTime() - s) / (e - s);
}

/** returns {dec, inc, h, f, annual (deg/yr dec change)} */
export function geomag(lon, lat, altKm = 0, year = decimalYear()) {
  const one = field(lon, lat, altKm, year), next = field(lon, lat, altKm, year + 1);
  return { ...one, annual: next.dec - one.dec };
}
export function declination(lon, lat, altKm = 0, year = decimalYear()) { return field(lon, lat, altKm, year).dec; }

function field(glon, glat, alt, year) {
  const a = 6378.137, b = 6356.7523142, re = 6371.2;
  const a2 = a * a, b2 = b * b, c2 = a2 - b2, a4 = a2 * a2, b4 = b2 * b2, c4 = a4 - b4;
  const dt = year - WMM.epoch;
  const rlat = glat * Math.PI / 180, rlon = glon * Math.PI / 180;
  const srlon = Math.sin(rlon), crlon = Math.cos(rlon), srlat = Math.sin(rlat), crlat = Math.cos(rlat);
  const srlat2 = srlat * srlat, crlat2 = crlat * crlat;
  const q = Math.sqrt(a2 - c2 * srlat2), q1 = alt * q, q2 = ((q1 + a2) / (q1 + b2)) ** 2;
  const ct = srlat / Math.sqrt(q2 * crlat2 + srlat2), st = Math.sqrt(1 - ct * ct);
  const r2 = alt * alt + 2 * q1 + (a4 - c4 * srlat2) / (q * q), r = Math.sqrt(r2);
  const d = Math.sqrt(a2 * crlat2 + b2 * srlat2);
  const ca = (alt + d) / r, sa = c2 * crlat * srlat / (r * d);
  const sp = new Float64Array(MAX + 1), cp = new Float64Array(MAX + 1);
  sp[0] = 0; cp[0] = 1; sp[1] = srlon; cp[1] = crlon;
  for (let m = 2; m <= MAX; m++) { sp[m] = sp[1] * cp[m - 1] + cp[1] * sp[m - 1]; cp[m] = cp[1] * cp[m - 1] - sp[1] * sp[m - 1]; }
  const p = mk(), dp = mk(), tc = mk(), pp = new Float64Array(MAX + 1);
  p[0][0] = 1; pp[0] = 1;
  const aor = re / r; let ar = aor * aor, br = 0, bt = 0, bp = 0, bpp = 0;
  for (let n = 1; n <= MAX; n++) {
    ar *= aor;
    for (let m = 0; m <= n; m++) {
      if (n === m) { p[m][n] = st * p[m - 1][n - 1]; dp[m][n] = st * dp[m - 1][n - 1] + ct * p[m - 1][n - 1]; }
      else if (n === 1 && m === 0) { p[m][n] = ct * p[m][n - 1]; dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1]; }
      else if (n > 1 && n !== m) {
        if (m > n - 2) { p[m][n - 2] = 0; dp[m][n - 2] = 0; }
        p[m][n] = ct * p[m][n - 1] - k[m][n] * p[m][n - 2];
        dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1] - k[m][n] * dp[m][n - 2];
      }
      tc[m][n] = c[m][n] + dt * cd[m][n];
      if (m !== 0) tc[n][m - 1] = c[n][m - 1] + dt * cd[n][m - 1];
      const par = ar * p[m][n];
      let t1, t2;
      if (m === 0) { t1 = tc[m][n] * cp[m]; t2 = tc[m][n] * sp[m]; }
      else { t1 = tc[m][n] * cp[m] + tc[n][m - 1] * sp[m]; t2 = tc[m][n] * sp[m] - tc[n][m - 1] * cp[m]; }
      bt -= ar * t1 * dp[m][n];
      bp += fm[m] * t2 * par;
      br += fn[n] * t1 * par;
      if (st === 0 && m === 1) {
        pp[n] = n === 1 ? pp[n - 1] : ct * pp[n - 1] - k[m][n] * pp[n - 2];
        bpp += fm[m] * t2 * ar * pp[n];
      }
    }
  }
  bp = st === 0 ? bpp : bp / st;
  const bx = -bt * ca - br * sa, by = bp, bz = bt * sa - br * ca;
  const bh = Math.sqrt(bx * bx + by * by);
  return { dec: Math.atan2(by, bx) * 180 / Math.PI, inc: Math.atan2(bz, bh) * 180 / Math.PI, h: bh, f: Math.sqrt(bh * bh + bz * bz) };
}
