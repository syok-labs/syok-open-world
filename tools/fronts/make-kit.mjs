/* Makes the ready-made 3D parts of the building fronts (balconies, air conditioners, awnings, shop fronts ...) from the kit of the MIT project
   achrefelouafi/ProceduralBuildingsThreeJS (fork SugarVei/procedural-buildings). Run by hand, never by tests:

     node tools/fronts/make-kit.mjs /path/to/procedural-buildings

   It only READS public/assets/cn/{kit.json,kit.bin,materials.json} of that clone and writes site/editor/fronts/parts.bin and parts.json
   (read by src/frontkit.mjs). What it changes: Blender axes to ours, polygons to triangles, far fewer triangles, plain vertex colours picked by
   eye in place of the picture textures, baked soft shading and a little dirt, small solid leaves, no Chinese lettering.

   Our axes: x to the right as seen from the street, y up, z out of the wall towards the street, metres, the kit's own origin.
   Colours are LINEAR light (what a three.js colour attribute holds). The fourth byte is metalness (high 4 bits) and roughness (low 4 bits). */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptSimplifier } from '../../site/vendor/meshoptimizer/meshopt_simplifier.js';

const UNIT = 0.0005, FULL = 1000, ONE = 700, LIGHT = 300;   // triangles: the near size, a part with one size only, the far size

// ---------- the parts: our name -> the kit's object, and how it sits (wall = shaded by a wall behind it at z = 0; ground = by the floor under it) ----------
const PARTS = {};
const part = (name, object, o = {}) => { PARTS[name] = { object: 'CNK_' + object, ...o }; };
const two = { light: true };
part('ac-std', 'AC_00_Std', { wall: true, ...two }); part('ac-big', 'AC_01_Big', { wall: true, ...two }); part('ac-old', 'AC_02_Old', { wall: true, ...two });
for (const [n, o] of [['blue', '00_BlueWhite'], ['red', '01_RedWhite'], ['green', '02_GreenWhite'], ['orange', '03_Orange']]) part('awning-' + n, 'Awn_' + o, { wall: true });
part('balcony-open', 'Balc_00_OpenRail', { wall: true, ...two }); part('balcony-closed', 'Balc_01_Enclosed', { wall: true, ...two }); part('balcony-solid', 'Balc_02_Solid', { wall: true, ...two });
part('grille-steel', 'Grille_00_CageSS', { wall: true, ...two }); part('grille-black', 'Grille_01_CageBlack', { wall: true, ...two }); part('grille-rust', 'Grille_02_CageRust', { wall: true, ...two }); part('grille-flat', 'Grille_03_FlatWhite', two);
part('laundry-rack', 'Laundry_00_Rack', { wall: true, ...two }); part('laundry-pole', 'Laundry_01_Bamboo', { wall: true, ...two }); part('laundry-sheets', 'Laundry_02_Sheets', { wall: true, ...two }); part('laundry-balcony', 'LaundryBalc', { wall: true, ...two });
part('pipe', 'Pipe_00_Seg'); part('pipe-top', 'Pipe_01_Hopper'); part('pipe-foot', 'Pipe_02_Shoe'); part('pipe-clip', 'Pipe_03_Clip');
part('plant-sill', 'Plant_00_Sill', { ground: true }); part('plant-balcony', 'Plant_01_Balcony', { ground: true });
// (the solar heater's one flat plate stands crosswise through its own tubes, so it is left out: noPlate)
part('roof-stair', 'RoofBulk_00_Stair', { ground: true }); part('roof-solar', 'RoofProp_00_Solar', { ground: true, noPlate: true }); part('roof-tank-tall', 'RoofProp_01_TankV', { ground: true });
part('roof-tank-flat', 'RoofProp_02_TankH', { ground: true }); part('roof-planters', 'RoofProp_03_Planters', { ground: true }); part('roof-dish', 'RoofProp_04_Dish', { ground: true, shell: ['Plastic'], struts: [[[0, 0.93, 0], [0, 1.74, -0.64], 0.022]] });   // the kit's dish hangs in the air above its pole
part('roof-clothesline', 'RoofProp_05_Clothesline', { ground: true }); part('roof-chimney', 'RoofSmall_00_Chimney', { ground: true }); part('roof-vent', 'RoofSmall_01_Vent', { ground: true });
part('roof-antenna', 'RoofSmall_02_Antenna', { ground: true }); part('roof-exhaust', 'RoofSmall_03_Exhaust', { ground: true });
for (const [n, o] of [['glass', '00_Glazed'], ['curtain', '01_StripCurtain'], ['shutter', '02_ShutterDown'], ['half', '03_ShutterHalf'], ['stall', '04_OpenStall']]) part('shop-' + n, 'Shop_' + o, { ground: true, ...two });
part('goods-market', 'ShopInt_00_Market', { ground: true, shelf: true, ...two }); part('goods-noodle', 'ShopInt_01_Noodle', { ground: true, shelf: true, ...two }); part('goods-pharmacy', 'ShopInt_02_Pharmacy', { ground: true, shelf: true, ...two });
part('prop-fruit', 'ShopProp_00_Fruit', { ground: true, ...two }); part('prop-stools', 'ShopProp_01_Stools', { ground: true, ...two }); part('prop-board', 'ShopProp_02_ABoard', { ground: true, chalk: true, ...two });
part('prop-pots', 'ShopProp_03_Pots', { ground: true, ...two }); part('prop-boxes', 'ShopProp_04_Boxes', { ground: true, ...two });
part('entrance', 'Ent_00_Door', { ground: true, drop: ['SignText', 'RedPaper', 'Gold'], ...two });   // no lettering: the red paper couplets and their gold characters
// (boxy: the scooter's curved plastic panels are not thinned in the far size, which creased them; its wheels still are)
part('street-scooter', 'Street_04_Scooter', { ground: true, boxy: true, ...two }); part('street-bins', 'Street_03_Bins', { ground: true }); part('street-bollard', 'Street_02_Bollard', { ground: true });
part('street-bench', 'Street_07_Bench', { ground: true }); part('street-hydrant', 'Street_05_Hydrant', { ground: true }); part('street-box', 'Street_06_UtilityBox', { ground: true }); part('street-planter', 'Street_08_Planter', { ground: true });
part('balcony-door', 'Win_05_BalcDoor'); part('window-slide', 'Win_00_Slide2');

