import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/stepin.mjs';
import { MAX_POINTS } from '../src/splatlayer.mjs';
import { readSpz, spzToPly, zip } from '../src/splatsave.mjs';
import { readSplatCentres } from '../src/meshmaker.mjs';

// ---------- a made-up room, seen the way a picture sees it: a wall, a floor and a box standing in front, one splat per pixel ----------
const WALL = -6, FLOOR = -1.5, BOX = { min: [-0.45, -1.5, -3.2], max: [0.45, -0.1, -2.7] };
const FOV = 50, UP = [0, 1, 0];
const START = { position: [0, 0, 0], target: [0, -0.2, -5], fov: FOV, up: UP };

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => a.map((v) => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function rays(cam, w, h) {
  const f = norm(sub(cam.target, cam.position)), r = norm(cross(f, cam.up)), u = cross(r, f), focal = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
  return { f, r, u, focal, ray: (x, y) => f.map((v, k) => v + (r[k] * (x + 0.5 - w / 2)) / focal + (u[k] * (h / 2 - y - 0.5)) / focal) };   // z along the view = 1
}
// what a ray meets first: { z, what }
function cast(o, d, withBox = true) {
  let best = { z: Infinity, what: 'nothing' };
  const take = (z, what) => { if (z > 0.01 && z < best.z) best = { z, what }; };
  if (d[2] < 0) take((WALL - o[2]) / d[2], 'wall');
  if (d[1] < 0) take((FLOOR - o[1]) / d[1], 'floor');
  let lo = -Infinity, hi = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = (BOX.min[k] - o[k]) / d[k], b = (BOX.max[k] - o[k]) / d[k];
    lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  }
  if (withBox && lo <= hi) take(lo, 'box');
  return best;
}
const COLOUR = { wall: [190, 170, 140], floor: [90, 110, 70], box: [200, 40, 40] };
function room(w = 480, h = 300, withBox = true) {
  const cam = { ...START, target: [0, 0, -5] }, { ray, focal } = rays(cam, w, h);   // the picture itself: from the middle, towards -z
  const centres = [], colours = [], sizes = [];
  // twice the pixels of the view the tests draw, as the real files have
  for (let y = -0.25; y < h - 0.5; y += 0.5) for (let x = -0.25; x < w - 0.5; x += 0.5) {
    const d = ray(x, y), hit = cast(cam.position, d, withBox);
    if (hit.what === 'nothing') continue;
    centres.push(...d.map((v) => v * hit.z));
    const shade = ((Math.floor(x / 8) + Math.floor(y / 8)) & 1) * 24;
    colours.push(...COLOUR[hit.what].map((v) => v + shade));
    sizes.push((hit.z / focal / 2) * 0.7);
  }
  return { centres: Float32Array.from(centres), colours: Uint8Array.from(colours), sizes: Float32Array.from(sizes), count: sizes.length };
}
// a tiny drawer: every splat is an opaque 2 x 2 dot, nearest wins
function draw(splats, cam, w, h, background) {
  const { f, r, u, focal } = rays(cam, w, h), rgba = new Uint8ClampedArray(w * h * 4).fill(background), depth = new Float32Array(w * h).fill(Infinity);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const { centres: c } = splats;
  for (let i = 0; i < splats.count; i++) {
    const p = [c[i * 3] - cam.position[0], c[i * 3 + 1] - cam.position[1], c[i * 3 + 2] - cam.position[2]], z = dot(p, f);
    if (!(z > 0.01)) continue;
    const sx = Math.round(w / 2 + (dot(p, r) / z) * focal) - 1, sy = Math.round(h / 2 - (dot(p, u) / z) * focal) - 1;
    for (let y = sy; y < sy + 2; y++) for (let x = sx; x < sx + 2; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h || !(z < depth[y * w + x])) continue;
      depth[y * w + x] = z;
      for (let k = 0; k < 3; k++) rgba[(y * w + x) * 4 + k] = splats.colours[i * 3 + k];
    }
  }
  return rgba;
}
const join = (a, b) => ({
  centres: Float32Array.from([...a.centres].concat([...b.centres.subarray(0, b.count * 3)])), colours: Uint8Array.from([...a.colours].concat([...b.colours.subarray(0, b.count * 3)])),
  sizes: Float32Array.from([...a.sizes].concat([...b.sizes.subarray(0, b.count)])), count: a.count + b.count,
});
function stepIn(place, move, w = 480, h = 300) {
  const cam = { ...S.moveCamera(START, move, 2.7), fov: FOV, up: UP };
  const black = draw(place, cam, w, h, 0), white = draw(place, cam, w, h, 255);
  const hole = S.holes(S.seeThrough(black, white), w, h);
  const depth = S.fillDepth(S.depthOf(place.centres, cam, w, h), hole.mask, w, h);
  const painted = Uint8ClampedArray.from(black);
  for (let i = 0; i < w * h; i++) if (hole.mask[i]) painted.set([10, 200, 250, 255], i * 4);   // a stand-in for the painter
  const added = S.newSplats({ rgba: painted, mask: hole.mask, depth, cam, w, h, behind: place.centres });
  return { cam, black, hole, depth, painted, added, w, h };
}

