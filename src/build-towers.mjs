// Detailed towers, lighthouses, columns, arches and gazebos. Pure. Same rules as src/build-houses.mjs.
import { place, clamp, shade, tiledSlope } from './buildkit.mjs';
import { COL, surf, wood, stone, plaster, tiles, metal, paint, glass, glow, pane, body, flagCloth } from './buildsurfaces.mjs';

const ROOM = surf(COL.room, 'plaster', { roughness: 0.6 });
const TAU = Math.PI * 2;

// A copy standing on a round wall of radius r at angle a (0 faces +z), looking outward.
const round = (r, a, y) => place(Math.sin(a) * r, y, Math.cos(a) * r, a);

// A narrow round-headed opening with a stone surround, on the plane z = 0, looking toward +z. `back` sinks its sides into a round wall.
function archedOpening(K, ww, wh, { surround, fill, back = 0.08, proud = 0.05, arch = 6, sill = true }) {
  const x = ww / 2, spring = wh - x;
  const pts = [[-x, 0], [x, 0]];
  for (let i = 0; i <= arch; i++) { const a = (i / arch) * Math.PI; pts.push([Math.cos(a) * x, spring + Math.sin(a) * x]); }
  const f = K.on(fill, { castShadow: false });
  for (let i = 1; i + 1 < pts.length; i++) f.tri([pts[0][0], pts[0][1], 0.012], [pts[i][0], pts[i][1], 0.012], [pts[i + 1][0], pts[i + 1][1], 0.012]);
  const s = K.on(surround), t = 0.09;
  s.box(-x - t, -x, 0, spring, -back, proud).box(x, x + t, 0, spring, -back, proud);
  if (sill) s.box(-x - t, x + t, -0.1, 0, -back, proud + 0.012);
  for (let i = 0; i < arch; i++) {
    const a = (i / arch) * Math.PI, b = ((i + 1) / arch) * Math.PI;
    const p = (ang, r, z) => [Math.cos(ang) * r, spring + Math.sin(ang) * r, z];
    s.quad(p(a, x, proud), p(a, x + t, proud), p(b, x + t, proud), p(b, x, proud));
    s.quad(p(a, x + t, proud), p(a, x + t, -back), p(b, x + t, -back), p(b, x + t, proud));
    s.quad(p(a, x, -back), p(a, x, proud), p(b, x, proud), p(b, x, -back));
  }
}

// A cone roof with rows of tiles from radius r at height y0 to a point near y1. sides: how many faces around.
function tiledCone(K, surface, r, y0, y1, rows, sides, flat) {
  const lip = Math.min(0.06, (y1 - y0) / rows / 3);
  const profile = [[0, y0], [r, y0]];
  for (let i = 0; i < rows; i++) {
    const next = r * (1 - (i + 1) / rows), y = y0 + ((y1 - y0) * (i + 1)) / rows;
    profile.push([i + 1 < rows ? next + lip : 0, y]);   // the slope of one row, then a small step in under the next
    if (i + 1 < rows) profile.push([next, y]);
  }
  K.on(surface).lathe(profile, sides, { flat, from: flat ? Math.PI / sides : 0 });
}

