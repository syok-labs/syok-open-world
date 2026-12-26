// Levelling a captured splat (Phase 6, pure part): turns "this is the ground" (three or more clicked points, or a typed up direction) into a
// rotation so the ground is horizontal, plus the height offset so the ground sits at y = 0. No DOM, no three.js, no network, no imports.
// It never reads a splat file: the typed-up route is given the splat's centre points (src/splatproxy.mjs reads them), the clicked route is given points.
// Conventions: y is up, rotation is [x, y, z] Euler degrees in three.js 'XYZ' order (matrix = Rx * Ry * Rz), the world position of a file point p is
//   world = R * (scale * p) + position.
// What is stored on the item: rotation, groundPoint (a point ON the ground, in the file's own coordinates), levelled, levelMethod. The height offset is
// DERIVED from those (positionFor), so setting the real scale later keeps the ground at y = 0. Only the y of position is touched; x and z stay where they were.
// Refusals, never clamps: fewer than 3 points, repeated or non-finite points, points in a line, points that are not one flat surface,
// a clicked ground tilted more than TILT_MAX from level (use the typed up direction instead), a zero or absurd typed direction.
export const TILT_MAX = 60;            // degrees: a clicked "ground" steeper than this is a wall or a mistake
export const MIN_CLICKS = 3, MAX_CLICKS = 12;
export const FLAT_RATIO = 0.25;        // refuse when the spread off the plane is more than this fraction of the spread along it (about 14 degrees of scatter)
export const LINE_RATIO = 1e-4;        // refuse when the smaller in-plane spread is under this fraction of the larger (points almost in a line)
export const GROUND_PERCENTILE = 0.02; // typed up direction: the ground is the lowest 2% of the centres along it (a few floaters below the floor are ignored)
export const MIN_CENTRES = 50;
export const COORD_MAX = 1e7;          // any coordinate beyond this is refused as absurd
export const POSITION_LIMIT = 100000;  // same bound the world file puts on a captured item's position

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);
const refuse = (message) => ({ ok: false, message });
const r6 = (v) => { const x = Math.round(v * 1e6) / 1e6; return x === 0 ? 0 : x; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const n = norm(a); return [a[0] / n, a[1] / n, a[2] / n]; };
// 3x3 matrices are 9 numbers, row-major: [m11, m12, m13, m21, ...]
const mul = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const applyT = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const rad = (d) => (d * Math.PI) / 180;

// Euler degrees [x,y,z] (three.js 'XYZ': matrix = Rx * Ry * Rz) <-> matrix
export function matrixFromEuler(deg) {
  const [a, b, c] = deg.map(rad), ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return [cb * cc, -cb * sc, sb, ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb, sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb];
}
export function eulerFromMatrix(m) {
  const b = Math.asin(Math.min(1, Math.max(-1, m[2])));
  let a, c;
  if (Math.abs(m[2]) < 0.9999999) { a = Math.atan2(-m[5], m[8]); c = Math.atan2(-m[1], m[0]); } else { a = Math.atan2(m[7], m[4]); c = 0; }
  return [a, b, c].map((r) => r6((r * 180) / Math.PI));
}
// The smallest rotation taking unit vector a to unit vector b (Rodrigues). Opposite vectors turn half a circle about a perpendicular axis.
export function rotationFromTo(a, b) {
  const v = cross(a, b), s = norm(v), c = dot(a, b);
  if (s < 1e-12) {
    if (c > 0) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const axis = unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1])), [x, y, z] = axis;
    return [2 * x * x - 1, 2 * x * y, 2 * x * z, 2 * x * y, 2 * y * y - 1, 2 * y * z, 2 * x * z, 2 * y * z, 2 * z * z - 1];
  }
  const k = (1 - c) / (s * s), [x, y, z] = v;
  return [1 - k * (y * y + z * z), -z + k * x * y, y + k * x * z, z + k * x * y, 1 - k * (x * x + z * z), -x + k * y * z, -y + k * x * z, x + k * y * z, 1 - k * (x * x + y * y)];
}

