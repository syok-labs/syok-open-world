// Real trees: branches that split, leaves as many small copies, needle fans, fronds, ribbed cactus, bamboo and pot plants. Pure: no DOM,
// no three.js, no clock, no Math.random. Every shape comes from the item's seed, so the same tree is the same tree every time.
// The result is a RichObject (see richdraw.mjs): meshes in the item's own space (origin on the ground, +Y up, before turn and scale).
// Everything at rest stays inside the space the plain shape of that kind takes (plainBox), so walking, shot checks and collisions still fit.
import { buildKind, clampParams } from './kinds.mjs';
import { BLOSSOM_COLOURS, AUTUMN_COLOURS } from './kinds-trees.mjs';

export const RICH_TREE_KINDS = Object.freeze(['tree', 'bush', 'palm_tree', 'cactus', 'bamboo_clump', 'plant_pot', 'blossom_tree', 'autumn_tree', 'bare_tree']);
// The most copies (leaves, needle fans, fronds, petals together) one item may use, by level.
export const COPY_CAP = Object.freeze({ good: 1200, best: 5000 });
export const SURFACE_WOOD = 'treewood', SURFACE_LEAF = 'treeleaf', SURFACE_PETAL = 'treepetal';
const BARK = '#7b5435', DEAD_BARK = '#776759', LEAF = '#4c8c3f', NEEDLE = '#2f6a3b', PALM = '#4a8f3c', CANE = '#86a84c', CACTUS = '#4f8a4a', POT = '#b0603c';

const GOLD = 2.399963229728653, TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r, lo, hi) => lo + (hi - lo) * r();

// ---- vectors ----
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };

// The box around the plain parts of a kind: the space the detailed shape has to stay in.
export function plainBox(kind, params) {
  const lo = [Infinity, 0, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of buildKind(kind, params)) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], p.offset[a] - p.size[a] / 2); hi[a] = Math.max(hi[a], p.offset[a] + p.size[a] / 2);
  }
  lo[1] = Math.max(0, lo[1]);
  return { lo, hi };
}
const inside = (p, box, m = 0) => p.map((v, a) => clamp(v, Math.min(box.lo[a] + m, (box.lo[a] + box.hi[a]) / 2), Math.max(box.hi[a] - m, (box.lo[a] + box.hi[a]) / 2)));

// ---- triangle buffers ----
function buffer() { return { p: [], n: [], i: [], c: [], s: [] }; }
function vert(b, p, n, c, s) { b.p.push(p[0], p[1], p[2]); b.n.push(n[0], n[1], n[2]); b.c.push(c[0], c[1], c[2]); b.s.push(s); return b.p.length / 3 - 1; }
const done = (b, surface, extra = {}) => ({
  positions: Float32Array.from(b.p), normals: Float32Array.from(b.n), indices: Uint32Array.from(b.i), colors: Float32Array.from(b.c),
  sway: Float32Array.from(b.s, (v) => clamp(v, 0, 1)), surface, ...extra,
});
const WHITE = [1, 1, 1];
const grey = (k) => [k, k, k];