// ---- round stone tower ----
function tower(K, p, { item, best, rand }) {
  const { radius: r, height: h, capHeight: cap } = p;
  const wall = body(item, stone()), trim = stone('#b9b6ad'), dark = wood('#4a3525');
  const seg = best ? 40 : 24, battled = rand() < 0.45, roofColour = [COL.roof, '#4d5560', '#6b3b52'][Math.floor(rand() * 3) % 3];
  const tiers = clamp(Math.round(h / 4.5), 2, best ? 6 : 4), th = h / tiers;
  // tiers, each a little narrower than the one below, with a string course between
  const radii = Array.from({ length: tiers }, (_, i) => r * (1 - (0.09 * i) / Math.max(1, tiers - 1)) - 0.01);
  const course = Math.min(0.28, th * 0.14);
  K.on(trim).lathe([[0, 0], [r * 1.07, 0], [r * 1.07, course], [r, course * 1.5]], seg);
  radii.forEach((ri, i) => {
    const y0 = i === 0 ? course : i * th, y1 = (i + 1) * th;
    K.on(wall).lathe([[ri, y0], [ri, y1 - course]], seg);
    if (i + 1 < tiers) K.on(trim).lathe([[ri, y1 - course], [ri * 1.06, y1 - course * 0.7], [ri * 1.06, y1 - course * 0.15], [radii[i + 1], y1 + 0.02]], seg);
  });
  // cornice on corbels under the top
  const top = radii[tiers - 1];
  K.on(trim).lathe([[top, h - course], [r * 1.13, h - course * 0.35], [r * 1.13, h], [0, h]], seg);
  const corbels = clamp(Math.round((TAU * top) / 0.7), 10, best ? 48 : 24);
  K.copies(Array.from({ length: corbels }, (_, i) => round(top, (i * TAU) / corbels, h - course * 1.9)), (k) => k.on(trim).box(-0.1, 0.1, 0, course * 1.15, -0.05, Math.min(0.2, r * 0.11), 'z'));
  // courses of single stones standing a little proud (best only)
  if (best) {
    const rows = clamp(Math.floor(h / 0.9), 2, 18), per = clamp(Math.round((TAU * r) / 1.3), 8, 22), bricks = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) {
      if (rand() > 0.55) continue;
      const y = ((j + 0.3) * h) / rows, tier = Math.min(tiers - 1, Math.floor(y / th));
      // stay clear of the string courses, the windows and the door
      if (y % th > th - course - 0.4 || (y % th > th * 0.3 - 0.45 && y % th < th * 0.3 + Math.min(1.3, th * 0.45) + 0.15) || (tier === 0 && y < 2.7)) continue;
      bricks.push(round(radii[tier] - 0.02, ((i + (j % 2) / 2) * TAU) / per, y));
    }
    K.copies(bricks, (k) => k.on(stone(shade(wall.colour, 0.93))).box(-0.3, 0.3, 0, 0.26, 0, 0.032, 'z'));
  }
  // door at the front, slit windows around each tier
  const dw = clamp(r * 0.55, 0.7, 1.5), dh = Math.min(2.5, th * 0.75);
  const sink = (ri, width) => ri - Math.sqrt(Math.max(0, ri * ri - (width / 2 + 0.09) ** 2));
  K.copies([round(r, 0, 0)], (k) => archedOpening(k, dw, dh, { surround: trim, fill: dark, back: sink(r, dw) + 0.02, proud: Math.min(0.08, r * 0.06), arch: 8, sill: false }));
  const ww = Math.min(0.55, r * 0.3), wh = Math.min(1.3, th * 0.45);
  const wins = [];
  const around = best && r > 6 ? 8 : 4, twist = Math.floor(rand() * 4) * (TAU / 16);
  for (let i = 0; i < tiers; i++) for (let j = 0; j < around; j++) {
    const a = (j * TAU) / around + twist + (i % 2) * (TAU / around / 2);
    const y = i * th + th * 0.3;
    if (i === 0 && (Math.cos(a) > 0.5 && y < dh + 0.3)) continue;
    wins.push(round(radii[i], a, y));
  }
  // two windows in three have someone home after dark
  for (const lit of [true, false]) K.copies(wins.filter((_, i) => (i % 3 !== 1) === lit), (k) => archedOpening(k, ww, wh, { surround: trim, fill: pane(lit, COL.room), back: sink(radii[tiers - 1], ww) + 0.02, proud: 0.05, arch: best ? 6 : 4 }));
  // the top: a tiled cone, or battlements with a smaller cone inside them
  const rows = clamp(Math.round(Math.hypot(r * 1.2, cap) / (best ? 0.3 : 0.6)), 3, best ? 20 : 12);
  if (!battled) {
    tiledCone(K, tiles(roofColour), r * 1.2, h, h + cap - Math.min(0.5, cap * 0.2), rows, seg, false);
  } else {
    const mh = Math.min(0.9, cap * 0.45), n = clamp(Math.round((TAU * r * 1.1) / 1.4), 9, 28);
    K.on(wall).lathe([[r * 1.13, h], [r * 1.13, h + mh * 0.45], [r * 0.98, h + mh * 0.45], [r * 0.98, h]], seg);
    K.copies(Array.from({ length: n }, (_, i) => round(r * 1.055, (i * TAU) / n, h + mh * 0.45)), (k) => {
      const half = (Math.PI * r * 1.055) / n * 0.5;
      k.on(wall).box(-half, half, 0, mh * 0.55, -r * 0.07, r * 0.06, 'y');
      k.on(trim).box(-half, half, mh * 0.55, mh * 0.55 + 0.08, -r * 0.075, r * 0.07);
    });
    tiledCone(K, tiles(roofColour), r * 0.86, h + mh * 0.3, h + cap - Math.min(0.5, cap * 0.2), rows, seg, false);
  }
  // finial with a small pennant, up to the plain cap's height
  const tip = h + cap, base = tip - Math.min(0.5, cap * 0.2) - 0.05;
  K.on(metal(COL.dark)).lathe([[0, base], [0.05, base], [0.03, tip], [0, tip]], 8);
  K.on(metal('#d8b45a')).lathe([[0, base], [0.14, base + 0.08], [0, base + 0.2]], 8);
  const fy = base + (tip - base) * 0.62, fh = (tip - base) * 0.3;
  const flag = K.on(flagCloth(COL.red), { sway: true, castShadow: false });
  const i0 = flag.vertex([0.03, fy, 0], [0, 0, 1], [0, 0], 0);
  flag.vertex([Math.min(0.55, r * 0.4), fy + fh / 2, 0], [0, 0, 1], [1, 0.5], 1); flag.vertex([0.03, fy + fh, 0], [0, 0, 1], [0, 1], 0);
  flag.idx.push(i0, i0 + 1, i0 + 2);
}

