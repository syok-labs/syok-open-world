// "Step in": walk further into a place made from ONE picture. The page draws the new view, finds the holes, asks a picture engine to
// paint them, and this module turns the painted pixels into new splats that are added to the place. Pure: no DOM, no network, no clock,
// no random. All cameras are { position, target, fov (vertical degrees), up } in the FILE's own space (y up).
// The splat layouts match what syok-swap scan_core.py writes (ply_bytes, spz_bytes): colour = 0.5 + SH_C0 * f_dc.
import { MAX_POINTS } from './splatlayer.mjs';
import { readSpz } from './splatsave.mjs';

export const MOVES = Object.freeze([
  ['forward', 'Forward', 'Walk a short way into the place.'],
  ['back', 'Back', 'Step a short way out of the place.'],
  ['left', 'Left', 'Step sideways to the left.'],
  ['right', 'Right', 'Step sideways to the right.'],
  ['turn-left', 'Turn left', 'Look a little further to the left.'],
  ['turn-right', 'Turn right', 'Look a little further to the right.'],
].map(([id, label, tip]) => Object.freeze({ id, label, tip })));

const TURN = (20 * Math.PI) / 180, SH_C0 = 0.28209479177387814, SPZ_COLOUR = 0.15, OPACITY = 0.99;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const fail = (message) => { throw new Error(message); };

// ---------- checks ----------
const checkSize = (w, h) => {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > 16_777_216) fail('The picture size is not a usable width and height.');
};
const checkLength = (a, n, name) => { if (!a || a.length !== n) fail(`The ${name} does not match the picture size.`); };
const vec = (v, name) => {
  if (!v || v.length !== 3 || !Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) fail(`The camera ${name} is not three numbers.`);
  return [v[0], v[1], v[2]];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a, message) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (!(l > 1e-9)) fail(message);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const basis = (cam) => {
  const position = vec(cam?.position, 'position'), target = vec(cam?.target, 'target'), up = vec(cam?.up ?? [0, 1, 0], 'up direction');
  const f = unit([target[0] - position[0], target[1] - position[1], target[2] - position[2]], 'The camera looks at its own position.');
  const r = unit(cross(f, up), 'The camera looks straight up or down.');
  return { position, f, r, u: cross(r, f) };
};
const focalOf = (cam, h) => {
  if (!(cam?.fov > 1 && cam.fov < 179)) fail('The camera angle of view is not a number from 1 to 179 degrees.');
  return h / 2 / Math.tan((cam.fov * Math.PI) / 360);
};

// ---------- moving ----------
export function moveCamera({ position, target } = {}, id, nearDepth) {
  const p = vec(position, 'position'), t = vec(target, 'target');
  if (!MOVES.some((m) => m.id === id)) fail('That is not one of the six moves.');
  if (!(nearDepth > 0) || !Number.isFinite(nearDepth)) fail('The distance to the nearest things is not a number above zero.');
  const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
  if (id.startsWith('turn')) {
    const a = id === 'turn-left' ? TURN : -TURN, c = Math.cos(a), s = Math.sin(a);   // about the up axis, y
    return { position: p, target: [p[0] + d[0] * c + d[2] * s, p[1] + d[1], p[2] - d[0] * s + d[2] * c] };
  }
  const f = unit([d[0], 0, d[2]], 'The camera looks straight up or down.');   // walking keeps the eye height
  const step = clamp(0.25 * nearDepth, 0.2, 1.5);
  const way = { forward: f, back: [-f[0], 0, -f[2]], left: [f[2], 0, -f[0]], right: [-f[2], 0, f[0]] }[id];
  const by = (v) => [v[0] + way[0] * step, v[1], v[2] + way[2] * step];
  return { position: by(p), target: by(t) };
}

// ---------- holes ----------
export function seeThrough(onBlack, onWhite) {
  if (!onBlack || !onWhite || onBlack.length !== onWhite.length || onBlack.length % 4 || !onBlack.length) fail('The two drawings are not the same size.');
  const out = new Uint8Array(onBlack.length / 4);
  for (let i = 0, o = 0; i < out.length; i++, o += 4) {
    const d = (onWhite[o] - onBlack[o] + onWhite[o + 1] - onBlack[o + 1] + onWhite[o + 2] - onBlack[o + 2]) / 3;
    out[i] = clamp(Math.round(255 - d), 0, 255);
  }
  return out;
}

// The colours of half-covered pixels as they really are: a drawing on black shows them darker by exactly what is not covered. Under `from` too little
// is there to tell, and the pixel stays as drawn.
export const MEND_FROM = 96;
export function mend(onBlack, coverage, from = MEND_FROM) {
  if (!onBlack || !coverage || onBlack.length !== coverage.length * 4) fail('The drawing and its coverage are not the same size.');
  const out = new Uint8ClampedArray(onBlack);
  for (let i = 0; i < coverage.length; i++) if (coverage[i] >= from && coverage[i] < 255) for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round((onBlack[i * 4 + k] * 255) / coverage[i]);
  return out;
}

// True when the engine sent the gaps back as empty as they were. In a picture that is mostly black itself, black is a fair answer.
export function leftEmpty(sent, answer, mask) {
  if (!sent || !answer || !mask || sent.length !== answer.length || sent.length !== mask.length * 4) fail('The pictures are not the same size.');
  const dark = (p, i) => Math.max(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]) < 12;
  let gaps = 0, empty = 0, known = 0, black = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { gaps++; if (dark(answer, i)) empty++; } else { known++; if (dark(sent, i)) black++; }
  return gaps > 0 && empty > gaps * 0.9 && black < known * 0.5;
}

// Square dilation by n pixels, two passes of running distance.
function dilate(mask, w, h, n) {
  if (n < 1) return mask;
  const mid = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0, last = -1e9; x < w; x++) { if (mask[row + x]) last = x; if (x - last <= n) mid[row + x] = 1; }
    for (let x = w - 1, last = 1e9; x >= 0; x--) { if (mask[row + x]) last = x; if (last - x <= n) mid[row + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0, last = -1e9; y < h; y++) { if (mid[y * w + x]) last = y; if (y - last <= n) out[y * w + x] = 1; }
    for (let y = h - 1, last = 1e9; y >= 0; y--) { if (mid[y * w + x]) last = y; if (last - y <= n) out[y * w + x] = 1; }
  }
  return out;
}

