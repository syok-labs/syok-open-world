// Detailed bridges, piers, fences, walls, street lamps, benches, stairs, signs and flags. Pure. Same rules as src/build-houses.mjs.
import { place, clamp, shade } from './buildkit.mjs';
import { COL, surf, wood, stone, metal, paint, glass, glow, fabric, body } from './buildsurfaces.mjs';

const spread = (n, len) => Array.from({ length: n }, (_, i) => -len / 2 + ((i + 0.5) * len) / n);
// A copy moved to (x, y, z) and tipped up by `a` radians along x (for planks on a curve).
const tip = (x, y, z, a, sx = 1, sz = 1) => [Math.cos(a) * sx, Math.sin(a) * sx, 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, sz, 0, x, y, z, 1];

// ---- bridge: an arched deck along x, rails each side, stone ends ----
function bridge(K, p, { item, best, rand }) {
  const { length: L, width: w, height: h } = p, half = L / 2;
  const rise = Math.min(0.8, h * 0.35, L * 0.045);                 // the middle of the deck is where the plain deck is; the ends come down a little
  const top = (x) => h + 0.4 - rise * (x / half) ** 2, slope = (x) => Math.atan((-2 * rise * x) / (half * half));
  const under = (x) => top(x) - 0.25;
  const masonry = body(item, stone()), ring = body(item, stone('#b9b6ad')), timber = body(item, wood()), rail = wood(shade(COL.wood, 0.82));
  const segs = clamp(Math.round(L / (best ? 0.8 : 1.8)), 6, best ? 56 : 24);
  const xs = Array.from({ length: segs + 1 }, (_, i) => -half + (i * L) / segs);
  // planks across the deck, each a little different
  const count = clamp(Math.round(L / (best ? 0.26 : 0.42)), 8, best ? 240 : 100), step = L / count;
  const light = [], darker = [];
  spread(count, L).forEach((x) => (rand() < 0.5 ? light : darker).push(tip(x, top(x), 0, slope(x), step / Math.cos(slope(x)) * 0.9)));
  const plank = (surface) => (k) => k.on(surface).box(-0.5, 0.5, -0.09, -0.002, -w / 2 + 0.03, w / 2 - 0.03, 'y');
  K.copies(light, plank(timber)); K.copies(darker, plank({ ...timber, colour: shade(timber.colour, 0.86) }));
  // the deck under the planks
  for (let i = 0; i < segs; i++) {
    const a = xs[i], b = xs[i + 1], za = w / 2 - 0.02;
    K.on(masonry).quad([a, under(a), za], [b, under(b), za], [b, top(b) - 0.09, za], [a, top(a) - 0.09, za])
      .quad([b, under(b), -za], [a, under(a), -za], [a, top(a) - 0.09, -za], [b, top(b) - 0.09, -za])
      .quad([a, under(a), -za], [b, under(b), -za], [b, under(b), za], [a, under(a), za]);
  }
  // abutments where the plain piers are
  for (const s of [-1, 1]) {
    const a = s < 0 ? -half : half - 1, b = a + 1;
    K.on(masonry).quad([a, 0, w / 2], [b, 0, w / 2], [b, under(b), w / 2], [a, under(a), w / 2]).quad([b, 0, -w / 2], [a, 0, -w / 2], [a, under(a), -w / 2], [b, under(b), -w / 2])
      .quad([a, 0, -w / 2], [a, 0, w / 2], [a, under(a), w / 2], [a, under(a), -w / 2]).quad([b, 0, w / 2], [b, 0, -w / 2], [b, under(b), -w / 2], [b, under(b), w / 2])
      .quad([a, under(a), w / 2], [b, under(b), w / 2], [b, under(b), -w / 2], [a, under(a), -w / 2]);
    const rows = clamp(Math.floor(under(a) / 0.45), 1, 8);
    for (let i = 1; i < rows; i++) K.on(ring).box(a + 0.001, b - 0.001, (i * under(s < 0 ? a : b)) / rows - 0.03, (i * under(s < 0 ? a : b)) / rows + 0.03, -w / 2, w / 2, 'xX');
  }
  // the arch under the deck, along both edges
  const inner = half - 1, spring = h * 0.2;
  const curve = (x) => spring + (under(0) - 0.16 - spring) * (1 - (x / inner) ** 2);
  const n = clamp(Math.round((2 * inner) / (best ? 0.6 : 1.4)), 6, best ? 64 : 24);
  for (const s of [-1, 1]) {
    const z0 = s * (w / 2 - 0.3), z1 = s * (w / 2), zf = Math.max(z0, z1), zb = Math.min(z0, z1);
    for (let i = 0; i < n; i++) {
      const a = -inner + (2 * inner * i) / n, b = -inner + (2 * inner * (i + 1)) / n;
      const ya = curve(a), yb = curve(b), ha = Math.min(ya + 0.22, under(a)), hb = Math.min(yb + 0.22, under(b));
      const stoneOf = i % 2 ? ring : { ...ring, colour: shade(ring.colour, 0.84) };
      K.on(stoneOf).quad([a, ya, zf], [b, yb, zf], [b, hb, zf], [a, ha, zf]).quad([b, yb, zb], [a, ya, zb], [a, ha, zb], [b, hb, zb])
        .quad([a, ya, zb], [b, yb, zb], [b, yb, zf], [a, ya, zf]);
      // the wall between the arch and the deck
      const zm = s * (w / 2 - 0.08), zn = s * (w / 2 - 0.18);
      K.on(masonry).quad([a, ha, Math.max(zm, zn)], [b, hb, Math.max(zm, zn)], [b, under(b), Math.max(zm, zn)], [a, under(a), Math.max(zm, zn)])
        .quad([b, hb, Math.min(zm, zn)], [a, ha, Math.min(zm, zn)], [a, under(a), Math.min(zm, zn)], [b, under(b), Math.min(zm, zn)]);
    }
  }
  // posts, handrails and upright bars on both sides
  const bays = clamp(Math.round(L / 1.9), 2, best ? 34 : 14);
  const ends = half - 0.08, postAt = Array.from({ length: bays + 1 }, (_, i) => -ends + (2 * ends * i) / bays);
  for (const s of [-1, 1]) {
    const z = s * (w / 2 - 0.1);
    for (const x of postAt) K.on(rail).box(x - 0.07, x + 0.07, top(x) - 0.2, top(x) + 0.55, z - 0.07, z + 0.07, 'y').box(x - 0.08, x + 0.08, top(x) + 0.55, top(x) + 0.598, z - 0.08, z + 0.08);
    for (let i = 0; i < segs; i++) {
      const a = clamp(xs[i], -ends, ends), b = clamp(xs[i + 1], -ends, ends);
      K.on(rail).beam([a, top(a) + 0.5, z], [b, top(b) + 0.5, z], 0.11, 0.08, false).beam([a, top(a) + 0.14, z], [b, top(b) + 0.14, z], 0.07, 0.05, false);
    }
  }
  const bars = clamp(Math.round(L / (best ? 0.22 : 0.45)), 6, best ? 220 : 60), list = [];
  for (const s of [-1, 1]) for (const x of spread(bars, 2 * ends)) if (!postAt.some((q) => Math.abs(q - x) < 0.11)) list.push(place(x, top(x) + 0.14, s * (w / 2 - 0.1)));
  K.copies(list, (k) => k.on(rail).box(-0.024, 0.024, 0, 0.34, -0.024, 0.024, 'yY'));
}

