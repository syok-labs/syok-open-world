// Detailed houses, roofs, shops, warehouses, tall blocks, doors and windows, made piece by piece from the kind's own params. Pure.
// Each builder(K, p, o): K = Kit (src/buildkit.mjs), p = clamped params, o = { item, best, rand }. Everything stays inside the
// plain parts of the same params (src/kinds.mjs); only a roof edge may reach out, sideways, by at most 0.3 m.
import { place, tiledSlope, clamp, shade } from './buildkit.mjs';
import { COL, surf, wood, stone, plaster, brick, tiles, metal, paint, fabric, glass, body } from './buildsurfaces.mjs';
import { BLOCK_TONES } from './kinds-urban.mjs';

const ROOM = surf(COL.room, 'plaster', { roughness: 0.6 });
const pickOf = (rand, list) => list[Math.floor(rand() * list.length) % list.length];
const spread = (n, len) => Array.from({ length: n }, (_, i) => -len / 2 + ((i + 0.5) * len) / n);

// ---- walls and their faces ----
// A face of a rectangular block: where a copy lands for a spot `u` along it (left to right as seen from outside), height y.
const FACES = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };
function onFace(face, hw, hd, u, y) {
  const a = FACES[face];
  if (face === 'front') return place(u, y, hd, a);
  if (face === 'back') return place(-u, y, -hd, a);
  if (face === 'right') return place(hw, y, -u, a);
  return place(-hw, y, u, a);
}

// One window unit: its bottom middle is the origin, the wall is the plane z = 0 and it looks toward +z (at most 0.07 proud).
function windowUnit(K, ww, wh, { frame, jamb = 0.07, sill = true, bars = true }) {
  const x = ww / 2;
  K.on(ROOM, { castShadow: false }).quad([-x, 0, 0.004], [x, 0, 0.004], [x, wh, 0.004], [-x, wh, 0.004]);
  K.on(glass(), { castShadow: false }).quad([-x, 0, 0.022], [x, 0, 0.022], [x, wh, 0.022], [-x, wh, 0.022]);
  const f = K.on(frame);
  f.box(-x - jamb, -x, 0, wh, 0, 0.06, 'z').box(x, x + jamb, 0, wh, 0, 0.06, 'z').box(-x - jamb, x + jamb, wh, wh + 0.07, 0, 0.065, 'z');
  if (bars) f.box(-0.02, 0.02, 0, wh, 0.022, 0.042, 'zyY').box(-x, x, wh * 0.56, wh * 0.56 + 0.035, 0.022, 0.04, 'zxX');
  if (sill) K.on(stone('#cfc8b8')).box(-x - jamb, x + jamb, -0.07, 0, 0, 0.07, 'z');
}