// A tapered tube through `points` with `radii`. colour(i, side) and sway(point) give the shade and whether the wind moves it.
function tube(b, box, points, radii, sides, colour, sway, { cap = true } = {}) {
  const rings = [];
  let side = null;
  for (let k = 0; k < points.length; k++) {
    const dir = norm(sub(points[Math.min(points.length - 1, k + 1)], points[Math.max(0, k - 1)]));
    // parallel transport: keep the last side direction, made square to the new direction, so the tube does not twist
    side = side && Math.hypot(...cross(dir, side)) > 1e-6 ? norm(cross(cross(dir, side), dir)) : norm(cross(dir, Math.abs(dir[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const other = cross(dir, side), ring = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * TAU, out = add([side[0] * Math.cos(a), side[1] * Math.cos(a), side[2] * Math.cos(a)], other, Math.sin(a));
      const r = typeof radii === 'function' ? radii(k, j) : radii[k];
      const at = inside(add(points[k], out, r), box);
      ring.push(vert(b, at, out, colour(k, j), sway(at)));
    }
    rings.push(ring);
  }
  for (let k = 0; k + 1 < rings.length; k++) for (let j = 0; j < sides; j++) {
    const a = rings[k][j], c = rings[k][(j + 1) % sides], d = rings[k + 1][j], e = rings[k + 1][(j + 1) % sides];
    b.i.push(a, c, d, c, e, d);
  }
  if (cap) {
    const last = points.length - 1, dir = norm(sub(points[last], points[last - 1]));
    const top = inside(points[last], box), tip = vert(b, top, dir, colour(last, 0), sway(top));
    for (let j = 0; j < sides; j++) b.i.push(rings[last][j], rings[last][(j + 1) % sides], tip);
  }
}
// A bent path from a to b: quadratic curve through a control point lifted by `bend`.
function curve(r, a, b, segments, bend, wobble) {
  const mid = add(add(a, sub(b, a), 0.5), [(r() - 0.5) * wobble, bend, (r() - 0.5) * wobble]);
  const out = [];
  for (let k = 0; k <= segments; k++) {
    const u = k / segments;
    out.push([0, 1, 2].map((i) => (1 - u) * (1 - u) * a[i] + 2 * u * (1 - u) * mid[i] + u * u * b[i]));
  }
  return out;
}
const along = (path, u) => { const x = clamp(u, 0, 1) * (path.length - 1), k = Math.min(path.length - 2, Math.floor(x)), f = x - k; return add(path[k], sub(path[k + 1], path[k]), f); };
const taper = (from, to, n) => Array.from({ length: n + 1 }, (_, k) => from + (to - from) * (k / n));

// ---- leaf templates: small flat shapes made of triangles (no picture file), a few per copy ----
// One leaf from `base` pointing along `dir`, lying in the plane with normal `up`. `points` = 4 (two triangles) or 6 (four).
function leaf(b, base, dir, up, length, width, fine, shade, sway) {
  const d = norm(dir), w = norm(cross(up, d)), n = norm(cross(d, w));
  const at = (u, v, lift) => add(add(add(base, d, u * length), w, v * width), n, lift * length);
  const pts = fine ? [[0, 0, 0], [0.3, 0.45, 0.07], [0.72, 0.34, 0.05], [1, 0, -0.04], [0.72, -0.34, 0.05], [0.3, -0.45, 0.07]]
    : [[0, 0, 0], [0.45, 0.5, 0.09], [1, 0, -0.04], [0.45, -0.5, 0.09]];
  const ids = pts.map(([u, v, l], k) => vert(b, at(u, v, l), n, grey(shade * (k === 0 ? 0.72 : k === pts.length / 2 ? 1.12 : 1)), sway));
  for (let k = 1; k + 1 < ids.length; k++) b.i.push(ids[0], ids[k], ids[k + 1]);
}
// A sprig: `count` leaves fanned around +Y, all within one unit of the middle.
function sprig(count, fine, r, { length = 0.92, width = 0.56 } = {}) {
  const b = buffer();
  for (let k = 0; k < count; k++) {
    const a = k * GOLD + r() * 0.5, tilt = between(r, -0.35, 0.55), dir = [Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)];
    leaf(b, [dir[0] * 0.06, between(r, -0.12, 0.2), dir[2] * 0.06], dir, [0, 1, 0], length * between(r, 0.8, 1), width, fine, between(r, 0.86, 1.1), 1);
  }
  return b;
}
// A small flower head: `flowers` five-petal flowers facing outwards.
function blossomSprig(flowers, r) {
  const b = buffer();
  for (let f = 0; f < flowers; f++) {
    const a = f * GOLD, y = 1 - (f + 0.5) / flowers, ring = Math.sqrt(Math.max(0, 1 - y * y));
    const up = norm([Math.cos(a) * ring, y + 0.25, Math.sin(a) * ring]), mid = [up[0] * 0.45, up[1] * 0.45, up[2] * 0.45];
    const s = norm(cross(up, Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1])), t = cross(up, s), size = between(r, 0.32, 0.44), turn = r() * TAU, shade = between(r, 0.92, 1.1);
    const centre = vert(b, mid, up, [shade * 1.02, shade * 0.78, shade * 0.55], 1);
    const rim = [];
    for (let k = 0; k < 10; k++) {
      const q = turn + (k / 10) * TAU, rad = size * (k % 2 ? 0.8 : 1);
      rim.push(vert(b, add(add(add(mid, s, Math.cos(q) * rad), t, Math.sin(q) * rad), up, k % 2 ? 0.02 : 0.11), up, grey(shade), 1));
    }
    for (let k = 0; k < 10; k++) b.i.push(centre, rim[k], rim[(k + 1) % 10]);
  }
  return b;
}
// A fan of needles from the origin along +X, one unit long, never further than one unit from the start.
function needleFan(needles, r) {
  const b = buffer();
  leaf(b, [0, 0, 0], [1, 0, 0], [0, 1, 0], 0.97, 0.24, false, 0.82, 1);
  for (let k = 0; k < needles; k++) {
    const u = (k + 0.6) / (needles + 0.8), side = k % 2 ? 1 : -1, long = 0.42 * (1 - u * 0.55);
    leaf(b, [u * 0.82, 0, 0], [0.62, between(r, -0.14, 0.1), side * 0.66], [0, 1, 0], long, 0.22, false, between(r, 0.85, 1.14), 1);
  }
  return b;
}
// A palm frond along +X: the stalk rises, then droops; leaflets hang from both sides.
function frond(pairs, r) {
  const b = buffer();
  const at = (u) => [u * 0.93, 0.34 * Math.sin(Math.PI * Math.min(1, u * 1.15)) - 0.42 * u * u, 0];
  for (let k = 0; k < pairs; k++) {
    const u = (k + 0.5) / pairs, long = 0.3 * Math.sin(Math.PI * (0.12 + 0.8 * u)), shade = between(r, 0.86, 1.12);
    for (const side of [-1, 1]) leaf(b, at(u * 0.92), [0.55, -0.22, side * 0.7], [0, 1, 0], long, 0.085 * (11 / pairs) ** 0.6, false, shade, 1);
  }
  for (let k = 0; k < 8; k++) {   // the stalk
    const a = at(k / 8), c = at((k + 1) / 8), wa = 0.02 * (1 - k / 9), wc = 0.02 * (1 - (k + 1) / 9);
    const ids = [[a[0], a[1], wa], [c[0], c[1], wc], [c[0], c[1], -wc], [a[0], a[1], -wa]].map((p) => vert(b, p, [0, 1, 0], [1.2, 1.15, 0.8], 1));
    b.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  return b;
}

// ---- copies ----
// Column-major matrix whose axes are x, y, z (with their lengths) at position p.
const matrix = (x, y, z, p) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1];
// Turn so that +Y points along `up`, spun by `spin`, sized `s`.
function facing(p, up, spin, s) {
  const y = norm(up), a = norm(cross(Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], y)), c = cross(y, a);
  const x = add([a[0] * Math.cos(spin), a[1] * Math.cos(spin), a[2] * Math.cos(spin)], c, Math.sin(spin)), z = cross(x, y);
  return matrix([x[0] * s, x[1] * s, x[2] * s], [y[0] * s, y[1] * s, y[2] * s], [z[0] * s, z[1] * s, z[2] * s], p);
}
// Turn about +Y by `yaw`, then dip the far end by `dip`; lengths sx, sy, sz.
function pointing(p, yaw, dip, sx, sy, sz) {
  const cy = Math.cos(yaw), sn = Math.sin(yaw), cd = Math.cos(dip), sd = Math.sin(dip);
  return matrix([cy * cd * sx, -sd * sx, -sn * cd * sx], [cy * sd * sy, cd * sy, -sn * sd * sy], [sn * sz, 0, cy * sz], p);
}
// Where the template really ends up, and the copy pushed (and if need be shrunk) so that all of it is inside the box.
function fitted(template, m, box) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], p = template.p;
  for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) {
    const v = m[a] * p[i] + m[4 + a] * p[i + 1] + m[8 + a] * p[i + 2];
    if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v;
  }
  let k = 1;
  for (let a = 0; a < 3; a++) { const room = box.hi[a] - box.lo[a], need = hi[a] - lo[a]; if (need > room && need > 0) k = Math.min(k, room / need); }
  const out = m.map((v, i) => (i < 12 && i % 4 !== 3 ? v * k : v));
  for (let a = 0; a < 3; a++) out[12 + a] = clamp(m[12 + a], box.lo[a] - lo[a] * k, box.hi[a] - hi[a] * k);
  return out;
}
const copies = (template, list, box, surface) => done(template, surface, { instances: Float32Array.from(list.flatMap((m) => fitted(template, m, box))) });