// ---- pier ----
function pier(K, p, { item, best, rand }) {
  const { length: L, width: w, height: h } = p, hl = L / 2, hw = w / 2;
  const deck = body(item, wood()), pile = body(item, wood('#5a4632')), brace = wood('#4a3a2a'), iron = metal(COL.dark);
  const count = clamp(Math.round(L / (best ? 0.25 : 0.42)), 8, best ? 240 : 140), step = L / count;
  const a = [], b = [];
  for (const x of spread(count, L)) (rand() < 0.5 ? a : b).push(place(x, h + 0.3, 0, 0, step * 0.9, 1, 1 - rand() * 0.035));
  const plank = (s) => (k) => k.on(s).box(-0.5, 0.5, -0.08, 0, -hw, hw);
  K.copies(a, plank(deck)); K.copies(b, plank({ ...deck, colour: shade(deck.colour, 0.84) }));
  for (const z of [-hw + 0.2, hw - 0.2]) K.on(brace).box(-hl, hl, h + 0.04, h + 0.22, z - 0.07, z + 0.07);
  for (const z of [-hw + 0.03, hw - 0.03]) K.on(pile).box(-hl, hl, h + 0.1, h + 0.215, z - 0.03, z + 0.03);
  // the piles of the plain pier (five pairs), with collars, cross braces and a rail to tie boats to
  const xs = Array.from({ length: 5 }, (_, i) => -hl + 0.3 + (i * (L - 0.6)) / 4);
  const spots = xs.flatMap((x) => [place(x, 0, hw - 0.2), place(x, 0, -hw + 0.2)]);
  K.copies(spots, (k) => {
    k.on(pile).lathe([[0, 0], [0.15, 0], [0.13, h + 0.06], [0, h + 0.06]], best ? 14 : 8);
    k.on(iron).lathe([[0.135, h * 0.72], [0.149, h * 0.72], [0.149, h * 0.72 + 0.06], [0.135, h * 0.72 + 0.06]], best ? 14 : 8);
  });
  for (const x of xs) K.on(brace).beam([x, h * 0.12, -hw + 0.2], [x, h * 0.9, hw - 0.2], 0.07, 0.07).beam([x, h * 0.9, -hw + 0.2], [x, h * 0.12, hw - 0.2], 0.07, 0.07);
  for (const z of [-hw + 0.04, hw - 0.04]) {
    K.on(brace).box(-hl + 0.1, hl - 0.1, h * 0.45, h * 0.45 + 0.09, z - 0.035, z + 0.035);
    K.copies(xs.map((x) => place(x, 0, z)), (k) => k.on(pile).box(-0.07, 0.07, 0, h + 0.1, -0.035, 0.035, 'y'));
  }
}