// ---- pitched roofs ----
// A roof over a w (x) by d (z) rectangle whose eaves sit at the wall top `y0` and whose highest point is `topY`.
// form: 'gableX' (ridge along x), 'gableZ', 'hip'. drop: how far the eave may hang below y0.
export function pitchedRoof(K, { w, d, y0, topY, form, drop, roofSurface, wall, trim, best }) {
  const cap = Math.min(0.11, (topY - y0) * 0.18), ridge = topY - cap, rise = ridge - y0;
  const rowsFor = (run) => clamp(Math.round(Math.hypot(run, rise) / (best ? 0.27 : 0.45)), 3, best ? 40 : 12);
  const soffit = K.on(wood(shade(COL.wood, 0.8)));
  const tile = K.on(roofSurface);
  const overhang = (half) => (drop > 0 ? Math.min(0.22, (drop * half) / rise) : 0.22);
  const eaveY = (o, half) => (drop > 0 ? y0 - (o * rise) / half : y0);
  const eaveOut = (half) => half + overhang(half);
  const ridgeBeam = K.on(tiles(shade(roofSurface.colour, 0.75)));
  const capWide = 0.22, capTall = cap * 1.7;
  if (form === 'hip') {
    const half = Math.min(w, d) / 2, o = overhang(half), ye = eaveY(o, half), ex = w / 2 + o, ez = d / 2 + o;
    const rx = Math.max(0, (w - d) / 2), rz = Math.max(0, (d - w) / 2);
    const E = [[-ex, ye, ez], [ex, ye, ez], [ex, ye, -ez], [-ex, ye, -ez]];
    const R = [[-rx, ridge, rz], [rx, ridge, rz], [rx, ridge, -rz], [-rx, ridge, -rz]];
    const rows = rowsFor(half + o), lip = Math.min(0.045, (rise / rows) * 0.4);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tiledSlope(tile, E[i], E[j], R[j], R[i], rows, lip, soffit); }
    for (let i = 0; i < 4; i++) ridgeBeam.beam([E[i][0], E[i][1] + 0.05, E[i][2]], R[i], 0.14, Math.min(0.09, capTall));
    if (rx > 0 || rz > 0) ridgeBeam.beam(R[0], R[2], capWide, capTall);
    return { ridge, eaveY: ye, ex, ez };
  }
  // Worked out with the ridge along x, then turned a quarter turn for a ridge along z (a turn keeps every face outward).
  const alongX = form === 'gableX', len = alongX ? w : d, span = alongX ? d : w;
  const T = alongX ? (p) => p : ([a, y, b]) => [b, y, -a];
  const half = span / 2, o = overhang(half), ye = eaveY(o, half), ez = eaveOut(half), ex = len / 2 + 0.24;
  const rows = rowsFor(ez), lip = Math.min(0.045, (rise / rows) * 0.4);
  const slope = (s) => tiledSlope(tile, T([-s * ex, ye, s * ez]), T([s * ex, ye, s * ez]), T([s * ex, ridge, 0]), T([-s * ex, ridge, 0]), rows, lip, soffit);
  slope(1); slope(-1);
  if (wall) {
    const g = K.on(wall), a = len / 2;
    g.tri(T([a, y0, half]), T([a, y0, -half]), T([a, ridge, 0]));
    g.tri(T([-a, y0, -half]), T([-a, y0, half]), T([-a, ridge, 0]));
  }
  if (trim) {
    const b = K.on(trim);
    const low = drop > 0 ? -0.02 : 0.08;   // a roof standing on the ground keeps its boards above it
    for (const x of [-(ex - 0.03), ex - 0.03]) for (const s of [-1, 1]) b.beam(T([x, ye + low, s * ez]), T([x, ridge - 0.01, 0]), 0.06, Math.min(0.12, cap * 1.6));
    for (const s of [-1, 1]) b.beam(T([-ex, ye + low - 0.01, s * (ez - 0.03)]), T([ex, ye + low - 0.01, s * (ez - 0.03)]), 0.05, 0.07);
  }
  ridgeBeam.beam(T([-ex, ridge, 0]), T([ex, ridge, 0]), capWide, capTall);
  if (best) {
    // round ridge tiles, one after another, and rafter ends under the eaves
    const n = clamp(Math.floor((2 * ex) / 0.42), 2, 90), step = (2 * ex) / n;
    const turn = alongX ? 0 : Math.PI / 2;
    K.copies(spread(n, 2 * ex).map((x) => place(...T([x, ridge + capTall / 2 - 0.02, 0]), turn)), (k) => {
      k.on(tiles(shade(roofSurface.colour, 0.9))).box(-step * 0.2, step * 0.2, 0, Math.min(0.035, cap * 0.2), -0.13, 0.13, 'y');
    });
    if (trim && drop > 0 && o > 0.05) {
      const m = clamp(Math.floor(len / 0.7), 2, 60);
      for (const s of [-1, 1]) K.copies(spread(m, len).map((x) => place(...T([x, y0 - (o * rise) / half / 2 - 0.09, s * (half + o / 2)]), turn)),
        (k) => k.on(wood(shade(COL.wood, 0.9))).box(-0.045, 0.045, -0.04, 0.04, -o / 2, o / 2, 'Y'));
    }
  }
  return { ridge, eaveY: ye, ex: alongX ? ex : ez, ez: alongX ? ez : ex };
}