test('the six moves: walking keeps the eye height, the step follows the nearest things, turns are 20 degrees', () => {
  assert.deepEqual(S.MOVES.map((m) => m.id), ['forward', 'back', 'left', 'right', 'turn-left', 'turn-right']);
  for (const m of S.MOVES) { const words = m.tip.split(' ').length; assert.ok(words >= 3 && words <= 20 && m.tip !== m.label); }
  const cam = { position: [0, 0, 0], target: [0, -1, -5] };
  assert.deepEqual(S.moveCamera(cam, 'forward', 2), { position: [0, 0, -0.5], target: [0, -1, -5.5] });
  assert.equal(S.moveCamera(cam, 'back', 2).position[2], 0.5);
  assert.equal(S.moveCamera(cam, 'left', 2).position[0], -0.5);
  assert.equal(S.moveCamera(cam, 'right', 2).position[0], 0.5);
  assert.equal(S.moveCamera(cam, 'right', 0.1).position[0], 0.2);
  assert.equal(S.moveCamera(cam, 'right', 100).position[0], 1.5);
  const l = S.moveCamera(cam, 'turn-left', 2), r = S.moveCamera(cam, 'turn-right', 2);
  assert.ok(l.target[0] < 0 && r.target[0] > 0);
  assert.ok(Math.abs(Math.atan2(-l.target[0], -l.target[2]) - (20 * Math.PI) / 180) < 1e-9);
  assert.deepEqual(l.position, [0, 0, 0]);
  assert.throws(() => S.moveCamera(cam, 'up', 2), /six moves/);
  assert.throws(() => S.moveCamera(cam, 'left', NaN), /distance/);
  assert.throws(() => S.moveCamera({ position: [0, NaN, 0], target: [0, 0, -1] }, 'left', 1), /three numbers/);
});

test('see-through and holes: coverage from two drawings, specks dropped, rims grown', () => {
  const black = Uint8ClampedArray.of(0, 0, 0, 255, 100, 100, 100, 255, 50, 60, 70, 255), white = Uint8ClampedArray.of(255, 255, 255, 255, 227, 227, 227, 255, 50, 60, 70, 255);
  assert.deepEqual([...S.seeThrough(black, white)], [0, 128, 255]);
  const w = 20, h = 20, full = new Uint8Array(w * h).fill(255);
  assert.equal(S.holes(full, w, h).count, 0);
  assert.equal(S.holes(new Uint8Array(w * h), w, h).count, w * h);
  const one = Uint8Array.from(full); one[210] = 0;
  assert.equal(S.holes(one, w, h).count, 0);                                // a speck
  assert.equal(S.holes(one, w, h, { speck: 1, grow: 0 }).count, 1);
  assert.equal(S.holes(one, w, h, { speck: 1 }).count, 25);
  assert.equal(S.holes(one, w, h, { speck: 1 }).share, 25 / 400);
  assert.throws(() => S.holes(full, 21, 20), /does not match/);
  assert.throws(() => S.holes(full, NaN, 20), /width and height/);
  assert.throws(() => S.seeThrough(black, white.subarray(4)), /same size/);
});