// ---- broad-leaved trees: trunk, limbs, branches, twigs ----
function crownTree(item, ctx, kind) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, R = p.crownRadius, t = h * 0.35, box = plainBox(item.kind, item.params);
  const centre = [0, t + R, 0], base = Math.max(0.09, Math.min(h * 0.032, R * 0.2));
  const wood = buffer(), dead = kind === 'bare';
  const shade = () => grey(1), dark = (k) => grey(k === 0 ? 0.62 : k === 1 ? 0.82 : 1);
  const still = () => 1, moves = () => 1;   // how far is worked out from the height when drawn (treesurfaces.mjs), so a leaf and its branch move together
  const inCrown = (at, k = 0.94) => { const d = sub(at, centre), l = Math.hypot(...d); return l > R * k ? add(centre, d, (R * k) / l) : at; };
  // trunk with a flare at the foot and a little bend
  const top = [(r() - 0.5) * R * 0.18, t + R * 0.45, (r() - 0.5) * R * 0.18];
  const trunk = curve(r, [0, 0, 0], top, 6, 0, base * 3);
  trunk.splice(1, 0, [trunk[0][0], Math.min(t * 0.16, base * 2.2), trunk[0][2]]);
  const trunkR = trunk.map((q, k) => (k === 0 ? base * 1.75 : k === 1 ? base * 1.12 : base * (1.02 - 0.5 * ((k - 1) / (trunk.length - 2)))));
  tube(wood, box, trunk, trunkR, best ? 10 : 7, dark, still);
  // limbs toward points spread over the crown
  const limbs = best ? 6 : 5, anchors = [];
  const turn = r() * TAU;
  for (let i = 0; i < limbs; i++) {
    const u = (i + 0.5) / limbs, y = -0.35 + 1.25 * u, ring = Math.sqrt(Math.max(0, 1 - y * y)), a = turn + i * GOLD;
    const to = add(centre, [Math.cos(a) * ring, y, Math.sin(a) * ring], R * between(r, 0.66, 0.82));
    const from = along(trunk, clamp(t * (0.72 + 0.5 * u) / top[1], 0.3, 0.96));
    const limb = curve(r, from, inside(to, box, R * 0.05), best ? 5 : 4, R * between(r, 0.06, 0.2), R * 0.24);
    const thick = base * between(r, 0.44, 0.56);
    tube(wood, box, limb, taper(thick, thick * 0.42, limb.length - 1), best ? 7 : 5, shade, moves);
    const kids = best ? 4 : 3;
    for (let j = 0; j < kids; j++) {
      const start = along(limb, 0.38 + (0.62 * (j + 1)) / kids), out = norm(sub(start, centre)), jit = [r() - 0.5, r() - 0.35, r() - 0.5];
      const end = inside(inCrown(add(start, norm(add(out, jit, 1.9)), R * between(r, 0.28, 0.5))), box, R * 0.04);
      const branch = curve(r, start, end, 3, R * 0.07, R * 0.12), bt = thick * 0.4;
      tube(wood, box, branch, taper(bt, bt * 0.42, 3), best ? 5 : 4, shade, moves);
      anchors.push({ at: end, from: branch });
      const twigs = (best ? 3 : 2) + (dead ? 1 : 0);
      for (let q = 0; q < twigs; q++) {
        const s0 = along(branch, between(r, 0.3, 0.95)), d = [r() - 0.5, r() - 0.3, r() - 0.5];
        const s1 = inside(inCrown(add(s0, norm(add(norm(sub(s0, centre)), d, 2.4)), R * between(r, 0.16, 0.34))), box, R * 0.02);
        const twig = curve(r, s0, s1, 2, R * 0.04, R * 0.07);
        tube(wood, box, twig, taper(bt * 0.45, bt * 0.16, 2), 3, shade, moves, { cap: false });
        anchors.push({ at: s1, from: twig });
        if (dead) for (let m = 0; m < (best ? 3 : 2); m++) {
          const w0 = along(twig, between(r, 0.3, 1)), w1 = inside(inCrown(add(w0, norm([r() - 0.5, r() - 0.25, r() - 0.5]), R * between(r, 0.08, 0.18)), 0.99), box);
          tube(wood, box, [w0, w1], [bt * 0.16, bt * 0.06], 3, shade, moves, { cap: false });
        }
      }
    }
  }
  const meshes = [done(wood, { kind: SURFACE_WOOD, colour: dead ? DEAD_BARK : BARK, roughness: 0.95 }, { castShadow: true })];
  if (dead) return { meshes };

  const blossom = kind === 'blossom';
  const count = Math.round(best ? clamp(R * R * (blossom ? 260 : 330), 700, blossom ? 2600 : 3400) : clamp(R * R * (blossom ? 110 : 122), 240, 1000));
  const size = clamp(R * (best ? 0.125 : 0.185), 0.07, best ? 0.55 : 0.8);
  const list = (n, k) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      // two in three copies sit along the twigs, the rest fill the outside of the crown so it reads as one full head
      let at;
      if (i % 3 === 2) {
        const y = 1 - 2 * r(), ring = Math.sqrt(1 - y * y), a = r() * TAU;
        at = add(centre, [Math.cos(a) * ring, y, Math.sin(a) * ring], R * between(r, 0.62, 0.9));
      } else {
        const a = anchors[Math.floor(r() * anchors.length)];
        at = add(along(a.from, between(r, 0.55, 1)), [r() - 0.5, r() - 0.5, r() - 0.5], R * 0.22);
      }
      at = inCrown(at, 0.93);
      const up = add(norm(sub(at, centre)), [(r() - 0.5) * 1.1, 0.85, (r() - 0.5) * 1.1]);
      out.push(facing(at, up, r() * TAU, size * k * between(r, 0.75, 1.2)));
    }
    return out;
  };
  const surface = (colour) => ({ kind: SURFACE_LEAF, colour, roughness: 0.75, doubleSide: true });
  if (blossom) {
    const petals = BLOSSOM_COLOURS[Math.round(p.colour)], green = Math.round(count * 0.12);
    meshes.push(copies(blossomSprig(best ? 3 : 2, r), list(count - green, 0.92), box, surface(petals)));
    meshes.push(copies(sprig(2, false, r), list(green, 0.8), box, surface('#7fae55')));
    // petals coming down under the crown; the surface moves them, at rest they hang where they start
    const falling = buffer();
    leaf(falling, [-0.5, 0, 0], [1, 0, 0], [0, 1, 0], 1, 0.8, false, 1.05, 1);
    const drift = [];
    for (let i = 0; i < (best ? 90 : 42); i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * R * 0.95;
      drift.push(facing([Math.cos(a) * d, between(r, t * 0.6, t + R * 0.7), Math.sin(a) * d], [r() - 0.5, 1, r() - 0.5], r() * TAU, between(r, 0.05, 0.085)));
    }
    // finishOnly: they are only picture, so the depth pass and "Show original" leave them out
    meshes.push({ ...copies(falling, drift, box, { kind: SURFACE_PETAL, colour: petals, roughness: 0.7, doubleSide: true }), finishOnly: true });
  } else {
    const colour = kind === 'autumn' ? AUTUMN_COLOURS[Math.round(p.colour)] : LEAF;
    meshes.push(copies(sprig(best ? 6 : 4, best, r), list(count, 1), box, surface(colour)));
  }
  return { meshes };
}