// ---------- colours, picked by eye (written as screen colours, kept as linear light) ----------
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hex = (h) => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
// base: the colour when the kit gives none; tint: how much of the kit's own `Col` colour is kept where it does (the kit's colours were meant to be
// multiplied by a mid-grey picture, ours stand alone, so a little under 1). metal is kept modest: the plain view has no surroundings to mirror.
const MATERIALS = {
  Aluminum: { base: '#c3c7c9', tint: 0.75, metal: 0.55, rough: 0.4 },
  Stainless: { base: '#b4b8bb', metal: 0.45, rough: 0.35 },
  SteelBlack: { base: '#34363a', tint: 0.8, metal: 0.35, rough: 0.5 },
  Rubber: { base: '#262628', metal: 0, rough: 0.9 },
  Plastic: { base: '#dddcd3', tint: 0.75, metal: 0, rough: 0.45 },
  PlasticDirty: { base: '#c9c4b0', tint: 0.72, metal: 0, rough: 0.6 },   // gone a little yellow
  Rust: { base: '#86553a', metal: 0.2, rough: 0.8 },
  Shutter: { base: '#a9adaf', tint: 0.72, metal: 0.4, rough: 0.5 },
  Fabric: { base: '#d9d2c2', tint: 0.8, metal: 0, rough: 0.95, sheet: true },
  PaintWhite: { base: '#d8d8d1', tint: 0.8, metal: 0.15, rough: 0.45 },
  Concrete: { base: '#aaa79f', metal: 0, rough: 0.9 },
  Band: { base: '#a29e95', metal: 0, rough: 0.85 },
  WallStucco: { base: '#cdc7b8', tint: 0.75, metal: 0, rough: 0.9 },
  Stone: { base: '#6f6d68', metal: 0, rough: 0.55 },
  Wood: { base: '#8c6a47', tint: 0.6, metal: 0, rough: 0.65 },
  Brick: { base: '#9d5c43', metal: 0, rough: 0.9 },
  Soil: { base: '#4d3b2a', metal: 0, rough: 1 },
  SignBoard: { base: '#e4e0d4', tint: 0.85, metal: 0, rough: 0.4 },
  SignText: { base: '#f2efe6', tint: 0.9, metal: 0, rough: 0.4, sheet: true },
  Gold: { value: true, metal: 0.8, rough: 0.3 },
  SolarTube: { value: true, metal: 0.3, rough: 0.1 },
  Glass: { value: true, metal: 0, rough: 0.05, group: 'glass' },
  GlassFrosted: { value: true, metal: 0, rough: 0.35 },   // nearly solid in the source (alpha 0.9), so it is solid here
  PVC: { value: true, metal: 0, rough: 0.15, group: 'glass', sheet: true },
  Emissive: { base: '#fff8ee', tint: 1, metal: 0, rough: 0.2, group: 'glow' },
  Leaves: { base: '#ffffff', tint: 1, metal: 0, rough: 0.7, group: 'leaf' },
};
const LEAF_GREENS = [hex('#4f7a2c'), hex('#79a23e')];

// ---------- small vector helpers ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 1]; };
const triNormal = (p) => cross(sub(p[1], p[0]), sub(p[2], p[0]));   // length = twice the area
const areaOf = (tris) => tris.reduce((s, t) => s + len(triNormal(t.p)) / 2, 0);
const boundsOf = (pts) => [0, 1].map((side) => [0, 1, 2].map((k) => pts.reduce((m, p) => (side ? Math.max(m, p[k]) : Math.min(m, p[k])), side ? -Infinity : Infinity)));
const posKey = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
const random = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---------- polygons to triangles (ear clipping, so that hollow outlines do not fold over) ----------
function earClip(pts) {
  const n = pts.length;
  if (n === 3) return [[0, 1, 2]];
  let nx = 0, ny = 0, nz = 0;   // Newell's normal of the polygon
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  const nrm = norm([nx, ny, nz]);
  const u = norm(cross(Math.abs(nrm[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], nrm)), v = cross(nrm, u);
  const q = pts.map((p) => [dot(p, u), dot(p, v)]);
  const area = (a, b, c) => (q[b][0] - q[a][0]) * (q[c][1] - q[a][1]) - (q[b][1] - q[a][1]) * (q[c][0] - q[a][0]);
  const inside = (p, a, b, c) => { const s = (i, j) => (q[j][0] - q[i][0]) * (q[p][1] - q[i][1]) - (q[j][1] - q[i][1]) * (q[p][0] - q[i][0]); return s(a, b) >= -1e-12 && s(b, c) >= -1e-12 && s(c, a) >= -1e-12; };
  const left = [...Array(n).keys()], out = [];
  while (left.length > 3) {
    let best = -1, bestArea = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length], b = left[i], c = left[(i + 1) % left.length], s = area(a, b, c);
      if (s <= 1e-12) continue;
      if (left.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      if (s > bestArea) { bestArea = s; best = i; }
    }
    if (best < 0) best = 0;   // a flat or crossed outline: cut anywhere
    out.push([left[(best + left.length - 1) % left.length], left[best], left[(best + 1) % left.length]]);
    left.splice(best, 1);
  }
  out.push([left[0], left[1], left[2]]);
  return out;
}