// ---- house ----
function house(K, p, { item, best, rand }) {
  const { width: w, depth: d, height: h, roofHeight: rh } = p, hw = w / 2, hd = d / 2;
  const wall = body(item, plaster()), trim = paint(COL.white), base = stone();
  const form = pickOf(rand, ['gableX', 'gableZ', 'hip']), dress = pickOf(rand, ['plain', 'shutters', 'flowers']);
  const dw = Math.min(1.2, w / 3), dh = Math.min(2, h * 0.8), jamb = clamp(w / 3 - 0.47 - dw / 2, 0.03, 0.08);

  K.on(wall).box(-hw, hw, 0, h, -hd, hd, 'yY');
  // plinth, open at the door
  const pl = Math.min(0.35, h * 0.12), gap = dw / 2 + jamb;
  K.on(base).box(-hw - 0.05, -gap, 0, pl, hd - 0.02, hd + 0.05, 'y').box(gap, hw + 0.05, 0, pl, hd - 0.02, hd + 0.05, 'y')
    .box(-hw - 0.05, hw + 0.05, 0, pl, -hd - 0.05, -hd + 0.02, 'y')
    .box(hw - 0.02, hw + 0.05, 0, pl, -hd + 0.02, hd - 0.02, 'yzZ').box(-hw - 0.05, -hw + 0.02, 0, pl, -hd + 0.02, hd - 0.02, 'yzZ');
  // corner trim
  const c = K.on(trim);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.box(Math.min(sx * (hw - 0.09), sx * (hw + 0.035)), Math.max(sx * (hw - 0.09), sx * (hw + 0.035)), pl, h,
    Math.min(sz * (hd - 0.09), sz * (hd + 0.035)), Math.max(sz * (hd - 0.09), sz * (hd + 0.035)), 'y');

  // door with frame, raised panels, handle and a step
  const red = wood(pickOf(rand, ['#8a5a33', '#7a3b2e', '#2f5d62', '#34506e']));
  K.on(trim).box(-dw / 2 - jamb, -dw / 2, 0, dh, hd, hd + 0.07, 'zy').box(dw / 2, dw / 2 + jamb, 0, dh, hd, hd + 0.07, 'zy').box(-dw / 2 - jamb, dw / 2 + jamb, dh, dh + 0.09, hd, hd + 0.07, 'z');
  K.on(red).box(-dw / 2, dw / 2, 0, dh, hd, hd + 0.03, 'zy');
  const pw = dw * 0.34;
  for (const x of [-dw * 0.22, dw * 0.22]) for (const [y0, y1] of [[0.18, 0.44], [0.54, 0.88]]) K.on(red).box(x - pw / 2, x + pw / 2, dh * y0, dh * y1, hd + 0.03, hd + 0.048, 'z');
  K.on(metal('#d8b45a')).box(dw * 0.34, dw * 0.42, dh * 0.47, dh * 0.5, hd + 0.03, hd + 0.07, 'z');
  const front = Math.hypot(w, d) / 2 - hd, sd = Math.min(0.35, front);
  K.on(base).box(-dw / 2 - 0.16, dw / 2 + 0.16, 0, 0.09, hd, hd + sd, 'yz');

  // windows: the two of the plain house first, then more where the walls have room
  const ww = 0.8, wh = 0.8, max = best ? 56 : 18, y = h * 0.45;
  const rows = [y];
  if (y > 2.4) rows.push(0.9);
  if (h >= 6.5) rows.push(h * 0.72);
  const xs = [-w / 3, w / 3];
  for (let x = w / 3 - 2.2; x > dw / 2 + 1; x -= 2.2) xs.push(-x, x);
  for (let x = w / 3 + 2.2; x < hw - 0.85; x += 2.2) xs.push(-x, x);
  const fronts = [], others = [];
  for (const wy of rows) for (const x of xs) fronts.push(onFace('front', hw, hd, x, wy));
  for (const wy of rows) {
    for (const u of spread(clamp(Math.floor(d / 3), 1, 5), d)) others.push(onFace('right', hw, hd, u, wy), onFace('left', hw, hd, u, wy));
    for (const u of spread(clamp(Math.floor(w / 3), 1, 6), w)) others.push(onFace('back', hw, hd, u, wy));
  }
  const all = [...fronts, ...others].slice(0, max);
  K.copies(all, (k) => windowUnit(k, ww, wh, { frame: trim, jamb, bars: true }));
  const dressed = fronts.slice(0, all.length);
  if (dress === 'shutters' && w >= 4.6) {
    const s = wood(red.colour);
    K.copies(dressed, (k) => { for (const side of [-1, 1]) {
      const a = side * (ww / 2 + jamb + 0.01), b = side * (ww / 2 + jamb + 0.23);
      k.on(s).box(Math.min(a, b), Math.max(a, b), 0, wh, 0, 0.035, 'z');
      for (const t of [0.2, 0.5, 0.8]) k.on(s).box(Math.min(a, b) + 0.02, Math.max(a, b) - 0.02, wh * t - 0.03, wh * t + 0.03, 0.035, 0.055, 'z');
    } });
  } else if (dress === 'flowers') {
    K.copies(dressed, (k) => {
      k.on(wood()).box(-0.44, 0.44, -0.22, -0.07, 0, 0.068, 'z');
      for (let i = 0; i < 6; i++) k.on(surf(i % 2 ? '#c94f63' : COL.leaf, 'fabric')).box(-0.42 + i * 0.14, -0.3 + i * 0.14, -0.08, i % 2 ? 0.02 : -0.01, 0.005, 0.068, 'zy');
    });
  }

  // roof: eaves never hang low enough to cover the windows or the door
  const drop = clamp(Math.min(h * 0.06, h - (y + wh) - 0.12), 0.04, 0.25);
  const roofColour = pickOf(rand, [COL.roof, COL.roof, '#7a4a3a', '#4d5560']);
  pitchedRoof(K, { w, d, y0: h, topY: h + rh, form, drop, roofSurface: tiles(roofColour), wall, trim, best });
  if (form !== 'hip' && rh >= 1.4) {
    // a small round-headed air vent high in each gable
    const s = Math.min(0.34, rh * 0.18), vy = h + rh * 0.22;
    const vents = form === 'gableZ' ? [onFace('front', hw, hd, 0, vy), onFace('back', hw, hd, 0, vy)] : [onFace('right', hw, hd, 0, vy), onFace('left', hw, hd, 0, vy)];
    K.copies(vents, (k) => windowUnit(k, s * 1.4, s * 1.6, { frame: trim, jamb: 0.05, sill: true, bars: false }));
  }
  // chimney up to the plain roof's height
  const cs = clamp(Math.min(w, d) * 0.11, 0.3, 0.6), cx = form === 'gableZ' ? w * 0.22 : w * 0.25, cz = form === 'gableZ' ? -d * 0.25 : -d * 0.21;
  const ct = h + rh;
  K.on(brick()).box(cx - cs / 2, cx + cs / 2, h, ct - 0.14, cz - cs / 2, cz + cs / 2, 'y');
  K.on(base).box(cx - cs / 2 - 0.05, cx + cs / 2 + 0.05, ct - 0.14, ct - 0.07, cz - cs / 2 - 0.05, cz + cs / 2 + 0.05);
  K.on(brick('#7d3a2e')).box(cx - cs / 4, cx - cs / 16, ct - 0.07, ct, cz - cs / 10, cz + cs / 10, 'y').box(cx + cs / 16, cx + cs / 4, ct - 0.07, ct, cz - cs / 10, cz + cs / 10, 'y');
}