// ---- lighthouse ----
function lighthouse(K, p, { item, best, rand }) {
  const { height: h, radius: r } = p;
  const white = body(item, plaster(COL.white)), red = paint(rand() < 0.3 ? '#2f4f6f' : COL.red), rail = metal(COL.dark), trim = stone('#b9b6ad');
  const seg = best ? 40 : 24;
  const radiusAt = (y) => r * (0.99 - 0.34 * (y / h));
  K.on(trim).lathe([[0, 0], [r, 0], [r, Math.min(0.5, h * 0.05)], [radiusAt(0.6), Math.min(0.6, h * 0.06)]], seg);
  // painted bands up the tapered body
  const bands = clamp(Math.round(h / 5) | 1, 3, 9), y0 = Math.min(0.5, h * 0.05);
  for (let i = 0; i < bands; i++) {
    const a = y0 + ((h - y0) * i) / bands, b = y0 + ((h - y0) * (i + 1)) / bands, mid = (a + b) / 2;
    K.on(i % 2 ? red : white).lathe([[radiusAt(a), a], [radiusAt(mid), mid], [radiusAt(b), b]], seg);
  }
  const dw = clamp(r * 0.5, 0.6, 1.3), dh = Math.min(2.4, h * 0.2);
  K.copies([round(radiusAt(0) - 0.01, 0, 0.1)], (k) => archedOpening(k, dw, dh, { surround: trim, fill: wood('#4a3525'), back: r * 0.12, proud: Math.min(0.09, r * 0.04), arch: 8, sill: false }));
  const wins = [];
  for (let i = 1; i < bands; i++) { const y = y0 + ((h - y0) * (i + 0.3)) / bands; if (y + 1 < h) wins.push(round(radiusAt(y), (i % 4) * (Math.PI / 2), y)); }
  K.copies(wins, (k) => archedOpening(k, Math.min(0.5, r * 0.25), Math.min(0.9, (h / bands) * 0.4), { surround: trim, fill: pane(true, COL.room), back: r * 0.06, proud: Math.min(0.06, r * 0.03), arch: best ? 8 : 4 }));
  // gallery: a floor on brackets with a rail around it
  const g = r * 1.04, top = radiusAt(h);
  K.on(trim).lathe([[top, h - 0.45], [g * 0.92, h - 0.14], [g, h - 0.14], [g, h + 0.04], [0, h + 0.04]], seg);
  const posts = clamp(Math.round((TAU * g) / (best ? 0.45 : 0.9)), 10, best ? 56 : 24);
  K.copies(Array.from({ length: posts }, (_, i) => round(g - 0.07, (i * TAU) / posts, h + 0.04)), (k) => k.on(rail).box(-0.022, 0.022, 0, 0.9, -0.022, 0.022, 'y'));
  for (const y of [h + 0.5, h + 0.94]) K.on(rail).lathe([[g - 0.04, y - 0.03], [g - 0.04, y + 0.02], [g - 0.1, y + 0.02], [g - 0.1, y - 0.03], [g - 0.04, y - 0.03]], seg);
  // lantern room: a lamp that shines, glass all round with thin bars
  const lr = r * 0.6;
  K.on(rail).lathe([[0, h + 0.04], [lr * 1.05, h + 0.04], [lr * 1.05, h + 0.28], [lr * 0.96, h + 0.3]], 16, { flat: true });
  K.on(rail).lathe([[0, h + 0.28], [lr * 0.2, h + 0.28], [lr * 0.2, h + 0.55], [0, h + 0.55]], 8);
  K.on(glow(), { castShadow: false }).lathe([[0, h + 0.55], [lr * 0.34, h + 0.65], [lr * 0.42, h + 0.95], [lr * 0.34, h + 1.25], [0, h + 1.34]], best ? 20 : 12);
  K.on(glass('#cfeaf5'), { castShadow: false }).lathe([[lr * 0.94, h + 0.3], [lr * 0.94, h + 1.42]], 12, { flat: true });
  K.copies(Array.from({ length: 12 }, (_, i) => round(lr * 0.95, (i * TAU) / 12, h + 0.3)), (k) => k.on(rail).box(-0.025, 0.025, 0, 1.12, -0.025, 0.025, 'y'));
  // cap
  const cr = r * 0.8, cy = h + 1.42;
  K.on(red).lathe([[0, cy], [cr, cy], [cr, cy + 0.12], [cr * 0.82, cy + 0.45], [cr * 0.5, cy + 0.85], [cr * 0.16, cy + 1.12], [0, cy + 1.16]], seg);
  K.on(metal('#d8b45a')).lathe([[0, cy + 1.1], [0.13, cy + 1.2], [0, cy + 1.3]], 8);
  K.on(rail).lathe([[0, cy + 1.25], [0.03, cy + 1.25], [0.012, h + 3], [0, h + 3]], 6);
}