// ---------- read one kit object as coloured triangles ----------
function reader(clone) {
  const dir = join(clone, 'public/assets/cn');
  const kit = JSON.parse(readFileSync(join(dir, 'kit.json'), 'utf8'));
  const file = readFileSync(join(dir, 'kit.bin'));
  const bin = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const mats = JSON.parse(readFileSync(join(dir, 'materials.json'), 'utf8')).materials;
  const info = {};
  for (const [name, spec] of Object.entries(MATERIALS)) {
    const m = mats['M_CN_' + name];
    if (!m) throw new Error('materials.json has no M_CN_' + name);
    const principled = m.nodes.find((n) => n.type === 'ShaderNodeBsdfPrincipled');
    info[name] = { ...spec, usesCol: m.nodes.some((n) => n.type === 'ShaderNodeVertexColor'),
      colour: spec.value ? principled.inputs.find((i) => i.name === 'Base Color').value.slice(0, 3) : hex(spec.base) };
  }
  const f32 = (s) => new Float32Array(bin, s[0], s[1]), i32 = (s) => new Int32Array(bin, s[0], s[1]);
  return (def) => {
    const o = kit.objects[def.object];
    if (!o) throw new Error('kit has no ' + def.object);
    const pos = f32(o.pos), start = i32(o.faceStart), corners = i32(o.corners), matIndex = i32(o.matIndex), smooth = i32(o.smooth);
    const col = o.attrs.Col ? f32(o.attrs.Col.data) : null;
    // Blender (x right, y into the wall, z up) -> ours (x right, y up, z out of the wall): a turn, so faces keep their winding
    const at = (v) => [pos[v * 3], pos[v * 3 + 2], -pos[v * 3 + 1]];
    const tris = [];
    for (let f = 0; f < matIndex.length; f++) {
      const name = String(o.materials[matIndex[f]]).replace('M_CN_', '');
      if (def.drop?.includes(name)) continue;
      const m = info[name];
      if (!m) throw new Error(def.object + ': unknown material ' + name);
      const vs = Array.from(corners.subarray(start[f], start[f + 1]));
      let colour = m.colour;
      if (m.usesCol && col) {
        const c = o.attrs.Col.domain === 'point' ? vs[0] : o.attrs.Col.domain === 'face' ? f : start[f];
        const a = col[c * 4 + 3];
        colour = colour.map((base, k) => base * (1 - a) + Math.min(1, col[c * 4 + k]) * m.tint * a);
      }
      const pts = vs.map(at);
      for (const [a, b, c] of earClip(pts)) {
        const p = [pts[a], pts[b], pts[c]];
        if (len(triNormal(p)) < 1e-9) continue;
        tris.push({ p, mat: name, colour, metal: m.metal, rough: m.rough, group: m.group ?? 'solid', sheet: !!m.sheet, smooth: !!smooth[f], face: f });
      }
    }
    return tris;
  };
}

