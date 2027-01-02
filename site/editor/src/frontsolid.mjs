// A building front (src/fronts.mjs) as ordinary shapes with ordinary colours, for "Photo picture": that path tracer cannot run the page's shader, which
// paints the windows and shops on flat walls (src/frontpaint.mjs). Positions and sizes follow the shader. Pure: no DOM, no three.js, no clock, no random.
//   solidTown(list, room) -> [pieces]   all the buildings of a picture, in as much detail as it still holds (below)
//   frontSolid(front, { near, bare, own, ownRoof, hidden }) -> [{ surface, own?, positions, normals, colours?, uvs?, indices }]
//     positions relative to front.at, in the same frame as frontMesh gives them; triangles run counter-clockwise seen from the side their normal points to
//     surface: 'wall' (painted walls, trims, roofs and what sticks out; colours), 'glass' (dark panes), 'inside' (the room or shop behind; colours),
//       'frame' (window frames, shutters, doors; colours), 'sign' (uvs into the signs picture), 'lit' (panes that glow at night; glass by day)
//     near: openings are cut into the wall, with their sides, frames and what is behind; else the wall is plain, with quads standing 1 cm in front of it
//     bare: walls and roofs only, no windows at all: no more triangles than the building's mesh on the page has
//     own: the walls have a photographed material, so they come as an extra { surface: 'wall', own: 'walls' } with white colours; ownRoof: the same
//       for the roof ({ own: 'roof' }). hidden: floors below this number show real kit parts instead of their plain boxes (setNear in frontpaint.mjs)
import { lightOf, SHOP_TOP, GROUND } from './fronts.mjs';
import { frontMesh, PART } from './frontmesh.mjs';
import { AWNING_PLAIN } from './frontrig.mjs';
import { SHOP_TYPES } from './mapitems.mjs';
import { SIGN_COLUMNS, SIGN_ROWS } from './frontsigns.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const times = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const between = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const WHITE = [1, 1, 1];
const PROUD = 0.01;      // metres a far pane stands in front of its wall, so that the two never fight
const STYLE = Object.freeze({ shophouse: 0, flats: 1, hotel: 2, office: 3, house: 4, hall: 5, public: 6, terrace: 7, canopy: 8 });

// The shader's own chance number (fHash), with the rounding of the graphics chip's numbers, so that the same rooms are lit as on the page.
const f32 = Math.fround, part = (v) => f32(v - Math.floor(v));
export function paneHash(x, y) {
  let a = part(f32(f32(x) * f32(0.1031))), b = part(f32(f32(y) * f32(0.1031))), c = a;
  const k = f32(33.33), d = f32(f32(f32(a * f32(b + k)) + f32(b * f32(c + k))) + f32(c * f32(a + k)));
  a = f32(a + d); b = f32(b + d); c = f32(c + d);
  return part(f32(f32(a + b) * c));
}
const chance = (...n) => paneHash(n[0], n[1] ?? 0);   // for things the shader does not have to agree on

// Triangles of one surface, gathered into one list.
function bucket() { return { P: [], N: [], C: [], U: [], I: [] }; }
function makeOut() {
  const all = new Map();
  const get = (surface, own) => {
    const key = own ? `${surface}:${own}` : surface;
    if (!all.has(key)) all.set(key, { surface, own, ...bucket() });
    return all.get(key);
  };
  return {
    // pts: 3 or 4 corners in order round the shape, either way round: they are turned to face `n`
    face(surface, pts, n, { colour = null, uvs = null, own = null } = {}) {
      const [a, b, c] = pts, x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let turn = (x[1] * y[2] - x[2] * y[1]) * n[0] + (x[2] * y[0] - x[0] * y[2]) * n[1] + (x[0] * y[1] - x[1] * y[0]) * n[2];
      if (pts.length === 4) {   // the first three may lie in a line
        const d = pts[3], z = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        turn += (y[1] * z[2] - y[2] * z[1]) * n[0] + (y[2] * z[0] - y[0] * z[2]) * n[1] + (y[0] * z[1] - y[1] * z[0]) * n[2];
      }
      if (Math.abs(turn) < 1e-9) return;
      const g = get(surface, own), first = g.P.length / 3;
      for (let i = 0; i < pts.length; i++) {
        g.P.push(...pts[i]); g.N.push(...n);
        if (colour) g.C.push(...colour);
        if (uvs) g.U.push(...uvs[i]);
      }
      for (let k = 1; k + 1 < pts.length; k++) g.I.push(first, first + (turn > 0 ? k : k + 1), first + (turn > 0 ? k + 1 : k));
    },
    list() {
      return [...all.values()].filter((g) => g.I.length).map((g) => ({
        surface: g.surface, ...(g.own ? { own: g.own } : {}), positions: new Float32Array(g.P), normals: new Float32Array(g.N),
        ...(g.C.length ? { colours: new Float32Array(g.C) } : {}), ...(g.U.length ? { uvs: new Float32Array(g.U) } : {}), indices: new Uint32Array(g.I),
      }));
    },
  };
}