// ---- fence ----
function fence(K, p, { item }) {
  const { length: L, height: h } = p, hl = L / 2, n = Math.round(p.posts);
  const timber = body(item, wood(shade(COL.wood, 1.12))), post = body(item, wood(COL.wood));
  const posts = Array.from({ length: n }, (_, i) => -hl + (i * L) / (n - 1));
  K.copies(posts.map((x) => place(x, 0, 0)), (k) => {
    k.on(post).box(-0.058, 0.058, 0, h - 0.07, -0.058, 0.058, 'y');
    k.on(post).lathe([[0.085, h - 0.07], [0, h]], 4, { flat: true, from: Math.PI / 4 });
  });
  for (const y of [h * 0.7, h * 0.3]) K.on(post).box(-hl, hl, y, Math.min(h, y + 0.09), -0.035, 0.035);
  const count = clamp(Math.round(L / 0.19), 3, 150), list = [];
  for (const x of spread(count, L)) if (!posts.some((q) => Math.abs(q - x) < 0.12)) list.push(place(x, 0, 0));
  const top = h * 0.9, shoulder = top - Math.min(0.09, h * 0.08);
  K.copies(list, (k) => {
    k.on(timber).box(-0.042, 0.042, Math.min(0.07, h * 0.1), shoulder, 0.035, 0.058, 'Y');
    k.on(timber).tri([-0.042, shoulder, 0.058], [0.042, shoulder, 0.058], [0, top, 0.058]).tri([0.042, shoulder, 0.035], [-0.042, shoulder, 0.035], [0, top, 0.035])
      .quad([-0.042, shoulder, 0.035], [-0.042, shoulder, 0.058], [0, top, 0.058], [0, top, 0.035]).quad([0.042, shoulder, 0.058], [0.042, shoulder, 0.035], [0, top, 0.035], [0, top, 0.058]);
  });
}