// ---------- pieces: triangles that hang together are one piece (a bar, a box, a pot) ----------
function components(tris) {
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (k !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
  const keys = tris.map((t) => t.p.map(posKey));
  for (const ks of keys) for (const k of ks) if (!parent.has(k)) parent.set(k, k);
  for (const ks of keys) for (const k of ks.slice(1)) parent.set(find(k), find(ks[0]));
  const out = new Map();
  tris.forEach((t, i) => { const r = find(keys[i][0]); if (!out.has(r)) out.set(r, []); out.get(r).push(t); });
  return [...out.values()];
}
const isClosed = (tris) => {
  const edges = new Map();
  for (const t of tris) { const k = t.p.map(posKey); for (let i = 0; i < 3; i++) { const e = `${k[i]}|${k[(i + 1) % 3]}`; edges.set(e, (edges.get(e) ?? 0) + 1); } }
  for (const [e, n] of edges) { const [a, b] = e.split('|'); if (edges.get(`${b}|${a}`) !== n) return false; }
  return true;
};
const flip = (t) => ({ ...t, p: [t.p[0], t.p[2], t.p[1]] });
// no face inside out: a closed piece must hold a positive volume; a loose pane of glass looks out of the building
function orient(comp) {
  if (isClosed(comp) && comp.length > 3) {
    const volume = comp.reduce((s, t) => s + dot(t.p[0], cross(t.p[1], t.p[2])), 0);
    if (volume < -1e-9) return comp.map(flip);
    return comp;
  }
  return comp.map((t) => {
    if (t.group !== 'glass' && t.group !== 'glow') return t;
    const n = norm(triNormal(t.p));
    const wrong = Math.abs(n[2]) > 0.7 ? n[2] < 0 : Math.abs(n[0]) > 0.7 ? n[0] * (t.p[0][0] + t.p[1][0] + t.p[2][0]) < 0 : false;
    return wrong && comp.length <= 3 ? flip(t) : t;
  });
}

// ---------- simpler stand-ins for a piece ----------
const dominant = (comp) => {
  const by = new Map();
  for (const t of comp) { const k = t.mat + t.colour.join(); const e = by.get(k) ?? [0, t]; e[0] += len(triNormal(t.p)); by.set(k, e); }
  return [...by.values()].sort((a, b) => b[0] - a[0])[0][1];
};
const oneLook = (comp) => comp.every((t) => t.mat === comp[0].mat && t.colour.join() === comp[0].colour.join());
const pointsOf = (comp) => { const m = new Map(); for (const t of comp) for (const p of t.p) m.set(posKey(p), p); return [...m.values()]; };
// the box that fits the piece, turned the way its biggest faces are
function frameOf(comp) {
  const normals = comp.map((t) => ({ n: norm(triNormal(t.p)), a: len(triNormal(t.p)) })).sort((a, b) => b.a - a.a);
  const pts = pointsOf(comp);
  const volumeOf = (axes) => { const e = axes.map((ax) => { const d = pts.map((p) => dot(p, ax)); return Math.max(...d) - Math.min(...d); }); return (e[0] + 0.002) * (e[1] + 0.002) * (e[2] + 0.002); };
  let best = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], bestV = volumeOf(best);
  for (const first of normals.slice(0, 6)) {
    for (const second of normals) {
      if (Math.abs(dot(first.n, second.n)) > 0.25) continue;
      const a = first.n, b = norm(sub(second.n, mul(a, dot(a, second.n)))), axes = [a, b, cross(a, b)], v = volumeOf(axes);
      if (v < bestV * 0.98) { bestV = v; best = axes; }
      break;
    }
  }
  const range = best.map((ax) => { const d = pts.map((p) => dot(p, ax)); return [Math.min(...d), Math.max(...d)]; });
  return { axes: best, range, size: range.map(([a, b]) => b - a), point: (i, j, k) => add(add(mul(best[0], range[0][i]), mul(best[1], range[1][j])), mul(best[2], range[2][k])) };
}
const quad = (like, a, b, c, d, smooth = false) => [{ ...like, p: [a, b, c], smooth }, { ...like, p: [a, c, d], smooth }];
// the six sides of a fitted box; `open` leaves out the two ends along that axis
function boxOf(f, like, open = -1) {
  const P = f.point, out = [];
  const sides = [[0, quad(like, P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)), quad(like, P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1))],
    [1, quad(like, P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)), quad(like, P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0))],
    [2, quad(like, P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), P(1, 0, 0)), quad(like, P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1))]];
  for (const [axis, lo, hi] of sides) if (axis !== open) out.push(...lo, ...hi);
  return out;
}
// a prism of k sides round the long axis of the fitted box (bars, tubes, pots)
function prismOf(f, like, axis, k, caps) {
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  const mid = (i) => (f.range[i][0] + f.range[i][1]) / 2, half = (i) => f.size[i] / 2, grow = k === 3 ? 1.25 : k === 4 ? 1.2 : 1.05;
  const at = (end, n) => { const a = (n / k) * Math.PI * 2 + Math.PI / k; return add(add(mul(f.axes[axis], f.range[axis][end]), mul(f.axes[u], mid(u) + Math.cos(a) * half(u) * grow)), mul(f.axes[v], mid(v) + Math.sin(a) * half(v) * grow)); };
  const out = [];
  for (let n = 0; n < k; n++) out.push(...quad(like, at(0, n), at(0, n + 1), at(1, n + 1), at(1, n), k > 4));
  if (caps) for (let n = 1; n + 1 < k; n++) out.push({ ...like, p: [at(0, 0), at(0, n + 1), at(0, n)], smooth: false }, { ...like, p: [at(1, 0), at(1, n), at(1, n + 1)], smooth: false });
  return out;
}
// a ball (fruit): twenty faces or eight
function ballOf(f, like, fine) {
  const c = f.point(0, 0, 0).map((v, k) => (v + f.point(1, 1, 1)[k]) / 2), r = f.size.map((s) => (s / 2) * (fine ? 1.08 : 1.25));
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = (fine ? [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    : [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]).map((p) => { const n = norm(p); return [c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]]; });
  const faces = fine ? [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    : [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]];
  return faces.map((face) => ({ ...like, p: face.map((i) => verts[i]), smooth: true }));
}
// a flat round face (the dark mouth of a fan) with fewer corners
function discOf(comp, like, k) {
  const n = norm(triNormal(comp[0].p)), pts = pointsOf(comp), b = boundsOf(pts), c = b[0].map((v, i) => (v + b[1][i]) / 2);
  const r = Math.max(...pts.map((p) => len(sub(p, c))));
  const u = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), v = cross(n, u);
  const at = (i) => { const a = (i / k) * Math.PI * 2; return add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))); };
  return Array.from({ length: k - 2 }, (_, i) => ({ ...like, p: [at(0), at(i + 1), at(i + 2)], smooth: false }));
}
const isDisc = (comp) => {
  if (comp.length < 9 || !oneLook(comp)) return false;
  const n = norm(triNormal(comp[0].p)), pts = pointsOf(comp), b = boundsOf(pts), c = b[0].map((v, i) => (v + b[1][i]) / 2);
  if (!comp.every((t) => dot(norm(triNormal(t.p)), n) > 0.999)) return false;
  const radii = pts.map((p) => len(sub(p, c))), r = Math.max(...radii);
  return radii.filter((x) => x > r * 0.9).length >= pts.length * 0.9;
};
// thinned by meshoptimizer (tyres, tanks, fan rings): only for a piece of one colour
function simplified(comp, ratio) {
  const ids = new Map(), pts = [], idx = [];
  for (const t of comp) for (const p of t.p) { const k = posKey(p); if (!ids.has(k)) { ids.set(k, pts.length); pts.push(p); } idx.push(ids.get(k)); }
  const target = Math.max(4, Math.floor(comp.length * ratio)) * 3;
  const [out] = MeshoptSimplifier.simplify(new Uint32Array(idx), new Float32Array(pts.flat()), 3, target, 0.08, []);
  const res = [];
  for (let i = 0; i < out.length; i += 3) res.push({ ...comp[0], p: [pts[out[i]], pts[out[i + 1]], pts[out[i + 2]]] });
  return res;
}

