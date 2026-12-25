// Our own effects, as numbers. Every particle's place is a pure function of the scene time, the item and a fixed seed made from the
// item's id, so the recorder films the same thing every take: no clock, no random numbers, no state kept between frames.
// particlesAt(item, t) returns { data, count }; data holds STRIDE numbers per particle:
//   x, y, z (world metres), width, height, r, g, b, alpha, shape, turn (radians), glow (0 = paint, 1 = adds light), ax, ay, az (stretch direction)

export const STRIDE = 15;
export const SHAPE = Object.freeze({ soft: 0, puff: 1, flame: 2, streak: 3, leaf: 4, drop: 5, star: 6, flatGlow: 7, flatRing: 8, flatStick: 9, stick: 10, stone: 11 });
export const MAX_PARTICLES = 400;   // no single effect draws more than this

export function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
// A fixed number in [0,1) for (seed, a, b, c).
export function hash(seed, a = 0, b = 0, c = 0) {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (b + 0x85ebca6b), 0x85ebca6b) >>> 0;
  h = Math.imul((h ^ (h >>> 13)) + c, 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
// colour along stops [[at, r, g, b], ...]
function ramp(stops, k) {
  let i = 1;
  while (i < stops.length - 1 && stops[i][0] < k) i++;
  const a = stops[i - 1], b = stops[i], u = clamp01((k - a[0]) / (b[0] - a[0] || 1));
  return [lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)];
}
const fadeInOut = (k, i = 0.12, o = 0.5) => clamp01(k / i) * clamp01((1 - k) / o);

const FIRE = [[0, 1, 0.93, 0.45], [0.3, 1, 0.66, 0.08], [0.65, 0.95, 0.32, 0.03], [1, 0.62, 0.12, 0.04]];
const EMBER = [[0, 1, 0.75, 0.15], [1, 0.85, 0.22, 0.03]];
const LEAVES = [[0.86, 0.52, 0.09], [0.77, 0.27, 0.07], [0.55, 0.57, 0.12], [0.58, 0.36, 0.13], [0.93, 0.71, 0.13]];

// ---------- the kit every effect is made with ----------
function kit(item, t) {
  const seed = seedOf(item.id), size = item.size, at = item.position, data = [];
  const tau = t - item.start;
  let count = 0;
  // one particle; x,y,z and sizes are in effect units (metres at size 1)
  const put = (x, y, z, w, h, colour, alpha, shape = SHAPE.soft, turn = 0, glow = 0, axis = null) => {
    if (!(alpha > 0.005) || count >= MAX_PARTICLES) return;
    data.push(at[0] + x * size, at[1] + y * size, at[2] + z * size, w * size, h * size, colour[0], colour[1], colour[2], Math.min(1, alpha), shape, turn, glow,
      axis ? axis[0] : 0, axis ? axis[1] : 0, axis ? axis[2] : 0);
    count++;
  };
  // A stream: n places that are reused every `life` seconds. fn(r, k, age, gen) gets r(j) fixed numbers, k = age/life.
  const stream = (salt, n, life, fn) => {
    for (let i = 0; i < n; i++) {
      const offset = ((i + hash(seed, salt, i)) / n) * life;
      const gen = Math.floor((tau - offset) / life), born = offset + gen * life;
      if (born < 0 && !(item.loop && item.start === 0)) continue;   // a looping effect from 0 s is already going when the shot starts
      if (!item.loop && born >= item.length) continue;              // switched off: what is in the air lives out its life
      const age = tau - born;
      fn((j) => hash(seed, salt * 131 + j, i, gen), age / life, age, gen);
    }
  };
  // A burst: everything starts at the start time (within `spread` s); `length` stretches it, and with loop it happens again.
  const burst = (natural) => {
    const local = tau < 0 ? -1 : (item.loop ? tau % item.length : tau) * (natural / item.length);
    return (salt, n, life, spread, fn) => {
      if (local < 0) return;
      for (let i = 0; i < n; i++) {
        const age = local - hash(seed, salt, i) * spread;
        if (age >= 0 && age < life) fn((j) => hash(seed, salt * 131 + j, i), age / life, age, i);
      }
    };
  };
  // is a standing part (logs, stones, a pole, the ring) there now?
  const standing = () => tau >= 0 && (item.loop || tau < item.length);
  return { put, stream, burst, standing, tau, seed, data, floor: -at[1] / size, count: () => count };
}