// ---- conifers: one straight trunk and tiers of needle fans ----
function conifer(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, R = p.crownRadius, y0 = h * 0.35 * 0.6, box = plainBox(item.kind, item.params), span = h - y0;
  const base = Math.max(0.09, Math.min(h * 0.03, R * 0.2));
  const wood = buffer();
  const trunk = [[0, 0, 0], [0, Math.min(h * 0.04, base * 2), 0], [0, y0, 0], [(r() - 0.5) * base, y0 + span * 0.5, (r() - 0.5) * base], [0, h * 0.97, 0]];
  tube(wood, box, trunk, [base * 1.7, base * 1.12, base, base * 0.6, base * 0.1], best ? 9 : 6, (k) => grey(k === 0 ? 0.62 : 0.9), () => 1);
  const tiers = Math.round(clamp(span * 2.2, 8, best ? 24 : 15)), per = best ? 15 : 9, list = [];
  let turn = r() * TAU;
  for (let k = 0; k < tiers; k++) {
    const u = k / tiers, y = y0 + span * u * 0.93, rad = R * (1 - u * 0.93) * between(r, 0.92, 1);
    turn += GOLD;
    for (let j = 0; j < per; j++) {
      const a = turn + (j / per) * TAU + (r() - 0.5) * 0.35, long = rad * between(r, 0.84, 1), dip = between(r, 0.18, 0.42) * (1 - u * 0.6);
      list.push(pointing([0, y + (r() - 0.5) * (span / tiers) * 0.7 + long * Math.sin(dip) * 0.35, 0], a, dip, long / Math.cos(dip) * 0.97, long, long * 0.95));
    }
    if (best && k % 2 === 0) for (let j = 0; j < 4; j++) {
      const a = turn + (j / 4) * TAU;
      tube(wood, box, [[0, y, 0], [Math.cos(a) * rad * 0.6, y - rad * 0.12, -Math.sin(a) * rad * 0.6]], [base * 0.22, base * 0.05], 3, () => grey(0.8), () => 1, { cap: false });
    }
  }
  // the pointed top: short fans standing up
  for (let j = 0; j < 6; j++) {
    const a = turn + j * GOLD, long = Math.max(0.12, Math.min(span * 0.09, R * 0.45));
    list.push(pointing([0, h - long * (0.95 - j * 0.04), 0], a, -1.25 - (j % 3) * 0.08, long, long, long * 0.6));
  }
  const meshes = [done(wood, { kind: SURFACE_WOOD, colour: BARK, roughness: 0.95 }, { castShadow: true })];
  meshes.push(copies(needleFan(best ? 16 : 9, r), list, box, { kind: SURFACE_LEAF, colour: NEEDLE, roughness: 0.82, doubleSide: true }));
  return { meshes };
}