// Drawing on one wall: u metres along it from the left as seen from outside, v above the ground floor, d metres into the building (below 0: in front).
function onto(out, front, wall) {
  const [ox, , oz] = front.at;
  const place = (e, u, v, d) => {
    const t = (u - e.u0) / e.len;
    return [e.a[0] + (e.b[0] - e.a[0]) * t - e.n[0] * d - ox, front.base + v, e.a[1] + (e.b[1] - e.a[1]) * t - e.n[1] * d - oz];
  };
  const along = (e) => [(e.b[0] - e.a[0]) / e.len, 0, (e.b[1] - e.a[1]) / e.len];
  const pieces = (u0, u1, each) => {
    for (const e of wall.edges) {
      const a = Math.max(u0, e.u0), b = Math.min(u1, e.u0 + e.len);
      if (b - a > 1e-4) each(e, a, b);
    }
  };
  const edgeAt = (u) => wall.edges.find((e) => u <= e.u0 + e.len + 1e-6) ?? wall.edges.at(-1);
  const api = {
    // a rectangle facing out of the wall
    flat(surface, u0, u1, v0, v1, d, colour, own = null) {
      if (v1 - v0 < 1e-4) return;
      pieces(u0, u1, (e, a, b) => out.face(surface, [place(e, a, v0, d), place(e, b, v0, d), place(e, b, v1, d), place(e, a, v1, d)], [e.n[0], 0, e.n[1]], { colour, own }));
    },
    // the same with uvs that run from s0 to s1 across and t0 to t1 up
    picture(surface, u0, u1, v0, v1, d, [s0, s1, t0, t1]) {
      pieces(u0, u1, (e, a, b) => {
        const at = (u) => s0 + ((s1 - s0) * (u - u0)) / (u1 - u0);
        out.face(surface, [place(e, a, v0, d), place(e, b, v0, d), place(e, b, v1, d), place(e, a, v1, d)], [e.n[0], 0, e.n[1]], { uvs: [[at(a), t0], [at(b), t0], [at(b), t1], [at(a), t1]] });
      });
    },
    // an upright side running into the wall at u; facing: 1 towards the right, -1 towards the left
    side(surface, u, v0, v1, d0, d1, facing, colour) {
      if (v1 - v0 < 1e-4) return;
      const e = edgeAt(u), t = along(e);
      out.face(surface, [place(e, u, v0, d0), place(e, u, v0, d1), place(e, u, v1, d1), place(e, u, v1, d0)], [t[0] * facing, 0, t[2] * facing], { colour });
    },
    // a lying surface from d0 to d1; up: it is seen from above
    level(surface, u0, u1, v, d0, d1, up, colour) {
      pieces(u0, u1, (e, a, b) => out.face(surface, [place(e, a, v, d0), place(e, b, v, d0), place(e, b, v, d1), place(e, a, v, d1)], [0, up ? 1 : -1, 0], { colour }));
    },
    // the four sides of an opening from d0 to d1
    reveals(u0, u1, v0, v1, d0, d1, sides, floor = sides, ceiling = sides, surface = 'wall') {
      api.side(surface, u0, v0, v1, d0, d1, 1, sides);
      api.side(surface, u1, v0, v1, d0, d1, -1, sides);
      api.level(surface, u0, u1, v0, d0, d1, true, floor);
      api.level(surface, u0, u1, v1, d0, d1, false, ceiling);
    },
    // a block that shows its front (at d0), top and sides
    block(surface, u0, u1, v0, v1, d0, d1, colour) {
      api.flat(surface, u0, u1, v0, v1, d0, colour);
      api.level(surface, u0, u1, v1, d0, d1, true, colour);
      api.side(surface, u0, v0, v1, d0, d1, -1, colour);
      api.side(surface, u1, v0, v1, d0, d1, 1, colour);
    },
    // the wall from v0 to v1 with rectangles left open; colourAt(u) and the places where it changes
    strips(u0, u1, v0, v1, holes, d, breaks, colourAt, own = null) {
      const levels = [...new Set([v0, v1, ...holes.flatMap((h) => [h.v0, h.v1]).filter((v) => v > v0 && v < v1)])].sort((a, b) => a - b);
      let open = new Map();   // "from to" -> { a, b, from }: wall that goes on upwards, so that it is one quad and not many
      const close = (run, top) => {
        const cuts = [run.a, ...breaks.filter((c) => c > run.a + 1e-4 && c < run.b - 1e-4), run.b];
        for (let i = 1; i < cuts.length; i++) api.flat('wall', cuts[i - 1], cuts[i], run.from, top, d, colourAt((cuts[i - 1] + cuts[i]) / 2), own);
      };
      for (let k = 0; k + 1 < levels.length; k++) {
        const lo = levels[k], mid = (lo + levels[k + 1]) / 2, shut = holes.filter((h) => h.v0 < mid && h.v1 > mid).sort((p, q) => p.u0 - q.u0), next = new Map();
        let at = u0;
        const free = (b) => {
          if (b - at < 1e-4) return;
          const key = `${at} ${b}`;
          next.set(key, open.get(key) ?? { a: at, b, from: lo });
          open.delete(key);
        };
        for (const h of shut) { free(Math.min(h.u0, u1)); at = Math.max(at, h.u1); }
        free(u1);
        for (const run of open.values()) close(run, lo);
        open = next;
      }
      for (const run of open.values()) close(run, v1);
    },
  };
  return api;
}