// ---- a roof on its own ----
function roof(K, p, { item, best, rand }) {
  const { width: w, depth: d, height: h } = p;
  const form = pickOf(rand, ['hip', 'gableX', 'gableZ']);
  pitchedRoof(K, { w, d, y0: 0, topY: h, form, drop: 0, roofSurface: body(item, tiles()), wall: plaster(), trim: paint(COL.white), best });
}

// ---- shop ----
function shop(K, p, { item, best, rand }) {
  const { width: w, depth: d, height: h } = p, hw = w / 2, hd = d / 2, inset = 0.07;
  const wall = body(item, plaster()), trim = paint(COL.white), base = stone(), frame = wood(pickOf(rand, ['#2f4f4a', '#3b3f45', '#5a2e2a', '#27405e']));
  const zf = hd - inset;
  K.on(wall).box(-hw + inset, hw - inset, 0, h, -hd + inset, zf, 'yY');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.on(base).box(sx > 0 ? hw - 0.26 : -hw, sx > 0 ? hw : -hw + 0.26, 0, h, sz > 0 ? hd - 0.26 : -hd, sz > 0 ? hd : -hd + 0.26, 'y');
  K.on(base).box(-hw + 0.26, hw - 0.26, h - 0.18, h, zf - 0.02, hd, 'xX').box(-hw + 0.26, hw - 0.26, h - 0.18, h, -hd, -hd + inset + 0.02, 'xX')
    .box(hw - inset - 0.02, hw, h - 0.18, h, -hd + 0.26, hd - 0.26, 'zZ').box(-hw, -hw + inset + 0.02, h - 0.18, h, -hd + 0.26, hd - 0.26, 'zZ');
  // flat roof with a low rim
  K.on(surf(COL.dark, 'asphalt')).box(-hw - 0.06, hw + 0.06, h, h + 0.14, -hd - 0.06, hd + 0.06);
  K.on(base).box(-hw - 0.06, hw + 0.06, h + 0.14, h + 0.3, hd - 0.1, hd + 0.06).box(-hw - 0.06, hw + 0.06, h + 0.14, h + 0.3, -hd - 0.06, -hd + 0.1)
    .box(hw - 0.1, hw + 0.06, h + 0.14, h + 0.3, -hd + 0.1, hd - 0.1).box(-hw - 0.06, -hw + 0.1, h + 0.14, h + 0.3, -hd + 0.1, hd - 0.1);

  // the big window, where the plain shop has it
  const gw = w * 0.6, gh = h * 0.4, gy = 0.5, x0 = -gw / 2, x1 = gw / 2;
  K.on(ROOM, { castShadow: false }).quad([x0, gy, zf + 0.004], [x1, gy, zf + 0.004], [x1, gy + gh, zf + 0.004], [x0, gy + gh, zf + 0.004]);
  // things on show inside
  const n = clamp(Math.floor(gw / 0.55), 2, best ? 20 : 8), goods = ['#c0392b', '#e8c547', '#2e8b57', '#d98cb3'];
  K.on(wood()).box(x0, x1, gy, gy + 0.1, zf, zf + 0.045, 'zxX');
  spread(n, gw).forEach((x, i) => { const bh = gh * (0.18 + rand() * 0.3); K.on(surf(goods[i % goods.length], 'fabric')).box(x - gw / n / 3.4, x + gw / n / 3.4, gy + 0.1, gy + 0.1 + bh, zf + 0.008, zf + 0.03, 'zy'); });
  K.on(glass(), { castShadow: false }).quad([x0, gy, zf + 0.055], [x1, gy, zf + 0.055], [x1, gy + gh, zf + 0.055], [x0, gy + gh, zf + 0.055]);
  const f = K.on(frame);
  f.box(x0 - 0.09, x0, 0.1, gy + gh, zf, hd, 'z').box(x1, x1 + 0.09, 0.1, gy + gh, zf, hd, 'z').box(x0 - 0.09, x1 + 0.09, gy + gh, gy + gh + 0.1, zf, hd, 'z')
    .box(x0, x1, gy - 0.08, gy, zf, hd, 'z').box(x0, x1, 0.1, gy - 0.08, zf, zf + 0.03, 'z');
  const panes = clamp(Math.round(gw / 1.3), 2, best ? 16 : 6);
  for (let i = 1; i < panes; i++) { const x = x0 + (i * gw) / panes; f.box(x - 0.025, x + 0.025, gy, gy + gh, zf + 0.05, hd, 'zyY'); }
  f.box(x0, x1, gy + gh * 0.76, gy + gh * 0.76 + 0.04, zf + 0.05, hd, 'zxX');
  for (let i = 0; i < panes; i++) { const x = x0 + (i * gw) / panes; f.box(x + 0.12, x + gw / panes - 0.12, 0.18, gy - 0.15, zf + 0.03, zf + 0.045, 'z'); }
  // a door beside the window, when there is room for one
  const space = hw - 0.26 - (x1 + 0.09), dw = Math.min(1.1, space - 0.16), dh = Math.min(2.2, h * 0.7 - 0.22);
  if (dw >= 0.6) {
    const x = x1 + 0.09 + space / 2;
    K.on(frame).box(x - dw / 2 - 0.07, x - dw / 2, 0, dh, zf, hd, 'zy').box(x + dw / 2, x + dw / 2 + 0.07, 0, dh, zf, hd, 'zy').box(x - dw / 2 - 0.07, x + dw / 2 + 0.07, dh, dh + 0.08, zf, hd, 'z')
      .box(x - dw / 2, x + dw / 2, 0, dh * 0.38, zf, zf + 0.04, 'zy').box(x - dw / 2, x + dw / 2, dh * 0.92, dh, zf, zf + 0.04, 'z')
      .box(x - dw / 2, x - dw / 2 + 0.09, dh * 0.38, dh * 0.92, zf, zf + 0.04, 'z').box(x + dw / 2 - 0.09, x + dw / 2, dh * 0.38, dh * 0.92, zf, zf + 0.04, 'z');
    K.on(ROOM, { castShadow: false }).quad([x - dw / 2, 0, zf + 0.003], [x + dw / 2, 0, zf + 0.003], [x + dw / 2, dh, zf + 0.003], [x - dw / 2, dh, zf + 0.003]);
    K.on(glass(), { castShadow: false }).quad([x - dw / 2 + 0.09, dh * 0.38, zf + 0.02], [x + dw / 2 - 0.09, dh * 0.38, zf + 0.02], [x + dw / 2 - 0.09, dh * 0.92, zf + 0.02], [x - dw / 2 + 0.09, dh * 0.92, zf + 0.02]);
    K.on(metal('#d8b45a')).box(x - dw / 2 + 0.11, x - dw / 2 + 0.15, dh * 0.45, dh * 0.55, zf + 0.04, hd, 'z');
  }
  // striped awning, sloping from the wall out to where the plain shop's awning ends
  const yb = h * 0.7 + 0.2, yf = h * 0.7 + 0.02, za = hd + 1.5;
  const stripes = clamp(2 * Math.round(w / 1.2) + 1, 5, 41), sw = w / stripes, cloth = [fabric(pickOf(rand, [COL.red, '#2e5fa8', '#2e7d5b', '#d9822b'])), fabric(COL.white)];
  for (let i = 0; i < stripes; i++) {
    const a = -hw + i * sw, b = a + sw, m = K.on(cloth[i % 2]);
    m.quad([a, yf, za], [b, yf, za], [b, yb, zf], [a, yb, zf]);
    m.quad([a, yf - 0.16, za], [b, yf - 0.16, za], [b, yf, za], [a, yf, za]);
    m.tri([a, yf - 0.16, za], [(a + b) / 2, yf - 0.24, za], [b, yf - 0.16, za]);
  }
  for (const x of [-hw + 0.1, hw - 0.1]) K.on(metal(COL.dark)).beam([x, yb - 0.55, zf], [x, yf - 0.02, za - 0.06], 0.04, 0.04);
  // sign board with its raised lettering (plain bars: no words are made up)
  const s0 = h * 0.7 + 0.3, s1 = Math.min(h - 0.2, s0 + 0.62);
  if (s1 - s0 > 0.22) {
    K.on(frame).box(-w * 0.36, w * 0.36, s0, s1, zf, hd - 0.01, 'z');
    let x = -w * 0.28;
    const mid = (s0 + s1) / 2, tall = (s1 - s0) * 0.17;
    while (x < w * 0.25) {   // 'words': blocks of uneven length with a gap between, a smaller line under them
      const len = 0.35 + rand() * 0.6, end = Math.min(w * 0.28, x + len);
      K.on(paint('#f3e7c4')).box(x, end, mid, mid + tall, hd - 0.01, hd, 'z').box(x + 0.08, Math.max(x + 0.09, end - 0.14), mid - tall * 1.1, mid - tall * 0.4, hd - 0.01, hd, 'z');
      x += len + 0.2;
    }
  }
  // windows upstairs (only a tall shop) and on the other three sides
  const ups = [], uy = h * 0.7 + 1.25;
  if (uy + 1.05 < h - 0.25) for (const u of spread(clamp(Math.floor(w / 2.4), 1, 8), w - 0.6)) ups.push(onFace('front', hw - inset, zf, u, uy));
  if (h >= 3.4) {
    for (const u of spread(clamp(Math.floor(d / 3.5), 1, 4), d - 0.8)) ups.push(onFace('right', hw - inset, zf, u, 1.2), onFace('left', hw - inset, zf, u, 1.2));
    for (const u of spread(clamp(Math.floor(w / 3.5), 1, 4), w - 0.8)) ups.push(onFace('back', hw - inset, hd - inset, u, 1.2));
  }
  K.copies(ups.slice(0, best ? 30 : 12), (k) => windowUnit(k, 0.8, 1.0, { frame: trim }));
}