function onPlanes(place, move, withBox) {
  const { cam, hole, depth, w, h } = stepIn(place, move);
  assert.ok(hole.count > 500, `${move} opens a hole`);
  const { ray } = rays(cam, w, h), off = { wall: [], floor: [] };
  for (let i = 0; i < w * h; i++) {
    if (!hole.mask[i]) continue;
    assert.ok(depth[i] > 0 && depth[i] < Infinity);
    const truth = cast(cam.position, ray(i % w, Math.floor(i / w)), withBox);
    if (off[truth.what]) off[truth.what].push(Math.abs(depth[i] - truth.z) / truth.z);
  }
  for (const what of ['wall', 'floor']) {
    const list = off[what];
    if (list.length < 100) continue;
    const good = list.filter((v) => v <= 0.05).length / list.length;
    console.log(`${move}: ${list.length} painted ${what} pixels, ${(good * 100).toFixed(1)}% within 5%`);
    assert.ok(good >= 0.95, `${move}: ${what} ${good}`);
  }
  assert.ok(off.wall.length + off.floor.length > 300);
}

test('fill depth: painted wall lands on the wall, painted floor on the floor, never on the box in front', () => {
  const place = room();
  for (const move of ['left', 'right', 'back']) onPlanes(place, move, true);
});

// Known limit, not tested: after a turn, a near thing cut by the edge of the picture is carried on sideways past that edge.
test('fill depth: after a turn, the floor and the wall go on past the edge of the picture', () => {
  const place = room(480, 300, false);
  for (const move of ['turn-left', 'turn-right']) onPlanes(place, move, false);
});

test('fill depth: empty, full and one-pixel masks', () => {
  const w = 30, h = 20, depth = new Float32Array(w * h).fill(4), mask = new Uint8Array(w * h);
  assert.deepEqual(S.fillDepth(depth, mask, w, h), depth);
  mask[315] = 1; depth[315] = Infinity;
  assert.ok(Math.abs(S.fillDepth(depth, mask, w, h)[315] - 4) < 1e-5);
  assert.ok(S.fillDepth(depth, new Uint8Array(w * h).fill(1), w, h).every(Number.isFinite));
  assert.ok(S.fillDepth(new Float32Array(w * h).fill(Infinity), new Uint8Array(w * h).fill(1), w, h).every(Number.isFinite));
  assert.throws(() => S.fillDepth(depth, mask.subarray(1), w, h), /does not match/);
});

test('nothing added shows in front from the picture spot, and the holes close from the new spot', () => {
  const place = room(), w = 480, h = 300;
  for (const move of ['left', 'back']) {
    const step = stepIn(place, move), both = join(place, step.added);
    const before = draw(place, START, w, h, 0), after = draw(both, START, w, h, 0), whole = draw(place, START, w, h, 255);
    let sum = 0, n = 0;
    for (let i = 0; i < w * h; i++) {
      if (before[i * 4] !== whole[i * 4] || before[i * 4 + 1] !== whole[i * 4 + 1]) continue;   // only what was whole there
      for (let k = 0; k < 3; k++) sum += Math.abs(after[i * 4 + k] - before[i * 4 + k]);
      n += 3;
    }
    console.log(`${move}: mean change at the picture spot ${(sum / n).toFixed(3)} of 255`);
    assert.ok(n > w * h && sum / n < 1);
    const gaps = (p) => S.holes(S.seeThrough(draw(p, step.cam, w, h, 0), draw(p, step.cam, w, h, 255)), w, h).count;
    assert.ok(gaps(both) < gaps(place) * 0.05, `${move}: ${gaps(both)} of ${gaps(place)}`);
  }
});

test('new splats: one per missing pixel, where the camera sees it, and pushed behind what the picture showed', () => {
  const w = 40, h = 30, cam = { position: [0.5, 0, 0], target: [0.5, 0, -5], fov: 60, up: UP };
  const mask = new Uint8Array(w * h), depth = new Float32Array(w * h).fill(2), rgba = new Uint8ClampedArray(w * h * 4).fill(77);
  mask[15 * w + 20] = 1;
  const s = S.newSplats({ rgba, mask, depth, cam, w, h }), focal = 15 / Math.tan(Math.PI / 6);
  assert.equal(s.count, 1);
  assert.ok(Math.abs(s.centres[0] - (0.5 + (0.5 / focal) * 2)) < 1e-6 && Math.abs(s.centres[2] + 2) < 1e-6);
  assert.ok(Math.abs(s.sizes[0] - (2 / focal) * 0.7) < 1e-6);
  assert.deepEqual([...s.colours], [77, 77, 77]);
  // the picture saw something 4 m away along that line of sight, so 2 m is not allowed
  const line = [s.centres[0] * 2, s.centres[1] * 2, -4];
  const guarded = S.newSplats({ rgba, mask, depth, cam, w, h, behind: Float32Array.from(line) });
  assert.ok(guarded.centres[2] < -4 && guarded.centres[2] > -4.2);
  assert.throws(() => S.newSplats({ rgba, mask, depth: depth.map(() => NaN), cam, w, h }), /no depth/);
  assert.throws(() => S.newSplats({ rgba: rgba.subarray(4), mask, depth, cam, w, h }), /does not match/);
  assert.throws(() => S.newSplats({ rgba, mask, depth, cam: { ...cam, fov: NaN }, w, h }), /angle of view/);
  assert.equal(S.newSplats({ rgba, mask: new Uint8Array(w * h), depth, cam, w, h }).count, 0);
});

