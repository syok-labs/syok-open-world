// Sway: the loose parts of a person, animal or imported model (tail, ears, hair, skirt, cape ...) lag behind and settle softly, and flags
// and tree tops move in the weather's wind. Our own small chain of points; nothing is copied from anywhere. Pure: no DOM, no three.js,
// no clock, no random.
//
// How a chain moves. Each loose part is one segment (a tail can be two): a point at its far end is pulled toward where the part would be if it
// were rigid (a spring), is slowed by the air (damping), and is then put back at its own distance from the joint, never further than a small
// angle from rest. So a part can never stretch (no squash or stretch), never fly off and never grow without limit.
// The same time always gives the same pose: the chain is stepped at a fixed 1/60 s from the start of the shot, and the state of every whole
// second is kept, so going back to any moment repeats exactly the same sums.
//
// Saved in the world: one optional number on a cast person or animal, or on an imported model: item.sway, 0 (very soft) to 10 (off).
// Missing means 5, the middle. Nothing else is stored.

export const STEP = 1 / 60;
export const MAX_TIME = 600;            // seconds: the longest shot a world can hold
export const SWAY_DEFAULT = 5, SWAY_OFF = 10;
const BASE_HZ = 1.8, ZETA = 0.3, CAP = 1.3, INTO_BODY = 0.05;

export const swayOf = (item) => (Number.isFinite(item?.sway) ? item.sway : SWAY_DEFAULT);
export const swayError = (v) => (Number.isFinite(v) && v >= 0 && v <= SWAY_OFF ? null : 'sway must be a number from 0 (soft) to 10 (off)');

// How each kind of loose part behaves: max = furthest it may turn from rest (radians), air = how much the air holds it back while moving,
// wind = how hard the weather's wind pushes it.
export const TUNING = Object.freeze({
  tail: { max: 0.9, air: 1, wind: 0.2 }, ear: { max: 0.35, air: 0.4, wind: 0.12 }, hair: { max: 0.45, air: 0.8, wind: 0.35 },
  scarf: { max: 0.18, air: 0.5, wind: 0.2 }, skirt: { max: 0.09, air: 0.3, wind: 0.08 }, cape: { max: 0.7, air: 1, wind: 0.6 },
  cloth: { max: 0.5, air: 0.8, wind: 0.4 }, flag: { max: 0.8, air: 0.8, wind: 1.2 }, antenna: { max: 0.35, air: 0.5, wind: 0.15 },
});

// ---- small vector and quaternion sums ([x,y,z] and [x,y,z,w]) ----
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? mul(a, 1 / l) : [0, 1, 0]; };
export const IDENTITY = Object.freeze([0, 0, 0, 1]);
export const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
export const qinv = ([x, y, z, w]) => [-x, -y, -z, w];
export const qrot = ([x, y, z, w], v) => {
  const t = mul(cross([x, y, z], v), 2);
  return add(add(v, mul(t, w)), cross([x, y, z], t));
};
// The smallest turn that takes unit vector a onto unit vector b.
export function qfromTo(a, b) {
  const d = dot(a, b);
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) { const axis = norm(cross(Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], a)); return [...axis, 0]; }
  const c = cross(a, b), w = 1 + d, l = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
export const angleOf = (q) => 2 * Math.acos(Math.min(1, Math.abs(q[3])));
const yaw = (v, rad) => { const c = Math.cos(rad), s = Math.sin(rad); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };

// 0..1 from a string (FNV-1a): each item's gusts are a little different, the same every time.
export function phaseOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h / 4294967296;
}
const gust = (t, phase) => 0.75 + 0.25 * Math.sin(2 * Math.PI * (0.6 * t + phase)) * Math.sin(2 * Math.PI * (0.23 * t) + 1.7);