const NEAR = 60;   // metres from the camera within which the openings are cut into the walls
const trianglesOf = (pieces) => pieces.reduce((n, p) => n + p.indices.length / 3, 0);
// The nearest building comes first. Within NEAR metres its openings are cut into the walls, farther off windows are laid on them, and once the picture
// holds no more its walls stay bare. So a town whose plain blocks fit into a picture always fits.
//   list: [{ front, far, own, with }]   metres from the camera, the triangles of its mesh on the page, and what frontSolid is told about it
//   room: triangles the picture still holds on top of those meshes
export function solidTown(list, room) {
  const out = new Array(list.length);
  let full = false;
  for (const i of list.map((_, k) => k).sort((a, b) => list[a].far - list[b].far || a - b)) {
    const { front, far, own } = list[i], openings = front.walls.reduce((n, w) => n + w.bays.length, 0) * (front.floors + 1);
    const grades = full ? [] : far <= NEAR && openings * 6 < room ? [{ near: true }, {}] : [{}];   // a front cut out comes to about ten triangles an opening
    let pieces = null;
    for (const grade of grades) {
      pieces = frontSolid(front, { ...list[i].with, ...grade });
      if (trianglesOf(pieces) - own <= room) break;
      pieces = null; full = !grade.near;
    }
    out[i] = pieces ?? frontSolid(front, { ...list[i].with, bare: true });
    room -= trianglesOf(out[i]) - own;
  }
  return out;
}

export function frontSolid(front, { near = false, bare = false, own = false, ownRoof = false, hidden = 0 } = {}) {
  const out = makeOut(), style = STYLE[front.style] ?? 1, seed = f32((front.seed % 9973) / 9973);
  const trim = lightOf(front.trim), wood = lightOf(front.wood), roof = lightOf(front.roof), paint = lightOf(front.colour);
  const metal = style === 0 || style === 7 || style === 4 || style === 6 ? wood : chance(front.seed % 977, 5.7) < 0.62 ? [0.35, 0.36, 0.36] : [0.03, 0.03, 0.028];
  mesh(out, front, { own, ownRoof, hidden, trim, roof, paint });
  for (const wall of front.walls) {
    if (bare) onto(out, front, wall).strips(0, wall.len, front.y0 - front.base, front.top - front.base, [], 0, [], () => (own ? WHITE : times(lightOf(wall.bays[wall.bays.length >> 1]?.colour ?? front.colour), 0.95)), own ? 'walls' : null);
    else walls(out, front, wall, { near, own, style, seed, trim, wood, metal, paint });
  }
  return out.list();
}