// a picture with shapes of many sizes; `seed` makes a different one
function picture(w, h, seed = 1) {
  const out = new Uint8ClampedArray(w * h * 4);
  const hash = (a, b, c) => { let v = (a * 374761393 + b * 668265263 + c * 2147483647 + seed * 1274126177) | 0; v = Math.imul(v ^ (v >>> 13), 1103515245); return (v >>> 16) & 255; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
    out[(y * w + x) * 4 + c] = c === 3 ? 255 : 40 + hash(x >> 5, y >> 5, c) * 0.4 + hash(x >> 3, y >> 3, c) * 0.25 + hash(x >> 1, y >> 1, c) * 0.1;
  }
  return out;
}
const moved = (img, w, h, dx, dy, add = 0) => {
  const out = new Uint8ClampedArray(img.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const to = (y * w + x) * 4, from = (Math.min(h - 1, Math.max(0, y - dy)) * w + Math.min(w - 1, Math.max(0, x - dx))) * 4;
    for (let c = 0; c < 3; c++) out[to + c] = img[from + c] + add;
    out[to + 3] = 255;
  }
  return out;
};

test('matches: finds a shift and a change of brightness, refuses a redrawn picture', () => {
  const w = 400, h = 240, sent = picture(w, h), mask = new Uint8Array(w * h);
  for (let y = 60; y < 160; y++) for (let x = 100; x < 180; x++) { mask[y * w + x] = 1; sent.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3); }
  const same = S.matches(sent, sent, mask, w, h);
  assert.deepEqual([same.ok, same.shift, same.difference], [true, [0, 0], 0]);
  const shifted = S.matches(sent, moved(sent, w, h, 5, -3, 12), mask, w, h);
  assert.deepEqual([shifted.ok, shifted.shift], [true, [5, -3]]);
  assert.ok(shifted.difference < 1);
  const redrawn = S.matches(sent, picture(w, h, 9), mask, w, h);
  assert.equal(redrawn.ok, false);
  assert.ok(redrawn.difference > 18);
  assert.equal(S.matches(sent, sent, new Uint8Array(w * h).fill(1), w, h).ok, false);
  assert.throws(() => S.matches(sent, sent.subarray(4), mask, w, h), /does not match/);
});

test('blend: real pixels stay byte for byte, painted ones are shifted back and matched in colour to the rim', () => {
  const w = 200, h = 120, sent = picture(w, h), truth = Uint8ClampedArray.from(sent), mask = new Uint8Array(w * h);
  for (let y = 40; y < 80; y++) for (let x = 70; x < 120; x++) { mask[y * w + x] = 1; sent.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3); }
  const out = S.blend(sent, moved(truth, w, h, 3, 2, 15), mask, [3, 2], w, h);
  let off = 0;
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 4; c++) {
      if (!mask[i]) assert.equal(out[i * 4 + c], sent[i * 4 + c]);
      else off = Math.max(off, Math.abs(out[i * 4 + c] - truth[i * 4 + c]));
    }
  }
  assert.ok(off <= 1, `painted pixels are ${off} off`);
  assert.deepEqual(S.blend(sent, truth, new Uint8Array(w * h), [0, 0], w, h), sent);
  assert.doesNotThrow(() => S.blend(sent, truth, new Uint8Array(w * h).fill(1), [0, 0], w, h));
  assert.throws(() => S.blend(sent, truth, mask, [NaN, 0], w, h), /shift/);
});