export function holes(coverage, w, h, { under = 128, grow = 2, speck = 12 } = {}) {
  checkSize(w, h); checkLength(coverage, w * h, 'coverage');
  if (!Number.isFinite(under) || !Number.isFinite(grow) || !Number.isFinite(speck)) fail('The hole settings are not numbers.');
  const n = w * h, mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = coverage[i] < under ? 1 : 0;
  if (speck > 1) {
    const seen = new Uint8Array(n), list = new Int32Array(n);
    for (let start = 0; start < n; start++) {
      if (!mask[start] || seen[start]) continue;
      let len = 1; list[0] = start; seen[start] = 1;
      for (let k = 0; k < len; k++) {
        const i = list[k], x = i % w, y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
          const j = i + dy * w + dx;
          if (mask[j] && !seen[j]) { seen[j] = 1; list[len++] = j; }
        }
      }
      if (len < speck) for (let k = 0; k < len; k++) mask[list[k]] = 0;
    }
  }
  const grown = dilate(mask, w, h, Math.round(grow));
  let count = 0;
  for (let i = 0; i < n; i++) count += grown[i];
  return { mask: grown, share: count / n, count };
}

// ---------- depth ----------
export function depthOf(centres, cam, w, h) {
  checkSize(w, h);
  if (!centres || centres.length % 3) fail('The points of the place are not in threes.');
  const { position: p, f, r, u } = basis(cam), focal = focalOf(cam, h), depth = new Float32Array(w * h).fill(Infinity);
  // a few pixels each: wider when there are few points for the picture (the readers thin a big file)
  const rad = clamp(Math.ceil(Math.sqrt((w * h) / Math.max(1, centres.length / 3))), 1, 4);
  for (let i = 0; i < centres.length; i += 3) {
    const x = centres[i] - p[0], y = centres[i + 1] - p[1], z = centres[i + 2] - p[2];
    const d = x * f[0] + y * f[1] + z * f[2];
    if (!(d > 0.01)) continue;
    const sx = Math.floor(w / 2 + ((x * r[0] + y * r[1] + z * r[2]) / d) * focal);
    const sy = Math.floor(h / 2 - ((x * u[0] + y * u[1] + z * u[2]) / d) * focal);
    if (!(sx >= -rad && sx < w + rad && sy >= -rad && sy < h + rad)) continue;
    const y1 = Math.min(h - 1, sy + rad), x1 = Math.min(w - 1, sx + rad), x0 = Math.max(0, sx - rad);
    for (let yy = Math.max(0, sy - rad); yy <= y1; yy++) {
      for (let j = yy * w + x0, end = yy * w + x1; j <= end; j++) if (d < depth[j]) depth[j] = d;
    }
  }
  return depth;
}

// The eight directions; k and k ^ 1 are opposite.
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const REACH = 48;          // pixels of known surface read behind a rim to learn its slope
const NEARER = 1.12;       // a rim this much nearer than the surface across the hole is the thing in front
const AGREE = 1.08;
const LONG = 12;           // fewer pixels than this and a slope cannot be read

/* Works in 1 / depth, which changes evenly across the picture on any flat surface (floor, wall, table top), so continuing it in a
   straight line continues the surface. */
export function fillDepth(depth, mask, w, h) {
  checkSize(w, h); checkLength(depth, w * h, 'depth'); checkLength(mask, w * h, 'mask');
  const n = w * h, inv = new Float32Array(n);      // 0 = nothing known
  for (let i = 0; i < n; i++) if (depth[i] > 0 && depth[i] < Infinity) inv[i] = 1 / depth[i];
  const list = [];
  for (let i = 0; i < n; i++) if (mask[i]) list.push(i);
  const out = Float32Array.from(depth);
  if (!list.length) return out;

  let fallback = 0;
  {
    const seen = [];
    for (let i = 0; i < n; i += 7) if (!mask[i] && inv[i] > 0) seen.push(inv[i]);
    seen.sort((a, b) => a - b);
    fallback = seen.length ? seen[seen.length >> 1] : (inv.find((v) => v > 0) ?? 1);
  }
  /* Rows first: every move here is level, so what was hidden shows beside the thing that hid it, and floors and facing walls carry
     along a row unchanged. Then columns, then slants, each going on from what is filled already, so a floor is continued downwards
     from the part of it the rows gave. */
  const hole = new Uint8Array(n);
  for (const i of list) { hole[i] = 1; inv[i] = 0; }
  const state = { inv, hole, front: new Uint8Array(n), w, h };
  let left = list;
  for (const [dirs, sureOnly] of [[[0, 1], false], [[2, 3], true], [[4, 5, 6, 7], true], [[0, 1, 2, 3, 4, 5, 6, 7], false]]) {
    if (left.length) left = fillFrom(state, left, dirs, sureOnly);
  }
  for (const i of left) inv[i] = fallback;
  median(inv, mask, list, w, h);
  smooth(inv, mask, list, w, h, 6);
  for (const i of list) out[i] = 1 / inv[i];
  return out;
}

/* One round: each hole pixel in `list` takes the surface found along `dirs` (opposite ways in pairs). The ones that get a value
   are no longer holes; returns the others. sureOnly: only surfaces long enough for their slope to be read. */