// Everything of the building's mesh that is not a wall along its outline: roofs, gables, parapet, ledges and what sticks out of the walls.
function mesh(out, front, { own, ownRoof, hidden, trim, roof, paint }) {
  const m = frontMesh(front), P = m.positions, N = m.normals, I = m.indices;
  const along = front.walls.reduce((n, w) => n + 4 * w.edges.length, 0);   // the walls come first, four corners an edge
  const plaster = times(between(paint, trim, 0.35), 0.95), rails = front.balconies === 'open';
  for (let i = 0; i < I.length; i += 3) {
    const k = [I[i], I[i + 1], I[i + 2]], a = k[0], what = m.ref[a * 4 + 3], tone = m.ref[a * 4 + 1], floor = m.ref[a * 4 + 2];
    if (what === PART.wall && a < along) continue;
    if (what >= PART.balcony && (what !== PART.awning || tone >= AWNING_PLAIN) && floor < hidden - 0.5) continue;
    const pts = k.map((j) => [P[j * 3], P[j * 3 + 1], P[j * 3 + 2]]), n = [N[a * 3], N[a * 3 + 1], N[a * 3 + 2]], flat = Math.abs(n[1]) > 0.5;
    let colour = trim, mine = null;
    if (what === PART.wall) { colour = own ? WHITE : times(paint, 0.95); mine = own ? 'walls' : null; }
    else if (what === PART.flat || what === PART.tiled) colour = times(roof, 0.93);
    else if (what === PART.under) colour = front.lifted ? times(roof, 0.5) : [0.2, 0.145, 0.13];
    else if (what === PART.balcony) colour = rails && !flat ? times(paint, 0.4) : plaster;
    else if (what === PART.cooler) colour = times([0.6, 0.6, 0.57], 0.82 + 0.2 * tone);
    else if (what === PART.awning) {
      const cloth = tone < AWNING_PLAIN
        ? [[0.07, 0.17, 0.12], [0.07, 0.12, 0.22], [0.4, 0.36, 0.27], [0.26, 0.06, 0.05]][[0.3, 0.55, 0.8, 2].findIndex((t) => tone / AWNING_PLAIN < t)]
        : between([0.72, 0.72, 0.72], [[0.094, 0.235, 0.565], [0.565, 0.047, 0.047], [0.047, 0.33, 0.14], [0.68, 0.33, 0.05]][Math.floor(((tone - AWNING_PLAIN) / (1 - AWNING_PLAIN)) * 3.999)], 0.5);
      colour = n[1] < -0.3 ? times(cloth, 0.6) : cloth;
    }
    if (ownRoof && i >= m.roofFrom && (what === PART.flat || what === PART.tiled)) { colour = WHITE; mine = 'roof'; }
    out.face('wall', pts, n, { colour, own: mine });
  }
}