// ---- warehouse ----
function warehouse(K, p, { item, best, rand }) {
  const { width: w, depth: d, height: h } = p, hw = w / 2, hd = d / 2;
  const skin = body(item, metal(pickOf(rand, ['#6c7a89', '#8a8f86', '#7d8f9c']))), dark = metal(COL.dark), base = surf('#8c8a84', 'concrete');
  K.on(skin).box(-hw, hw, 0, h, -hd, hd, 'yY');
  K.on(base).box(-hw - 0.05, hw + 0.05, 0, 0.3, hd - 0.02, hd + 0.045, 'y').box(-hw - 0.05, hw + 0.05, 0, 0.3, -hd - 0.045, -hd + 0.02, 'y')
    .box(hw - 0.02, hw + 0.045, 0, 0.3, -hd + 0.02, hd - 0.02, 'yzZ').box(-hw - 0.045, -hw + 0.02, 0, 0.3, -hd + 0.02, hd - 0.02, 'yzZ');
  const dw = Math.min(5, w / 2), dh = Math.min(4, h * 0.8);
  // upright ribs of the sheet walls
  const gapOf = Math.max(best ? 0.55 : 1.1, (2 * w + 2 * d) / (best ? 300 : 110));
  const ribs = [];
  for (const [face, len] of [['front', w], ['back', w], ['right', d], ['left', d]]) for (const u of spread(Math.max(1, Math.floor(len / gapOf)), len)) {
    if (face === 'front' && Math.abs(u) < dw / 2 + 0.25) continue;
    ribs.push(onFace(face, hw, hd, u, 0));
  }
  K.copies(ribs, (k) => k.on(skin).box(-0.06, 0.06, 0.3, h, 0, 0.04, 'zyY'));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.on(dark).box(Math.min(sx * (hw - 0.1), sx * (hw + 0.05)), Math.max(sx * (hw - 0.1), sx * (hw + 0.05)), 0, h,
    Math.min(sz * (hd - 0.1), sz * (hd + 0.05)), Math.max(sz * (hd - 0.1), sz * (hd + 0.05)), 'y');
  // two big sliding doors on a rail
  const leaf = metal('#4d5661');
  for (const s of [-1, 1]) {
    const a = Math.min(s * 0.03, (s * dw) / 2), b = Math.max(s * 0.03, (s * dw) / 2);
    K.on(leaf).box(a, b, 0, dh, hd, hd + 0.05, 'zy');
    for (let y = 0.35; y < dh - 0.15; y += best ? 0.45 : 0.9) K.on(leaf).box(a + 0.08, b - 0.08, y, y + 0.09, hd + 0.05, hd + 0.068, 'z');
    K.on(metal('#d8d8d8')).box(s * 0.12 - 0.03, s * 0.12 + 0.03, dh * 0.4, dh * 0.55, hd + 0.05, hd + 0.07, 'z');
    K.on(paint(COL.yellow)).box(s * (dw / 2 + 0.12) - 0.07, s * (dw / 2 + 0.12) + 0.07, 0, Math.min(1.1, dh), hd, hd + 0.07, 'zy');
  }
  K.on(dark).box(-hw + 0.1 > -dw ? -hw + 0.1 : -dw, hw - 0.1 < dw ? hw - 0.1 : dw, dh + 0.04, dh + 0.18, hd, hd + 0.07, 'z');
  // a side door and high windows where there is room
  const px = dw / 2 + 1.1;
  if (px + 0.6 < hw - 0.2) K.on(paint('#3f5f7a')).box(px - 0.45, px + 0.45, 0, Math.min(2.1, dh), hd, hd + 0.055, 'zy');
  const wy = h - 1.15;
  if (wy > dh + 0.35) {
    const wins = [];
    for (const [face, len] of [['front', w], ['back', w], ['right', d], ['left', d]]) for (const u of spread(clamp(Math.floor(len / 3.6), 1, best ? 10 : 5), len - 1)) wins.push(onFace(face, hw, hd, u, wy));
    K.copies(wins, (k) => windowUnit(k, 1.6, 0.7, { frame: dark, sill: false }));
  }
  // a low pitched sheet roof with standing ribs and vents
  const alongX = w >= d, len = alongX ? w : d, span = alongX ? d : w, T = alongX ? (q) => q : ([a, y, b]) => [b, y, -a];
  const half = span / 2, o = 0.2, ex = len / 2 + 0.22, ez = half + o, ridge = h + 1.4, ye = h - 0.04;
  const sheet = metal('#4a525c');
  for (const s of [-1, 1]) K.on(sheet).quad(T([-s * ex, ye, s * ez]), T([s * ex, ye, s * ez]), T([s * ex, ridge, 0]), T([-s * ex, ridge, 0]));
  for (const s of [-1, 1]) K.on(sheet).quad(T([-s * ex, ye, s * ez]), T([-s * ex, ridge, 0]), T([s * ex, ridge, 0]), T([s * ex, ye, s * ez]));   // underside
  const a = len / 2;
  K.on(skin).tri(T([a, h, half]), T([a, h, -half]), T([a, ridge, 0])).tri(T([-a, h, -half]), T([-a, h, half]), T([-a, ridge, 0]));
  const m = clamp(Math.floor((2 * ex) / (best ? 0.8 : 1.6)), 2, best ? 70 : 34);
  for (const s of [-1, 1]) K.copies(spread(m, 2 * ex - 0.1).map((x) => place(...T([x, 0, 0]), alongX ? 0 : Math.PI / 2)), (k) => k.on(metal('#5d6672')).beam([0, ye + 0.03, s * ez], [0, ridge + 0.02, 0], 0.09, 0.07, false));
  K.on(dark).beam(T([-ex, ridge, 0]), T([ex, ridge, 0]), 0.34, 0.12);
  for (const x of spread(clamp(Math.floor(len / 6), 1, 7), len)) { const [vx, , vz] = T([x, 0, 0]); K.on(dark).lathe([[0, ridge], [0.16, ridge], [0.16, ridge + 0.06], [0.28, ridge + 0.06], [0, h + 1.5]], 8, { x: vx, z: vz, flat: true }); }
}