// ---- column ----
function column(K, p, { item, best }) {
  const { radius: r, height: h } = p, seg = best ? 64 : 32;
  const main = body(item, stone(COL.white)), foot = body(item, stone('#c9c6bd'));
  const e = r * 1.5;
  K.on(foot).box(-e, e, 0, 0.14, -e, e, 'y').box(-e, e, h + 0.46, h + 0.6, -e, e);
  // moulded base and capital
  K.on(main).lathe([[r * 1.38, 0.14], [r * 1.42, 0.19], [r * 1.34, 0.24], [r * 1.12, 0.26], [r * 1.2, 0.3], [r * 1.12, 0.34], [r, 0.38]], seg);
  const y0 = 0.38, y1 = h + 0.14, n = best ? 8 : 4;
  const profile = [];
  for (let i = 0; i <= n; i++) { const t = i / n; profile.push([r * (1 - 0.14 * t + 0.045 * Math.sin(Math.PI * t)), y0 + (y1 - y0) * t]); }
  // shallow grooves running up the shaft: every second (or fourth) corner sits a little further in
  const every = best ? 4 : 2;
  K.on(main).lathe(profile, seg, { flat: true, wave: (a) => (Math.round((a / TAU) * seg) % every === 0 ? 0.92 : 1) });
  K.on(main).lathe([[r * 0.86, y1], [r * 0.98, y1 + 0.04], [r * 0.86, y1 + 0.09], [r * 0.9, y1 + 0.12], [r * 1.42, h + 0.46], [0, h + 0.46]], seg);
}