function bush(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const R = p.radius, box = plainBox(item.kind, item.params), centre = [0, R * 0.95, 0];
  const wood = buffer(), stems = best ? 18 : 11;
  const moves = () => 1;
  for (let i = 0; i < stems; i++) {
    const a = i * GOLD, y = between(r, -0.3, 0.95), ring = Math.sqrt(1 - y * y);
    const end = add(centre, [Math.cos(a) * ring, y, Math.sin(a) * ring], R * between(r, 0.6, 0.85));
    const path = curve(r, [Math.cos(a) * R * 0.08, 0, Math.sin(a) * R * 0.08], inside(end, box), 3, R * 0.3, R * 0.2);
    tube(wood, box, path, taper(Math.max(0.015, R * 0.05), R * 0.012, 3), 4, () => grey(0.85), moves);
  }
  const count = Math.round(best ? clamp(R * R * 900, 500, 2400) : clamp(R * R * 300, 160, 700)), size = clamp(R * (best ? 0.15 : 0.22), 0.06, 0.5);
  const list = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - 2 * r(), ring = Math.sqrt(1 - y * y), a = r() * TAU;
    const d = [Math.cos(a) * ring, y, Math.sin(a) * ring], at = add(centre, d, R * Math.pow(between(r, 0.2, 1), 0.4) * 0.88);
    at[1] = Math.max(size * 0.4, at[1] * 0.96);
    list.push(facing(at, add(d, [(r() - 0.5), 0.9, (r() - 0.5)]), r() * TAU, size * between(r, 0.75, 1.2)));
  }
  return { meshes: [
    done(wood, { kind: SURFACE_WOOD, colour: BARK, roughness: 0.95 }, { castShadow: true }),
    copies(sprig(best ? 6 : 4, best, r), list, box, { kind: SURFACE_LEAF, colour: LEAF, roughness: 0.78, doubleSide: true }),
  ] };
}