// ---- tall block ----
function towerBlock(K, p, { item, best, rand }) {
  const { width: w, depth: d } = p, n = Math.round(p.floors), h = n * 3.2, hw = w / 2, hd = d / 2;
  const tone = BLOCK_TONES[clamp(Math.round(p.tone), 0, BLOCK_TONES.length - 1)];
  const wall = body(item, plaster(tone)), slab = surf(shade(tone, 0.72), 'concrete'), frame = paint(COL.white);
  const pane = surf(Math.round(p.tone) === 2 ? '#cfeaf5' : '#5d7f93', 'glass', { roughness: 0.08, metalness: 0.45 }), blind = paint('#d8d2c2');
  K.on(wall).box(-hw, hw, 0, h, -hd, hd, 'yY');
  for (let i = 1; i <= n; i++) K.on(slab).box(-hw - 0.055, hw + 0.055, i * 3.2 - 0.3, i * 3.2 - 0.02, -hd - 0.055, hd + 0.055, i === n ? 'Y' : '');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.on(slab).box(Math.min(sx * (hw - 0.3), sx * (hw + 0.058)), Math.max(sx * (hw - 0.3), sx * (hw + 0.058)), 0, h,
    Math.min(sz * (hd - 0.3), sz * (hd + 0.058)), Math.max(sz * (hd - 0.3), sz * (hd + 0.058)), 'yY');
  const dw = Math.min(2.4, w / 2), most = best ? 10 : 6;
  const lit = [], shut = [];
  let cell = 2;
  const cols = (len) => clamp(Math.floor((len - 0.6) / 2.3), 1, most);
  for (const [face, len] of [['front', w], ['back', w], ['right', d], ['left', d]]) cell = Math.min(cell, ((len - 0.6) / cols(len)) * 0.7);
  const ww = Math.min(1.5, cell), wh = 1.55;
  for (let i = 0; i < n; i++) for (const [face, len] of [['front', w], ['back', w], ['right', d], ['left', d]]) for (const u of spread(cols(len), len - 0.6)) {
    if (i === 0 && face === 'front' && Math.abs(u) < dw / 2 + ww / 2 + 0.15) continue;
    (rand() < 0.16 ? shut : lit).push(onFace(face, hw, hd, u, i * 3.2 + 0.95));
  }
  const unit = (glassSurface) => (k) => {
    const x = ww / 2;
    k.on(glassSurface, { castShadow: false }).quad([-x, 0, 0.02], [x, 0, 0.02], [x, wh, 0.02], [-x, wh, 0.02]);
    k.on(frame, { castShadow: false }).quad([-0.03, 0, 0.035], [0.03, 0, 0.035], [0.03, wh, 0.035], [-0.03, wh, 0.035]);
    if (best) k.on(frame).box(-x - 0.06, x + 0.06, -0.09, 0, 0, 0.058, 'zxX').quad([-x, wh - 0.07, 0.035], [x, wh - 0.07, 0.035], [x, wh, 0.035], [-x, wh, 0.035]);
  };
  K.copies(lit, unit(pane)); K.copies(shut, unit(blind));
  // entrance and canopy
  K.on(surf('#222428', 'glass', { roughness: 0.1, metalness: 0.4 })).box(-dw / 2, dw / 2, 0, 2.6, hd, hd + 0.08, 'zy');
  const f = K.on(metal('#c9cdd2'));
  for (const x of [-dw / 2, 0, dw / 2]) f.box(x - 0.04, x + 0.04, 0, 2.6, hd + 0.08, hd + 0.14, 'z');
  f.box(-dw / 2, dw / 2, 2.52, 2.62, hd + 0.08, hd + 0.14, 'z');
  const cw = Math.min(3.6, w * 0.7) / 2;
  K.on(surf(COL.dark, 'metal')).box(-cw, cw, 2.7, 2.9, hd, hd + 1.2, 'z');
  for (const x of [-cw + 0.1, cw - 0.1]) K.on(metal()).box(x - 0.04, x + 0.04, 0, 2.7, hd + 1.05, hd + 1.13, 'yY');
  // roof rim and the plant on top
  const deck = surf(COL.dark, 'asphalt');
  K.on(deck).box(-hw - 0.2, hw + 0.2, h, h + 0.18, -hd - 0.2, hd + 0.2);
  K.on(slab).box(-hw - 0.2, hw + 0.2, h + 0.18, h + 0.55, hd + 0.02, hd + 0.2).box(-hw - 0.2, hw + 0.2, h + 0.18, h + 0.55, -hd - 0.2, -hd - 0.02)
    .box(hw + 0.02, hw + 0.2, h + 0.18, h + 0.55, -hd - 0.02, hd + 0.02).box(-hw - 0.2, -hw - 0.02, h + 0.18, h + 0.55, -hd - 0.02, hd + 0.02);
  const px = w * 0.15, pz = d * 0.15;
  K.on(surf('#9a9a96', 'metal')).box(-px, px, h + 0.18, h + 1.6, -pz, pz, 'y');
  for (let y = h + 0.45; y < h + 1.45; y += 0.25) K.on(metal(COL.dark)).box(-px * 0.8, px * 0.8, y, y + 0.1, pz, pz + 0.03, 'z');
  for (const x of [-px * 0.5, px * 0.5]) K.on(metal()).lathe([[0, h + 1.6], [Math.min(0.5, pz * 0.6), h + 1.6], [Math.min(0.5, pz * 0.6), h + 1.76], [0, h + 1.8]], 10, { x });
  for (const [x, z] of [[-0.3 * w, 0.28 * d], [0.32 * w, -0.3 * d]]) K.on(metal()).box(x - 0.3, x + 0.3, h + 0.18, h + 0.75, z - 0.3, z + 0.3, 'y');
}