test('the request says what is missing and what not to do', () => {
  assert.match(S.askFor(0.12), /green area \(about 12 percent/);
  assert.match(S.askFor(0.12), /Continue[\s\S]*Keep everything else exactly the same[\s\S]*No text, no people/);
  assert.throws(() => S.askFor(NaN), /share/);
});
// a picture with enough in it to lay another over it
const view = (w, h) => { const p = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 128 + 55 * Math.sin(x / 6) * Math.cos(y / 5) + 35 * Math.sin((x + 2 * y) / 47) + (((x >> 5) + (y >> 5)) & 1) * 28; p.set([v, v * 0.9, v * 0.7, 255], (y * w + x) * 4); } return p; };
test('lineUp undoes a small zoom and shift, says what lay outside, and never makes a redrawn picture agree', () => {
  const w = 640, h = 360, sent = view(w, h), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 100; x++) mask[y * w + x] = 1;
  const R = h / 2, cx = (w - 1) / 2, cy = (h - 1) / 2, answer = new Uint8ClampedArray(w * h * 4);
  // the answer shows the picture zoomed by 3% and moved: what lies at (X, Y) in the answer is picture place ((X - cx) / zoom ...)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = clampTo(Math.round((((x - cx) / R - 0.04) / 1.03) * R + cx), w - 1), sy = clampTo(Math.round((((y - cy) / R + 0.02) / 1.03) * R + cy), h - 1);
    for (let c = 0; c < 4; c++) answer[(y * w + x) * 4 + c] = sent[(sy * w + sx) * 4 + c];
  }
  assert.equal(S.matches(sent, answer, mask, w, h).ok, false, 'as it comes it does not pass');
  const up = S.lineUp(sent, answer, mask, w, h);
  assert.ok(Math.abs(up.move[0] - 1.03) < 0.003 && Math.abs(up.move[4] - 1.03) < 0.003 && Math.abs(up.move[2] - 0.04) < 0.004 && Math.abs(up.move[5] + 0.02) < 0.004, up.move.join(' '));
  const laid = S.matches(sent, up.picture, mask, w, h);
  assert.ok(laid.ok && laid.difference < 8, String(laid.difference));
  const out = up.outside.reduce((a, v) => a + v, 0) / (w * h);
  assert.ok(out > 0.005 && out < 0.12, String(out));
  const other = view(w, h).map((v, i) => (i % 4 === 3 ? 255 : sent[(i * 7 + 3) % sent.length] ^ 90));
  assert.equal(S.matches(sent, S.lineUp(sent, other, mask, w, h).picture, mask, w, h).ok, false);
  const same = S.lineUp(sent, sent, mask, w, h);
  assert.ok(same.move.every((v, i) => Math.abs(v - [1, 0, 0, 0, 1, 0][i]) < 1e-3)); assert.equal(same.outside.reduce((a, v) => a + v, 0), 0);
  const flat = new Uint8ClampedArray(w * h * 4).fill(200);
  assert.ok(S.lineUp(flat, flat, mask, w, h).move.every(Number.isFinite), 'nothing to hold on to is no crash');
});
const clampTo = (v, most) => Math.max(0, Math.min(most, v));
test('markGaps: big gaps are green, small ones take the colours around them, the known part is untouched', () => {
  const w = 200, h = 100, p = new Uint8ClampedArray(w * h * 4).fill(255), mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) p.set([150, 100, 50, 255], i * 4);
  const hole = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { mask[y * w + x] = 1; p.set([0, 0, 0, 255], (y * w + x) * 4); } };
  hole(0, 0, 30, 100); hole(100, 50, 110, 60);   // 15% and 0.5% of the picture
  const { picture, big } = S.markGaps(p, mask, w, h), at = (x, y) => [...picture.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  assert.deepEqual(at(10, 50), [0, 255, 0, 255]); assert.deepEqual(at(101, 51), [150, 100, 50, 255]); assert.deepEqual(at(60, 20), [150, 100, 50, 255]);
  assert.equal(big[50 * w + 10], 1); assert.equal(big[51 * w + 101], 0);
  const only = new Uint8Array(w * h); only[5000] = only[5001] = 1;
  assert.equal(S.markGaps(p, only, w, h).big[5000], 1, 'when every gap is small the biggest is still asked for');
});
test('unpainted: green left over and what lay outside stay gaps; a leaf does not', () => {
  const w = 20, h = 10, a = new Uint8ClampedArray(w * h * 4).fill(120), mask = new Uint8Array(w * h).fill(1), outside = new Uint8Array(w * h);
  a.set([20, 230, 30, 255], 0); a.set([60, 140, 40, 255], (9 * w + 10) * 4); a.set([80, 190, 70, 255], 5 * 4); outside[w * h - 1] = 1;
  const { left, share } = S.unpainted(a, outside, mask, w, h);
  assert.equal(left[0], 1); assert.equal(left[5], 1, 'a dulled mark is still the mark'); assert.equal(left[9 * w + 10], 0, 'a leaf'); assert.equal(left[w * h - 1], 1); assert.ok(share > 0.2 && share < 0.5, String(share));
  mask[0] = 0; assert.equal(S.unpainted(a, outside, mask, w, h).left[0], 0, 'only gaps are looked at');
});
test('closeEdges: thin strips at the outer edge are closed from the paint beside them; wider ones and inner gaps stay', () => {
  const w = 400, h = 200, p = new Uint8ClampedArray(w * h * 4), left = new Uint8Array(w * h);   // the limit is 6 across and 3 down
  for (let i = 0; i < w * h; i++) p.set([150, 100, 50, 255], i * 4);
  const hole = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { left[y * w + x] = 1; p.set([0, 0, 0, 255], (y * w + x) * 4); } };
  hole(0, 0, 5, h); hole(0, h - 3, 120, h);   // left edge and bottom left, as seen live
  hole(w - 7, 20, w, 60);                      // 7 wide at the right: too wide
  hole(200, 0, 240, 4);                        // 4 deep at the top: too deep
  hole(300, 0, 340, 3);                        // 3 deep: a strip
  hole(150, 80, 154, 84);                      // small, but not at an edge
  const before = [p.slice(), left.slice()], r = S.closeEdges(p, left, w, h);
  assert.deepEqual([p, left], before, 'what came in is not changed');
  const at = (x, y) => [r.left[y * w + x], ...r.picture.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)], closed = [0, 150, 100, 50], gap = [1, 0, 0, 0];
  for (const [x, y] of [[0, 0], [4, 100], [0, h - 1], [2, h - 2], [60, h - 1], [119, h - 3], [320, 0], [339, 2]]) assert.deepEqual(at(x, y), closed, `${x},${y}`);
  for (const [x, y] of [[w - 1, 30], [w - 7, 40], [220, 0], [220, 3], [151, 81]]) assert.deepEqual(at(x, y), gap, `${x},${y}`);
  assert.deepEqual(S.closeEdges(p, new Uint8Array(w * h).fill(1), w, h).left.reduce((a, v) => a + v, 0), w * h, 'nothing painted: nothing to close from');
  assert.throws(() => S.closeEdges(p, left, w, h + 1), /does not match/);
});
test('the body: the free editor never says a chat key may be charged, and the paid route never claims to be free', () => {
  const job = { prompt: 'x', picture: 'data:image/jpeg;base64,AA', lite: 'data:image/jpeg;base64,BB' };
  assert.deepEqual(S.paintBody('free', job), { kind: 'image', prompt: 'x', images: [job.picture], lite: [job.lite], aspect: '16:9', freeOnly: true });
  assert.deepEqual(S.paintBody('providers', job), { kind: 'image', prompt: 'x', images: [job.picture], lite: [job.lite], aspect: '16:9', chatKeys: true });
  for (const bad of ['alibaba', '', undefined, 'toString']) assert.throws(() => S.paintBody(bad, job));
  assert.ok(S.LITE.every((n) => n < 512), 'the free editor takes pictures under 512 px');
  assert.deepEqual(Object.keys(S.PAINTERS), ['free', 'providers', 'alibaba'], 'the free one first');
});