function palm(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, lean = h * 0.05, box = plainBox(item.kind, item.params), R = h * 0.38;
  const wood = buffer(), crownAt = [lean, h - 0.2, 0];
  const segs = best ? 22 : 14, path = [], radii = [];
  for (let k = 0; k <= segs; k++) { const u = k / segs; path.push([lean * u * u, (h - 0.2) * u, 0]); radii.push((0.23 - 0.11 * u) * (k === 0 ? 1.45 : 1) * (k % 2 ? 1.1 : 0.94)); }
  tube(wood, box, path, radii, best ? 10 : 7, (k) => grey(k % 2 ? 1.08 : 0.78), () => 1);
  for (let k = 0; k < 3; k++) {   // coconuts
    const a = k * 2.1 + r(), c = add(crownAt, [Math.cos(a) * 0.19, -0.14, Math.sin(a) * 0.19]);
    tube(wood, box, [add(c, [0, -0.13, 0]), add(c, [0, -0.07, 0]), add(c, [0, 0.06, 0]), add(c, [0, 0.12, 0])], [0.05, 0.12, 0.11, 0.03], 6, () => [0.85, 0.75, 0.55], () => 1);
  }
  const fronds = best ? 16 : 11, list = [];
  const turn = r() * TAU;
  for (let i = 0; i < fronds; i++) {
    const a = turn + (i / fronds) * TAU + (r() - 0.5) * 0.3, long = R * between(r, 0.84, 0.99), tier = i % 3;
    const dip = tier === 0 ? -0.12 : tier === 1 ? 0.14 : 0.42;
    list.push(pointing(crownAt, a, dip, long, Math.min(long, 1.5), long));
  }
  return { meshes: [
    done(wood, { kind: SURFACE_WOOD, colour: BARK, roughness: 0.95 }, { castShadow: true }),
    copies(frond(best ? 22 : 12, r), list, box, { kind: SURFACE_LEAF, colour: PALM, roughness: 0.72, doubleSide: true }),
  ] };
}