// ---- a door on its own ----
function door(K, p, { item, best }) {
  const { width: w, height: h } = p, hw = w / 2;
  const frame = wood(), leaf = body(item, wood(COL.red));
  K.on(frame).box(-hw - 0.1, -hw, 0, h, -0.06, 0.06, 'y').box(hw, hw + 0.1, 0, h, -0.06, 0.06, 'y').box(-hw - 0.1, hw + 0.1, h, h + 0.1, -0.075, 0.075);
  for (const x of [-hw - 0.1, hw + 0.065]) K.on(frame).box(x, x + 0.035, 0, h, -0.075, -0.06, 'y').box(x, x + 0.035, 0, h, 0.06, 0.075, 'y');
  K.on(stone()).box(-hw, hw, 0, 0.025, -0.075, 0.075, 'y');
  K.on(leaf).box(-hw, hw, 0.025, h, -0.028, 0.028);
  const cols = w >= 0.85 ? 2 : 1, cw = w / cols;
  for (let c = 0; c < cols; c++) for (const [a, b] of [[0.08, 0.3], [0.36, 0.66], [0.72, 0.93]]) {
    const x = -hw + c * cw + cw * 0.18, x2 = x + cw * 0.64;
    for (const [z0, z1] of [[0.028, 0.042], [-0.042, -0.028]]) {
      K.on(leaf).box(x, x2, h * a, h * a + 0.035, z0, z1).box(x, x2, h * b - 0.035, h * b, z0, z1).box(x, x + 0.035, h * a + 0.035, h * b - 0.035, z0, z1).box(x2 - 0.035, x2, h * a + 0.035, h * b - 0.035, z0, z1);
      if (best) K.on(leaf).box(x + 0.07, x2 - 0.07, h * a + 0.07, h * b - 0.07, z0 > 0 ? z0 : z0 + 0.007, z0 > 0 ? z1 - 0.007 : z1);
    }
  }
  const brass = metal('#d8b45a'), hx = hw - 0.09;
  for (const s of [-1, 1]) K.on(brass).box(hx - 0.025, hx + 0.025, h * 0.46, h * 0.53, Math.min(s * 0.028, s * 0.042), Math.max(s * 0.028, s * 0.042))
    .box(hx - 0.09, hx + 0.02, h * 0.495, h * 0.515, Math.min(s * 0.045, s * 0.07), Math.max(s * 0.045, s * 0.07));
  for (const y of [h * 0.15, h * 0.82]) K.on(metal(COL.dark)).box(-hw, -hw + 0.16, y, y + 0.05, 0.028, 0.045).box(-hw, -hw + 0.16, y, y + 0.05, -0.045, -0.028);
}