// rootAt(t) -> { position: [x,y,z], heading: degrees } : where the whole item is at time t.
// chains: [{ name, type, segments: [{ pivot, tip }] }] in the item's own space (metres, already at the item's size, before its heading).
// Returns null when there is nothing to move (no chains, or sway is off), else { at(t) } -> [[local quaternion per segment] per chain].
// A segment's quaternion is its turn relative to the segment before it, as in nested groups.
export function createSway(rootAt, chains, { sway = SWAY_DEFAULT, wind = 0, phase = 0 } = {}) {
  if (!chains?.length || sway >= SWAY_OFF) return null;
  const soft = Math.max(0, Math.min(SWAY_OFF, sway));
  const specs = chains.map((c) => c.segments.map((s) => {
    const rest = sub(s.tip, s.pivot), L = Math.max(0.01, Math.hypot(...rest)), tune = TUNING[c.type] ?? TUNING.cloth;
    const hz = BASE_HZ * 2 ** ((soft - SWAY_DEFAULT) / 4) * Math.min(2.2, Math.max(0.7, Math.sqrt(0.3 / L))), w = 2 * Math.PI * hz;
    return { pivot: [...s.pivot], rest: norm(rest), L, k: w * w, c: 2 * ZETA * w, max: Math.min(CAP, tune.max * (1.5 - 0.1 * soft)), air: tune.air, wind: tune.wind, wall: s.wall ?? null };
  }));
  const count = specs.reduce((n, s) => n + s.length, 0);
  // state: per segment p (3), v (3), joint (3)
  function step(state, n, out) {
    const t = n * STEP, root = rootAt(t), h = ((root.heading ?? 0) * Math.PI) / 180, blow = wind ? wind * gust(t, phase) : 0;
    let o = 0;
    for (const chain of specs) {
      let Q = IDENTITY, joint = add(root.position, yaw(chain[0].pivot, h)), prev = null;
      const turns = [];
      for (const s of chain) {
        if (prev) joint = add(joint, yaw(qrot(Q, sub(s.pivot, prev.pivot)), h));
        const local = qrot(Q, s.rest), rest = yaw(local, h);
        const goal = add(joint, mul(norm(add(rest, [blow * s.wind, 0, 0])), s.L));
        let p, v;
        if (out === 'start') { p = goal; v = [0, 0, 0]; }
        else {
          const was = [state[o], state[o + 1], state[o + 2]], vel = [state[o + 3], state[o + 4], state[o + 5]];
          const carried = mul(sub(joint, [state[o + 6], state[o + 7], state[o + 8]]), (1 - s.air) / STEP);
          v = add(vel, mul(sub(mul(sub(goal, was), s.k), mul(sub(vel, carried), s.c)), STEP));
          p = add(was, mul(v, STEP));
          let dir = norm(sub(p, joint));
          const cos = dot(dir, rest);
          if (cos < Math.cos(s.max)) { const side = norm(sub(dir, mul(rest, cos))); dir = add(mul(rest, Math.cos(s.max)), mul(side, Math.sin(s.max))); }
          if (s.wall) {   // the body is on this side: swing away from it freely, hardly into it
            const w = yaw(qrot(Q, s.wall), h), over = dot(dir, w) - dot(rest, w) - INTO_BODY;
            if (over > 0) dir = norm(sub(dir, mul(w, over)));
          }
          p = add(joint, mul(dir, s.L));
          v = mul(sub(p, was), 1 / STEP);
        }
        for (let i = 0; i < 3; i++) { state[o + i] = p[i]; state[o + 3 + i] = v[i]; state[o + 6 + i] = joint[i]; }
        o += 9;
        const turn = qmul(qfromTo(local, yaw(norm(sub(p, joint)), -h)), Q);
        turns.push(qmul(qinv(Q), turn));
        Q = turn; prev = s;
      }
      if (Array.isArray(out)) out.push(turns);
    }
  }
  const first = new Float64Array(count * 9);
  step(first, 0, 'start');
  const marks = [first];               // the state at every whole second
  let now = Float64Array.from(first), at = 0;
  return {
    at(t) {
      if (!Number.isFinite(t)) throw new Error('t must be a number');
      const n = Math.round(Math.min(MAX_TIME, Math.max(0, t)) / STEP);
      const mark = Math.min(marks.length - 1, Math.floor(n / 60));
      if (at > n || at < mark * 60) { at = mark * 60; now = Float64Array.from(marks[mark]); }
      while (at < n) { at++; step(now, at); if (at % 60 === 0 && at / 60 === marks.length) marks.push(Float64Array.from(now)); }
      // the turns are read from the state itself, so they are the same however this moment was reached
      return read(now, n);
    },
  };
  function read(state, n) {
    const root = rootAt(n * STEP), h = ((root.heading ?? 0) * Math.PI) / 180;
    let o = 0;
    return specs.map((chain) => {
      let Q = IDENTITY;
      return chain.map((s) => {
        const tip = [state[o], state[o + 1], state[o + 2]], joint = [state[o + 6], state[o + 7], state[o + 8]];
        o += 9;
        const turn = qmul(qfromTo(qrot(Q, s.rest), yaw(norm(sub(tip, joint)), -h)), Q), local = qmul(qinv(Q), turn);
        Q = turn;
        return angleOf(local) < 1e-5 ? [0, 0, 0, 1] : local;
      });
    });
  }
}

