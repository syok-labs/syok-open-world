// Cast: stand-in characters, vehicles and crowds, stored as items of the world file's `cast` layer.
// Item shape (same conventions as other layers: id, kind, label, position [x,y,z] metres, y up):
//   { id, kind: 'person'|'vehicle'|'crowd' or an animal kind (kinds-animals.mjs), label, position:[x,y,z], heading: degrees [0,360) (0 = +z, 90 = +x),
//     scale: number in [MIN_SCALE, MAX_SCALE], name?: string up to 60 chars, role?: string up to 60 chars, count?: integer 1..MAX_CROWD (crowd only),
//     face?: head settings (person only, see face.mjs); the editor then draws a real human head instead of a simple one,
//     look?: height, build, clothes, hair or hat, skin, carried item (person only, see look.mjs); unset fields come from the id,
//     acts?: what a person does and when (acts.mjs); model?: the hash of an imported GLB model that stands for a person,
//     modelInfo?: that model's { name, size?, facing? (0|90|180|270, only when the person said), origin? (as on model items) },
//     sheet?: the reference sheet's words and pictures (not for a crowd, see charsheet.mjs) }
// Stated bounds: |x|,|z| <= 100000, -1000 <= y <= 1000, crowds 1..60, crowd radius 0.1..10 m, rectangle/route area <= 1e6 m2.
// Pure functions, deterministic per seed, no DOM, no dependencies.
import { LABELS } from './world.mjs';
import { checkRoute, checkBounds, headingOf, MAX_COORD } from './routes.mjs';
import { validateFace } from './face.mjs';
import { validateLook } from './look.mjs';
import { validateActs } from './acts.mjs';
import { checkOrigin } from './glbimport.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { swayError } from './sway.mjs';
import { checkKeptSheet } from './charsheet.mjs';

export const CAST_KINDS = ['person', 'vehicle', 'crowd'];
// A cast member is one of the three above or an animal. Animals have no face, look or count: those checks below are unchanged.
export const isCastKind = (kind) => CAST_KINDS.includes(kind) || isAnimalKind(kind);
export const MAX_CROWD = 60;
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 10;
const MAX_NAME = 60;
export const MAX_ROLE = 60;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function validateModelInfo(m) {
  const i = m.modelInfo;
  if (m.model === undefined) return 'modelInfo needs a model';
  if (!i || typeof i !== 'object' || Array.isArray(i)) return 'modelInfo must be an object';
  const extra = Object.keys(i).find((k) => !['name', 'size', 'facing', 'origin'].includes(k));
  if (extra) return `unknown modelInfo field "${extra}"`;
  if (typeof i.name !== 'string' || !i.name || i.name.length > 120) return 'model name must be text of at most 120 characters';
  if (i.size !== undefined && !(Number.isInteger(i.size) && i.size > 0)) return 'model size must be a number of bytes';
  if (i.facing !== undefined && ![0, 90, 180, 270].includes(i.facing)) return 'facing must be 0, 90, 180 or 270';
  return i.origin === undefined ? null : checkOrigin(i.origin);
}
// Returns null when valid, otherwise a plain error message.
export function validateCastMember(m) {
  if (!m || typeof m !== 'object') return 'cast member is not an object';
  if (typeof m.id !== 'string' || !m.id) return 'cast member needs a non-empty string id';
  if (!isCastKind(m.kind)) return `kind must be one of ${CAST_KINDS.join(', ')}`;
  if (m.label !== undefined && !LABELS.includes(m.label)) return `label must be one of ${LABELS.join(', ')}`;
  const p = m.position;
  if (!Array.isArray(p) || p.length !== 3 || !p.every(isNum)) return 'position must be [x,y,z] numbers';
  if (Math.abs(p[0]) > MAX_COORD || Math.abs(p[2]) > MAX_COORD || Math.abs(p[1]) > 1000) return 'position is out of range';
  if (!isNum(m.heading) || m.heading < 0 || m.heading >= 360) return 'heading must be a number of degrees from 0 up to (not including) 360';
  if (!isNum(m.scale) || m.scale < MIN_SCALE || m.scale > MAX_SCALE) return `scale must be ${MIN_SCALE}..${MAX_SCALE}`;
  if (m.name !== undefined && (typeof m.name !== 'string' || m.name.length > MAX_NAME)) return `name must be a string of at most ${MAX_NAME} characters`;
  if (m.role !== undefined && (typeof m.role !== 'string' || m.role.length > MAX_ROLE)) return `role must be a string of at most ${MAX_ROLE} characters`;
  if (m.face !== undefined) {
    if (m.kind !== 'person') return 'face is only for person';
    const fe = validateFace(m.face); if (fe) return fe;
  }
  if (m.look !== undefined) {
    if (m.kind !== 'person') return 'look is only for person';
    const le = validateLook(m.look); if (le) return le;
  }
  if (m.acts !== undefined) {   // what they do and when (acts.mjs)
    if (m.kind !== 'person') return 'acts is only for a person';
    const ae = validateActs(m.acts); if (ae) return ae;
  }
  if (m.model !== undefined) {
    if (m.kind !== 'person') return 'model is only for a person';
    if (typeof m.model !== 'string' || !/^[0-9a-f]{64}$/.test(m.model)) return 'model hash must be 64 hex characters';
  }
  if (m.modelInfo !== undefined) { const me = validateModelInfo(m); if (me) return me; }
  if (m.sheet !== undefined) {   // a reference sheet (charsheet.mjs): its words and pictures
    if (m.kind === 'crowd') return 'sheet is not for a crowd';
    const he = checkKeptSheet(m.sheet); if (he) return he;
  }
  if (m.sway !== undefined) {   // how loose parts sway (sway.mjs): one optional number
    if (m.kind === 'vehicle' || m.kind === 'crowd') return 'sway is only for a person or an animal';
    const se = swayError(m.sway); if (se) return se;
  }
  if (m.kind === 'crowd') {
    if (!Number.isInteger(m.count) || m.count < 1 || m.count > MAX_CROWD) return `crowd count must be an integer 1..${MAX_CROWD}`;
  } else if (m.count !== undefined) return 'count is only for crowd';
  return null;
}