function fillFrom({ inv, hole, front, w, h }, list, dirs, sureOnly) {
  const n = w * h, at = new Int32Array(n);
  for (let k = 0; k < list.length; k++) at[list[k]] = k;
  const known = (i) => !hole[i] && inv[i] > 0;
  // for every hole pixel and direction: the first known pixel that way, and how many steps away
  const hit = dirs.map((d) => {
    const [dx, dy] = DIRS[d], found = new Int32Array(list.length).fill(-1), steps = new Int32Array(list.length);
    const forward = dy > 0 || (dy === 0 && dx > 0);   // the neighbour in (dx, dy) must be done first
    for (let s = 0; s < list.length; s++) {
      const k = forward ? list.length - 1 - s : s, i = list[k];
      for (let t = 1, x = (i % w) + dx, y = Math.floor(i / w) + dy; x >= 0 && x < w && y >= 0 && y < h; t++, x += dx, y += dy) {
        const q = y * w + x;
        if (known(q)) { found[k] = q; steps[k] = t; break; }
        if (hole[q]) { const m = at[q]; if (found[m] >= 0) { found[k] = found[m]; steps[k] = steps[m] + t; } break; }
        // not in the hole and nothing there (a dropped speck): go on past it
      }
    }
    return { found, steps };
  });

  /* The surface at a rim pixel: its value there (a few pixels averaged, so one noisy point does not throw a streak across the hole)
     and its slope per step towards the hole. d points from the hole to the surface. A surface that does not run straight is not
     carried on with a slope. */
  const rims = DIRS.map(() => new Map());
  const rimAt = (q, d) => {
    let s = rims[d].get(q);
    if (s !== undefined) return s;
    const [dx, dy] = DIRS[d], run = [inv[q]];
    let x = q % w, y = Math.floor(q / w), last = inv[q];
    for (let k = 0; k < REACH; k++) {
      x += dx; y += dy;
      if (x < 0 || x >= w || y < 0 || y >= h) break;
      const j = y * w + x;
      if (!hole[j] && !inv[j]) continue;   // a gap between points, not the end of the surface
      if (!known(j) || Math.abs(inv[j] - last) > 0.06 * last) break;
      run.push(inv[j]); last = inv[j];
    }
    const mean = (from, m) => { let t = 0; for (let k = from; k < from + m; k++) t += run[k]; return t / m; };
    let slope = 0;
    // the longest stretch from the rim that runs straight: a floor's run often goes on up a wall
    for (let len = run.length; len >= LONG; len = (len * 3) >> 2) {
      const m = len >> 2, near = mean(0, m), far = mean(len - m, m), middle = mean((len - m) >> 1, m);
      if (Math.abs(middle - (near + far) / 2) >= 0.006 * middle) continue;
      slope = (near - far) / (len - m);
      if (Math.abs(slope) * len < 0.004 * inv[q]) slope = 0;
      break;
    }
    const m = Math.min(5, run.length);
    s = { value: mean(0, m) + (slope * (m - 1)) / 2, slope, sure: run.length >= LONG };
    rims[d].set(q, s);
    return s;
  };
  const carried = (q, d, dist) => { const s = rimAt(q, d); return clamp(s.value + s.slope * dist, inv[q] * 0.4, inv[q] * 2.5); };

  // which rim pixels belong to a thing standing in front: across the hole there is a surface clearly farther than theirs carries to
  for (let k = 0; k < list.length; k++) {
    for (let p = 0; p < dirs.length; p += 2) {
      const a = hit[p].found[k], b = hit[p + 1].found[k];
      if (a < 0 || b < 0) continue;
      const span = hit[p].steps[k] + hit[p + 1].steps[k];
      const ab = carried(a, dirs[p], span), ba = carried(b, dirs[p + 1], span);
      if (inv[a] > inv[b] * NEARER && ab > inv[b] * NEARER && ba * NEARER < inv[a]) front[a] = 1;
      else if (inv[b] > inv[a] * NEARER && ba > inv[a] * NEARER && ab * NEARER < inv[b]) front[b] = 1;
    }
  }

  const value = new Float32Array(list.length), ways = new Float64Array(16);
  for (let k = 0; k < list.length; k++) {
    let count = 0, near = 0, sum = 0, total = 0, farthest = Infinity;
    for (let p = 0; p < dirs.length; p++) {
      const q = hit[p].found[k];
      if (q < 0) continue;
      if (inv[q] < farthest) farthest = inv[q];
      if (front[q] || (sureOnly && !rimAt(q, dirs[p]).sure)) continue;
      const dist = hit[p].steps[k], v = carried(q, dirs[p], dist);
      ways[count++] = v; ways[count++] = 1 / dist;
      if (v > near) near = v;
    }
    // where two sides do not agree, the nearer one is what is seen (a floor or wall meeting another)
    for (let c = 0; c < count; c += 2) if (ways[c] * AGREE >= near) { sum += ways[c] * ways[c + 1]; total += ways[c + 1]; }
    // the last round takes what there is, even if it is only the thing in front
    value[k] = total ? sum / total : dirs.length === 8 && farthest < Infinity ? farthest : 0;
  }
  const rest = [];
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    if (value[k]) { inv[i] = value[k]; hole[i] = 0; } else rest.push(i);
  }
  return rest;
}

/* The middle value of the hole pixels around each one (every fourth pixel of a 49 x 49 square): takes the stripes and patches out.
   Rows are taken in pairs, as far above as below, so a floor that slopes down the picture keeps its own value. */
function median(values, mask, list, w, h) {
  const from = Float32Array.from(values), near = new Float32Array(13 * 13 * 2), done = new Int32Array(((w + 1) >> 1) * ((h + 1) >> 1)).fill(-1);
  for (const i of list) {
    const x = i % w, y = (i - x) / w;
    // one middle value serves a square of 2 x 2 pixels of about the same depth
    const block = (y >> 1) * ((w + 1) >> 1) + (x >> 1), same = done[block];
    if (same >= 0 && Math.abs(from[same] - from[i]) < 0.02 * from[i]) { values[i] = values[same]; continue; }
    done[block] = i;
    let count = 0;
    for (let dy = 0; dy <= 24 && dy <= y && y + dy < h; dy += 4) {
      for (let xx = Math.max(x % 4, x - 24), x1 = Math.min(w - 1, x + 24); xx <= x1; xx += 4) {
        const a = (y - dy) * w + xx, b = (y + dy) * w + xx;
        if (!mask[a] || !mask[b]) continue;
        near[count++] = from[a];
        if (dy) near[count++] = from[b];
      }
    }
    if (count) values[i] = near.subarray(0, count).sort()[count >> 1];
  }
}

// One box blur of radius r over the hole pixels only, taking in only neighbours of nearly the same depth (no streaks, no bridging).
function smooth(values, mask, list, w, h, r) {
  let from = values;
  for (const step of [1, w]) {
    const to = Float32Array.from(from);
    for (const i of list) {
      const x = i % w, y = (i - x) / w, pos = step === 1 ? x : y, len = step === 1 ? w : h, v = from[i];
      let sum = v, count = 1;
      for (let k = 1, end = Math.min(r, pos, len - 1 - pos); k <= end; k++) {
        const a = i - k * step, b = i + k * step;
        if (mask[a] && mask[b] && Math.abs(from[a] - v) < 0.06 * v && Math.abs(from[b] - v) < 0.06 * v) { sum += from[a] + from[b]; count += 2; }
      }
      to[i] = sum / count;
    }
    from = to;
  }
  values.set(from);
}