// ---- which parts of our own figures hang loose ----
const half = (p, dir) => (Math.abs(dir[0]) * p.size[0] + Math.abs(dir[1]) * p.size[1] + Math.abs(dir[2]) * p.size[2]) / 2;
// The far end of a segment: the far side of whichever of its parts reaches furthest from the joint.
function farEnd(pivot, parts) {
  let best = null, far = -1;
  for (const p of parts) {
    const d = sub(p.offset, pivot), l = Math.hypot(...d), dir = l > 1e-6 ? mul(d, 1 / l) : [0, -1, 0];
    const reach = l + half(p, dir);
    if (reach > far) { far = reach; best = add(pivot, mul(dir, reach)); }
  }
  return best;
}
const TYPE_OF = (name) => (name.startsWith('ear') ? 'ear' : 'tail');
// Parts of an animal (src/kinds-animals.mjs marks them with `loose` and `hinge`): 'tail2' hangs from the end of 'tail'.
export function animalChains(parts) {
  const groups = new Map();
  parts.forEach((p, i) => { if (!p.loose) return; const g = groups.get(p.loose) ?? { pivot: p.hinge, list: [] }; g.list.push(i); groups.set(p.loose, g); });
  const out = [];
  for (const [name, g] of groups) {
    if (name.endsWith('2') && groups.has(name.slice(0, -1))) continue;
    const segments = [g, groups.get(`${name}2`)].filter(Boolean).map((s) => ({ pivot: [...s.pivot], tip: farEnd(s.pivot, s.list.map((i) => parts[i])), parts: s.list }));
    out.push({ name, type: TYPE_OF(name), segments });
  }
  return out;
}
// Parts of a person's figure (src/look.mjs figureParts). Only what is really there: long hair, a headscarf's cloth, a skirt, a sarong.
export const PERSON_LOOSE = Object.freeze({ 'hair-back': 'hair', drape: 'scarf', skirt: 'skirt', sarong: 'skirt' });
export function personChains(parts) {
  const out = [];
  parts.forEach((p, i) => {
    const type = PERSON_LOOSE[p.part];
    if (!type) return;
    const [x, y, z] = p.offset;
    out.push({ name: p.part, type, segments: [{ pivot: [x, y + p.size[1] * 0.44, z], tip: [x, y - p.size[1] / 2, z], parts: [i], ...(type === 'hair' ? { wall: [0, 0, 1] } : {}) }] });   // the head and back are in front of long hair (+z)
  });
  return out;
}
export const scaleChains = (chains, k) => chains.map((c) => ({ ...c, segments: c.segments.map((s) => ({ ...s, pivot: mul(s.pivot, k), tip: mul(s.tip, k) })) }));