const VIEWERS = [-3, 0, 3].flatMap((x) => [1.2, 2.2].map((y) => [x, y, 1.5]));   // where people stand outside a shop
// the ways a piece can be drawn, best first, each with how much it is missed (err); the piece as it is comes first
function levelsOf(comp, def, light) {
  const levels = [{ tris: comp, err: 0 }];
  const like = dominant(comp), f = frameOf(comp), dims = [...f.size].sort((a, b) => a - b), area = areaOf(comp);
  const push = (tris, err) => { if (tris.length && tris.length < levels[levels.length - 1].tris.length) levels.push({ tris, err }); };
  const size = Math.max(...f.size);
  if (isDisc(comp)) { push(discOf(comp, like, 10), 0.05); push(discOf(comp, like, 8), 0.1); }
  else if (comp.length > 2 && oneLook(comp)) {
    const pts = pointsOf(comp), centre = boundsOf(pts)[0].map((v, k) => (v + boundsOf(pts)[1][k]) / 2), radii = pts.map((p) => len(sub(p, centre))), mean = radii.reduce((s, r) => s + r, 0) / radii.length;
    const ball = pts.length > 12 && dims[0] > dims[2] * 0.85 && capShare(comp, area) < 0.09 && Math.sqrt(radii.reduce((s, r) => s + (r - mean) ** 2, 0) / radii.length) < mean * 0.08;
    const long = f.size.indexOf(dims[2]), across = [0, 1, 2].filter((i) => i !== long);
    const bar = dims[1] < 0.1 && dims[2] > dims[1] * 3;
    const boxArea = 2 * (f.size[0] * f.size[1] + f.size[1] * f.size[2] + f.size[0] * f.size[2]);
    // round about one axis: every point on the rim or nearer, and many of them on the rim
    const round = [0, 1, 2].find((axis) => { const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]; if (Math.abs(f.size[u] - f.size[v]) > 0.12 * f.size[u] || pts.length < 12) return false;
      const c = [u, v].map((i) => (f.range[i][0] + f.range[i][1]) / 2), rim = pts.map((p) => Math.hypot(dot(p, f.axes[u]) - c[0], dot(p, f.axes[v]) - c[1]) / (f.size[u] / 2));
      const flat = f.size[axis] < f.size[u] * 0.15;   // a flat ring has its inner edge too
      return rim.filter((r) => r > (flat ? 0.75 : 0.9) && r < 1.1).length >= pts.length * 0.8; });
    // a real box has a point near each of its eight corners (a ring does not: a box in its place would be a lid over the hole)
    const cornered = [0, 1].every((i) => [0, 1].every((j) => [0, 1].every((k) => pts.some((p) => len(sub(p, f.point(i, j, k))) < Math.max(0.035, size * 0.09)))));
    if (ball) { push(ballOf(f, like, true), 0.06); push(ballOf(f, like, false), 0.25); }
    else if (bar) {
      push(boxOf(f, like), 0.02); push(boxOf(f, like, long), 0.04); push(prismOf(f, like, long, 3, false), 0.15);
    } else if (round !== undefined) {
      const flat = f.size[round] < f.size[(round + 1) % 3] * 0.15;
      if (flat && comp.length > 40) { push(simplified(comp, 0.5), 0.05); push(simplified(comp, 0.25), light ? 0.2 : 0.4); }   // a ring: keep it hollow
      else { push(prismOf(f, like, round, 8, true), 0.08); push(prismOf(f, like, round, 6, true), 0.15); push(prismOf(f, like, round, 4, true), 0.45); }
    } else if (cornered && area > boxArea * 0.6 && area < boxArea * 1.25) {
      push(boxOf(f, like), 0.03);
    } else if (comp.length > 24 && !(def.boxy && light && comp[0].mat === 'Plastic')) {
      push(simplified(comp, 0.6), 0.1); push(simplified(comp, 0.35), 0.3); push(simplified(comp, 0.2), 0.6);
    }
    // a flat piece seen only from the front: one face is enough far away
    if (light && dims[0] < 0.07 && (cornered || bar)) {
      const z = f.axes.map((a) => Math.abs(a[2])), out = z.indexOf(Math.max(...z));
      if (z[out] > 0.9 && f.size[out] < 0.07) push(boxOf(f, like).filter((t) => norm(triNormal(t.p))[2] > 0.9), 0.35);
    }
  }
  // goods inside a shop are only ever seen from the street: the faces that nobody out there can see are left off
  if (def.shelf && oneLook(comp) && size < 0.8) {
    const seen = boxOf(frameOf(comp), like).filter((t) => { const n = norm(triNormal(t.p)); return VIEWERS.some((eye) => dot(n, sub(eye, t.p[0])) > 0.2); });
    push(seen, light ? 0.06 : 0.04);
    push(seen.filter((t) => norm(triNormal(t.p))[2] > 0.5), light ? 0.3 : 0.6);
  }
  return levels;
}

const capShare = (comp, area) => {   // the largest share of the surface that lies in one flat face
  const by = new Map();
  for (const t of comp) { const n = norm(triNormal(t.p)), k = `${posKey(n)}/${Math.round(dot(n, t.p[0]) * 500)}`; by.set(k, (by.get(k) ?? 0) + len(triNormal(t.p)) / 2); }
  return Math.max(...by.values()) / area;
};
const isPlate = (comp) => { const n = norm(triNormal(comp[0].p)); return comp[0].group === 'solid' && comp.length <= 2 && areaOf(comp) > 0.1 && comp.every((t) => dot(norm(triNormal(t.p)), n) > 0.999); };
// ---------- fit a part into its triangle budget: give up what is missed least for each triangle saved ----------
function reduce(comps, def, budget, light) {
  const pieces = comps.flatMap((whole) => {
    const looks = new Map();
    for (const t of whole) { const k = t.mat + t.colour.join(); if (!looks.has(k)) looks.set(k, []); looks.get(k).push(t); }
    // cloth and other thin sheets, a lone flat plate, or a shell named for its part (the dish) are seen from both sides
    return [...looks.values()].map((comp) => ({ comp, twice: !isClosed(comp) && (comp[0].sheet || def.shell?.includes(comp[0].mat) || isPlate(comp)) ? 2 : 1 }));
  }).map(({ comp, twice }) => {
    const levels = levelsOf(comp, def, light);
    const b = boundsOf(comp.flatMap((t) => t.p)), dims = [0, 1, 2].map((k) => b[1][k] - b[0][k]);
    return { levels, at: 0, dropped: false, area: areaOf(comp), size: Math.max(...dims), twice,
      centre: b[0].map((v, k) => (v + b[1][k]) / 2), kind: comp[0].mat + comp[0].colour.map((v) => v.toFixed(2)).join() + [...dims].sort().map((d) => Math.round(d / 0.03)).join(), thinned: 0 };
  });
  const count = () => pieces.reduce((s, p) => s + (p.dropped ? 0 : p.levels[p.at].tris.length * p.twice), 0);
  const groups = new Map();
  for (const p of pieces) { if (!groups.has(p.kind)) groups.set(p.kind, []); groups.get(p.kind).push(p); }
  for (const g of groups.values()) g.sort((a, b) => a.centre[0] - b.centre[0] || a.centre[1] - b.centre[1] || a.centre[2] - b.centre[2]);
  let total = count();
  while (total > budget) {
    let best = null;
    const offer = (cost, saved, apply) => { if (saved > 0 && (!best || cost / saved < best.rate)) best = { rate: cost / saved, apply }; };
    for (const g of groups.values()) {
      const live = g.filter((p) => !p.dropped);
      if (!live.length) continue;
      const first = live[0];
      // one step simpler, for all pieces of the same kind together (so that a railing stays even)
      for (let to = first.at + 1; to < first.levels.length; to++) {
        const able = live.filter((p) => to < p.levels.length);
        offer(able.reduce((s, p) => s + (p.area + 0.002) * (p.levels[to].err - p.levels[p.at].err), 0), able.reduce((s, p) => s + (p.levels[p.at].tris.length - p.levels[to].tris.length) * p.twice, 0), () => { for (const p of able) p.at = to; });
      }
      // every second or third one left out of a long row
      if (live.length >= 5 && first.size < 2) for (const step of [2, 3]) {
        const gone = live.filter((_, i) => i % step === 1);
        offer(gone.reduce((s, p) => s + (p.area + 0.002) * (light ? 0.5 : 2.5) * (step === 2 ? 1.4 : 1), 0), gone.reduce((s, p) => s + p.levels[p.at].tris.length * p.twice, 0), () => { for (const p of gone) p.dropped = true; });
      }
      // all of a small thing left out (screws, handles)
      if ((light && !(first.size > 0.6 && first.area > 0.15)) || first.size < 0.12) offer(live.reduce((s, p) => s + (p.area + 0.002) * (light ? 2 : 3) * (p.size > 0.3 ? 12 : 1), 0), live.reduce((s, p) => s + p.levels[p.at].tris.length * p.twice, 0), () => { for (const p of live) p.dropped = true; });
    }
    if (!best) throw new Error(`cannot fit into ${budget} triangles (left at ${total})`);
    best.apply();
    total = count();
  }
  return pieces.filter((p) => !p.dropped).map((p) => ({ tris: p.levels[p.at].tris, twice: p.twice }));
}