// Fill in defaults and normalise heading to [0,360). Throws a plain error when the result is invalid. Does not change the input.
export function makeCastMember(input) {
  const m = { label: 'hand_made', heading: 0, scale: 1, ...input };
  if (isNum(m.heading)) m.heading = ((m.heading % 360) + 360) % 360;
  const e = validateCastMember(m);
  if (e) throw new Error(e);
  return m;
}

// mulberry32 seeded generator: same seed, same sequence.
function rng(seed) {
  let a = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Generate `count` (1..60) person members, deterministic for a seed, no two closer than `radius` metres (centre to centre).
// area: { rect: {minX,minZ,maxX,maxZ} } or { route: [[x,z],...], spread: metres either side of the line (default 2) }.
// Heading: facing along the route for a route, random for a rectangle. y = 0. Throws if the area cannot hold `count`
// people at that spacing (after 200 tries per person); it never returns fewer than asked.
export function generateCrowd({ count, area, seed = 0, radius = 0.6, idPrefix = 'crowd', label = 'generated', scale = 1 } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CROWD) throw new Error(`count must be an integer 1..${MAX_CROWD}`);
  if (!isNum(radius) || radius < 0.1 || radius > 10) throw new Error('radius must be 0.1..10 metres');
  if (typeof idPrefix !== 'string' || !idPrefix) throw new Error('idPrefix must be a non-empty string');
  if (!area || typeof area !== 'object' || (!area.rect === !area.route)) throw new Error('area needs exactly one of rect or route');
  let pick;
  if (area.rect) {
    const e = checkBounds(area.rect); if (e) throw new Error(e);
    const r = area.rect;
    if ((r.maxX - r.minX) * (r.maxZ - r.minZ) > 1e6) throw new Error('rect area is larger than 1,000,000 square metres');
    pick = (rand) => ({ x: r.minX + rand() * (r.maxX - r.minX), z: r.minZ + rand() * (r.maxZ - r.minZ), heading: rand() * 360 });
  } else {
    const e = checkRoute(area.route); if (e) throw new Error(e);
    const spread = area.spread ?? 2;
    if (!isNum(spread) || spread < 0 || spread > 50) throw new Error('spread must be 0..50 metres');
    const segs = []; let total = 0;
    for (let i = 1; i < area.route.length; i++) {
      const [ax, az] = area.route[i - 1], [bx, bz] = area.route[i], len = Math.hypot(bx - ax, bz - az);
      if (len > 0) { segs.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, start: total }); total += len; }
    }
    if (!segs.length) throw new Error('route has zero length');
    pick = (rand) => {
      const d = rand() * total; const s = segs.find((q) => d < q.start + q.len) ?? segs[segs.length - 1];
      const f = d - s.start, off = (rand() * 2 - 1) * spread;
      return { x: s.ax + s.dx * f - s.dz * off, z: s.az + s.dz * f + s.dx * off, heading: headingOf(s.dx, s.dz) };
    };
  }
  const rand = rng(seed), placed = [], r2 = radius * radius;
  for (let n = 0; n < count; n++) {
    let ok = null;
    for (let tries = 0; tries < 200 && !ok; tries++) {
      const c = pick(rand);
      if (placed.every((q) => (q.x - c.x) ** 2 + (q.z - c.z) ** 2 >= r2)) ok = c;
    }
    if (!ok) throw new Error(`could not place ${count} people ${radius} m apart in that area (placed ${n}); use a bigger area or a smaller radius`);
    placed.push(ok);
  }
  return placed.map((c, i) => makeCastMember({ id: `${idPrefix}-${i + 1}`, kind: 'person', label, position: [round(c.x), 0, round(c.z)], heading: round(c.heading) % 360, scale }));
}
const round = (v) => Math.round(v * 1000) / 1000;