// ---------- the request, and checking the answer ----------
// The engines that can paint from the view. `free` is the router's own free photo editor; the other two spend and need the tick.
export const PAINTERS = Object.freeze({ free: 'Free photo editor (no key needed)', providers: 'My connected providers', alibaba: 'Alibaba qwen-image-2.0 (my own key)' });
export const LITE = Object.freeze([504, 284]);   // the free editor takes pictures under 512 px
// The body for /v1/media (free, providers). `lite` is the small copy the free editor works from; `chatKeys` says the person agreed that
// their chat keys may be charged for this picture, so it is only ever sent for the engine whose tick says exactly that.
export function paintBody(engine, { prompt, picture, lite }) {
  const base = { kind: 'image', prompt, images: [picture], lite: [lite], aspect: '16:9' };
  if (engine === 'free') return { ...base, freeOnly: true };
  if (engine === 'providers') return { ...base, chatKeys: true };
  fail('That engine has no body here.');
}

// Said and marked the way that worked on a real picture (31 Dec 2026): with black gaps the free editor kept them black and moved the picture;
// with bright green ones it carried the room on.
export const MARK = Object.freeze([0, 255, 0]);
export function askFor(share) {
  if (!(share >= 0 && share <= 1)) fail('The missing share is not a number from 0 to 1.');
  const much = share > 0.99 ? 'all' : `about ${Math.max(1, Math.round(share * 100))} percent`;
  return `Replace every bright green area (${much} of the photo) with the missing part of this photo. Continue what is beside it naturally into it (such as walls, windows, `
    + 'floor and furniture indoors, or ground, buildings, plants and sky outdoors), in the same light and camera view. Keep everything else exactly the same: do not move, crop, zoom or restyle it. '
    + 'No text, no people, no green left.';
}

// ---------- the picture that is sent ----------
// Small holes are closed here with the colours around them (an engine tends to leave them); big ones are marked bright green.
const BIG = 0.01;   // of the picture: seen live, the free editor left a hole of 0.4% green
export function markGaps(picture, mask, w, h) {
  checkSize(w, h); checkLength(picture, w * h * 4, 'picture'); checkLength(mask, w * h, 'mask');
  const n = w * h, big = new Uint8Array(n), seen = new Uint8Array(n), list = new Int32Array(n);
  let most = 0, mostAt = null;
  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue;
    let len = 1; list[0] = start; seen[start] = 1;
    for (let k = 0; k < len; k++) {
      const i = list[k], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && mask[j] && !seen[j]) { seen[j] = 1; list[len++] = j; }
    }
    if (len > most) { most = len; mostAt = list.slice(0, len); }
    if (len >= n * BIG) for (let k = 0; k < len; k++) big[list[k]] = 1;
  }
  if (mostAt && most < n * BIG) for (const i of mostAt) big[i] = 1;   // something is always asked for
  const smooth = carried(picture, mask, w, h), out = new Uint8ClampedArray(picture);
  for (let i = 0; i < n; i++) if (mask[i]) { for (let c = 0; c < 3; c++) out[i * 4 + c] = big[i] ? MARK[c] : smooth[i * 3 + c]; out[i * 4 + 3] = 255; }
  return { picture: out, big };
}
// The known colours carried smoothly into the holes: averages from fine to coarse, then back down.
function carried(rgba, mask, w, h) {
  const levels = [{ w, h, sum: new Float32Array(w * h * 3), count: new Float32Array(w * h) }];
  for (let i = 0; i < w * h; i++) if (!mask[i]) { for (let c = 0; c < 3; c++) levels[0].sum[i * 3 + c] = rgba[i * 4 + c]; levels[0].count[i] = 1; }
  for (let top = levels[0]; top.w > 1 || top.h > 1; top = levels.at(-1)) {
    const lw = (top.w + 1) >> 1, lh = (top.h + 1) >> 1, next = { w: lw, h: lh, sum: new Float32Array(lw * lh * 3), count: new Float32Array(lw * lh) };
    for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) { const i = y * top.w + x, j = (y >> 1) * lw + (x >> 1); next.count[j] += top.count[i]; for (let c = 0; c < 3; c++) next.sum[j * 3 + c] += top.sum[i * 3 + c]; }
    levels.push(next);
  }
  let above = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const { w: lw, h: lh, sum, count } = levels[l], value = new Float32Array(lw * lh * 3);
    for (let i = 0; i < lw * lh; i++) for (let c = 0; c < 3; c++) {
      if (count[i]) { value[i * 3 + c] = sum[i * 3 + c] / count[i]; continue; }
      if (!above) continue;
      const x = i % lw, y = (i - x) / lw, ux = clamp((x - 0.5) / 2, 0, above.w - 1), uy = clamp((y - 0.5) / 2, 0, above.h - 1);
      const x0 = Math.floor(ux), y0 = Math.floor(uy), x1 = Math.min(above.w - 1, x0 + 1), y1 = Math.min(above.h - 1, y0 + 1), fx = ux - x0, fy = uy - y0, v = (xx, yy) => above.value[(yy * above.w + xx) * 3 + c];
      value[i * 3 + c] = (v(x0, y0) * (1 - fx) + v(x1, y0) * fx) * (1 - fy) + (v(x0, y1) * (1 - fx) + v(x1, y1) * fx) * fy;
    }
    above = { w: lw, h: lh, value };
  }
  return above.value;
}