// ---------- leaves: each leaf picture of the kit becomes a few small solid leaves ----------
function leaves(cards, budget, seed) {
  const faces = new Map();
  for (const t of cards) { if (!faces.has(t.face)) faces.set(t.face, []); faces.get(t.face).push(t); }
  let list = [...faces.values()];
  if (!list.length) return [];
  const every = Math.max(1, Math.ceil((list.length * 8) / budget));
  list = list.filter((_, i) => i % every === 0);
  const each = Math.max(1, Math.min(8, Math.floor(budget / (list.length * 4))));
  const rnd = random(seed), out = [];
  for (const card of list) {
    const pts = pointsOf(card), centre = [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
    const spread = Math.max(...pts.map((p) => len(sub(p, centre))));
    const size = spread * Math.min(0.72, 1.05 / Math.sqrt(each));
    const n = norm(triNormal(card[0].p)), u = norm(sub(pts[0], centre)), v = cross(n, u);
    for (let i = 0; i < each; i++) {
      const a = (i / each) * Math.PI * 2 + rnd() * 1.4, r = each === 1 ? 0 : spread * (0.25 + rnd() * 0.45);
      const at = add(centre, add(mul(u, Math.cos(a) * r), add(mul(v, Math.sin(a) * r), mul(n, (rnd() - 0.5) * spread * 0.5))));
      const along = norm(add(add(mul(u, Math.cos(a)), mul(v, Math.sin(a))), [0, rnd() * 0.5 - 0.1, 0])), side = norm(cross(along, add(n, [0, 0.7, 0])));
      const tip = add(at, mul(along, size * 0.62)), tail = sub(at, mul(along, size * 0.5)), left = add(at, mul(side, size * 0.34)), right = sub(at, mul(side, size * 0.34));
      const green = LEAF_GREENS[rnd() < 0.55 ? 0 : 1].map((c, k) => c * Math.min(1.1, card[0].colour[k]));
      const like = { ...card[0], colour: green, smooth: false };
      for (const p of [[tail, right, tip], [tail, tip, left]]) { out.push({ ...like, p }); out.push({ ...like, p: [p[0], p[2], p[1]] }); }
    }
  }
  return out;
}

// ---------- baked soft shading: rays from each corner against the part itself (and the wall or floor it stands against) ----------
const RAYS = (() => { const n = 96, out = []; for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n), a = i * 2.399963229728653; out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]); } return out; })();
const REACH = 0.45;
function occluder(tris, def) {
  const list = tris.filter((t) => t.group === 'solid' || t.group === 'leaf').map((t) => { const e1 = sub(t.p[1], t.p[0]), e2 = sub(t.p[2], t.p[0]), c = [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3); return { a: t.p[0], e1, e2, n: cross(e1, e2), c, r: Math.max(...t.p.map((p) => len(sub(p, c)))), leaf: t.group === 'leaf' }; });
  return (point, normal) => {
    const o = add(point, mul(normal, 0.004));
    const u = norm(cross(Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], normal)), v = cross(normal, u);
    const near = list.filter((t) => len(sub(t.c, o)) < REACH + t.r);
    let hidden = 0;
    for (const [x, y, z] of RAYS) {
      const d = add(add(mul(u, x), mul(v, y)), mul(normal, z));
      let best = REACH, strength = 0;
      for (const t of near) {
        if (dot(d, t.n) >= 0) continue;   // only the outsides of faces: a corner tucked inside another piece does not turn black
        const p = cross(d, t.e2), det = dot(t.e1, p);
        if (Math.abs(det) < 1e-12) continue;
        const s = sub(o, t.a), bu = dot(s, p) / det;
        if (bu < 0 || bu > 1) continue;
        const q = cross(s, t.e1), bv = dot(d, q) / det;
        if (bv < 0 || bu + bv > 1) continue;
        const dist = dot(t.e2, q) / det;
        if (dist > 0 && dist < best) { best = dist; strength = t.leaf ? 0.45 : 1; }
      }
      if (def.wall && point[2] >= -0.001 && d[2] < 0) { const dist = -o[2] / d[2]; if (dist > 0 && dist < best) { best = dist; strength = 1; } }
      if (def.ground && point[1] >= -0.001 && d[1] < 0) { const dist = -o[1] / d[1]; if (dist > 0 && dist < best) { best = dist; strength = 1; } }
      if (best < REACH) hidden += strength * (1 - (best / REACH) ** 2);
    }
    return hidden / RAYS.length;
  };
}

