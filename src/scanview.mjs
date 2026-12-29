/* Splat Viewer, pure part: works out from a scan's points alone which way is up and where a person would stand inside the place.
   No DOM, no three.js, no network.
   WHAT THIS IS: a guess for scans of places, which are wide and flat (a floor with things on it). It is not camera tracking: a scan file
   holds no camera positions. A tall flat thing (a single wall) would be read as lying down, and a floor that holds less than the things
   above it could be taken for the ceiling; the page's "Upside down" box is the way out of that. */
import { rotationFromTo, levelFromUp } from './splatlevel.mjs';

export const KEEP = 0.95;        // the far 5% of points are ignored
export const FLAT_MAX = 0.55;    // least spread / next spread above this: not wide and flat, so no guess
export const MIN_POINTS = 100;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sorted = (a) => Float64Array.from(a).sort();
const at = (s, q) => s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];

/* Eigenvalues and eigenvectors of a symmetric 3x3 matrix (cyclic Jacobi), smallest first. */
function eigen(S) {
  const a = S.map((r) => r.slice()), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (const m of [a, v]) for (let k = 0; k < 3; k++) { const x = m[k][p], y = m[k][q]; m[k][p] = c * x - s * y; m[k][q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    }
  }
  return [0, 1, 2].map((i) => ({ value: a[i][i], vector: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => x.value - y.value);
}

/* The nearest KEEP share of the points to their own middle, found over a few rounds. Turning the scan turns the result with it. */
function core(centres) {
  const n = centres.length / 3, mid = [0, 0, 0], d = new Float64Array(n);
  let inside = new Uint8Array(n).fill(1), count = n;
  for (let round = 0; ; round++) {
    mid.fill(0);
    for (let i = 0; i < n; i++) if (inside[i]) for (let k = 0; k < 3; k++) mid[k] += centres[i * 3 + k] / count;
    if (round === 4) return { inside, mid, count };
    for (let i = 0; i < n; i++) d[i] = Math.hypot(centres[i * 3] - mid[0], centres[i * 3 + 1] - mid[1], centres[i * 3 + 2] - mid[2]);
    const cut = at(sorted(d), KEEP);
    count = 0;
    for (let i = 0; i < n; i++) { inside[i] = d[i] <= cut ? 1 : 0; count += inside[i]; }
  }
}

/* centres: x,y,z,... Returns { flat: true, up: [x, y, z], ratio } or { flat: false, ratio }.
   Up is the line of least spread. Of its two ends: the floor is the densest thin slab, and the rest of the place reaches away from it. */
export function findUp(centres) {
  const n = (centres?.length ?? 0) / 3;
  if (!(n >= MIN_POINTS) || !Number.isInteger(n)) return { flat: false, ratio: 1 };
  const { inside, mid, count } = core(centres), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue;
    const q = [centres[i * 3] - mid[0], centres[i * 3 + 1] - mid[1], centres[i * 3 + 2] - mid[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += (q[r] * q[c]) / count;
  }
  const [low, next] = eigen(S), ratio = next.value > 0 ? Math.sqrt(Math.max(low.value, 0) / next.value) : 1;
  if (!(ratio <= FLAT_MAX)) return { flat: false, ratio };
  const axis = low.vector, h = [];
  for (let i = 0; i < n; i++) if (inside[i]) h.push(dot(axis, [centres[i * 3], centres[i * 3 + 1], centres[i * 3 + 2]]));
  const s = sorted(h), lo = at(s, 0.01), hi = at(s, 0.99), bins = new Array(40).fill(0), width = (hi - lo) / bins.length || 1;
  for (const v of s) if (v >= lo && v <= hi) bins[Math.min(bins.length - 1, Math.floor((v - lo) / width))]++;
  const floor = bins.indexOf(Math.max(...bins));
  const sign = floor < bins.length / 2 ? 1 : -1;
  return { flat: true, up: axis.map((v) => v * sign || 0), ratio };
}

/* The points turned so that `up` becomes +y (the smallest such turn). */
export function levelCentres(centres, up) {
  const R = rotationFromTo(up, [0, 1, 0]), out = new Float32Array(centres.length);
  for (let i = 0; i < centres.length; i += 3) for (let r = 0; r < 3; r++) out[i + r] = R[r * 3] * centres[i] + R[r * 3 + 1] * centres[i + 1] + R[r * 3 + 2] * centres[i + 2];
  return out;
}

/* centres already upright (+y is up). Returns { position, target, ground } or null.
   The target is in the middle height of the things on the fullest patch of floor. The eye is at the distance that leaves half the place nearer to
   the target than itself, half that distance above the floor, on the side with a clear spot and the most to see beyond the target.
   A scan has no known scale, so "eye height" is measured against the place, not in metres. */
export function standingView(centres) {
  const n = (centres?.length ?? 0) / 3;
  if (!(n >= MIN_POINTS)) return null;
  const { inside, count } = core(centres), xs = new Float64Array(count), ys = new Float64Array(count), zs = new Float64Array(count);
  for (let i = 0, j = 0; i < n; i++) if (inside[i]) { xs[j] = centres[i * 3]; ys[j] = centres[i * 3 + 1]; zs[j] = centres[i * 3 + 2]; j++; }
  const sx = sorted(xs), sy = sorted(ys), sz = sorted(zs), ground = at(sy, 0.1), mx = at(sx, 0.5), mz = at(sz, 0.5);
  const reach = at(sorted(xs.map((x, i) => Math.hypot(x - mx, zs[i] - mz))), 0.8);
  if (!(reach > 0)) return null;

  /* the fullest patch of things standing on the floor, near the middle of the place */
  const cell = reach / 8, cells = new Map();
  for (let i = 0; i < count; i++) {
    if (ys[i] - ground < reach * 0.05 || Math.hypot(xs[i] - mx, zs[i] - mz) > reach / 2) continue;
    const key = `${Math.floor((xs[i] - mx) / cell)},${Math.floor((zs[i] - mz) / cell)}`;
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  let best = null, most = 0;
  for (const key of cells.keys()) {
    const [a, b] = key.split(',').map(Number);
    let sum = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) sum += cells.get(`${a + i},${b + j}`) ?? 0;
    if (sum > most) { most = sum; best = [a, b]; }
  }
  const tx = best ? mx + (best[0] + 0.5) * cell : mx, tz = best ? mz + (best[1] + 0.5) * cell : mz;

  const dist = at(sorted(xs.map((x, i) => Math.hypot(x - tx, zs[i] - tz))), 0.5);
  const ey = ground + dist * 0.5;
  const here = [];
  for (let i = 0; i < count; i++) if (ys[i] - ground >= reach * 0.05 && Math.hypot(xs[i] - tx, zs[i] - tz) < cell * 1.5) here.push(ys[i]);
  const ty = Math.min(Math.max(here.length ? at(sorted(here), 0.5) : ground, ground), ground + dist * 0.3);

  const x0 = at(sx, 0.02), x1 = at(sx, 0.98), z0 = at(sz, 0.02), z1 = at(sz, 0.98), near = dist * 0.25, wedge = Math.cos((35 * Math.PI) / 180);
  let position = null, score = -Infinity;
  for (let step = 0; step < 36; step++) {
    const a = (step * Math.PI) / 18, dx = Math.sin(a), dz = Math.cos(a), ex = tx + dx * dist, ez = tz + dz * dist;
    let ahead = 0, blocked = 0;
    for (let i = 0; i < count; i++) {
      const px = xs[i] - ex, pz = zs[i] - ez, flatFar = Math.hypot(px, pz);
      if (Math.hypot(flatFar, ys[i] - ey) < near) blocked++;
      if (flatFar > dist && -(px * dx + pz * dz) > flatFar * wedge) ahead++;
    }
    const s = ahead / count - (8 * blocked) / count - (ex < x0 || ex > x1 || ez < z0 || ez > z1 ? 1 : 0);
    if (s > score) { score = s; position = [ex, ey, ez]; }
  }
  return { position, target: [tx, ty, tz], ground };
}

/* A place made on the person's Modal app is written with its FIRST PHOTO's camera at 0,0,0, looking along -z (syok-swap, scan_core.orientation),
   so nothing has to be guessed: stand there. The photo's own tilt is not in the file, so the eye is tipped to the middle height of what lies
   ahead (at most 35 degrees down, 10 up). centres: as the file has them. Returns { position, target } in the file's own space, or null when too
   little lies ahead (then the file did not come from there). */
export function firstPhotoView(centres, share = 0.05) {
  const n = (centres?.length ?? 0) / 3, wide = Math.tan((30 * Math.PI) / 180), far = [], tilt = [];
  if (!(n >= MIN_POINTS)) return null;
  for (let i = 0; i < n; i++) {
    const x = centres[i * 3], y = centres[i * 3 + 1], ahead = -centres[i * 3 + 2];
    if (!(ahead > 0) || Math.abs(x) > ahead * wide) continue;
    const flatFar = Math.hypot(x, ahead);
    far.push(flatFar); tilt.push(Math.atan2(y, flatFar));
  }
  if (far.length < n * share) return null;
  const d = at(sorted(far), 0.5), a = Math.min((10 * Math.PI) / 180, Math.max((-35 * Math.PI) / 180, at(sorted(tilt), 0.5)));
  return d > 0 ? { position: [0, 0, 0], target: [0, Math.sin(a) * d, -Math.cos(a) * d] } : null;
}
/* The same view after the scan was turned by the row-major 3x3 matrix R (the eye is at 0,0,0, so only the target moves). */
export const turnView = (v, R) => v && { position: v.position.slice(), target: [0, 1, 2].map((r) => R[r * 3] * v.target[0] + R[r * 3 + 1] * v.target[1] + R[r * 3 + 2] * v.target[2]) };

// A place made on the person's Modal app is written y up already, so it is never turned upside down by a guess from its points.
export const madeByScan = (name) => /^syok-scan-[0-9a-f]{16}(?![0-9a-f])/i.test(String(name ?? ''));
/* findUp with what is known about the file. keep: it is upright as written. yUp: it is y up, so only a tilt of under 60 degrees is taken. */
export function findUpFor(centres, { keep = false, yUp = false } = {}) {
  const asWritten = { flat: true, up: [0, 1, 0] };
  if (keep) return asWritten;
  const found = findUp(centres);
  return yUp && !(found.flat && found.up[1] > 0.5) ? asWritten : found;
}

/* A scan newly put into a world: what stands it upright, with its own ground at height 0 (the fields src/splatlevel.mjs checks).
   flipped: the person said "Upside down" in the Splat Viewer, so up is the other way.
   Returns { flat: false } when the points do not tell (not wide and flat, or no usable height): the scan stays the way the file has it.
   { flat: true, patch: null } when it already stands like that; else { flat: true, patch }. */
export function arriveUpright({ item, centres, flipped = false, keep = false, yUp = false }) {
  const found = findUpFor(centres, { keep, yUp });
  if (!found.flat) return { flat: false };
  const r = levelFromUp({ item, up: found.up.map((v) => (flipped ? -v || 0 : v)), centres });
  if (!r.ok) return { flat: false };
  const same = r.patch.rotation.every((d) => Math.abs(d) < 0.5) && Math.abs(r.patch.position[1] - item.position[1]) < 1e-3;
  return { flat: true, patch: same ? null : { ...r.patch, levelMethod: 'auto' } };
}