function cactus(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, w = h * 0.16, a = h * 0.22, box = plainBox(item.kind, item.params);
  const body = buffer(), ribs = best ? 12 : 9, sides = ribs * 2;
  const column = (path, radius) => {
    const end = path[path.length - 1], dir = norm(sub(end, path[path.length - 2]));
    const full = [...path, add(end, dir, radius * 0.55), add(end, dir, radius * 0.86)];   // a rounded top
    const scale = [...path.map(() => 1), 0.82, 0.48];
    tube(body, box, full, (k, j) => radius * scale[k] * (j % 2 ? 0.84 : 1), sides, (k, j) => grey((j % 2 ? 0.74 : 1.08) * (k === 0 ? 0.8 : 1)), () => 0);
  };
  column(taper(0, h - w * 0.35, 8).map((y) => [0, y, 0]), w * 0.5);
  for (const [side, y, up] of [[1, h * 0.42, h * 0.3], [-1, h * 0.55, h * 0.25]]) {
    const bend = y + w * 0.35, tall = up * between(r, 0.8, 0.96), x = side * a;
    column([[side * w * 0.3, bend, 0], [x * 0.62, bend + w * 0.03, 0], [x * 0.92, bend + w * 0.2, 0], [x, bend + w * 0.55, 0], [x, y + tall, 0]], w * 0.34);
  }
  const meshes = [done(body, { kind: SURFACE_WOOD, colour: CACTUS, roughness: 0.85 }, { castShadow: true })];
  const spines = buffer();
  for (let k = 0; k < 3; k++) { const q = (k / 3) * TAU; leaf(spines, [0, 0, 0], [Math.cos(q) * 0.7, 0.7, Math.sin(q) * 0.7], [-Math.cos(q), 1, -Math.sin(q)], 1, 0.12, false, 1, 0); }
  const list = [], rows = best ? 18 : 10;
  for (let i = 0; i < ribs; i++) for (let k = 0; k < rows; k++) {
    const q = (i / ribs) * TAU, y = h * 0.06 + (h * 0.86 * (k + (i % 2) * 0.5)) / rows, d = [Math.cos(q), 0, -Math.sin(q)];
    list.push(facing([d[0] * w * 0.5, y, d[2] * w * 0.5], d, r() * TAU, clamp(w * 0.11, 0.015, 0.09)));
  }
  meshes.push(copies(spines, list, box, { kind: SURFACE_LEAF, colour: '#e9e2c4', roughness: 0.8, doubleSide: true }));
  return { meshes };
}

function bamboo(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, box = plainBox(item.kind, item.params);
  const wood = buffer(), list = [], perCane = best ? 60 : 22;
  const moves = () => 1;
  for (const [x, z, k] of [[0, 0, 1], [0.45, 0.2, 0.85], [-0.4, 0.3, 0.92], [0.2, -0.45, 0.78], [-0.3, -0.3, 0.88], [0.65, -0.2, 0.7], [-0.65, -0.05, 0.75]]) {
    const tall = h * k * between(r, 0.93, 1), end = [x * 1.25 + (r() - 0.5) * 0.2, tall, z * 1.25 + (r() - 0.5) * 0.2];
    const nodes = Math.round(clamp(tall / 0.55, 4, 14)), path = [], radii = [], joint = [];
    for (let i = 0; i <= nodes; i++) {
      const u = i / nodes, at = [x + (end[0] - x) * u * u, tall * u, z + (end[2] - z) * u * u], thick = 0.066 - 0.03 * u;
      if (i > 0 && i < nodes) { path.push(add(at, [0, -0.02, 0]), at, add(at, [0, 0.02, 0])); radii.push(thick, thick * 1.35, thick); joint.push(1, 0.66, 1); }
      else { path.push(at); radii.push(thick); joint.push(1); }
    }
    tube(wood, box, path, radii, best ? 8 : 5, (i) => grey(joint[i]), moves);
    for (let i = 0; i < perCane; i++) {
      const u = between(r, 0.42, 1), at = [x + (end[0] - x) * u * u, tall * u, z + (end[2] - z) * u * u], a = r() * TAU, reach = between(r, 0.04, 0.3);
      list.push(pointing(add(at, [Math.cos(a) * reach, (r() - 0.4) * 0.2, -Math.sin(a) * reach]), a, between(r, 0.15, 0.9), between(r, 0.28, 0.46), 0.36, 0.34));
    }
  }
  const blades = buffer();
  for (const [yaw, dip] of [[0, 0], [0.75, 0.3], [-0.7, -0.15]]) leaf(blades, [0, 0, 0], [Math.cos(yaw), -dip, Math.sin(yaw)], [0, 1, 0], yaw ? 0.82 : 1, 0.2, false, 1, 1);
  return { meshes: [
    done(wood, { kind: SURFACE_WOOD, colour: CANE, roughness: 0.6 }, { castShadow: true }),
    copies(blades, list, box, { kind: SURFACE_LEAF, colour: '#5c9a3e', roughness: 0.75, doubleSide: true }),
  ] };
}