// ---- wall ----
function wall(K, p, { item, best, rand }) {
  const { length: L, height: h, thickness: t } = p, hl = L / 2;
  const blocks = body(item, stone()), mortar = { ...blocks, colour: shade(blocks.colour, 0.66) }, cap = stone('#b4b0a6');
  K.on(mortar).box(-hl + 0.01, hl - 0.01, 0, h, -t / 2 + 0.022, t / 2 - 0.022, 'yY');
  // courses of stones on both faces; bigger stones when the wall is very large, to stay within the budget
  const most = best ? 900 : 200;
  let ch = Math.max(0.28, h / 16);
  while (2 * Math.max(1, Math.round(h / ch)) * (L / (ch * 2.3) + 1) > most) ch *= 1.08;
  const rows = Math.max(1, Math.round(h / ch)), rh = h / rows, shades = [[], [], []];
  for (const side of [1, -1]) for (let j = 0; j < rows; j++) {
    let x = -hl;
    let first = j % 2 === 1;
    while (x < hl - 1e-6) {
      let len = rh * 2.3 * (0.75 + rand() * 0.5) * (first ? 0.5 : 1); first = false;
      if (hl - x - len < rh * 0.8) len = hl - x;
      const gap = Math.min(0.025, rh * 0.08);
      // side -1: the same block turned half way round, so its face still looks outward
      shades[Math.floor(rand() * 3) % 3].push(side > 0 ? place(x + gap / 2, j * rh + gap / 2, t / 2 - 0.03, 0, len - gap, rh - gap, 1) : place(x + len - gap / 2, j * rh + gap / 2, -t / 2 + 0.03, Math.PI, len - gap, rh - gap, 1));
      x += len;
    }
  }
  shades.forEach((list, i) => K.copies(list, (k) => k.on({ ...blocks, colour: shade(blocks.colour, [1, 0.9, 1.09][i]) }).box(0, 1, 0, 1, 0, 0.03, 'z')));
  // coping stones along the top, weathered to a slight ridge
  const n = clamp(Math.round(L / 0.9), 1, best ? 70 : 40), len = L / n;
  const e = t * 0.6;
  K.copies(spread(n, L).map((x) => place(x, h, 0, 0, len - 0.02, 1, 1)), (k) => {
    k.on(cap).box(-0.5, 0.5, 0, 0.13, -e, e, 'Y');
    k.on(cap).quad([-0.5, 0.13, e], [0.5, 0.13, e], [0.5, 0.2, 0], [-0.5, 0.2, 0]).quad([0.5, 0.13, -e], [-0.5, 0.13, -e], [-0.5, 0.2, 0], [0.5, 0.2, 0])
      .tri([0.5, 0.13, e], [0.5, 0.13, -e], [0.5, 0.2, 0]).tri([-0.5, 0.13, -e], [-0.5, 0.13, e], [-0.5, 0.2, 0]);
  });
}

// ---- street lamp ----
function lampPost(K, p, { item, best, rand }) {
  const h = p.height, seg = best ? 20 : 10;
  const iron = body(item, metal(rand() < 0.3 ? '#2f4a3f' : COL.dark));
  const hanging = rand() < 0.4, shaftTop = hanging ? h + 0.42 : h + 0.02;
  K.on(iron).lathe([[0, 0], [0.19, 0], [0.19, 0.08], [0.14, 0.12], [0.11, 0.42], [0.13, 0.46], [0.075, 0.52], [0.062, 0.6]], seg);
  K.on(iron).lathe([[0.062, 0.6], [0.042, shaftTop], [0, shaftTop]], seg);
  for (const y of [h * 0.45, Math.min(h - 0.12, h * 0.9)]) K.on(iron).lathe([[0.05, y], [0.08, y + 0.025], [0.05, y + 0.05]], seg);
  const sides = 6, lantern = (x, y, r, tall) => {   // y: the bottom of the lantern; r: its widest radius; tall: its whole height
    K.on(iron).lathe([[0, y], [r * 0.5, y], [r * 0.62, y + tall * 0.12], [0, y + tall * 0.12]], sides, { x, flat: true });
    K.on(glow(), { castShadow: false }).lathe([[0, y + tall * 0.2], [r * 0.3, y + tall * 0.3], [r * 0.36, y + tall * 0.45], [0, y + tall * 0.62]], best ? 12 : 8, { x });
    K.on(glass('#ffeec4'), { castShadow: false }).lathe([[r * 0.6, y + tall * 0.12], [r * 0.82, y + tall * 0.64]], sides, { x, flat: true });
    for (let i = 0; i < sides; i++) { const a = (i / sides) * Math.PI * 2; K.on(iron).beam([x + Math.sin(a) * r * 0.6, y + tall * 0.12, Math.cos(a) * r * 0.6], [x + Math.sin(a) * r * 0.82, y + tall * 0.64, Math.cos(a) * r * 0.82], 0.016, 0.016, false); }
    K.on(iron).lathe([[0, y + tall * 0.64], [r, y + tall * 0.64], [r * 0.35, y + tall * 0.86], [r * 0.12, y + tall * 0.9], [r * 0.18, y + tall * 0.94], [0, y + tall]], sides, { x, flat: true });
  };
  if (!hanging) {
    lantern(0, h, 0.23, 0.5);
  } else {
    lantern(0.13, h - 0.08, 0.11, 0.42);
    K.on(iron).beam([0, h + 0.4, 0], [0.13, h + 0.4, 0], 0.03, 0.03).beam([0.13, h + 0.41, 0], [0.13, h + 0.33, 0], 0.018, 0.018).beam([0, h + 0.2, 0], [0.1, h + 0.39, 0], 0.022, 0.022);
    K.on(iron).lathe([[0.042, h + 0.42], [0.065, h + 0.44], [0, h + 0.5]], seg);
  }
}