// ---------- shared pieces ----------
function flames(k, salt, n, base, width, height, life, size) {
  k.stream(salt, n, life, (r, a) => {
    const ang = r(1) * TAU, rad = Math.sqrt(r(2)) * width * (1 - a * 0.7);
    const sway = Math.sin(a * 6 + r(3) * TAU) * 0.05 * a;
    k.put(Math.cos(ang) * rad + sway, base + a * height * (0.6 + 0.4 * r(4)), Math.sin(ang) * rad, size * (1 - a * 0.65), size * 1.6 * (1 - a * 0.55),
      ramp(FIRE, a), fadeInOut(a, 0.1, 0.45) * 0.95, SHAPE.flame, (r(5) - 0.5) * 0.5, 0.25);
  });
}
function smoke(k, salt, { n, life, rise, drift, from, to, colour, alpha, base = 0, wide = 0.1 }) {
  k.stream(salt, n, life, (r, a) => {
    const w = lerp(from, to, a) * (0.8 + 0.4 * r(1));
    const x = (r(2) - 0.5) * wide + drift * a * a + Math.sin(a * 5 + r(3) * TAU) * 0.18 * a;
    const z = (r(4) - 0.5) * wide + Math.cos(a * 4 + r(5) * TAU) * 0.15 * a;
    const shade = (r(6) - 0.5) * 0.08;
    k.put(x, base + a * rise * (0.85 + 0.3 * r(7)), z, w, w, [colour[0] + shade, colour[1] + shade, colour[2] + shade], alpha * fadeInOut(a, 0.15, 0.6), SHAPE.puff, r(8) * TAU + a * (r(9) - 0.5), 0);
  });
}
function glow(k, y, width, colour, alpha) { k.put(0, y, 0, width, width, colour, alpha, SHAPE.flatGlow, 0, 0.3); }
// flickers that repeat exactly: two slow waves of the scene time
const flicker = (t, seed) => 0.82 + 0.12 * Math.sin(t * 11 + (seed % 7)) + 0.06 * Math.sin(t * 23.7 + (seed % 13));

function blast(k, t, big) {
  const b = k.burst(big ? 5 : 2), s = big ? 1.8 : 1;
  b(1, 1, 0.22, 0, (r, a) => k.put(0, 0.5 * s, 0, (1 + 2.6 * a) * s, (1 + 2.6 * a) * s, [1, 0.95, 0.66], 1 - a, SHAPE.soft, 0, 0.5));
  b(2, big ? 90 : 55, big ? 1.5 : 1.1, 0.12, (r, a, age) => {
    const ang = r(1) * TAU, up = r(2), v = (1.6 + 2.6 * r(3)) * s;
    const out = (1 - Math.exp(-3.2 * age)) / 3.2, flat = Math.sqrt(1 - up * up);
    const w = (0.35 + 0.5 * r(4)) * s * (0.6 + a);
    k.put(Math.cos(ang) * flat * v * out, 0.25 * s + up * v * out + age * age * 0.25, Math.sin(ang) * flat * v * out, w, w,
      ramp([[0, 1, 0.95, 0.45], [0.35, 1, 0.66, 0.06], [0.7, 0.92, 0.3, 0.03], [1, 0.3, 0.14, 0.1]], a), (1 - a * a) * 0.95, SHAPE.puff, r(5) * TAU, a < 0.5 ? 0.25 : 0);
  });
  b(3, big ? 70 : 45, big ? 1.4 : 0.9, 0.05, (r, a, age) => {
    const ang = r(1) * TAU, up = 0.1 + 0.9 * r(2), v = (4 + 5 * r(3)) * s, flat = Math.sqrt(1 - up * up);
    const vel = [Math.cos(ang) * flat * v, up * v - 9.8 * age, Math.sin(ang) * flat * v];
    const y = 0.3 + up * v * age - 4.9 * age * age;
    if (y < k.floor) return;
    k.put(vel[0] * age, y, Math.sin(ang) * flat * v * age, 0.05 * s * s * 0.8, 0.35 * s, ramp(EMBER, a), 1 - a * a, SHAPE.streak, 0, 0.2, vel);
  });
  b(4, big ? 34 : 14, big ? 3.6 : 1.5, big ? 0.5 : 0.25, (r, a, age) => {
    const ang = r(1) * TAU, rad = (0.3 + 0.9 * r(2)) * s * Math.min(1, age * 2.5), w = (0.7 + 0.8 * r(3)) * s * (0.6 + a);
    k.put(Math.cos(ang) * rad, 0.4 * s + age * (0.5 + 0.7 * r(4)) * s * 0.8, Math.sin(ang) * rad, w, w, ramp([[0, 0.32, 0.26, 0.23], [1, 0.5, 0.49, 0.5]], a), fadeInOut(a, 0.2, 0.55) * 0.75 * (big ? clamp01((age - 0.5) / 0.8) : 1), SHAPE.puff, r(5) * TAU, 0);
  });
  if (big) {
    b(5, 1, 0.9, 0, (r, a) => k.put(0, 0.06, 0, 1 + 11 * a, 1 + 11 * a, [0.95, 0.6, 0.25], (1 - a) * 0.9, SHAPE.flatRing, 0, 0.2));
    b(6, 40, 3.4, 1.4, (r, a, age) => {
      const w = (0.9 + 1.1 * a) * 1.4;
      k.put((r(1) - 0.5) * 1.2 + a * a * 1.2, 0.8 + age * 1.5 + r(2) * 0.6, (r(3) - 0.5) * 1.2, w, w, [0.3, 0.29, 0.3], fadeInOut(a, 0.2, 0.55) * 0.8, SHAPE.puff, r(4) * TAU, 0);
    });
  }
  b(7, 1, big ? 2.5 : 1.4, 0, (r, a) => glow(k, k.floor + 0.04, 3.2 * s, [1, 0.55, 0.12], (1 - a) * 0.7));
}