// ---------- laying the answer over the picture ----------
// Engines hand a picture back a little moved or zoomed. lineUp finds that small move on the pixels both pictures know and undoes it, so the
// check after it (`matches`, whose limit is unchanged) compares like with like. A redrawn picture cannot be moved into agreement.
// -> { picture, outside }: outside marks where the answer had nothing after the move (its edge); those pixels were not painted.
const MOST_ZOOM = 0.12, MOST_MOVE = 0.2;
function small(rgba, mask, w, h, k) {   // a k-times smaller grey picture, and which of its cells are fully known
  const W = Math.floor(w / k), H = Math.floor(h / k), grey = new Float32Array(W * H), ok = new Float32Array(W * H);
  for (let y = 0; y < H * k; y++) for (let x = 0; x < W * k; x++) {
    const i = y * w + x;
    if (mask && mask[i]) continue;
    const j = Math.floor(y / k) * W + Math.floor(x / k);
    grey[j] += rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11; ok[j]++;
  }
  for (let j = 0; j < grey.length; j++) { if (ok[j]) grey[j] /= ok[j]; ok[j] = ok[j] === k * k ? 1 : 0; }
  return { W, H, grey, ok };
}
const between = (p, x, y) => {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (!(x0 >= 0 && y0 >= 0 && x0 + 1 < p.W && y0 + 1 < p.H)) return NaN;
  const fx = x - x0, fy = y - y0, i = y0 * p.W + x0, g = p.grey;
  return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + p.W] * (1 - fx) + g[i + p.W + 1] * fx) * fy;
};
function solve(rows, right) {   // Gauss-Jordan; null when there is no one answer
  const n = right.length, m = rows.map((r, i) => [...r, right[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    if (!(Math.abs(m[p][i]) > 1e-9)) return null;
    [m[i], m[p]] = [m[p], m[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c]; }
  }
  return m.map((r, i) => r[n] / r[i]);
}
// a move is [a, b, c, d, e, f]: the answer's place for picture place (u, v) is (a u + b v + c, d u + e v + f), in half heights from the middle
const still = () => [1, 0, 0, 0, 1, 0];
function bestStart(A, B) {
  const R = A.H / 2, cx = (A.W - 1) / 2, cy = (A.H - 1) / 2;
  const cost = (z, dx, dy) => {
    const a = [], b = [];
    let sa = 0, sb = 0, sum = 0;
    for (let y = 1; y < A.H - 1; y++) for (let x = 1; x < A.W - 1; x++) {
      const j = y * A.W + x, v = A.ok[j] ? between(B, (z * (x - cx) / R + dx) * R + cx, (z * (y - cy) / R + dy) * R + cy) : NaN;
      if (Number.isNaN(v)) continue;
      a.push(A.grey[j]); b.push(v); sa += A.grey[j]; sb += v;
    }
    if (a.length < 50) return Infinity;
    for (let i = 0; i < a.length; i++) sum += Math.min(40, Math.abs(a[i] - sa / a.length - b[i] + sb / a.length));
    return sum / a.length;
  };
  let best = [cost(1, 0, 0), still()];
  for (let z = -5; z <= 5; z++) for (let y = -4; y <= 4; y++) for (let x = -5; x <= 5; x++) {
    const zoom = 1 + z * 0.02, c = cost(zoom, x * 0.03, y * 0.03);
    if (c < best[0]) best = [c, [zoom, 0, x * 0.03, 0, zoom, y * 0.03]];
  }
  return best[1];
}
function finer(A, B, start, rounds) {   // least squares on the grey values, far-off pixels counting little; brightness may differ evenly
  const R = A.H / 2, cx = (A.W - 1) / 2, cy = (A.H - 1) / 2, N = 8, q = start.slice();
  let gain = 1, bias = 0;
  for (let round = 0; round < rounds; round++) {
    const rows = Array.from({ length: N }, () => new Array(N).fill(0)), right = new Array(N).fill(0);
    for (let y = 1; y < A.H - 1; y++) for (let x = 1; x < A.W - 1; x++) {
      const j = y * A.W + x;
      if (!A.ok[j]) continue;
      const u = (x - cx) / R, v = (y - cy) / R, X = (q[0] * u + q[1] * v + q[2]) * R + cx, Y = (q[3] * u + q[4] * v + q[5]) * R + cy, b = between(B, X, Y);
      const gx = ((between(B, X + 1, Y) - between(B, X - 1, Y)) / 2) * R * gain, gy = ((between(B, X, Y + 1) - between(B, X, Y - 1)) / 2) * R * gain;
      if (Number.isNaN(b + gx + gy)) continue;
      const e = A.grey[j] - (gain * b + bias), weight = 1 / (1 + (e / 12) ** 2), slope = [gx * u, gx * v, gx, gy * u, gy * v, gy, b, 1];
      for (let r = 0; r < N; r++) { right[r] += weight * slope[r] * e; for (let c = r; c < N; c++) rows[r][c] += weight * slope[r] * slope[c]; }
    }
    for (let r = 0; r < N; r++) { rows[r][r] = rows[r][r] * 1.0001 + 1e-6; for (let c = 0; c < r; c++) rows[r][c] = rows[c][r]; }
    const step = solve(rows, right);
    if (!step || !step.every(Number.isFinite)) return start;
    for (let i = 0; i < 6; i++) q[i] += step[i];
    gain += step[6]; bias += step[7];
    if (Math.max(...step.slice(0, 6).map(Math.abs)) < 1e-5) break;
  }
  return q;
}
export function lineUp(sent, answer, mask, w, h) {
  checkPictures(sent, answer, mask, w, h);
  let move = still();
  for (const [k, rounds] of [[16, 0], [8, 12], [4, 12], [2, 6]]) {
    if (Math.min(w, h) / k < 16) continue;
    const A = small(sent, mask, w, h, k), B = small(answer, null, w, h, k);
    move = rounds ? finer(A, B, move, rounds) : bestStart(A, B);
  }
  const far = still().some((v, i) => Math.abs(move[i] - v) > (i === 2 || i === 5 ? MOST_MOVE : MOST_ZOOM));
  if (far) move = still();   // not a small move: leave it to the check to refuse
  const picture = new Uint8ClampedArray(w * h * 4), outside = new Uint8Array(w * h), R = h / 2, cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x - cx) / R, v = (y - cy) / R, o = y * w + x;
    let X = (move[0] * u + move[1] * v + move[2]) * R + cx, Y = (move[3] * u + move[4] * v + move[5]) * R + cy;
    if (X < -1 || Y < -1 || X > w || Y > h) outside[o] = 1;
    X = clamp(X, 0, w - 1); Y = clamp(Y, 0, h - 1);
    const x0 = Math.min(w - 2, Math.floor(X)), y0 = Math.min(h - 2, Math.floor(Y)), fx = X - x0, fy = Y - y0, i = (y0 * w + x0) * 4;
    for (let c = 0; c < 3; c++) picture[o * 4 + c] = (answer[i + c] * (1 - fx) + answer[i + 4 + c] * fx) * (1 - fy) + (answer[i + w * 4 + c] * (1 - fx) + answer[i + w * 4 + 4 + c] * fx) * fy;
    picture[o * 4 + 3] = 255;
  }
  return { picture, outside, move };
}
// Which gap pixels were not painted: outside the answer, or still the green mark. They stay gaps; nothing is made up for them.
export function unpainted(answer, outside, mask, w, h) {
  checkSize(w, h); checkLength(answer, w * h * 4, 'answer picture'); checkLength(outside, w * h, 'edge'); checkLength(mask, w * h, 'mask');
  const green = new Uint8Array(w * h);   // the mark, also a dulled one; a leaf is darker or less pure
  for (let i = 0; i < w * h; i++) { const a = i * 4, r = answer[a], g = answer[a + 1], b = answer[a + 2]; if (mask[i] && g > 130 && g - Math.max(r, b) > 90) green[i] = 1; }
  const near = dilate(green, w, h, 6), left = new Uint8Array(w * h);
  let count = 0, all = 0;
  for (let i = 0; i < w * h; i++) if (mask[i]) { all++; if (outside[i] || near[i]) { left[i] = 1; count++; } }
  return { left, share: all ? count / all : 0 };
}