// ---------- one size of one part: corners with position, normal and colour, shared where all three are the same ----------
function finish(tris, def) {
  const all = boundsOf(tris.flatMap((t) => t.p));
  // smooth corners take the mean of the smooth faces round them that point about the same way
  const round = new Map();
  for (const t of tris) if (t.smooth) for (const p of t.p) { const k = posKey(p); if (!round.has(k)) round.set(k, []); round.get(k).push({ t, n: triNormal(t.p) }); }
  const occlusion = occluder(tris, def), cache = new Map();
  // looked at a little inwards from the corner, so a corner that touches a neighbour does not darken the whole face
  const big = (t) => t.sheet || len(triNormal(t.p)) > 0.24;   // cloth too: its stripes showed the triangles
  const shade = (t, p) => {
    const flat = norm(triNormal(t.p)), middle = [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3), toMid = sub(middle, p), d = len(toMid);
    const probe = add(p, mul(toMid, Math.min(0.3, (big(t) ? 0.11 : 0.035) / (d || 1)))), key = posKey(probe) + '/' + posKey(flat);
    let hidden = cache.get(key);
    if (hidden === undefined) { hidden = occlusion(probe, flat); cache.set(key, hidden); }
    return Math.max(0.42, 1 - 0.62 * hidden);
  };
  // on a big flat face the corners at one height take one value (the middle one), so the face shades from bottom to top and not across a diagonal
  const level = (t, p) => `${posKey(norm(triNormal(t.p)))}/${Math.round(dot(norm(triNormal(t.p)), p) * 200)}/${Math.round(p[1] * 50)}/${t.mat}`;
  const rows = new Map();
  for (const t of tris) if (big(t)) for (const p of t.p) { const k = level(t, p); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(shade(t, p)); }
  for (const [k, values] of rows) rows.set(k, values.sort((a, b) => a - b)[values.length >> 1]);
  const groups = {};
  for (const t of tris) {
    const g = (groups[t.group] ??= { map: new Map(), p: [], n: [], c: [], i: [] });
    const flat = norm(triNormal(t.p));
    for (const p of t.p) {
      let n = flat;
      if (t.smooth) { let sum = [0, 0, 0]; for (const e of round.get(posKey(p))) if (dot(norm(e.n), flat) > 0.5) sum = add(sum, e.n); if (len(sum) > 1e-9) n = norm(sum); }
      let light = 1;
      if (t.group === 'solid' || t.group === 'leaf') light = big(t) ? rows.get(level(t, p)) : shade(t, p);
      let colour = t.colour.map((c) => c * light);
      if (t.group === 'solid') {   // a little brown dirt towards the lower edges
        const dirt = Math.max(0, 1 - (p[1] - all[0][1]) / 0.3) * (all[1][1] - all[0][1] > 0.2 ? 1 : 0);
        colour = [colour[0] * (1 - 0.1 * dirt), colour[1] * (1 - 0.13 * dirt), colour[2] * (1 - 0.18 * dirt)];
      }
      const pos = p.map((v) => Math.round(v / UNIT));
      if (pos.some((v) => v < -32768 || v > 32767)) throw new Error('a point lies too far from the origin');
      const nn = n.map((v) => Math.round(v * 127));
      const rgba = [...colour.map((c) => Math.max(0, Math.min(255, Math.round(c * 255)))), (Math.round(t.metal * 15) << 4) | Math.round(t.rough * 15)];
      const key = `${pos}/${nn}/${rgba}`;
      let i = g.map.get(key);
      if (i === undefined) { i = g.p.length / 3; g.map.set(key, i); g.p.push(...pos); g.n.push(...nn); g.c.push(...rgba); }
      g.i.push(i);
    }
  }
  return groups;
}