// ---------- the effects ----------
const MAKE = {
  campfire(k, t) {
    if (k.standing()) {
      glow(k, 0.03, 3.2, [1, 0.62, 0.18], 0.42 * flicker(t, k.seed));
      for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU; k.put(Math.cos(a) * 0.55, 0.07, Math.sin(a) * 0.55, 0.24, 0.17, [0.5, 0.48, 0.47], 1, SHAPE.stone, a); }
      for (let i = 0; i < 4; i++) k.put(0, 0.08 + i * 0.025, 0, 0.14, 0.9, i % 2 ? [0.36, 0.2, 0.09] : [0.27, 0.15, 0.07], 1, SHAPE.flatStick, (i / 4) * Math.PI + 0.2);
    }
    flames(k, 1, 70, 0.14, 0.27, 0.95, 0.75, 0.34);
    k.stream(2, 16, 1.6, (r, a) => k.put((r(1) - 0.5) * 0.4 + Math.sin(a * 9 + r(2) * TAU) * 0.15 * a, 0.5 + a * 1.9, (r(3) - 0.5) * 0.4, 0.045, 0.045, ramp(EMBER, a), fadeInOut(a, 0.1, 0.4), SHAPE.soft, 0, 0.3));
    smoke(k, 3, { n: 12, life: 3, rise: 2.2, drift: 0.5, from: 0.25, to: 1.1, colour: [0.55, 0.54, 0.54], alpha: 0.3, base: 1 });
  },
  torch(k, t) {
    if (k.standing()) {
      k.put(0, 0.75, 0, 0.09, 1.5, [0.38, 0.23, 0.11], 1, SHAPE.stick);
      k.put(0, 1.52, 0, 0.19, 0.2, [0.22, 0.2, 0.2], 1, SHAPE.stick);
      glow(k, 0.03, 1.8, [1, 0.62, 0.18], 0.28 * flicker(t, k.seed));
    }
    flames(k, 1, 40, 1.68, 0.11, 0.62, 0.6, 0.23);
    k.stream(2, 7, 1.1, (r, a) => k.put((r(1) - 0.5) * 0.2, 1.9 + a * 0.9, (r(2) - 0.5) * 0.2, 0.035, 0.035, ramp(EMBER, a), fadeInOut(a, 0.1, 0.4), SHAPE.soft, 0, 0.3));
  },
  chimney_smoke(k) { smoke(k, 1, { n: 34, life: 4.5, rise: 3.8, drift: 1.6, from: 0.3, to: 1.5, colour: [0.62, 0.63, 0.66], alpha: 0.7 }); },
  thick_smoke(k) { smoke(k, 1, { n: 70, life: 5, rise: 5, drift: 1.4, from: 0.6, to: 2.4, colour: [0.2, 0.19, 0.2], alpha: 0.82, wide: 0.45 }); },
  sparks(k, t) {
    k.stream(1, 90, 0.7, (r, a, age, gen) => {
      const ang = r(1) * TAU, up = -0.1 + 0.95 * r(2), v = 1.6 + 2.8 * r(3), flat = Math.sqrt(1 - up * up);
      const vel = [Math.cos(ang) * flat * v, up * v - 9.8 * age, Math.sin(ang) * flat * v];
      const y = up * v * age - 4.9 * age * age;
      if (y < k.floor) return;
      k.put(vel[0] * age, y, Math.sin(ang) * flat * v * age, 0.028, 0.06 + 0.055 * Math.hypot(...vel), ramp([[0, 1, 0.82, 0.2], [0.5, 1, 0.5, 0.02], [1, 0.8, 0.2, 0.02]], a), 1 - a * a, SHAPE.streak, 0, 0.15, vel);
    });
    if (k.standing()) {
      const f = hash(k.seed, 9, Math.floor(t * 18));
      k.put(0, 0, 0, 0.2 + 0.28 * f, 0.2 + 0.28 * f, [1, 0.93, 0.62], 0.95, SHAPE.star, f * TAU, 0.5);
      k.put(0, 0, 0, 0.5, 0.5, [0.45, 0.65, 1], 0.35 * f, SHAPE.soft, 0, 0.5);
    }
  },
  explosion(k, t) { blast(k, t, false); },
  big_explosion(k, t) { blast(k, t, true); },
  fountain(k) {
    if (k.standing()) { k.put(0, 0.05, 0, 2, 2, [0.35, 0.62, 0.95], 0.45, SHAPE.flatGlow); k.stream(3, 3, 1.2, (r, a) => k.put(0, 0.07, 0, 0.4 + 1.7 * a, 0.4 + 1.7 * a, [0.3, 0.58, 0.9], (1 - a) * 0.8, SHAPE.flatRing)); }
    k.stream(1, 190, 1.25, (r, a, age) => {
      const ang = r(1) * TAU, side = 0.15 + 0.6 * r(2), up = 5.4 + 0.8 * r(3);
      const y = up * age - 4.9 * age * age;
      if (y < 0) return;
      const vel = [Math.cos(ang) * side, up - 9.8 * age, Math.sin(ang) * side];
      k.put(vel[0] * age, y + 0.1, vel[2] * age, 0.075, 0.075 + 0.02 * Math.abs(vel[1]), [0.3 + 0.4 * r(4), 0.62 + 0.25 * r(4), 0.98], 0.92, SHAPE.drop, 0, 0, vel);
    });
    k.stream(2, 14, 0.9, (r, a) => k.put((r(1) - 0.5) * 0.3, 1.45 + (r(2) - 0.5) * 0.4, (r(3) - 0.5) * 0.3, 0.35 + a * 0.3, 0.35 + a * 0.3, [0.85, 0.93, 1], fadeInOut(a) * 0.4, SHAPE.puff, r(4) * TAU));
  },
  splash(k) {
    const b = k.burst(1.6);
    b(1, 130, 1.1, 0.1, (r, a, age) => {
      const ang = r(1) * TAU, side = 0.4 + 1.9 * r(2) * r(2), up = 1.6 + 3.2 * r(3);
      const y = up * age - 4.9 * age * age;
      if (y < 0) return;
      const vel = [Math.cos(ang) * side, up - 9.8 * age, Math.sin(ang) * side], w = 0.05 + 0.08 * r(4);
      k.put(vel[0] * age, y, vel[2] * age, w, w * (1 + 0.25 * Math.abs(vel[1])), [0.32 + 0.4 * r(5), 0.64 + 0.25 * r(5), 0.98], 0.95 * (1 - a * a), SHAPE.drop, 0, 0, vel);
    });
    b(2, 3, 1.1, 0.4, (r, a) => k.put(0, 0.05, 0, 0.3 + 3 * a, 0.3 + 3 * a, [0.24, 0.52, 0.88], (1 - a) * 0.95, SHAPE.flatRing));
    b(3, 12, 0.6, 0.08, (r, a) => k.put((r(1) - 0.5) * 0.8, 0.15 + a * 0.5 * r(2), (r(3) - 0.5) * 0.8, 0.4 + 0.5 * a, 0.3 + 0.4 * a, [0.8, 0.91, 1], (1 - a) * 0.7, SHAPE.puff, r(4) * TAU));
  },
  steam(k) { smoke(k, 1, { n: 36, life: 1.8, rise: 2, drift: 0.25, from: 0.18, to: 0.95, colour: [0.93, 0.95, 0.98], alpha: 0.85, wide: 0.22 }); },
  leaves(k) {
    k.stream(1, 60, 6, (r, a, age) => {
      const fall = 0.65 + 0.35 * r(1), y = 4.2 - age * fall;
      const down = Math.max(k.floor + 0.04, 0.04);
      const sway = y > down ? age : (4.2 - down) / fall;   // a leaf on the ground stays where it landed
      const x = (r(2) - 0.5) * 4 + Math.sin(sway * 1.7 + r(3) * TAU) * 0.45 + sway * 0.12, z = (r(4) - 0.5) * 4 + Math.cos(sway * 1.3 + r(5) * TAU) * 0.35;
      const flip = y > down ? Math.abs(Math.sin(age * 3 + r(6) * TAU)) : 1;
      k.put(x, Math.max(down, y), z, 0.2, 0.05 + 0.14 * flip, LEAVES[Math.floor(r(7) * LEAVES.length)], fadeInOut(a, 0.06, 0.12), SHAPE.leaf, r(8) * TAU + sway * (r(9) - 0.5) * 3);
    });
  },
  dust(k) {
    const b = k.burst(2);
    b(1, 34, 1.8, 0.12, (r, a, age) => {
      const ang = r(1) * TAU, rad = (0.25 + 1.5 * r(2)) * (1 - Math.exp(-3 * age)), w = 0.45 + 0.9 * a + 0.3 * r(3);
      k.put(Math.cos(ang) * rad, 0.15 + r(4) * 0.5 * (1 - Math.exp(-2 * age)), Math.sin(ang) * rad, w, w * 0.8, [0.68, 0.55, 0.38], fadeInOut(a, 0.08, 0.7) * 0.7, SHAPE.puff, r(5) * TAU);
    });
    b(2, 26, 0.9, 0.05, (r, a, age) => {
      const ang = r(1) * TAU, v = 0.8 + 1.8 * r(2), y = (1 + 1.6 * r(3)) * age - 4.9 * age * age;
      if (y < 0) return;
      k.put(Math.cos(ang) * v * age, y, Math.sin(ang) * v * age, 0.05, 0.05, [0.45, 0.33, 0.2], 1 - a, SHAPE.stone, r(4) * TAU);
    });
  },
  fireflies(k, t) {
    if (!k.standing()) return;
    for (let i = 0; i < 34; i++) {
      const r = (j) => hash(k.seed, 40 + j, i);
      const x = (r(1) - 0.5) * 4 + Math.sin(t * (0.3 + r(2) * 0.6) + r(3) * TAU) * 0.6;
      const y = 0.35 + r(4) * 1.5 + Math.sin(t * (0.5 + r(5) * 0.7) + r(6) * TAU) * 0.25;
      const z = (r(7) - 0.5) * 4 + Math.cos(t * (0.3 + r(8) * 0.6) + r(9) * TAU) * 0.6;
      const lit = clamp01(0.55 + 0.75 * Math.sin(t * (1.5 + r(10) * 2) + r(11) * TAU));
      k.put(x, y, z, 0.36, 0.36, [0.78, 0.95, 0.1], 0.6 * lit, SHAPE.soft, 0, 0.25);
      k.put(x, y, z, 0.075, 0.075, [lerp(0.25, 1, lit), lerp(0.3, 0.98, lit), lerp(0.05, 0.3, lit)], 1, SHAPE.soft);
    }
  },
  sparkle(k, t) {
    const colours = [[0.62, 0.22, 0.95], [1, 0.66, 0.05], [0.05, 0.62, 0.95], [0.95, 0.2, 0.62]];
    if (k.standing()) k.put(0, 0, 0, 1.5, 1.5, [0.75, 0.55, 1], 0.28 + 0.1 * Math.sin(t * 3), SHAPE.soft, 0, 0.3);
    k.stream(1, 46, 1.6, (r, a) => {
      const ang = r(1) * TAU + a * 2.4, rad = 0.15 + 0.7 * Math.sqrt(r(2)), tw = 0.6 + 0.4 * Math.sin(a * 22 + r(3) * TAU);
      const w = (0.1 + 0.2 * r(4)) * tw;
      k.put(Math.cos(ang) * rad, (r(5) - 0.55) * 1.1 + a * 0.8, Math.sin(ang) * rad, w, w, colours[Math.floor(r(6) * colours.length)], fadeInOut(a, 0.15, 0.4), SHAPE.star, r(7) * 0.6, 0.1);
    });
  },
  portal(k, t) {
    if (!k.standing()) return;
    const R = 1.15, cy = 1.3;
    k.put(0, cy, 0, 2.3, 2.3, [0.42, 0.2, 0.85], 0.62, SHAPE.soft, 0, 0);
    glow(k, 0.03, 2.6, [0.55, 0.35, 1], 0.35);
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * TAU + t * 0.9, pulse = 1 + 0.035 * Math.sin(a * 6 - t * 4);
      const w = 0.21 + 0.08 * hash(k.seed, 1, i);
      k.put(Math.cos(a) * R * pulse, cy + Math.sin(a) * R * pulse, 0, w, w, i % 9 < 4 ? [0.55, 0.15, 0.92] : [0.12, 0.55, 0.95], 0.9, SHAPE.soft, 0, 0.1);
    }
    for (let i = 0; i < 60; i++) {   // the swirl inside
      const u = (hash(k.seed, 2, i) + t * (0.12 + 0.1 * hash(k.seed, 3, i))) % 1, rad = R * (1 - u);
      const a = hash(k.seed, 4, i) * TAU + t * 1.4 + u * 5;
      k.put(Math.cos(a) * rad, cy + Math.sin(a) * rad, 0.02, 0.1 * (1 - u * 0.5), 0.1 * (1 - u * 0.5), [0.75, 0.85, 1], Math.min(1, u * 5) * (1 - u * 0.4), SHAPE.soft, 0, 0.4);
    }
    k.stream(5, 22, 1.4, (r, a) => { const ang = r(1) * TAU, rad = R + a * 0.55; k.put(Math.cos(ang) * rad, cy + Math.sin(ang) * rad, (r(2) - 0.5) * 0.5 * a, 0.13 * (1 - a), 0.13 * (1 - a), [0.3, 0.45, 1], 1 - a, SHAPE.star, 0, 0.2); });
  },
};
export const OWN_IDS = Object.freeze(Object.keys(MAKE));