// lineUp moves the answer, so a strip a few pixels wide can be left unpainted along the picture's outer edge. A run of unpainted pixels (`left`,
// which holds only places where the view was missing) that starts at an edge and is at most `part` of that side is closed with the colour of the
// painted pixel next to it: row by row from the left and right, then column by column from the top and bottom (which also closes the corners).
// Anything longer is a real gap and stays. -> { picture, left } (copies)
export const EDGE_PART = 0.015;
export function closeEdges(picture, left, w, h, part = EDGE_PART) {
  checkSize(w, h); checkLength(picture, w * h * 4, 'painted picture'); checkLength(left, w * h, 'left gaps');
  const out = new Uint8ClampedArray(picture), rest = Uint8Array.from(left);
  const close = (start, step, side) => {   // one line of pixels, read from an edge inwards
    const most = Math.floor(side * part);
    let n = 0;
    while (n <= most && n < side && rest[start + n * step]) n++;
    if (!n || n > most) return;
    const from = (start + n * step) * 4;
    for (let k = 0; k < n; k++) { const i = start + k * step; for (let c = 0; c < 4; c++) out[i * 4 + c] = out[from + c]; rest[i] = 0; }
  };
  for (let y = 0; y < h; y++) { close(y * w, 1, w); close(y * w + w - 1, -1, w); }
  for (let x = 0; x < w; x++) { close(x, w, h); close((h - 1) * w + x, -w, h); }
  return { picture: out, left: rest };
}

const checkPictures = (a, b, mask, w, h) => {
  checkSize(w, h); checkLength(a, w * h * 4, 'sent picture'); checkLength(b, w * h * 4, 'answer picture'); checkLength(mask, w * h, 'mask');
};

export function matches(sent, answer, mask, w, h) {
  checkPictures(sent, answer, mask, w, h);
  const known = [];
  for (let i = 0; i < w * h; i++) if (!mask[i]) known.push(i);
  if (known.length < Math.min(64, w * h)) return { ok: false, shift: [0, 0], difference: 255 };   // nothing to compare with
  const take = (count) => {
    const every = Math.max(1, known.length / count), out = [];
    for (let k = 0; k < known.length; k += every) out.push(known[Math.floor(k)]);
    return out;
  };
  // the mean difference of the known pixels at one shift, after the overall change of brightness and colour is taken away
  const score = (sample, dx, dy) => {
    let m0 = 0, m1 = 0, m2 = 0, count = 0;
    const used = [];
    for (const i of sample) {
      const x = (i % w) + dx, y = Math.floor(i / w) + dy;
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      const a = i * 4, b = (y * w + x) * 4;
      m0 += answer[b] - sent[a]; m1 += answer[b + 1] - sent[a + 1]; m2 += answer[b + 2] - sent[a + 2];
      used.push(a, b); count++;
    }
    if (count < sample.length / 2) return Infinity;
    m0 = clamp(m0 / count, -30, 30); m1 = clamp(m1 / count, -30, 30); m2 = clamp(m2 / count, -30, 30);
    let sum = 0;
    for (let k = 0; k < used.length; k += 2) {
      const a = used[k], b = used[k + 1];
      sum += Math.abs(answer[b] - sent[a] - m0) + Math.abs(answer[b + 1] - sent[a + 1] - m1) + Math.abs(answer[b + 2] - sent[a + 2] - m2);
    }
    return sum / (count * 3);
  };
  const most = Math.floor(w * 0.02), coarse = take(700), fine = take(5000);
  const near = [];
  for (let dy = -most; dy <= most; dy++) for (let dx = -most; dx <= most; dx++) near.push([score(coarse, dx, dy) + (Math.abs(dx) + Math.abs(dy)) * 1e-3, dx, dy]);
  near.sort((a, b) => a[0] - b[0]);
  let best = { difference: Infinity, shift: [0, 0], rank: Infinity };
  for (const [, dx, dy] of near.slice(0, 12).concat([[0, 0, 0]])) {
    const d = score(fine, dx, dy), rank = d + (Math.abs(dx) + Math.abs(dy)) * 1e-3;
    if (rank < best.rank) best = { difference: d, shift: [dx, dy], rank };
  }
  const difference = Number.isFinite(best.difference) ? best.difference : 255;
  return { ok: difference <= MATCH_LIMIT, shift: best.shift, difference };
}
const MATCH_LIMIT = 18;   // of 255: resaved and slightly softened answers stay well under; a redrawn picture does not