// ---------- files, in the layout syok-swap scan_core.py writes ----------
const PLY_FIELDS = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const join8 = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const plyHead = (n, type = 'float', fields = PLY_FIELDS) => new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${fields.map((f) => `property ${type} ${f}\n`).join('')}end_header\n`);
function oldPly(n) {
  const body = new Float32Array(n * PLY_FIELDS.length);
  for (let i = 0; i < n; i++) body.set([i * 0.01, 1, -3, 0.1, 0.2, 0.3, 4, -4, -4, -4, 1, 0, 0, 0], i * PLY_FIELDS.length);
  return join8(plyHead(n), new Uint8Array(body.buffer));
}
function oldSpz(n, degree = 0, count = n) {
  const sh = [0, 3, 8, 15][degree] * 3, raw = new Uint8Array(16 + n * (19 + sh)), dv = new DataView(raw.buffer);
  dv.setUint32(0, 0x5053474e, true); dv.setUint32(4, 2, true); dv.setUint32(8, count, true); raw[12] = degree; raw[13] = 12;
  for (let i = 16; i < raw.length; i++) raw[i] = (i * 31) & 255;
  for (let i = 0; i < n; i++) raw[16 + n * 9 + i] = 250;
  return raw;
}
const NEW = (n) => {
  const s = { centres: new Float32Array(n * 3), colours: new Uint8Array(n * 3), sizes: new Float32Array(n), count: n };
  for (let i = 0; i < n; i++) { s.centres.set([-1.5 + i * 0.01, 0.25, -2], i * 3); s.colours.set([255, 128, 0], i * 3); s.sizes[i] = 0.02; }
  return s;
};

test('appended .ply: old splats byte-identical, new ones read back by the existing reader', async () => {
  const old = oldPly(150), out = S.addToPly(old, NEW(120));
  const head = plyHead(270);
  assert.deepEqual(out.subarray(0, head.length), head);
  const body = old.subarray(plyHead(150).length);
  assert.deepEqual(out.subarray(head.length, head.length + body.length), body);
  assert.equal(out.length, head.length + 270 * 56);
  const read = await readSplatCentres({ fileName: 'a.ply', bytes: out, format: 'ply' });
  assert.ok(read.ok, read.message);
  assert.equal(read.total, 270);
  assert.ok(Math.abs(read.centres[150 * 3] + 1.5) < 1e-6 && read.centres[150 * 3 + 2] === -2);
  const row = new DataView(out.buffer, head.length + 150 * 56);
  assert.ok(Math.abs(0.5 + 0.28209479 * row.getFloat32(12, true) - 1) < 1e-6);        // colour = 0.5 + SH_C0 * f_dc
  assert.ok(Math.abs(Math.exp(row.getFloat32(28, true)) - 0.02) < 1e-6);
  assert.ok(Math.abs(1 / (1 + Math.exp(-row.getFloat32(24, true))) - 0.99) < 1e-6);
  assert.equal(row.getFloat32(40, true), 1);
  assert.equal(S.addToPly(old, NEW(0)).length, old.length);
});

test('appended .spz: every block keeps the old bytes, the new ones read back, with and without angle colour', async () => {
  for (const degree of [0, 1]) {
    const old = oldSpz(150, degree), out = S.addToSpz(old, NEW(120)), a = readSpz(old).at, b = readSpz(out).at;
    assert.equal(readSpz(out).count, 270);
    for (const [key, each] of [['positions', 9], ['alphas', 1], ['colours', 3], ['scales', 3], ['turns', 3], ['sh', degree ? 9 : 0]]) {
      assert.deepEqual(out.subarray(b[key], b[key] + 150 * each), old.subarray(a[key], a[key] + 150 * each), key);
    }
    assert.equal(out[b.alphas + 150], 252);
    assert.deepEqual([...out.subarray(b.colours + 450, b.colours + 453)], [195, 128, 60]);   // as spz_bytes rounds them
    assert.deepEqual([...out.subarray(b.turns + 450, b.turns + 453)], [128, 128, 128]);
    assert.equal(out[b.scales + 450], Math.floor((Math.log(0.02) + 10) * 16 + 0.5));
    const read = await readSplatCentres({ fileName: 'a.spz', bytes: await zip(out), format: 'spz' });
    assert.ok(read.ok, read.message);
    assert.equal(read.total, 270);
    assert.deepEqual([...read.centres.subarray(-3)], [Math.round((-1.5 + 119 * 0.01) * 4096) / 4096, 0.25, -2]);
    assert.ok(spzToPly(out).length > 0);
  }
});

test('adding refuses too many points, broken files and numbers that are not numbers, in one plain line', () => {
  const short = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0'];
  const bigPly = join8(plyHead(MAX_POINTS, 'uchar', short), new Uint8Array(MAX_POINTS * short.length));
  assert.throws(() => S.addToPly(bigPly, NEW(1)), /^Error: The place would have 3,000,001 points; the limit is 3,000,000\.$/);
  assert.throws(() => S.addToSpz(oldSpz(MAX_POINTS), NEW(1)), /the limit is 3,000,000/);
  assert.throws(() => S.addToPly(oldPly(150).subarray(0, 500), NEW(1)), /cut off/);
  assert.throws(() => S.addToPly(new Uint8Array(100), NEW(1)), /cannot be added to/);
  assert.throws(() => S.addToSpz(new Uint8Array(100), NEW(1)), /cannot read back/);
  const bad = NEW(2); bad.centres[3] = NaN;
  assert.throws(() => S.addToPly(oldPly(150), bad), /not a number/);
  assert.throws(() => S.addToSpz(oldSpz(150), bad), /not a number/);
  assert.throws(() => S.addToSpz(oldSpz(150), { ...NEW(2), sizes: new Float32Array(1) }), /incomplete/);
});

test('the module is pure, and the page has its copy', () => {
  const text = readFileSync(new URL('../src/stepin.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /document\.|window\.|fetch\(|Date\.|Math\.random|performance\./);
  assert.equal(readFileSync(new URL('../site/editor/src/stepin.mjs', import.meta.url), 'utf8'), text);
});

test('speed: the whole chain at 1280 x 720 in under 1.5 s', () => {
  const w = 1280, h = 720, place = room(640, 360), cam = { ...S.moveCamera(START, 'left', 2.7), fov: FOV, up: UP };
  const black = draw(place, cam, w, h, 0), white = draw(place, cam, w, h, 255), old = oldSpz(place.count);
  // the tiny drawer leaves pin holes at this size; only the real holes count, as with a real drawing
  const t0 = performance.now();
  const hole = S.holes(S.seeThrough(black, white), w, h, { speck: 60 });
  const depth = S.fillDepth(S.depthOf(place.centres, cam, w, h), hole.mask, w, h);
  const sent = Uint8ClampedArray.from(black);
  const answer = Uint8ClampedArray.from(black);
  for (let i = 0; i < w * h; i++) if (hole.mask[i]) answer.set([120, 130, 140, 255], i * 4);
  const m = S.matches(sent, answer, hole.mask, w, h);
  const painted = S.blend(sent, answer, hole.mask, m.shift, w, h);
  const added = S.newSplats({ rgba: painted, mask: hole.mask, depth, cam, w, h, behind: place.centres });
  S.addToSpz(old, added);
  const ms = performance.now() - t0;
  console.log(`1280 x 720, ${(hole.share * 100).toFixed(1)}% missing, ${place.count} splats: ${ms.toFixed(0)} ms`);
  assert.ok(ms < 1500, `${ms} ms`);
});

test('half-covered pixels get their own colour back; nearly empty and whole ones stay as drawn', () => {
  const black = Uint8ClampedArray.from([100, 50, 25, 255, 60, 60, 60, 255, 200, 10, 0, 255]), out = S.mend(black, Uint8Array.from([128, 40, 255]));
  assert.deepEqual([...out.slice(0, 3)].map((v, i) => Math.abs(v - [199, 100, 50][i]) <= 1), [true, true, true]);
  assert.deepEqual([...out.slice(4)], [...black.slice(4)]);
  assert.throws(() => S.mend(black, new Uint8Array(2)), /not the same size/);
});

test('gaps sent back empty are noticed; black in a black picture is a fair answer', () => {
  const px = (list) => Uint8ClampedArray.from(list.flatMap((v) => [v, v, v, 255])), mask = Uint8Array.from([1, 1, 0, 0]);
  assert.equal(S.leftEmpty(px([0, 0, 90, 90]), px([3, 2, 90, 90]), mask), true);
  assert.equal(S.leftEmpty(px([0, 0, 90, 90]), px([3, 60, 90, 90]), mask), false);
  assert.equal(S.leftEmpty(px([0, 0, 4, 6]), px([0, 0, 4, 6]), mask), false);
  assert.throws(() => S.leftEmpty(px([0]), px([0, 0]), mask), /not the same size/);
});