export function particlesAt(item, t) {
  const make = MAKE[item.effect];
  if (!make || !Number.isFinite(t)) return { data: [], count: 0 };
  const k = kit(item, t);
  make(k, t);
  return { data: k.data, count: k.count() };
}

// ---------- the warm or coloured light an effect throws on what is round it ----------
const LIGHTS = { campfire: [[1, 0.5, 0.14], 3.5, 9, 0.8], torch: [[1, 0.52, 0.16], 2.5, 7, 1.9], portal: [[0.55, 0.3, 1], 3, 7, 1.3], explosion: [[1, 0.56, 0.16], 24, 14, 1], big_explosion: [[1, 0.54, 0.14], 70, 26, 2], sparks: [[0.8, 0.85, 1], 1.5, 5, 0.1] };
export const MAX_LIGHTS = 4;
export function lightAt(item, t) {
  const spec = LIGHTS[item.effect];
  const tau = t - item.start;
  if (!spec || !(tau >= 0)) return null;
  const [colour, power, range, up] = spec, size = item.size, seed = seedOf(item.id);
  let k;
  if (item.effect === 'explosion' || item.effect === 'big_explosion') {
    const natural = item.effect === 'explosion' ? 2 : 5;
    const local = (item.loop ? tau % item.length : tau) * (natural / item.length);
    k = local < 1.2 ? (1 - local / 1.2) ** 2 : 0;
  } else {
    k = item.loop || tau < item.length ? (item.effect === 'sparks' ? hash(seed, 9, Math.floor(t * 18)) : flicker(t, seed)) : 0;
  }
  if (!(k > 0)) return null;
  return { colour, intensity: power * k * size * size, range: range * size, position: [item.position[0], item.position[1] + up * size, item.position[2]] };
}

// How tall and wide an effect of size 1 is, for the small preview pictures: [width, lowest y, highest y, a good moment in seconds].
export const FRAME = Object.freeze({
  campfire: [2.4, -0.3, 2.2, 2.3], torch: [1.6, -0.1, 2.7, 2.3], chimney_smoke: [5, -0.4, 4.6, 6], thick_smoke: [7, -0.8, 6.4, 7], sparks: [3, -1.2, 1.2, 1.4],
  explosion: [5, -0.8, 4, 0.35], big_explosion: [11, -1, 9, 0.6], fountain: [2.6, -0.2, 2.1, 2], splash: [4, -0.4, 2, 0.4], steam: [2.2, -0.3, 2.6, 3],
  leaves: [6, -0.3, 4.6, 5], dust: [5, -0.6, 1.9, 0.5], fireflies: [5.4, 0, 2.3, 1.3], sparkle: [2.2, -0.9, 1.6, 1.7], portal: [3.6, -0.2, 2.9, 1],
});