// ---- bench ----
function bench(K, p, { item, best, rand }) {
  const L = p.length, hl = L / 2;
  const slat = body(item, wood()), iron = metal(rand() < 0.5 ? COL.dark : '#2f4a3f');
  for (let i = 0; i < 4; i++) { const z = -0.23 + i * 0.122; K.on(slat).box(-hl, hl, 0.47, 0.515, z, z + 0.105); }
  for (let i = 0; i < 3; i++) { const y = 0.62 + i * 0.147, z = -0.245 - i * 0.012; K.on(slat).box(-hl, hl, y, y + 0.115, z - 0.02, z + 0.015); }
  const ends = [-hl + 0.07, hl - 0.07];
  if (L > 2.3) ends.push(0);
  for (const x of ends) {
    const f = K.on(iron);
    f.beam([x, 0.008, 0.225], [x, 0.47, 0.18], 0.05, 0.05).beam([x, 0.008, -0.262], [x, 0.47, -0.22], 0.05, 0.05).beam([x, 0.47, -0.235], [x, 1.02, -0.272], 0.05, 0.035)
      .box(x - 0.025, x + 0.025, 0.43, 0.47, -0.23, 0.23).box(x - 0.02, x + 0.02, 0.15, 0.18, -0.22, 0.19);
    if (x !== 0) {
      f.beam([x, 0.47, 0.19], [x, 0.69, 0.2], 0.04, 0.04);
      K.on(iron).box(x - 0.045, x + 0.045, 0.69, 0.735, -0.25, 0.24);
      if (best) f.beam([x, 0.55, 0.19], [x, 0.69, 0.06], 0.025, 0.025);
    }
  }
}

// ---- stairs: treads with a nosing, and a handrail as far up as the plain stair's own height allows ----
function stairs(K, p, { item }) {
  const n = Math.round(p.steps), sh = p.stepHeight, sd = p.stepDepth, w = p.width, hw = w / 2;
  const mass = body(item, stone()), tread = body(item, stone('#b9b6ad'));
  const tt = Math.min(0.06, sh * 0.4), nose = Math.min(0.035, sd * 0.12);
  for (let i = 0; i < n; i++) {
    const z0 = i * sd - sd / 2, y = sh * (i + 1);
    K.on(mass).box(-hw + 0.02, hw - 0.02, 0, y - tt, z0 + nose, z0 + sd + (i < n - 1 ? nose : 0), i < n - 1 ? 'yZ' : 'y');
    K.on(tread).box(-hw, hw, y - tt, y, z0, z0 + sd, i < n - 1 ? 'Z' : '');
  }
  const total = n * sh, rail = clamp(total * 0.4, 0.45, 0.9);
  const last = Math.min(n - 1, Math.floor((total - rail) / sh + 1e-9) - 1);
  if (last < 1) return;
  const iron = metal(COL.dark);
  const topOf = (i) => sh * (i + 1) + rail - 0.03;
  for (const x of [-hw + 0.07, hw - 0.07]) {
    const every = Math.max(1, Math.ceil(last / 8));
    for (let i = 0; i <= last; i += every) K.on(iron).box(x - 0.022, x + 0.022, sh * (i + 1), topOf(i), i * sd - 0.022, i * sd + 0.022, 'y');
    K.on(iron).box(x - 0.022, x + 0.022, sh * (last + 1), topOf(last), last * sd - 0.022, last * sd + 0.022, 'y');
    K.on(wood()).beam([x, topOf(0), 0], [x, topOf(last), last * sd], 0.065, 0.05);
  }
}