// ---------- a whole part ----------
function shape(raw, def, budget, light, seed) {
  // nobody sees the back that lies on the wall, or the underside that lies on the floor
  let tris = raw.filter((t) => {
    const n = norm(triNormal(t.p));
    if (def.wall && n[2] < -0.9 && t.p.every((p) => p[2] < 0.002)) return false;
    if (def.ground && n[1] < -0.9 && t.p.every((p) => p[1] < 0.002)) return false;
    return true;
  });
  const cards = tris.filter((t) => t.group === 'leaf');
  tris = tris.filter((t) => t.group !== 'leaf');
  let comps = components(tris).map(orient).map((comp) => {
    if (!isDisc(comp)) return comp;
    const out = mul(norm(triNormal(comp[0].p)), 0.004);
    return comp.map((t) => ({ ...t, p: t.p.map((p) => add(p, out)) }));
  });
  if (def.chalk) comps = comps.concat(chalk(comps));
  if (def.noPlate) comps = comps.filter((comp) => !isPlate(comp));
  for (const [from, to, r] of def.struts ?? []) comps.push(strut(comps.flat().find((t) => t.mat === 'SteelBlack'), from, to, r));
  const slats = [];
  comps = comps.map((comp) => {
    const flat = comp.filter((t) => t.mat === 'Shutter' && norm(triNormal(t.p))[2] > 0.95 && boundsOf(t.p)[1][1] - boundsOf(t.p)[0][1] > 0.5);
    if (!flat.length) return comp;
    slats.push(...slatted(flat, light));
    return comp.filter((t) => !flat.includes(t));
  }).filter((comp) => comp.length);
  const foliage = leaves(cards, Math.round(budget * 0.66), seed);
  comps = reduce(comps, def, budget - foliage.length - slats.length, light);
  const out = [...foliage, ...slats];
  for (const { tris: comp, twice } of comps) {
    for (const t of comp) {
      out.push(t);
      if (twice === 2) { const n = mul(norm(triNormal(t.p)), -0.002); out.push({ ...flip(t), p: flip(t).p.map((p) => add(p, n)) }); }
    }
  }
  return out;
}
// a roller shutter's front: one flat face becomes rows of slats, each leaning out and back, so the sun draws the lines
function slatted(front, light) {
  const b = boundsOf(front.flatMap((t) => t.p)), z = b[1][2], high = b[1][1] - b[0][1], rows = Math.max(3, Math.round(high / (light ? 0.24 : 0.14))), step = high / rows;
  const out = [], like = { ...front[0], smooth: false };
  for (let r = 0; r < rows; r++) {
    const y0 = b[0][1] + r * step, mid = y0 + step * 0.75, y1 = y0 + step, x0 = b[0][0], x1 = b[1][0];
    const lip = { ...like, colour: like.colour.map((c) => c * 1.08) }, groove = { ...like, colour: like.colour.map((c) => c * 0.6) };
    out.push(...quad(lip, [x0, y0, z + 0.014], [x1, y0, z + 0.014], [x1, mid, z], [x0, mid, z]), ...quad(groove, [x0, mid, z], [x1, mid, z], [x1, y1, z + 0.014], [x0, y1, z + 0.014]));
  }
  return out;
}
// a square bar between two points
function strut(like, from, to, r) {
  const along = norm(sub(to, from)), u = norm(cross([1, 0, 0], along)), v = cross(along, u);
  const ring = (c) => [add(c, mul(u, r)), add(c, mul(v, r)), sub(c, mul(u, r)), sub(c, mul(v, r))];
  const a = ring(from), b = ring(to);
  return [0, 1, 2, 3].flatMap((i) => quad(like, a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]));
}
// plain chalk lines on the shop's pavement board, where the kit had lettering
function chalk(comps) {
  const boards = comps.filter((c) => c[0].mat === 'SignBoard');
  return boards.flatMap((board) => {
    const out = board.filter((t) => { const n = norm(triNormal(t.p)); return Math.abs(n[2]) > 0.8 && n[2] * (t.p[0][2]) > 0; });
    if (!out.length) return [];
    const b = boundsOf(out.flatMap((t) => t.p)), n = norm(triNormal(out[0].p)), like = { ...board[0], mat: 'Chalk', colour: hex('#efe9dc'), smooth: false, sheet: false };
    // the board leans: a point on its face from how far across (u) and how far up (v) it is
    const origin = out[0].p[0], z = (x, y) => origin[2] - (n[0] * (x - origin[0]) + n[1] * (y - origin[1])) / n[2];
    const at = (u, v) => { const x = b[0][0] + (b[1][0] - b[0][0]) * u, y = b[0][1] + (b[1][1] - b[0][1]) * v; return add([x, y, z(x, y)], mul(n, 0.004)); };
    return [[0.18, 0.82, 0.74, 0.06], [0.2, 0.66, 0.56, 0.035], [0.2, 0.74, 0.44, 0.035], [0.2, 0.6, 0.32, 0.035]].map(([u0, u1, v, h]) => {
      const q = [at(u0, v), at(u1, v), at(u1, v + h), at(u0, v + h)];
      return quad(like, ...(n[2] > 0 ? q : [q[1], q[0], q[3], q[2]]));
    });
  });
}

// ---------- write ----------
export function makeKit(clone, outDir) {
  const read = reader(clone);
  const chunks = [];
  let size = 0;
  const put = (buffer) => { if (size % 2) { chunks.push(Buffer.alloc(1)); size += 1; } const at = size; chunks.push(buffer); size += buffer.length; return at; };
  const store = (groups) => {
    const out = {};
    let triangles = 0;
    for (const name of ['solid', 'glass', 'glow', 'leaf']) {
      const g = groups[name];
      if (!g) continue;
      const n = g.p.length / 3;
      if (n > 65535) throw new Error('too many corners for 16-bit indices');
      // one block of corners: n x int16 positions (3), then n x int8 normals (3), then n x uint8 colours (4)
      const v = put(Buffer.concat([Buffer.from(Int16Array.from(g.p).buffer), Buffer.from(Int8Array.from(g.n).buffer), Buffer.from(Uint8Array.from(g.c).buffer)]));
      const i = put(Buffer.from(Uint16Array.from(g.i).buffer));
      out[name] = { v: [v, n], i: [i, g.i.length] };
      triangles += g.i.length / 3;
    }
    return { groups: out, triangles };
  };
  const parts = {};
  Object.entries(PARTS).forEach(([name, def], index) => {
    const raw = read(def);
    const full = finish(shape(raw, def, def.light ? FULL : ONE, false, 1000 + index), def);
    const sizes = { full: store(full) };
    const made = [full];
    if (def.light) {
      if (sizes.full.triangles <= LIGHT) sizes.light = sizes.full;   // already small: the same bytes serve both
      else { const light = finish(shape(raw, def, LIGHT, true, 1000 + index), def); sizes.light = store(light); made.push(light); }
    }
    const pts = made.flatMap((groups) => Object.values(groups).flatMap((g) => Array.from({ length: g.p.length / 3 }, (_, i) => [g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]])));
    parts[name] = { box: boundsOf(pts).map((c) => c.map((v) => Math.round(v * UNIT * 10000) / 10000)), sizes };
    console.log(name.padEnd(18), String(sizes.full.triangles).padStart(5), sizes.light ? String(sizes.light.triangles).padStart(5) : '    -', JSON.stringify(parts[name].box));
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'parts.bin'), Buffer.concat(chunks));
  const json = JSON.stringify({ v: 1, made: 'tools/fronts/make-kit.mjs from the CN kit of procedural-buildings (MIT), see LICENSE', parts });
  writeFileSync(join(outDir, 'parts.json'), json + '\n');
  console.log(`${Object.keys(parts).length} parts, parts.bin ${size} bytes, parts.json ${json.length + 1} bytes`);
}

if (process.argv[1]?.endsWith('make-kit.mjs')) {
  const clone = process.argv[2];
  if (!clone) { console.error('usage: node tools/fronts/make-kit.mjs /path/to/procedural-buildings'); process.exit(1); }
  await MeshoptSimplifier.ready;
  makeKit(clone, new URL('../../site/editor/fronts/', import.meta.url).pathname);
}
