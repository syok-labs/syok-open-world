// Hidden kinds for the urban place templates (src/templates/urban.mjs). Same definition format and primitive shapes as src/kinds.mjs,
// which registers them as hidden kinds, so they work in add_item, the scene, Layout Builder and the GLB but are NOT in the words prompt.
// Every part stays on or above the ground and inside BOUND at any clamped params. Solid or passable is listed below (read by src/shotchecks.mjs).
// Pure functions, no imports, no DOM.
const P = (name, min, def, max) => ({ name, min, default: def, max });
const C = { dark: '#3b3f45', black: '#222428', white: '#f2f2f2', grey: '#9a9a96', metal: '#6c7a89', steel: '#8a96a3', glass: '#9fd3e6', wood: '#8a5a33',
  red: '#c0392b', yellow: '#e8c547', blue: '#2e5fa8', green: '#3f7d3a' };
const part = (shape, size, offset, colour) => ({ shape, size, offset, colour });
const box = (w, h, d, x, y, z, c) => part('box', [w, h, d], [x, y + h / 2, z], c);            // y = bottom
const cyl = (dia, h, x, y, z, c) => part('cylinder', [dia, h, dia], [x, y + h / 2, z], c);
const cone = (dia, h, x, y, z, c) => part('cone', [dia, h, dia], [x, y + h / 2, z], c);
const ball = (dia, x, y, z, c) => part('sphere', [dia, dia, dia], [x, y + dia / 2, z], c);
const plane = (w, d, x, y, z, c) => part('plane', [w, 0, d], [x, y, z], c);
const pick = (list, v) => list[Math.min(list.length - 1, Math.max(0, Math.round(v)))];

// Flat ground tones: 0 grass, 1 pavement, 2 earth, 3 sand, 4 concrete, 5 asphalt, 6 water, 7 green court, 8 red track, 9 white paint.
// Each tone lies at its own tiny height, so patches that overlap do not flicker; all but white paint lie under the road (0.02).
export const GROUND_TONES = Object.freeze(['#6aa84f', '#c4bfb3', '#9b7b55', '#d8c690', '#a9a9a3', '#4a4d52', '#3a78b5', '#4f9a5e', '#b5533f', '#f2f2f2']);
const TONE_Y = [0.004, 0.006, 0.007, 0.008, 0.009, 0.01, 0.015, 0.012, 0.013, 0.05];
export const BLOCK_TONES = Object.freeze(['#d9c9a8', '#a85a48', '#6f9ab4', '#9a9a96', '#e8e4da', '#c99a5b']);
const RAISED_TONES = ['#b7b2a6', '#7fa861', '#a58862'];
const VEHICLE_TONES = [C.red, C.blue, C.white, C.yellow, C.green];