// ---- flags and tree tops: moved by the weather's wind, worked out straight from the time ----
export const WIND_KINDS = Object.freeze(['flag', 'tree', 'palm_tree', 'blossom_tree', 'autumn_tree']);
// One part marked `loose` ('flag' or 'top') of a thing turned by rotationY degrees, at time t. Returns { hinge, turn } in the world's own
// directions (hinge is seen from the item's position), or null when there is no wind: then everything stands as it was built.
export function windPose(part, wind, rotationY, t, phase = 0) {
  if (!wind || !part.loose) return null;
  const rad = ((rotationY ?? 0) * Math.PI) / 180, hinge = yaw(part.hinge, rad), hard = Math.abs(wind), a = 2 * Math.PI;
  if (part.loose === 'flag') {
    // a flag streams away from the wind, and flaps
    const down = wind > 0 ? 0 : Math.PI, flap = Math.sqrt(hard) * (0.2 * Math.sin(a * ((1 + hard) * t + phase)) + 0.07 * Math.sin(a * (2.7 * t + phase * 3)));
    const half2 = (Math.atan2(Math.sin(down - rad), Math.cos(down - rad)) + flap) / 2;
    return { hinge, turn: [0, Math.sin(half2), 0, Math.cos(half2)] };
  }
  const lean = -wind * 0.07 * (0.6 + 0.3 * Math.sin(a * (0.35 * t + phase)) + 0.1 * Math.sin(a * (1.2 * t + phase * 5)));
  return { hinge, turn: [0, 0, Math.sin(lean / 2), Math.cos(lean / 2)] };
}

// ---- imported models: which of their named pieces hang loose ----
// The name is cut into words ("Tail_01", "mixamorigTail", "ear.L"), and a whole word must be one of these. So "Forearm", "Chair", "Bear",
// "Landscape", "Gear" or "Detail" are never touched.
const NAME_TYPES = Object.freeze({
  tail: 'tail', ear: 'ear', hair: 'hair', ponytail: 'hair', pigtail: 'hair', braid: 'hair', mane: 'hair', cape: 'cape', cloak: 'cape',
  cloth: 'cloth', skirt: 'skirt', scarf: 'cloth', flag: 'flag', banner: 'flag', pennant: 'flag', ribbon: 'cloth', tassel: 'cloth',
  antenna: 'antenna', antennae: 'antenna',
});
export function looseName(name) {
  const words = String(name ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().match(/[a-z]+/g) ?? [];
  for (const w of words) {
    const plain = w.replace(/^(?:left|right)(?=[a-z]{3})/, '');
    for (const form of [plain, plain.replace(/s$/, '')]) if (Object.hasOwn(NAME_TYPES, form)) return NAME_TYPES[form];
  }
  return null;
}
export const MAX_MODEL_CHAINS = 16, MAX_SEGMENTS = 4;
// tree: { name, children: [...] } (any object with those). playing: names of pieces the model's own animation is moving right now; those
// are left alone, and so is what hangs from them. Returns [{ type, nodes: [node, next node down, ...] }] for the topmost named pieces.
export function looseNodes(tree, playing = new Set()) {
  const out = [];
  const named = (n) => (playing.has(n.name) ? null : looseName(n.name));
  const next = (node) => {
    for (const c of node.children ?? []) {
      if (playing.has(c.name)) continue;
      if (looseName(c.name)) return c;
      const deeper = next(c);
      if (deeper) return deeper;
    }
    return null;
  };
  const walk = (node) => {
    if (out.length >= MAX_MODEL_CHAINS || playing.has(node.name)) return;
    const type = named(node);
    if (!type) return void (node.children ?? []).forEach(walk);
    const nodes = [node];
    for (let n = next(node); n && nodes.length < MAX_SEGMENTS; n = next(n)) nodes.push(n);
    out.push({ type, nodes });
  };
  walk(tree);
  return out;
}

// ---- the one operation (the Inspector's slider and the typed sentences use it; never offered to a model) ----
export const checkSetSway = (o) => (!['cast', 'build'].includes(o.layer) || typeof o.id !== 'string' || !o.id
  ? 'set_sway needs layer (cast or build), id and sway'
  : Object.keys(o).some((k) => !['op', 'layer', 'id', 'sway'].includes(k)) ? 'set_sway takes only layer, id and sway'
    : o.sway === null ? true : swayError(o.sway) ?? true);
export function applySetSway(w, o, i) {
  const it = w.layers[o.layer].items.find((x) => x.id === o.id);
  if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
  if (o.layer === 'cast' ? it.kind === 'vehicle' || it.kind === 'crowd' : !(it.kind === 'model' && it.model)) throw new Error(`operation ${i}: "${o.id}" has nothing that can sway`);
  if (o.sway === null || o.sway === SWAY_DEFAULT) delete it.sway; else it.sway = o.sway;
}