// ---- sign board ----
function sign(K, p, { item, rand }) {
  const { width: w, height: h, postHeight: ph } = p, hw = w / 2;
  const post = body(item, wood()), face = paint(COL.white), ink = paint(['#2e5fa8', '#2f5d46', '#8b3a2f'][Math.floor(rand() * 3) % 3]);
  K.on(post).lathe([[0, 0], [0.06, 0], [0.06, 0.1], [0.048, 0.14], [0.048, ph], [0, ph]], 10);
  const f = Math.min(0.08, h * 0.14);
  K.on(face).box(-hw + f, hw - f, ph + f, ph + h - f, -0.022, 0.022);
  K.on(post).box(-hw, hw, ph, ph + f, -0.04, 0.04).box(-hw, hw, ph + h - f, ph + h, -0.04, 0.04).box(-hw, -hw + f, ph + f, ph + h - f, -0.04, 0.04).box(hw - f, hw, ph + f, ph + h - f, -0.04, 0.04);
  // painted bars stand for lettering; no words are made up
  const inner = hw - f - w * 0.06, high = h - 2 * f, lines = high > 0.5 ? 3 : 2;
  for (let l = 0; l < lines; l++) {
    const y = ph + f + high * (1 - (l + 1) / (lines + 1)), t = high * (l === 0 ? 0.09 : 0.055);
    let x = -inner * (l === 0 ? 0.9 : 0.75);
    const end = -x;
    while (x < end - 0.03) { const len = Math.min(end - x, w * (0.06 + rand() * 0.14)); for (const [a, b] of [[0.022, 0.028], [-0.028, -0.022]]) K.on(ink).box(x, x + len, y - t, y + t, a, b); x += len + w * 0.045; }
  }
}

// ---- flag ----
function flag(K, p, { item, best, rand }) {
  const { poleHeight: ph, flagWidth: fw } = p, seg = best ? 16 : 8;
  const pole = body(item, metal()), band = ['#f2f2f2', '#e8c547'][Math.floor(rand() * 2) % 2];
  K.on(pole).lathe([[0, 0], [0.05, 0], [0.05, 0.18], [0.04, 0.22], [0.028, ph - 0.09], [0, ph - 0.09]], seg);
  K.on(metal('#d8b45a')).lathe([[0, ph - 0.1], [0.05, ph - 0.05], [0, ph]], seg);
  const y0 = ph * 0.75, high = fw * 0.6, nx = best ? 24 : 12, phase = rand() * Math.PI * 2;
  const wave = (u) => Math.sin(u * Math.PI * 2.6 + phase) * 0.042 * u;
  // a red cloth with one narrow band beside the pole (chosen so it is no country's flag)
  const at = 0.14;
  for (const [u0, u1, colour, n] of [[0, at, band, Math.max(2, Math.round(nx * at))], [at, 1, COL.red, Math.round(nx * (1 - at))]]) {
    const part = K.on(fabric(colour), { sway: true });
    const first = part.pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const u = u0 + ((u1 - u0) * i) / n, x = 0.035 + u * (fw + 0.015);
      const dz = (Math.cos(u * Math.PI * 2.6 + phase) * Math.PI * 2.6 * u + Math.sin(u * Math.PI * 2.6 + phase)) * 0.042 / fw, l = Math.hypot(dz, 1);
      part.vertex([x, y0, wave(u)], [-dz / l, 0, 1 / l], [u * fw, 0], u);
      part.vertex([x, y0 + high, wave(u)], [-dz / l, 0, 1 / l], [u * fw, high], u);
    }
    for (let i = 0; i < n; i++) { const k = first + i * 2; part.idx.push(k, k + 2, k + 3, k, k + 3, k + 1); }
  }
}

export const STREET_BUILDERS = Object.freeze({ bridge, pier, fence, wall, lamp_post: lampPost, bench, stairs, sign, flag });