export const URBAN_KINDS = Object.freeze({
  city_ground: { description: 'Flat patch of ground: pavement, grass, asphalt, water and so on.', params: [P('width', 0.2, 10, 110), P('depth', 0.2, 10, 110), P('tone', 0, 1, 9)],
    build: (p) => [plane(p.width, p.depth, 0, TONE_Y[Math.round(p.tone)], 0, pick(GROUND_TONES, p.tone))] },

  zebra_crossing: { description: 'Pedestrian crossing: white stripes along x to walk across a road running along x.', params: [P('width', 2, 6, 20), P('length', 2, 4, 10)],
    build: (p) => { const n = Math.floor(p.width / 1.1); return Array.from({ length: n }, (_, i) => plane(p.length, 0.55, 0, 0.055, -p.width / 2 + (i + 0.5) * (p.width / n), C.white)); } },

  tower_block: { description: 'Flat-roofed building of several floors with window bands and a door at the front (+z).', params: [P('width', 4, 10, 50), P('depth', 4, 10, 50), P('floors', 1, 6, 22), P('tone', 0, 0, 5)],
    build: (p) => { const n = Math.round(p.floors), h = n * 3.2, wall = pick(BLOCK_TONES, p.tone), win = Math.round(p.tone) === 2 ? '#cfeaf5' : '#5d7f93';
      const parts = [box(p.width, h, p.depth, 0, 0, 0, wall)];
      for (let i = 0; i < n; i++) parts.push(box(p.width * 0.9, 1.5, p.depth + 0.12, 0, i * 3.2 + 1.1, 0, win), box(p.width + 0.12, 1.5, p.depth * 0.82, 0, i * 3.2 + 1.1, 0, win));
      parts.push(box(p.width + 0.4, 0.4, p.depth + 0.4, 0, h, 0, C.dark), box(p.width * 0.3, 1.4, p.depth * 0.3, 0, h + 0.4, 0, C.grey),
        box(Math.min(2.4, p.width / 2), 2.6, 0.2, 0, 0, p.depth / 2 + 0.1, C.black), box(Math.min(3.6, p.width * 0.7), 0.2, 1.2, 0, 2.7, p.depth / 2 + 0.6, C.dark));
      return parts; } },

  raised_ground: { description: 'Raised flat block: a terrace, platform or quay (tone 0 stone, 1 grass, 2 earth).', params: [P('width', 0.4, 10, 100), P('depth', 0.4, 6, 100), P('height', 0.2, 1, 12), P('tone', 0, 0, 2)],
    build: (p) => [box(p.width, p.height - 0.1, p.depth, 0, 0, 0, '#8d877c'), box(p.width, 0.1, p.depth, 0, p.height - 0.1, 0, pick(RAISED_TONES, p.tone))] },

  railway_track: { description: 'Railway track along x: gravel bed, sleepers and two rails.', params: [P('length', 4, 40, 110)],
    build: (p) => { const n = Math.floor(p.length / 1.5); const parts = [box(p.length, 0.12, 3, 0, 0, 0, '#7d776d')];
      for (let i = 0; i < n; i++) parts.push(box(0.35, 0.08, 2.4, -p.length / 2 + (i + 0.5) * (p.length / n), 0.12, 0, '#5a4330'));
      parts.push(box(p.length, 0.14, 0.12, 0, 0.2, 0.75, C.steel), box(p.length, 0.14, 0.12, 0, 0.2, -0.75, C.steel));
      return parts; } },

  train_carriage: { description: 'Train carriage along x with windows, doors and wheels.', params: [P('length', 8, 18, 30), P('tone', 0, 1, 4)],
    build: (p) => { const col = pick(VEHICLE_TONES, p.tone); const parts = [box(p.length, 2.7, 2.8, 0, 0.9, 0, col), box(p.length * 0.92, 0.9, 2.86, 0, 2.1, 0, C.glass),
      box(p.length * 0.98, 0.3, 2.5, 0, 3.6, 0, C.grey)];
      for (const x of [-p.length * 0.3, p.length * 0.3]) parts.push(box(1.3, 2.2, 2.9, x, 0.9, 0, C.white), box(3, 0.6, 2, x, 0.3, 0, C.black));
      return parts; } },

  bus_vehicle: { description: 'Bus along x with a long window band and four wheels.', params: [P('length', 6, 10, 18), P('tone', 0, 1, 4)],
    build: (p) => { const col = pick(VEHICLE_TONES, p.tone); const parts = [box(p.length, 2.5, 2.5, 0, 0.5, 0, col), box(p.length * 0.86, 0.9, 2.56, -p.length * 0.03, 1.75, 0, C.glass),
      box(0.1, 1.4, 2.3, p.length / 2, 1.4, 0, C.glass), box(p.length * 0.9, 0.2, 2.2, 0, 3, 0, C.white)];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(part('cylinder', [0.9, 0.35, 0.9], [sx * p.length * 0.32, 0.45, sz * 1.2], C.black));
      return parts; } },

  lorry: { description: 'Lorry along x: cab at the front, long load box and six wheels.', params: [P('length', 6, 10, 18), P('tone', 0, 0, 4)],
    build: (p) => { const parts = [box(p.length, 0.3, 2.2, 0, 0.7, 0, C.dark), box(2.2, 2.2, 2.4, p.length / 2 - 1.1, 1, 0, pick(VEHICLE_TONES, p.tone)),
      box(0.1, 0.9, 2.2, p.length / 2, 2, 0, C.glass), box(p.length - 2.6, 2.6, 2.5, -1.3, 1, 0, C.white)];
      for (const x of [-p.length / 2 + 1, -p.length / 2 + 2.2, p.length / 2 - 1.2]) for (const sz of [-1, 1]) parts.push(part('cylinder', [1, 0.4, 1], [x, 0.5, sz * 1.15], C.black));
      return parts; } },

  aeroplane: { description: 'Small passenger aeroplane, nose toward +x.', params: [P('length', 10, 24, 50)],
    build: (p) => { const L = p.length, r = L * 0.11; const parts = [box(L * 0.8, r, r, 0, 2, 0, C.white), part('sphere', [L * 0.2, r, r], [L * 0.4, 2 + r / 2, 0], C.white),
      part('sphere', [L * 0.2, r * 0.8, r * 0.8], [-L * 0.4, 2 + r / 2, 0], C.white), box(L * 0.16, 0.3, L * 0.9, -L * 0.02, 2 + r * 0.25, 0, C.steel),
      box(L * 0.1, 0.2, L * 0.34, -L * 0.42, 2 + r * 0.6, 0, C.steel), box(L * 0.12, L * 0.17, 0.25, -L * 0.42, 2 + r, 0, C.blue),
      box(L * 0.76, r * 0.18, r + 0.06, 0, 2 + r * 0.55, 0, C.blue), box(1, r * 0.3, r * 0.82, L * 0.43, 2 + r * 0.55, 0, C.glass)];
      for (const sz of [-1, 1]) parts.push(box(L * 0.1, r * 0.45, r * 0.45, 0, 2 - r * 0.25, sz * L * 0.2, C.dark));
      for (const [x, z] of [[L * 0.3, 0], [-L * 0.06, r], [-L * 0.06, -r]]) parts.push(box(0.2, 2, 0.2, x, 0, z, C.dark), part('cylinder', [0.8, 0.35, 0.8], [x, 0.4, z], C.black));
      return parts; } },

  storage_tank: { description: 'Round storage tank with a domed top and a ring rail.', params: [P('radius', 2, 6, 15), P('height', 3, 9, 30)],
    build: (p) => [cyl(p.radius * 2, p.height, 0, 0, 0, '#d9dde0'), part('sphere', [p.radius * 1.96, Math.min(p.radius * 0.5, p.height), p.radius * 1.96], [0, p.height, 0], '#c3c9ce'),
      cyl(p.radius * 2.06, 0.25, 0, p.height - 0.6, 0, C.metal), box(0.6, p.height, 0.2, 0, 0, p.radius + 0.05, C.metal)] },

  pylon: { description: 'Electricity pylon: four tapering legs and two cross arms.', params: [P('height', 8, 18, 40)],
    build: (p) => { const h = p.height, parts = [];
      for (let i = 0; i < 3; i++) { const half = 2.2 - i * 0.6, y = (i * h) / 3;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.2, h / 3, 0.2, sx * half, y, sz * half, C.steel));
        parts.push(box(half * 2, 0.15, 0.15, 0, y + h / 3 - 0.15, half, C.steel), box(half * 2, 0.15, 0.15, 0, y + h / 3 - 0.15, -half, C.steel),
          box(0.15, 0.15, half * 2, half, y + h / 3 - 0.15, 0, C.steel), box(0.15, 0.15, half * 2, -half, y + h / 3 - 0.15, 0, C.steel)); }
      for (const y of [h - 0.4, h * 0.82]) { parts.push(box(8, 0.2, 0.2, 0, y, 0, C.steel)); for (const x of [-3.9, 3.9]) parts.push(box(0.12, 0.8, 0.12, x, y - 0.8, 0, C.dark)); }
      return parts; } },

  transformer: { description: 'Electrical transformer: steel tank with cooling fins and three insulators.', params: [P('width', 2, 3.5, 6)],
    build: (p) => { const w = p.width; const parts = [box(w + 0.6, 0.3, w * 0.8, 0, 0, 0, C.grey), box(w, w * 0.6, w * 0.55, 0, 0.3, 0, '#7f8b80')];
      for (let i = 0; i < 6; i++) parts.push(box(0.08, w * 0.45, w * 0.7, -w / 2 + 0.2 + i * ((w - 0.4) / 5), 0.45, 0, C.metal));
      for (const x of [-w * 0.3, 0, w * 0.3]) parts.push(cyl(0.3, 0.9, x, 0.3 + w * 0.6, 0, '#b0623f'), ball(0.2, x, 1.2 + w * 0.6, 0, C.steel));
      return parts; } },

  goal_post: { description: 'Football goal: two posts, a crossbar and a back net frame, open toward +z.', params: [P('width', 3, 7, 8)],
    build: (p) => { const w = p.width, parts = [box(w, 0.15, 0.15, 0, 2.4, 0.6, C.white), box(w, 0.08, 0.08, 0, 2.4, -0.8, C.white), box(w, 0.08, 0.08, 0, 0.05, -0.8, C.white)];
      for (const sx of [-1, 1]) parts.push(box(0.15, 2.4, 0.15, sx * w / 2, 0, 0.6, C.white), box(0.08, 2.4, 0.08, sx * w / 2, 0, -0.8, C.white), box(0.08, 0.08, 1.4, sx * w / 2, 2.4, -0.1, C.white));
      for (let i = 1; i < 8; i++) parts.push(box(0.03, 2.4, 0.03, -w / 2 + (i * w) / 8, 0, -0.8, C.grey));
      return parts; } },

  grandstand: { description: 'Stepped stand of seats along x, facing +z.', params: [P('length', 4, 20, 60), P('rows', 2, 5, 10)],
    build: (p) => { const n = Math.round(p.rows), parts = [];
      for (let i = 0; i < n; i++) { const z = (n / 2 - i) * 0.9 - 0.45, h = 0.45 * (i + 1); parts.push(box(p.length, h, 0.9, 0, 0, z, '#a9a9a3'), box(p.length - 0.6, 0.15, 0.45, 0, h, z - 0.1, i % 2 ? C.blue : C.red)); }
      parts.push(box(p.length, 0.45 * n + 1, 0.15, 0, 0, -n * 0.45 - 0.075, C.metal));
      return parts; } },

  ferris_wheel: { description: 'Big observation wheel with cabins on an A-frame, seen from the front (+z).', params: [P('radius', 4, 11, 25)],
    build: (p) => { const r = p.radius, hub = r + 3, parts = [], n = 48;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; parts.push(ball(0.55, Math.cos(a) * r, hub + Math.sin(a) * r - 0.27, 0, C.white)); }
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2;
        for (let j = 1; j < 8; j++) parts.push(ball(0.3, Math.cos(a) * r * (j / 8), hub + Math.sin(a) * r * (j / 8) - 0.15, 0, C.steel));
        parts.push(box(1.4, 1.3, 1.6, Math.cos(a) * r, hub + Math.sin(a) * r - 1.6, 0, VEHICLE_TONES[i % VEHICLE_TONES.length])); }
      parts.push(part('cylinder', [1.4, 1.4, 1.4], [0, hub, 0], C.red));
      for (const sz of [-1.6, 1.6]) { parts.push(box(0.5, hub, 0.4, 0, 0, sz, C.metal), box(r * 0.9, 0.4, 0.4, 0, hub * 0.45, sz, C.metal));
        for (const sx of [-1, 1]) parts.push(box(0.4, hub * 0.55, 0.4, sx * r * 0.45, 0, sz, C.metal)); }
      parts.push(box(r, 0.4, 4.4, 0, 0, 0, C.dark));
      return parts; } },

  cinema_screen: { description: 'Outdoor cinema screen on two posts, facing +z.', params: [P('width', 4, 12, 24)],
    build: (p) => { const w = p.width, h = w * 0.5; return [box(w + 0.6, h + 0.6, 0.3, 0, 1.7, -0.1, C.black), box(w, h, 0.05, 0, 2, 0.1, '#eef3f7'),
      box(w * 0.55, h * 0.3, 0.06, 0, 2 + h * 0.12, 0.11, '#6f9ab4'), ball(h * 0.22, w * 0.25, 2 + h * 0.62, 0.02, C.yellow),
      box(0.4, 2, 0.4, -w * 0.35, 0, -0.1, C.metal), box(0.4, 2, 0.4, w * 0.35, 0, -0.1, C.metal), box(1.6, 0.2, 2, -w * 0.35, 0, -0.1, C.dark), box(1.6, 0.2, 2, w * 0.35, 0, -0.1, C.dark)]; } },

  fuel_canopy: { description: 'Flat canopy roof on four columns for a filling station forecourt.', params: [P('width', 6, 16, 30), P('depth', 4, 10, 20), P('height', 3.5, 4.8, 7)],
    build: (p) => { const parts = [box(p.width, 0.6, p.depth, 0, p.height, 0, C.white), box(p.width + 0.1, 0.25, p.depth + 0.1, 0, p.height + 0.1, 0, C.red)];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(0.35, p.height, 0.35, sx * (p.width / 2 - 1), 0, sz * (p.depth / 2 - 1), C.steel));
      return parts; } },

  fuel_pump: { description: 'Fuel pump on a low island with a display and hose.', params: [P('height', 1.2, 1.7, 2.4)],
    build: (p) => [box(1.6, 0.15, 1, 0, 0, 0, C.grey), box(0.7, p.height, 0.45, 0, 0.15, 0, C.red), box(0.5, 0.35, 0.47, 0, p.height - 0.35, 0, C.black),
      box(0.72, 0.15, 0.47, 0, p.height + 0.15, 0, C.white), box(0.1, p.height * 0.6, 0.1, 0.42, 0.35, 0, C.black)] },
});

export const URBAN_KIND_NAMES = Object.freeze(Object.keys(URBAN_KINDS));
// Compact closed shapes block a camera; flat ground, open frames and roofed shelters do not (same rule as the other hidden kinds).
export const URBAN_SOLID = Object.freeze(['tower_block', 'raised_ground', 'train_carriage', 'bus_vehicle', 'lorry', 'storage_tank', 'transformer', 'fuel_pump']);
export const URBAN_PASSABLE = Object.freeze(URBAN_KIND_NAMES.filter((k) => !URBAN_SOLID.includes(k)));