// ---- arch ----
function arch(K, p, { item, best }) {
  const { width: w, height: h, thickness: t } = p, hw = w / 2;
  const main = body(item, stone()), trim = body(item, stone('#b9b6ad')), dark = body(item, stone('#7b7e84'));
  const inner = hw - t / 2, outer = hw + t / 2, shaft = t * 0.44;
  const rise = Math.min(inner, h * 0.3), spring = h - rise;
  // pillars: plinth, courses of stone, and a moulded stone where the curve starts
  const courses = clamp(Math.round(spring / 0.5), 2, best ? 40 : 14), ch = (spring - 0.34 - 0.18) / courses;
  for (const x of [-hw, hw]) {
    K.on(dark).box(x - t / 2, x + t / 2, 0, 0.34, -t / 2, t / 2, 'y');
    for (let i = 0; i < courses; i++) {
      const a = 0.34 + i * ch, s = i % 2 ? shaft * 0.96 : shaft;
      K.on(i % 2 ? { ...main, colour: shade(main.colour, 1.1) } : main).box(x - s, x + s, a, a + ch, -s, s, 'y');
    }
    K.on(trim).box(x - t / 2, x + t / 2, spring - 0.18, spring, -t / 2, t / 2);
  }
  // the curve, stone by stone, and the filling above it up to the straight top
  const stones = 2 * clamp(Math.round(inner * 2.2), 4, best ? 14 : 8) + 1;
  const depth = t * 0.5;
  const under = (a) => [-Math.cos(a) * inner, spring + Math.sin(a) * rise];
  const ring = Math.min(t * 0.55, rise * 0.45, 0.55);
  const over = (a) => [-Math.cos(a) * (inner + ring), Math.min(h, spring + Math.sin(a) * (rise + ring))];
  const sub = best ? 3 : 2;
  for (let i = 0; i < stones; i++) {
    const key = i === (stones - 1) / 2;
    const s = key ? trim : i % 2 ? { ...main, colour: shade(main.colour, 1.1) } : dark, z = key ? depth : depth * 0.94;
    for (let j = 0; j < sub; j++) {
      const a = (Math.PI * (i + j / sub)) / stones + (j === 0 ? 0.006 : 0), b = (Math.PI * (i + (j + 1) / sub)) / stones - (j === sub - 1 ? 0.006 : 0);
      const [ax, ay] = under(a), [bx, by] = under(b), [cx, cy] = over(b), [dx, dy] = over(a);
      K.on(s).quad([ax, ay, z], [bx, by, z], [cx, cy, z], [dx, dy, z]).quad([bx, by, -z], [ax, ay, -z], [dx, dy, -z], [cx, cy, -z])
        .quad([ax, ay, -z], [bx, by, -z], [bx, by, z], [ax, ay, z]).quad([dx, dy, z], [cx, cy, z], [cx, cy, -z], [dx, dy, -z]);
      if (cy < h - 1e-3 || dy < h - 1e-3) {
        const f = depth * 0.86;
        K.on(main).quad([dx, dy, f], [cx, cy, f], [cx, h, f], [dx, h, f]).quad([cx, cy, -f], [dx, dy, -f], [dx, h, -f], [cx, h, -f]);
      }
    }
  }
  // the spandrels at each side, over the pillars
  for (const s of [-1, 1]) K.on(main).box(Math.min(s * (inner + ring), s * outer), Math.max(s * (inner + ring), s * outer), spring, h, -depth * 0.86, depth * 0.86, 'y');
  // straight top with a cornice
  K.on(main).box(-outer, outer, h, h + t * 0.62, -depth * 0.9, depth * 0.9);
  K.on(trim).box(-outer, outer, h + t * 0.62, h + t * 0.82, -depth * 0.96, depth * 0.96);
  K.on(dark).box(-outer, outer, h + t * 0.82, h + t, -depth, depth);
}