export const rotationOf = (item) => (vec3(item?.rotation) ? item.rotation : [0, 0, 0]);
// A point of the file (file units) -> where it is drawn, and back.
export const toWorld = (item, p) => { const R = matrixFromEuler(rotationOf(item)), s = item.scale, q = apply(R, [p[0] * s, p[1] * s, p[2] * s]); return [q[0] + item.position[0], q[1] + item.position[1], q[2] + item.position[2]]; };
export const toFile = (item, w) => { const R = matrixFromEuler(rotationOf(item)), q = applyT(R, [w[0] - item.position[0], w[1] - item.position[1], w[2] - item.position[2]]); return [q[0] / item.scale, q[1] / item.scale, q[2] / item.scale]; };

// Position that puts the ground point at height 0 (x and z of the old position are kept).
export function positionFor({ rotation, scale, groundPoint, position }) {
  const q = apply(matrixFromEuler(rotation), [groundPoint[0] * scale, groundPoint[1] * scale, groundPoint[2] * scale]);
  return [position[0], r6(-q[1]), position[2]];
}
// The same item at a new scale; a levelled item keeps its ground at y = 0.
export function withScale(item, scale) {
  const next = { ...item, scale };
  if (item.levelled) next.position = positionFor({ rotation: rotationOf(item), scale, groundPoint: item.groundPoint, position: item.position });
  return next;
}

// ---- plane fit (least squares): eigenvectors of the 3x3 covariance, cyclic Jacobi ----
function jacobi(S) {
  const A = [S.slice(0, 3), S.slice(3, 6), S.slice(6, 9)], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    const off = Math.abs(A[0][1]) + Math.abs(A[0][2]) + Math.abs(A[1][2]);
    if (off < 1e-300) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  return [0, 1, 2].map((i) => ({ value: A[i][i], vector: [V[0][i], V[1][i], V[2][i]] })).sort((x, y) => x.value - y.value);
}
// points: [[x,y,z]...]. Returns { ok, normal (unit, sign arbitrary), centroid, rms, spread } or a refusal.
export function fitPlane(points) {
  if (!Array.isArray(points) || points.length < MIN_CLICKS) return refuse(`Pick at least ${MIN_CLICKS} points on the ground.`);
  if (points.length > 1000) return refuse('Too many points to fit a plane (the limit is 1000).');
  if (!points.every((p) => vec3(p) && p.every((v) => Math.abs(v) <= COORD_MAX))) return refuse('A picked point is not a usable position.');
  const n = points.length, c = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) c[k] += p[k] / n;
  const d = points.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]);
  const far = Math.max(...d.map(norm));
  if (!(far > 1e-6)) return refuse('The points are all on the same spot. Click points that are spread over the ground.');
  const S = new Array(9).fill(0);
  for (const v of d) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i * 3 + j] += v[i] * v[j];
  const [e1, e2, e3] = jacobi(S);
  if (!(e3.value > 0) || e2.value / e3.value < LINE_RATIO) return refuse('The points lie almost in a straight line. Click points spread out over the ground, not along one edge.');
  if (Math.sqrt(Math.max(e1.value, 0) / e2.value) > FLAT_RATIO) return refuse('The points do not lie on one flat surface (too much scatter off the plane). Click only on flat ground.');
  return { ok: true, normal: unit(e1.vector), centroid: c, rms: Math.sqrt(Math.max(e1.value, 0) / n), spread: Math.sqrt(e3.value / n) };
}

// Finishes a levelling: from the new rotation and a ground point (file coordinates) to the item fields; refuses an absurd height.
function finish(item, rotation, groundPoint, method, info) {
  const g = groundPoint.map(r6);
  const position = positionFor({ rotation, scale: item.scale, groundPoint: g, position: item.position });
  if (!position.every((v) => Math.abs(v) <= POSITION_LIMIT)) return refuse('That would put the place absurdly far above or below the ground level. Check the points or the scale.');
  return { ok: true, patch: { rotation, groundPoint: g, position, levelled: true, levelMethod: method }, info };
}
const itemOk = (item) => item && typeof item === 'object' && isNum(item.scale) && item.scale > 0 && vec3(item.position) && (item.rotation === undefined || vec3(item.rotation));