function walls(out, front, wall, { near, own, style, seed, trim, wood, metal, paint }) {
  const { bays, bay, margin, len } = wall, count = bays.length, { base, ground, storey, floors, win, unit } = front;
  const on = onto(out, front, wall), high = front.top - base, foot = front.y0 - base;
  const rows = (style === 0 || style === 7) && count > 0;
  const colourOf = (i) => (count ? lightOf(bays[clamp(i, 0, count - 1)].colour) : paint);
  const wallColour = (u) => (own ? WHITE : times(count ? colourOf(Math.floor((u - margin) / bay)) : paint, 0.95));
  const breaks = own ? [] : bays.slice(1).map((b, i) => (b.colour === bays[i].colour ? null : margin + (i + 1) * bay)).filter((c) => c !== null);
  const holes = [], later = [];   // holes: openings to leave free in the wall; later: what stands in them

  // ---- one pane, glass or lit ----
  const pane = (u0, u1, v0, v1, d, lamp) => on.flat(lamp ? 'lit' : 'glass', u0, u1, v0, v1, d, null);
  // a frame round a pane at depth d, a hair in front of it
  const framed = (u0, u1, v0, v1, d, colour, wide = 0.06) => {
    const f = d - 0.012, w = Math.min(wide, (u1 - u0) / 4, (v1 - v0) / 4);
    on.flat('frame', u0, u1, v0, v0 + w, f, colour); on.flat('frame', u0, u1, v1 - w, v1, f, colour);
    on.flat('frame', u0, u0 + w, v0 + w, v1 - w, f, colour); on.flat('frame', u1 - w, u1, v0 + w, v1 - w, f, colour);
  };
  const upright = (u, v0, v1, d, colour, wide = 0.07) => on.flat('frame', u - wide / 2, u + wide / 2, v0, v1, d - 0.014, colour);
  const lying = (u0, u1, v, d, colour, tall = 0.05) => on.flat('frame', u0, u1, v - tall / 2, v + tall / 2, d - 0.016, colour);

  // wooden shutters over the lower part of a shop house window; with win 0 one leaf of three stands open
  const shutters = (u0, u1, v0, v1, d, win_, cellSeed) => {
    const leaf = (u1 - u0) / 3, upTo = (v0 + v1) / 2 + ((v1 - v0) / 2) * 0.42, openLeaf = win_ < 0.5 ? Math.floor(cellSeed * 3) : -1;
    for (let n = 0; n < 3; n++) {
      if (n === openLeaf) continue;
      const a = u0 + n * leaf + 0.015, b = u0 + (n + 1) * leaf - 0.015;
      on.flat('frame', a, b, v0 + 0.02, upTo - 0.03, d, times(wood, 0.8));
      if (near) for (let v = v0 + 0.12; v < upTo - 0.12; v += 0.13) on.flat('frame', a + 0.05, b - 0.05, v, v + 0.05, d - 0.008, times(wood, 0.5));
    }
  };

  // ---- a shop seen into: back, sides, floor, ceiling and what is sold ----
  const interior = (u0, u1, top, d, type, cell, owner) => {
    const deep = clamp(Math.sqrt(front.area) * 0.45, 0.8, 2.5), back = d + deep, tall = Math.max(top, 2.4);
    const wallPaint = between([0.5, 0.47, 0.4], [0.42, 0.5, 0.47], chance(cell * 11.9 + 3, 1));
    on.flat('inside', u0, u1, 0.006, tall, back, wallPaint);
    on.side('inside', u0, 0.006, tall, d, back, 1, times(wallPaint, 0.9));
    on.side('inside', u1, 0.006, tall, d, back, -1, times(wallPaint, 0.9));
    on.level('inside', u0, u1, 0.006, d, back, true, [0.28, 0.25, 0.21]);
    on.level('inside', u0, u1, tall, d, back, false, [0.5, 0.5, 0.48]);
    const wide = u1 - u0, middle = (u0 + u1) / 2;
    if (wide > 1.2) for (const side of [-1, 1]) pane(middle + side * wide * 0.22 - 0.06, middle + side * wide * 0.22 + 0.06, tall - 0.06, tall - 0.02, back - deep * 0.5, true);   // strip lights
    if (!near) return;
    const food = type <= 2, clothes = type === 4, tone = (i, j) => {
      const k = chance(cell * 53 + i * 7.7, j * 3.1 + owner), l = chance(k * 91 + 4, i);
      return food ? between([0.3, 0.07, 0.05], [0.45, 0.32, 0.14], k) : clothes ? between([k * 0.5, l * 0.35, 0.18], [0.3, 0.3, 0.32], 0.4) : between([0.34, 0.16, 0.08], [0.12 + 0.2 * l, 0.22, 0.26], k);
    };
    const shelves = food ? [[1.5, 0.42]] : clothes ? [[0.95, 0.8], [2.0, 0.7]] : [[0.1, 0.42], [0.72, 0.4], [1.34, 0.4], [1.94, 0.3]];
    shelves.forEach(([v, h], j) => {
      if (v + h > tall - 0.2) return;
      on.block('inside', u0 + 0.12, u1 - 0.12, v - 0.05, v, back - 0.35, back, [0.2, 0.16, 0.11]);
      const n = Math.max(1, Math.round((wide - 0.24) / 0.5)), step = (wide - 0.24) / n;
      for (let i = 0; i < n; i++) on.block('inside', u0 + 0.14 + i * step, u0 + 0.08 + (i + 1) * step, v, v + h * (0.55 + 0.45 * chance(i * 5.3 + cell * 31, j)), back - 0.3, back, tone(i, j));
    });
    // a counter, or tables, up to hip height
    const stand = d + deep * 0.45;
    if (food) for (let u = u0 + 0.65; u < u1 - 0.4; u += 1.4) {
      on.block('inside', u - 0.35, u + 0.35, 0.7, 0.76, stand - 0.3, stand + 0.3, [0.4, 0.36, 0.3]);
      on.block('inside', u - 0.04, u + 0.04, 0, 0.7, stand - 0.04, stand + 0.04, [0.05, 0.05, 0.05]);
    } else on.block('inside', middle - wide * 0.22, middle + wide * 0.22, 0, 0.95, stand, stand + 0.4, [0.26, 0.17, 0.1]);
  };
  // fruit and boxes piled up at the front of a stall
  const crates = (u0, u1, d, cell) => {
    if (!near) return;
    for (let u = u0 + 0.08, i = 0; u + 0.5 < u1; u += 0.6, i++) {
      if (chance(i * 7 + 3, cell * 23) < 0.25) continue;
      const k = chance(i + 1, cell * 70), tall = 0.4 + 0.2 * chance(i, cell * 40), fruit = k < 0.4 ? [0.46, 0.2, 0.07] : k < 0.75 ? [0.24, 0.32, 0.08] : [0.46, 0.38, 0.14];
      on.block('inside', u, u + 0.52, 0, tall, d + 0.06, d + 0.5, between([0.34, 0.25, 0.15], [0.22, 0.3, 0.34], k));
      on.block('inside', u + 0.04, u + 0.48, tall, tall + 0.1, d + 0.1, d + 0.46, fruit);
    }
  };

  // ---- what fills one opening of the ground floor: kind as GROUND; d: how deep its wall lies ----
  const filling = (kind, u0, u1, v0, v1, d, b, i) => {
    const owner = chance((i - (i % unit)) * 7.3 + 1, seed * 91), mid = (u0 + u1) / 2, half = (u1 - u0) / 2, type = Math.max(0, SHOP_TYPES.indexOf(b.shop));
    const sides = own ? [0.3, 0.3, 0.3] : times(colourOf(i), 0.8);
    const reveal = (r) => { if (near) on.reveals(u0, u1, v0, v1, d, d + r, sides, [0.22, 0.21, 0.19], sides); return near ? d + r : d - PROUD; };
    if (kind === GROUND.window) {
      const at = reveal(win.reveal);
      pane(u0, u1, v0, v1, at, true);
      if (near) { framed(u0, u1, v0, v1, at, between(wood, [0.5, 0.5, 0.5], 0.3)); upright(mid, v0, v1, at, between(wood, [0.5, 0.5, 0.5], 0.3), 0.06); }
    } else if (kind === GROUND.door) {
      const at = reveal(0.22), head = Math.max(v0 + 1.4, v1 - 0.42);
      on.flat('frame', u0, u1, v0, head, at, wood);
      pane(u0, u1, head, v1, at, true);
      if (near) { framed(u0, u1, v0, v1, at, times(trim, 0.85)); upright(mid, v0, head, at, times(trim, 0.85), 0.03); lying(u0, u1, head, at, times(trim, 0.85)); }
    } else if (kind === GROUND.shutter) {
      const at = reveal(0.12), colour = owner < 0.66 ? [0.44, 0.46, 0.46] : [0.3, 0.36, 0.4];
      on.flat('frame', u0, u1, v0, v1, at, times(colour, 0.85));
      if (near) for (let v = v0 + 0.15; v < v1 - 0.1; v += 0.17) on.flat('frame', u0, u1, v, v + 0.05, at - 0.008, times(colour, 0.6));
    } else if (kind === GROUND.open) {
      if (!near) return on.flat('inside', u0, u1, v0, v1, d - PROUD, [0.06, 0.06, 0.055]);
      const back = d + clamp(Math.sqrt(front.area) * 0.6, 1, 5.5), dark = [0.12, 0.12, 0.11];
      on.reveals(u0, u1, v0 + 0.006, v1, d, back, dark, dark, dark, 'inside');
      on.flat('inside', u0, u1, v0, v1, back, dark);
    } else if (kind === GROUND.stall) {
      if (!near) return on.flat('inside', u0, u1, v0, v1, d - PROUD, [0.1, 0.09, 0.07]);
      const at = reveal(0.35);
      interior(u0, u1, v1, at, type, b.seed + i * 0.37, owner);
      crates(u0, u1, at, b.seed);
    } else {   // glass: a shop front, or the front of a lobby
      const at = reveal(kind === GROUND.lobby ? 0.25 : 0.35), bars = owner < 0.55 ? [0.4, 0.41, 0.41] : [0.06, 0.06, 0.06];
      const transom = Math.min(2.25, v1 - 0.25), door = kind === GROUND.glass && near && half > 0.8 ? Math.min(half * 0.34, 0.75) : 0;
      if (door) {   // glass beside and above the door; the door stands open
        pane(u0, mid - door, v0, transom, at, false); pane(mid + door, u1, v0, transom, at, false); pane(u0, u1, transom, v1, at, false);
        interior(u0, u1, v1, at + 0.02, type, b.seed + i * 0.37, owner);
        upright(mid - door, v0, transom, at, bars); upright(mid + door, v0, transom, at, bars);
        for (const [a, c] of [[u0, mid - door], [mid + door, u1]]) on.flat('frame', a, c, v0, v0 + 0.3, at - 0.006, times(bars, 0.7));   // a kick plate, just behind the frame
      } else pane(u0, u1, v0, v1, at, false);
      if (near) {
        framed(u0, u1, v0, v1, at, bars, 0.07);
        lying(u0, u1, transom, at, bars, 0.07);
        if (!door) upright(mid, v0, transom, at, bars, 0.06);
      }
    }
  };

  // ---- windows of the upper floors ----
  for (let i = 0; i < count; i++) {
    const b = bays[i], left = margin + i * bay, centre = left + bay / 2;
    for (let j = Math.max(1, Math.ceil(b.blind - 0.5)); j <= floors; j++) {
      const cellSeed = paneHash(f32(f32(f32(i) * f32(3.7)) + f32(f32(b.seed) * f32(97))), f32(f32(f32(j) * f32(11.3)) + f32(seed * f32(131))));
      const lamp = part(f32(cellSeed * f32(3.77))) >= 0.48;
      let hw = win.w / 2, hh = win.h / 2, bottom = win.sill;
      if (b.balcony) { hw = Math.min(1.15, bay * 0.38); hh = Math.min(1.16, storey * 0.5 - 0.22); bottom = 0.06; }
      bottom = Math.min(bottom, storey - hh * 2 - 0.25);
      const narrow = style === 0 && b.win === 2;
      if (narrow) hw = Math.min(0.5, bay * 0.18);
      hw = Math.min(hw, bay / 2 - 0.02);
      const floor = ground + (j - 1) * storey, v0 = Math.max(floor + 0.02, floor + bottom), v1 = Math.min(floor + bottom + 2 * hh, high - 0.05);
      if (v1 - v0 < 0.25 || hw < 0.1) continue;
      for (const shift of narrow ? [-0.25, 0.25] : [0]) {
        const u0 = Math.max(0.01, centre + shift * bay - hw), u1 = Math.min(len - 0.01, centre + shift * bay + hw);
        const d = near ? win.reveal : -PROUD, wooden = style === 0 && b.win < 2 && !b.balcony;
        if (near) {
          holes.push({ u0, u1, v0, v1 });
          const inner = own ? [0.35, 0.35, 0.35] : times(style === 0 ? colourOf(i) : between(colourOf(i), trim, 0.4), 0.86);
          later.push(() => on.reveals(u0, u1, v0, v1, 0, d, inner));
        }
        later.push(() => {
          pane(u0, u1, v0, v1, d, lamp);
          if (wooden) shutters(u0, u1, v0, v1, d - (near ? 0.03 : 0.01), b.win, cellSeed);
          if (!near) return;
          framed(u0, u1, v0, v1, d, metal);
          if (b.balcony) { upright((u0 + u1) / 2, v0, v1, d, metal); lying(u0, u1, v1 - 0.42, d, metal); }
          else if (!wooden) upright((u0 + u1) / 2, v0, v1, d, metal);
          else lying(u0, u1, (v0 + v1) / 2 + ((v1 - v0) / 2) * 0.42, d, metal, 0.08);
          if (style === 7 || style === 6) lying(u0, u1, (v0 + v1) / 2, d, metal);
        });
        if (near && !b.balcony && style !== 3 && v0 > floor + 0.08) later.push(() => on.block('wall', u0 - 0.1, u1 + 0.1, v0 - 0.09, v0, -0.06, 0, times(trim, 0.95)));
        if (near && style === 7) later.push(() => on.block('wall', u0 - 0.1, u1 + 0.1, v1, v1 + 0.18, -0.03, 0, trim));
      }
    }
  }

  // ---- the ground floor ----
  const walk = wall.arcade;
  const shopTop = SHOP_TOP(ground);
  const opening = (i) => {   // the opening of one bay of the ground floor, or null
    const b = bays[i], kind = b.kind, left = margin + i * bay, centre = left + bay / 2;
    if (kind === GROUND.blank) return null;
    const shop = kind >= 1 && kind <= 3;
    const top = shop ? shopTop : kind === GROUND.lobby ? ground - 0.55 : kind === GROUND.open ? ground - 0.35 : kind === GROUND.door ? Math.min(2.5, ground - 0.3) : Math.min(win.sill + win.h, ground - 0.3);
    const v0 = kind === GROUND.window ? Math.max(0.02, top - Math.min(win.h, top - 0.3)) : 0;
    const hw = Math.min(bay / 2 - 0.02, shop ? bay * 0.5 - 0.14 : kind === GROUND.lobby ? bay * 0.5 - 0.04 : kind === GROUND.open ? bay * 0.5 - 0.22 : kind === GROUND.door ? Math.min(0.95, bay * 0.36) : win.w / 2);
    const v1 = Math.min(top, high - 0.05);
    return v1 - v0 < 0.25 || hw < 0.1 ? null : { i, kind, u0: centre - hw, u1: centre + hw, v0, v1 };
  };
  for (let first = 0; first < count; first += unit) {
    const own_ = Math.min(unit, count - first), share = own_ * bay, middle = margin + (first + own_ / 2) * bay;
    if (walk) {   // the covered walk runs over the owner's whole share, and the house itself begins behind it
      const open = [];   // stretches of the share that are not blank
      for (let n = 0; n < own_; n++) {
        if (bays[first + n].kind === GROUND.blank) continue;
        const a = Math.max(margin + (first + n) * bay, middle - share / 2 + 0.2), b = Math.min(margin + (first + n + 1) * bay, middle + share / 2 - 0.2);
        if (open.length && a - open.at(-1)[1] < 1e-6) open.at(-1)[1] = b; else open.push([a, b]);
      }
      const v1 = Math.min(shopTop, high - 0.05);
      for (const [u0, u1] of open) {
        if (!near) { later.push(() => on.flat('inside', u0, u1, 0, v1, -PROUD, times(colourOf(first), 0.18))); continue; }
        holes.push({ u0, u1, v0: 0, v1 });
        later.push(() => {
          const deep = Math.min(1.9, Math.sqrt(front.area) * 0.35), tiles = chance(seed * 9 + first, 2) < 0.45 ? [0.33, 0.21, 0.16] : [0.37, 0.36, 0.34];
          const side = own ? [0.5, 0.5, 0.5] : times(colourOf(first), 0.85);
          on.reveals(u0, u1, 0.006, v1, 0, deep, side, tiles, [0.56, 0.55, 0.51]);
          // the real front behind the walk
          const behind = [];
          for (let n = first; n < first + own_; n++) {
            const b = bays[n], centre = margin + (n + 0.5) * bay, hw = bay / 2 - 0.05;
            let r = null;
            if (b.kind === GROUND.door) r = { u0: centre - Math.min(0.72, hw), u1: centre + Math.min(0.72, hw), v0: 0, v1: Math.min(2.5, v1 - 0.05) };
            else if (b.kind === GROUND.window) { const w = Math.min(win.w / 2, 0.85, hw), h = Math.min(win.h, 1.5), a = Math.min(win.sill, 0.9); r = { u0: centre - w, u1: centre + w, v0: a, v1: Math.min(a + h, v1 - 0.05) }; }
            else if (b.kind !== GROUND.blank) r = { u0: centre - hw, u1: centre + hw, v0: 0, v1 };
            if (!r) continue;
            r.u0 = Math.max(r.u0, u0); r.u1 = Math.min(r.u1, u1);
            if (r.u1 - r.u0 < 0.25 || r.v1 - r.v0 < 0.25) continue;
            behind.push(r);
            filling(b.kind, r.u0, r.u1, r.v0, r.v1, deep, b, n);
          }
          on.strips(u0, u1, 0, v1, behind, deep, breaks, (u) => times(wallColour(u), 0.95), own ? 'walls' : null);
        });
      }
    } else for (let n = first; n < first + own_; n++) {
      const o = opening(n);
      if (!o) continue;
      if (near) holes.push(o);
      later.push(() => filling(o.kind, o.u0, o.u1, o.v0, o.v1, 0, bays[o.i], o.i));
    }
  }

  // ---- the boards over the shops ----
  for (let i = 0; i < count; i++) {
    const b = bays[i], kind = b.kind;
    if (b.sign < 0 || kind === GROUND.blank) continue;
    const shop = kind >= 1 && kind <= 3;
    const top = shop || walk ? shopTop : kind === GROUND.lobby ? ground - 0.55 : kind === GROUND.open ? ground - 0.35 : kind === GROUND.door ? Math.min(2.5, ground - 0.3) : Math.min(win.sill + win.h, ground - 0.3);
    const tall = Math.min(0.78, ground - top - 0.12), first = i - (i % unit), own_ = Math.min(unit, count - first), share = own_ * bay;
    const centre = rows ? margin + first * bay + share / 2 : margin + (i + 0.5) * bay, wide = rows ? share * 0.5 - 0.22 : bay * 0.5 - 0.1;
    const vMid = top + 0.06 + tall / 2, long = Math.max(1, (wide * 0.5) / tall);
    if (tall < 0.15 || wide < 0.2 || vMid + tall / 2 > high) continue;
    // letters keep their shape on a long board: its plain ends grow
    const across = (u) => clamp(((u - centre) / (2 * wide)) * long + 0.5, 0.012, 0.988), bend = (0.488 * 2 * wide) / long;
    const a = Math.max(centre - wide, margin + i * bay), z = Math.min(centre + wide, margin + (i + 1) * bay);
    const cuts = [a, ...[centre - bend, centre + bend].filter((c) => c > a + 1e-4 && c < z - 1e-4), z];
    const column = b.sign % SIGN_COLUMNS, row = SIGN_ROWS - 1 - Math.floor(b.sign / SIGN_COLUMNS);
    const s = (x) => (column + x) / SIGN_COLUMNS, t = (x) => (row + x) / SIGN_ROWS;
    for (let c = 1; c < cuts.length; c++) on.picture('sign', cuts[c - 1], cuts[c], vMid - tall / 2, vMid + tall / 2, -0.015, [s(across(cuts[c - 1])), s(across(cuts[c])), t(0.012), t(0.988)]);
  }

  // ---- the floor lines across the wall ----
  if (near && count && floors > 0 && style !== 3) {
    const thick = style === 1 ? 0.16 : 0.2;
    for (let k = 0; k <= floors; k++) {
      const v = ground + k * storey;
      if (v > high - 0.05) break;
      const line = (u) => (style === 1 ? times(wallColour(u), 0.9) : trim);
      const cuts = [0, ...(style === 1 ? breaks : []), len];
      for (let c = 1; c < cuts.length; c++) on.block('wall', cuts[c - 1], cuts[c], v - thick, v, -0.012, 0, line((cuts[c - 1] + cuts[c]) / 2));
    }
  }

  for (const draw of later) draw();

  // ---- the wall itself, round its openings (the ground under its foot differs from edge to edge, so it goes down to the lowest of the mesh) ----
  on.strips(0, len, foot, high, holes, 0, breaks, wallColour, own ? 'walls' : null);
}