// An indoor plant: the wind never moves it (sway 0 everywhere).
function pot(item, ctx) {
  const p = clampParams(item.kind, item.params), best = ctx.level === 'best', r = rng(ctx.seed);
  const h = p.height, box = plainBox(item.kind, item.params);
  const body = buffer(), still = () => 0, sides = best ? 24 : 14;
  const lathe = (profile, colour) => tube(body, box, profile.map(([y]) => [0, y * h, 0]), profile.map(([, rad]) => rad * h), sides, colour, still, { cap: true });
  lathe([[0, 0.105], [0.015, 0.115], [0.23, 0.145], [0.232, 0.158], [0.28, 0.158], [0.281, 0.135], [0.262, 0.132], [0.263, 0.004]], (k) => (k >= 7 ? [0.35, 0.33, 0.33] : grey(k >= 3 ? 1.08 : 0.95)));
  const stems = best ? 6 : 4, list = [], perStem = best ? 16 : 10, leafSize = h * 0.2;
  for (let i = 0; i < stems; i++) {
    const a = i * GOLD, reach = h * between(r, 0.05, 0.12), tall = h * between(r, 0.62, 0.9);
    const path = curve(r, [Math.cos(a) * h * 0.04, h * 0.26, Math.sin(a) * h * 0.04], [Math.cos(a) * reach, tall, Math.sin(a) * reach], 3, h * 0.05, h * 0.06);
    tube(body, box, path, taper(h * 0.012, h * 0.005, 3), 4, () => [0.45, 0.75, 0.4], still);
    for (let k = 0; k < perStem; k++) {
      const q = a + k * GOLD, at = along(path, 0.3 + (0.7 * k) / (perStem - 1)), out = [Math.cos(q), 0, -Math.sin(q)];
      list.push(pointing(add(at, out, h * 0.01), q, between(r, -0.95, 0.15), leafSize * between(r, 0.8, 1.15), leafSize, leafSize * between(r, 0.8, 1.1)));
    }
  }
  const broad = buffer();
  leaf(broad, [0, 0, 0], [1, 0, 0], [0, 1, 0], 1, 0.82, true, 1, 0);
  return { meshes: [
    done(body, { kind: SURFACE_WOOD, colour: POT, roughness: 0.7 }, { castShadow: true }),
    copies(broad, list, box, { kind: SURFACE_LEAF, colour: LEAF, roughness: 0.6, doubleSide: true }),
  ] };
}

const MAKERS = {
  tree: (item, ctx) => (clampParams('tree', item.params).conifer >= 0.5 ? conifer(item, ctx) : crownTree(item, ctx, 'leaf')),
  blossom_tree: (item, ctx) => crownTree(item, ctx, 'blossom'),
  autumn_tree: (item, ctx) => crownTree(item, ctx, 'autumn'),
  bare_tree: (item, ctx) => crownTree(item, ctx, 'bare'),
  bush, palm_tree: palm, cactus, bamboo_clump: bamboo, plant_pot: pot,
};

// The same kind, sizes, seed and level give back the very same arrays, so a redraw after an edit elsewhere builds nothing again.
const CACHE_MAX = 300;
const cache = new Map();
// item = { kind, params, material?, ... }; ctx = { level, seed }. null = draw the plain parts (level plain, or a chosen material).
export function richTree(item, ctx) {
  if (!ctx || (ctx.level !== 'good' && ctx.level !== 'best') || item?.material || !Object.hasOwn(MAKERS, item?.kind)) return null;
  const seed = ctx.seed >>> 0, key = JSON.stringify([item.kind, clampParams(item.kind, item.params), seed, ctx.level]);
  let made = cache.get(key);
  if (!made) {
    made = MAKERS[item.kind](item, { level: ctx.level, seed });
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, made);
  }
  return made;
}
// How many copies and triangles a result draws (for tests and the report).
export function measure(rich) {
  let triangles = 0, count = 0;
  for (const m of rich.meshes) { const n = m.instances ? m.instances.length / 16 : 1; triangles += (m.indices.length / 3) * n; if (m.instances) count += n; }
  return { triangles, copies: count };
}