// Level from points clicked on the ground (world coordinates, as drawn now). Keeps the heading: only the tilt is removed.
export function levelFromPoints({ item, points }) {
  if (!itemOk(item)) return refuse('There is no captured place to level.');
  const f = fitPlane(points); if (!f.ok) return f;
  const n = f.normal[1] < 0 ? f.normal.map((v) => -v) : f.normal;
  const tilt = (Math.acos(Math.min(1, n[1])) * 180) / Math.PI;
  if (tilt > TILT_MAX) return refuse(`The ground you clicked is tilted ${Math.round(tilt)} degrees from level, more than the ${TILT_MAX} this step accepts. Click flat ground, or type the up direction instead.`);
  const Rold = matrixFromEuler(rotationOf(item)), Rnew = mul(rotationFromTo(n, [0, 1, 0]), Rold);
  const rotation = eulerFromMatrix(Rnew);
  const g = toFile(item, f.centroid);
  return finish(item, rotation, g, 'points', { tiltDegrees: Number(tilt.toFixed(2)), points: points.length, scatter: Number((f.rms / f.spread).toPrecision(3)) });
}

// Level from a typed up direction (in the file's own axes) and the splat's centre points (Float32Array x,y,z,...).
export function levelFromUp({ item, up, centres }) {
  if (!itemOk(item)) return refuse('There is no captured place to level.');
  if (!vec3(up) || !up.every((v) => Math.abs(v) <= 1e6)) return refuse('Type three numbers for the up direction (for example 0, 1, 0).');
  const len = norm(up);
  if (!(len > 1e-9)) return refuse('The up direction cannot be 0, 0, 0. Type the direction the ground points up in the file (for example 0, -1, 0 if the file is upside down).');
  if (!centres || centres.length < MIN_CENTRES * 3 || centres.length % 3 !== 0) return refuse('The splat\'s points could not be read for this file type (.spz is not read), so the ground height is unknown. Level from clicked points instead.');
  const u = unit(up), n = centres.length / 3, h = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = centres[i * 3] * u[0] + centres[i * 3 + 1] * u[1] + centres[i * 3 + 2] * u[2];
  h.sort();
  const ground = h[Math.floor(GROUND_PERCENTILE * (n - 1))];
  if (!isNum(ground) || Math.abs(ground) > COORD_MAX) return refuse('The splat has unusable point positions.');
  const rotation = eulerFromMatrix(rotationFromTo(u, [0, 1, 0]));
  return finish(item, rotation, [u[0] * ground, u[1] * ground, u[2] * ground], 'up', { groundHeightInFile: Number(ground.toPrecision(6)), centres: n, percentile: GROUND_PERCENTILE });
}

// Field checks for the world-file item (used by src/splatlayer.mjs checkSplatItem). Returns a message or null.
export function checkLevelFields(it) {
  if (it.rotation !== undefined && !(vec3(it.rotation) && it.rotation.every((v) => Math.abs(v) <= 360))) return 'rotation must be three numbers (degrees, each within 360)';
  if (it.groundPoint !== undefined && !(vec3(it.groundPoint) && it.groundPoint.every((v) => Math.abs(v) <= COORD_MAX))) return 'groundPoint must be three finite numbers';
  if (it.levelled !== undefined && typeof it.levelled !== 'boolean') return 'levelled must be true or false';
  if (it.levelMethod !== undefined && !['points', 'up', 'auto'].includes(it.levelMethod)) return 'levelMethod must be "points", "up" or "auto"';
  if (it.levelled) {
    if (!it.levelMethod) return 'a levelled item needs levelMethod';
    if (!vec3(it.rotation) || !vec3(it.groundPoint)) return 'a levelled item needs rotation and groundPoint';
    const want = positionFor({ rotation: it.rotation, scale: it.scale, groundPoint: it.groundPoint, position: it.position });
    if (Math.abs(want[1] - it.position[1]) > 1e-5 * (1 + Math.abs(want[1]))) return 'position height does not match the levelling (the ground would not be at y = 0)';
  } else if (it.levelMethod !== undefined || it.groundPoint !== undefined) return 'levelMethod and groundPoint belong to a levelled item';
  return null;
}

// World check for the levelling fields of the captured item(s); items that fail the basic checks (src/splatlayer.mjs) are left to those.
export function checkSplatLevels(layers) {
  const out = [];
  for (const it of layers?.ground?.items ?? []) {
    if (!it || it.kind !== 'splat' || !isNum(it.scale) || !vec3(it.position)) continue;
    const e = checkLevelFields(it); if (e) out.push(`ground item "${it.id}": ${e}`);
  }
  return out;
}