// ---- a window on its own ----
function windowFrame(K, p, { item }) {
  const { width: w, height: h } = p, hw = w / 2;
  const frame = body(item, paint(COL.white));
  K.on(frame).box(-hw - 0.1, -hw, 0.1, h + 0.1, -0.05, 0.05, 'yY').box(hw, hw + 0.1, 0.1, h + 0.1, -0.05, 0.05, 'yY')
    .box(-hw - 0.1, hw + 0.1, h + 0.1, h + 0.2, -0.055, 0.055);
  K.on(stone('#d9d4c8')).box(-hw - 0.1, hw + 0.1, 0, 0.065, -0.06, 0.06);
  K.on(frame).box(-hw - 0.085, hw + 0.085, 0.065, 0.1, -0.05, 0.05);
  const bars = K.on(frame);
  const cols = Math.max(2, Math.round(w / 0.55)), rows = Math.max(2, Math.round(h / 0.6));
  for (let i = 1; i < cols; i++) { const x = -hw + (i * w) / cols; bars.box(x - 0.018, x + 0.018, 0.1, h + 0.1, -0.03, 0.03, 'yY'); }
  for (let i = 1; i < rows; i++) { const y = 0.1 + (i * h) / rows; bars.box(-hw, hw, y - 0.018, y + 0.018, -0.028, 0.028, 'xX'); }
  K.on(glass(), { castShadow: false }).quad([-hw, 0.1, 0], [hw, 0.1, 0], [hw, h + 0.1, 0], [-hw, h + 0.1, 0]).quad([hw, 0.1, -0.001], [-hw, 0.1, -0.001], [-hw, h + 0.1, -0.001], [hw, h + 0.1, -0.001]);
}

export const HOUSE_BUILDERS = Object.freeze({ house, roof, shop, warehouse, tower_block: towerBlock, door, window_frame: windowFrame });