export function blend(sent, answer, mask, shift, w, h) {
  checkPictures(sent, answer, mask, w, h);
  if (!shift || !Number.isInteger(shift[0]) || !Number.isInteger(shift[1])) fail('The shift is not two whole numbers.');
  const n = w * h, [dx, dy] = shift;
  const from = (i) => (clamp(Math.floor(i / w) + dy, 0, h - 1) * w + clamp((i % w) + dx, 0, w - 1)) * 4;
  // how far the answer is off on the known pixels beside the holes, carried smoothly into them (coarse to fine averages)
  const beside = dilate(mask, w, h, 8);
  const levels = [{ w, h, sum: new Float32Array(n * 3), count: new Float32Array(n) }];
  for (let i = 0; i < n; i++) {
    if (mask[i] || !beside[i]) continue;
    const x = (i % w) + dx, y = Math.floor(i / w) + dy;
    if (x < 0 || x >= w || y < 0 || y >= h) continue;
    const b = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) levels[0].sum[i * 3 + c] = clamp(sent[i * 4 + c] - answer[b + c], -40, 40);
    levels[0].count[i] = 1;
  }
  for (let top = levels[0]; top.w > 1 || top.h > 1; top = levels.at(-1)) {
    const lw = (top.w + 1) >> 1, lh = (top.h + 1) >> 1;
    const next = { w: lw, h: lh, sum: new Float32Array(lw * lh * 3), count: new Float32Array(lw * lh) };
    for (let y = 0; y < top.h; y++) for (let x = 0; x < top.w; x++) {
      const i = y * top.w + x, j = (y >> 1) * lw + (x >> 1);
      next.count[j] += top.count[i];
      for (let c = 0; c < 3; c++) next.sum[j * 3 + c] += top.sum[i * 3 + c];
    }
    levels.push(next);
  }
  let above = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const { w: lw, h: lh, sum, count } = levels[l], value = new Float32Array(lw * lh * 3);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const i = y * lw + x, a = Math.min(1, count[i] / 2);
      let x0 = 0, x1 = 0, y0 = 0, y1 = 0, fx = 0, fy = 0;
      if (above) {
        const ux = clamp((x - 0.5) / 2, 0, above.w - 1), uy = clamp((y - 0.5) / 2, 0, above.h - 1);
        x0 = Math.floor(ux); y0 = Math.floor(uy); x1 = Math.min(above.w - 1, x0 + 1); y1 = Math.min(above.h - 1, y0 + 1); fx = ux - x0; fy = uy - y0;
      }
      for (let c = 0; c < 3; c++) {
        let v = 0;
        if (above) {
          const s = above.value, aw = above.w;
          v = (s[(y0 * aw + x0) * 3 + c] * (1 - fx) + s[(y0 * aw + x1) * 3 + c] * fx) * (1 - fy)
            + (s[(y1 * aw + x0) * 3 + c] * (1 - fx) + s[(y1 * aw + x1) * 3 + c] * fx) * fy;
        }
        value[i * 3 + c] = count[i] ? v * (1 - a) + (sum[i * 3 + c] / count[i]) * a : v;
      }
    }
    above = { w: lw, h: lh, value };
  }
  const out = new Uint8ClampedArray(sent);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const b = from(i);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = answer[b + c] + above.value[i * 3 + c];
    out[i * 4 + 3] = 255;
  }
  return out;
}

// ---------- new splats ----------
/* The picture was taken from the middle of the file's space, looking towards -z. Whatever was seen from there is nearer than
   anything hidden, so a new splat is never allowed in front of the old ones as seen from that spot: it is pushed back along that
   line of sight until it is just behind them. Returns a function (x, y, z) -> how much to stretch the point from the middle. */
function behindPicture(centres) {
  if (!centres || centres.length % 3) fail('The points of the place are not in threes.');
  const CELL = 1 / 640, LIMIT = 2.5, side = Math.round((2 * LIMIT) / CELL), nearest = new Float32Array(side * side).fill(Infinity);
  const rad = clamp(Math.ceil(Math.sqrt(900_000 / Math.max(1, centres.length / 3)) / 2), 1, 3);
  const cell = (v) => Math.floor((v + LIMIT) / CELL);
  for (let i = 0; i < centres.length; i += 3) {
    const d = -centres[i + 2];
    if (!(d > 0.01)) continue;
    const cx = cell(centres[i] / d), cy = cell(centres[i + 1] / d);
    if (!(cx >= rad && cx < side - rad && cy >= rad && cy < side - rad)) continue;
    for (let y = cy - rad; y <= cy + rad; y++) for (let j = y * side + cx - rad, end = j + 2 * rad; j <= end; j++) if (d < nearest[j]) nearest[j] = d;
  }
  return (x, y, z) => {
    const d = -z;
    if (!(d > 0)) return 1;
    const cx = cell(x / d), cy = cell(y / d);
    if (!(cx >= 0 && cx < side && cy >= 0 && cy < side)) return 1;
    const least = nearest[cy * side + cx] * 1.02;
    return least < Infinity && d < least ? least / d : 1;
  };
}

export function newSplats({ rgba, mask, depth, cam, w, h, behind } = {}) {
  checkSize(w, h); checkLength(rgba, w * h * 4, 'painted picture'); checkLength(mask, w * h, 'mask'); checkLength(depth, w * h, 'depth');
  const { position: p, f, r, u } = basis(cam), focal = focalOf(cam, h);
  const push = behind ? behindPicture(behind) : null;
  let most = 0;
  for (let i = 0; i < w * h; i++) most += mask[i] ? 1 : 0;
  const centres = new Float32Array(most * 3), colours = new Uint8Array(most * 3), sizes = new Float32Array(most);
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const z = depth[i];
    if (!(z > 0 && z < Infinity)) fail('A missing pixel has no depth.');
    const x = i % w, y = (i - x) / w, a = ((x + 0.5 - w / 2) / focal) * z, b = ((h / 2 - y - 0.5) / focal) * z;
    let px = p[0] + f[0] * z + r[0] * a + u[0] * b, py = p[1] + f[1] * z + r[1] * a + u[1] * b, pz = p[2] + f[2] * z + r[2] * a + u[2] * b;
    let size = (z / focal) * 0.7;
    const k = push ? push(px, py, pz) : 1;
    if (k !== 1) { px *= k; py *= k; pz *= k; size *= k; }
    centres[count * 3] = px; centres[count * 3 + 1] = py; centres[count * 3 + 2] = pz;
    colours[count * 3] = rgba[i * 4]; colours[count * 3 + 1] = rgba[i * 4 + 1]; colours[count * 3 + 2] = rgba[i * 4 + 2];
    sizes[count++] = size;
  }
  return { centres, colours, sizes, count };
}