// ---- gazebo ----
function gazebo(K, p, { item, best }) {
  const { radius: r, height: h } = p;
  const floor = body(item, wood()), post = paint(COL.white), beam = paint('#e4e0d6');
  const seg = best ? 48 : 30;
  K.on(wood(shade(COL.wood, 0.75))).lathe([[r - 0.05, 0], [r - 0.05, 0.13]], 6, { flat: true, from: Math.PI / 6 });
  K.on(floor).lathe([[r - 0.02, 0.13], [r - 0.02, 0.2], [0, 0.2]], 6, { flat: true, from: Math.PI / 6 });
  // the gaps between the floor boards
  const flat = (r - 0.02) * Math.cos(Math.PI / 6), planks = clamp(Math.round((2 * flat) / 0.3), 6, best ? 40 : 24);
  for (let i = 1; i < planks; i++) {
    const z = -flat + (2 * flat * i) / planks, x = (r - 0.02) - Math.abs(z) / Math.sqrt(3);
    K.on(wood('#5b3a20'), { castShadow: false }).quad([-x, 0.201, z + 0.008], [x, 0.201, z + 0.008], [x, 0.201, z - 0.008], [-x, 0.201, z - 0.008]);
  }
  const rp = r - 0.3, posts = Array.from({ length: 6 }, (_, i) => (i * Math.PI) / 3);
  K.copies(posts.map((a) => place(Math.cos(a) * rp, 0.2, Math.sin(a) * rp)), (k) => {
    k.on(post).lathe([[0.1, 0], [0.1, 0.16], [0.065, 0.2], [0.075, 0.9], [0.09, 0.95], [0.072, 1.0], [0.058, h - 0.2], [0.1, h - 0.12], [0.1, h]], best ? 16 : 10);
  });
  const at = (a, rr, y) => [Math.cos(a) * rr, y, Math.sin(a) * rr];
  const eave = 0.2 + h;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3, b = ((i + 1) * Math.PI) / 3;
    K.on(beam).beam(at(a, rp, eave - 0.08), at(b, rp, eave - 0.08), 0.12, 0.16);
    // curved braces in the top corners and a fringe under the beam
    for (const [from, to] of [[a, b], [b, a]]) {
      const c = at(from, rp, eave - 0.6), d = [c[0] + (at(to, rp, 0)[0] - at(from, rp, 0)[0]) * 0.18, eave - 0.16, c[2] + (at(to, rp, 0)[2] - at(from, rp, 0)[2]) * 0.18];
      K.on(beam).beam(c, d, 0.05, 0.07);
    }
    const n = best ? 9 : 5;
    for (let j = 1; j < n; j++) { const u = j / n, c = [at(a, rp, 0)[0] * (1 - u) + at(b, rp, 0)[0] * u, eave - 0.16, at(a, rp, 0)[2] * (1 - u) + at(b, rp, 0)[2] * u];
      if (best || u > 0.2) K.on(beam).beam([c[0], eave - 0.3, c[2]], c, 0.035, 0.035, false); }
  }
  // six-sided tiled roof with ribs and a finial, as high as the plain cone
  const R = r * 1.2 - 0.06, top = 0.2 + h + 1.5, peak = top - 0.3;
  const corner = (i, rr, y) => at((i * Math.PI) / 3, rr, y);
  const rows = clamp(Math.round(Math.hypot(R, 1.2) / (best ? 0.24 : 0.45)), 4, best ? 24 : 9);
  const tile = K.on(tiles()), soffit = K.on(wood(shade(COL.wood, 0.85)));
  for (let i = 0; i < 6; i++) tiledSlope(tile, corner(i + 1, R, eave), corner(i, R, eave), [0, peak, 0], [0, peak, 0], rows, Math.min(0.05, (peak - eave) / rows / 3), soffit);
  for (let i = 0; i < 6; i++) K.on(tiles(shade(COL.roof, 0.72))).beam(corner(i, R, eave + 0.02), [0, peak + 0.02, 0], 0.12, 0.09);
  K.on(metal('#d8b45a')).lathe([[0, peak - 0.02], [0.14, peak + 0.04], [0.05, peak + 0.1], [0.11, peak + 0.18], [0, top]], 10);
}

export const TOWER_BUILDERS = Object.freeze({ tower, lighthouse, column, arch, gazebo });