// ---------- adding them to the file ----------
const checkSplats = (s) => {
  const n = s?.count;
  if (!Number.isInteger(n) || n < 0 || !(s.centres?.length >= n * 3) || !(s.colours?.length >= n * 3) || !(s.sizes?.length >= n)) fail('The new splats are incomplete.');
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(s.centres[i * 3]) || !Number.isFinite(s.centres[i * 3 + 1]) || !Number.isFinite(s.centres[i * 3 + 2]) || !(s.sizes[i] > 0 && s.sizes[i] < Infinity)) {
      fail('A new splat has a position or size that is not a number.');
    }
  }
  return n;
};
const checkRoom = (total) => {
  if (total > MAX_POINTS) fail(`The place would have ${total.toLocaleString('en-US')} points; the limit is ${MAX_POINTS.toLocaleString('en-US')}.`);
};

const PLY_TYPES = {
  float: [4, 'setFloat32'], float32: [4, 'setFloat32'], double: [8, 'setFloat64'], float64: [8, 'setFloat64'], uchar: [1, 'setUint8'], uint8: [1, 'setUint8'],
  char: [1, 'setInt8'], int8: [1, 'setInt8'], short: [2, 'setInt16'], int16: [2, 'setInt16'], ushort: [2, 'setUint16'], uint16: [2, 'setUint16'],
  int: [4, 'setInt32'], int32: [4, 'setInt32'], uint: [4, 'setUint32'], uint32: [4, 'setUint32'],
};

export function addToPly(plyBytes, splats) {
  const added = checkSplats(splats), broken = 'This .ply cannot be added to.';
  let head = '';
  for (let i = 0; i < Math.min(plyBytes?.length ?? 0, 65536) && !head.endsWith('end_header\n'); i++) head += String.fromCharCode(plyBytes[i]);
  if (!head.startsWith('ply') || !head.endsWith('end_header\n') || !/^format binary_little_endian 1\.0\r?$/m.test(head)) fail(broken);
  const elements = [...head.matchAll(/^element (\S+) (\d+)\r?$/gm)];
  if (elements[0]?.[1] !== 'vertex') fail(broken);
  const count = Number(elements[0][2]), vertex = head.slice(elements[0].index, elements[1]?.index ?? head.length);
  const fields = [];
  let stride = 0;
  for (const [, type, name] of vertex.matchAll(/^property (\S+) (\S+)\r?$/gm)) {
    if (!PLY_TYPES[type] || type === 'list') fail(broken);
    fields.push([name, stride, PLY_TYPES[type][1]]); stride += PLY_TYPES[type][0];
  }
  for (const name of ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0']) {
    if (!fields.some((f) => f[0] === name)) fail(broken);
  }
  const end = head.length + count * stride;
  if (plyBytes.length < end) fail('The .ply file is cut off.');
  checkRoom(count + added);
  const line = elements[0][0];
  const newHead = new TextEncoder().encode(head.slice(0, elements[0].index) + line.replace(/\d+(\r?)$/, `${count + added}$1`) + head.slice(elements[0].index + line.length));
  const out = new Uint8Array(newHead.length + plyBytes.length - head.length + added * stride);
  out.set(newHead);
  out.set(plyBytes.subarray(head.length, end), newHead.length);
  const start = newHead.length + count * stride;
  out.set(plyBytes.subarray(end), start + added * stride);     // anything after the points stays after them
  const dv = new DataView(out.buffer), opacity = Math.log(OPACITY / (1 - OPACITY));
  const { centres, colours, sizes } = splats;
  for (const [name, offset, set] of fields) {
    const axis = 'xyz'.indexOf(name), dc = /^f_dc_([012])$/.exec(name), scale = /^scale_[012]$/.test(name);
    for (let i = 0; i < added; i++) {
      const v = axis >= 0 && name.length === 1 ? centres[i * 3 + axis] : dc ? (colours[i * 3 + Number(dc[1])] / 255 - 0.5) / SH_C0
        : name === 'opacity' ? opacity : scale ? Math.log(Math.max(sizes[i], 1e-5)) : name === 'rot_0' ? 1 : 0;
      dv[set](start + i * stride + offset, v, true);
    }
  }
  return out;
}

export function addToSpz(raw, splats) {
  const added = checkSplats(splats);
  if (!(raw instanceof Uint8Array)) fail('The .spz bytes are not here.');
  const { count, dim, fraction, at } = readSpz(raw), total = count + added;
  checkRoom(total);
  const sh = dim * 3, out = new Uint8Array(raw.length + added * (19 + sh));
  out.set(raw.subarray(0, 16));
  new DataView(out.buffer).setUint32(8, total, true);
  // the file holds one block per property, so every block is followed by its new entries
  const blocks = [[at.positions, 9], [at.alphas, 1], [at.colours, 3], [at.scales, 3], [at.turns, 3], [at.sh, sh]];
  const starts = [];
  let o = 16;
  for (const [from, each] of blocks) {
    out.set(raw.subarray(from, from + count * each), o);
    starts.push(o + count * each);
    o += total * each;
  }
  out.set(raw.subarray(at.sh + count * sh), o);
  const [pos, alpha, colour, scale, turn, rest] = starts, unitsPerMetre = 2 ** fraction, { centres, colours, sizes } = splats;
  const byte = (v) => clamp(Math.floor(v + 0.5), 0, 255);
  out.fill(byte(OPACITY * 255), alpha, alpha + added);
  out.fill(byte(127.5), turn, turn + added * 3);      // no turn
  out.fill(128, rest, rest + added * sh);             // no change of colour with the angle
  for (let i = 0; i < added * 3; i++) {
    const v = clamp(Math.round(centres[i] * unitsPerMetre), -0x800000, 0x7fffff);
    out[pos + i * 3] = v & 255; out[pos + i * 3 + 1] = (v >> 8) & 255; out[pos + i * 3 + 2] = (v >> 16) & 255;
    out[colour + i] = byte(((colours[i] / 255 - 0.5) / SH_C0) * (SPZ_COLOUR * 255) + 127.5);
    out[scale + i] = byte((Math.log(Math.max(sizes[Math.floor(i / 3)], 1e-5)) + 10) * 16);
  }
  return out;
}
