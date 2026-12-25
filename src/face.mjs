// Human heads for cast people: face settings, the head mesh built from Google's GNM Head model, and where the head sits.
// Pure functions: no DOM, no three.js, no network. The model data itself (site/vendor/gnm, about 32 MB) is loaded by the
// page only when a face is first needed; the functions that need it take the loaded `head` (from site/vendor/gnm/gnm.mjs)
// and its `makeRng` as arguments, so this file imports nothing from the model folder.
//
// A face setting is a plain object on a cast item of kind "person":  item.face = {
//   gender: 'female'|'male', ethnicity: 'middle_eastern'|'asian'|'white'|'black'   (the labels Google's sampler uses),
//   seed: integer 0..4294967295 (same seed and labels give the same head on every machine),
//   expression: 'neutral' or one of EXPRESSIONS, strength: 0..1 (how much of the expression; 0 = none),
//   yaw: degrees -60..60 (positive turns the face toward +x), pitch: degrees -40..40 (positive looks up),
//   skin?: '#rrggbb' (flat skin colour; default DEFAULT_SKIN) }
// The head is drawn with flat colours (no textures): skin, eyes, teeth, tongue. Metres, y up, the face looks toward +z.

import { FIGURE_HEIGHT } from './look.mjs';

export const GENDERS = ['female', 'male'];
export const ETHNICITIES = ['middle_eastern', 'asian', 'white', 'black'];
// Google's expression labels (gnm-head.json samplerLabels.expression); test/face.test.mjs checks this list against the data file.
export const EXPRESSIONS = ['surprise', 'disgust', 'suck', 'compress_face', 'stretch_face', 'happy', 'squint', 'platysma', 'blow', 'funneler',
  'smile_wide', 'corners_down', 'pucker', 'wink_left', 'wink_right', 'mouth_left', 'mouth_right', 'lips_roll_in', 'snarl', 'tongue_center'];
export const FACE_FIELDS = ['gender', 'ethnicity', 'seed', 'expression', 'strength', 'yaw', 'pitch', 'skin'];
export const FACE_DEFAULTS = { gender: 'female', ethnicity: 'white', seed: 1, expression: 'neutral', strength: 1, yaw: 0, pitch: 0 };
export const DEFAULT_SKIN = '#c68e6e';
export const MAX_SEED = 4294967295;
export const YAW_LIMIT = 60;
export const PITCH_LIMIT = 40;
// Flat colours for the other parts, and how shiny each is (glTF roughness).
export const PART_STYLE = {
  skin: { roughness: 0.7 },
  eyes: { colour: '#ece8e0', roughness: 0.25 },
  teeth: { colour: '#f1ece2', roughness: 0.4 },
  tongue: { colour: '#c4636b', roughness: 0.6 },
};
// Google's mesh parts, grouped into the four flat-coloured pieces we draw.
export const PART_GROUPS = { skin: ['skin'], eyes: ['left_eye', 'right_eye'], teeth: ['upper_teeth_and_gums', 'lower_teeth_and_gums'], tongue: ['tongue'] };
export const GNM_CREDIT = 'Head models: Google GNM Head 4.0 (Apache-2.0, Copyright 2026 Google LLC), github.com/google/GNM; JavaScript port with rounded data by Syok Open World.';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Returns null when valid, otherwise a plain error message. Every field is optional here; makeFace fills the defaults.
export function validateFace(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return 'face must be an object';
  const unknown = Object.keys(f).find((k) => !FACE_FIELDS.includes(k));
  if (unknown) return `unknown face field "${unknown}" (allowed: ${FACE_FIELDS.join(', ')})`;
  if (f.gender !== undefined && !GENDERS.includes(f.gender)) return `gender must be one of ${GENDERS.join(', ')}`;
  if (f.ethnicity !== undefined && !ETHNICITIES.includes(f.ethnicity)) return `ethnicity must be one of ${ETHNICITIES.join(', ')}`;
  if (f.seed !== undefined && !(Number.isInteger(f.seed) && f.seed >= 0 && f.seed <= MAX_SEED)) return `seed must be a whole number from 0 to ${MAX_SEED}`;
  if (f.expression !== undefined && f.expression !== 'neutral' && !EXPRESSIONS.includes(f.expression)) return `expression must be neutral or one of ${EXPRESSIONS.join(', ')}`;
  if (f.strength !== undefined && !(isNum(f.strength) && f.strength >= 0 && f.strength <= 1)) return 'strength must be a number from 0 to 1';
  if (f.yaw !== undefined && !(isNum(f.yaw) && Math.abs(f.yaw) <= YAW_LIMIT)) return `yaw must be a number of degrees from -${YAW_LIMIT} to ${YAW_LIMIT}`;
  if (f.pitch !== undefined && !(isNum(f.pitch) && Math.abs(f.pitch) <= PITCH_LIMIT)) return `pitch must be a number of degrees from -${PITCH_LIMIT} to ${PITCH_LIMIT}`;
  if (f.skin !== undefined && !(typeof f.skin === 'string' && /^#[0-9a-f]{6}$/i.test(f.skin))) return 'skin must be a colour like "#c68e6e"';
  return null;
}

// Defaults filled in; throws a plain error when invalid. Does not change the input. `skin` stays unset unless given.
export function makeFace(input = {}) {
  const e = validateFace(input);
  if (e) throw new Error(e);
  return { ...FACE_DEFAULTS, ...input };
}

// Stable text for a face (cache key): same settings, same key.
export const faceKey = (face) => { const f = makeFace(face); return FACE_FIELDS.map((k) => `${k}=${f[k] ?? ''}`).join(';'); };

// ---- the model's inputs ----
function axisAngle(yawDeg, pitchDeg) {
  // R = Ry(yaw) * Rx(-pitch): nod first, then turn. Positive yaw faces +x, positive pitch looks up. Returned as an axis-angle vector.
  const hy = (yawDeg * Math.PI) / 360, hx = (-pitchDeg * Math.PI) / 360;
  const [sy, cy, sx, cx] = [Math.sin(hy), Math.cos(hy), Math.sin(hx), Math.cos(hx)];
  const w = cy * cx, x = cy * sx, y = sy * cx, z = -sy * sx; // qy * qx
  const s = Math.hypot(x, y, z);
  if (s < 1e-12) return [0, 0, 0];
  const angle = 2 * Math.atan2(s, w);
  return [(x / s) * angle, (y / s) * angle, (z / s) * angle];
}

// Identity, expression and joint rotations for the model (see gnm.mjs evaluate). `makeRng` comes from gnm.mjs.
export function faceParams(head, face, makeRng) {
  const f = makeFace(face);
  const params = head.zeroParams();
  params.identity = head.sampleIdentity(f.gender, f.ethnicity, makeRng(f.seed));
  if (f.expression !== 'neutral' && f.strength > 0) {
    const e = head.sampleExpression(f.expression, makeRng((f.seed ^ 0x9e3779b9) >>> 0));
    for (let i = 0; i < e.length; i++) e[i] *= f.strength;
    params.expression = e;
  }
  const h = head.jointNames.indexOf('head');
  params.rotations.set(axisAngle(f.yaw, f.pitch), h * 3);
  return params;
}

// ---- the mesh ----
// Four flat-coloured pieces in the head's own space (metres): [{ name, colour, roughness, positions, normals, indices }].
// Each piece holds only the vertices it uses, so a piece can be drawn or exported on its own.
export function buildHeadMesh(head, face, makeRng) {
  const f = makeFace(face);
  const verts = head.evaluate(faceParams(head, f, makeRng));
  const normals = head.computeNormals(verts);
  const pieces = [];
  for (const [name, parts] of Object.entries(PART_GROUPS)) {
    const tri = head.trianglesForParts(parts);
    const remap = new Map(); const order = [];
    for (const v of tri) if (!remap.has(v)) { remap.set(v, order.length); order.push(v); }
    const positions = new Float32Array(order.length * 3), nrm = new Float32Array(order.length * 3);
    order.forEach((v, k) => { positions.set(verts.subarray(v * 3, v * 3 + 3), k * 3); nrm.set(normals.subarray(v * 3, v * 3 + 3), k * 3); });
    const indices = new Uint16Array(tri.length);
    for (let i = 0; i < tri.length; i++) indices[i] = remap.get(tri[i]);
    const style = PART_STYLE[name];
    pieces.push({ name, colour: name === 'skin' ? (f.skin ?? DEFAULT_SKIN) : style.colour, roughness: style.roughness, positions, normals: nrm, indices });
  }
  return pieces;
}

// ---- where the head goes ----
// A cast person stands at `position` (feet on the ground, y up) and faces `heading` degrees (0 = +z, 90 = +x), scaled by `scale`.
// The head model has its neck base at y = NECK_Y in its own space; the head is lifted so the neck base is BODY_HEIGHT above the feet.
export const NECK_Y = 0.0656;
export const BODY_HEIGHT = 1.45;
// A height the user set (item.look.height, see look.mjs) scales body and head together. Without one a person with a face keeps the size it always had.
export const faceScale = (item) => (isNum(item?.look?.height) && item.look.height > 0 ? item.look.height / FIGURE_HEIGHT : 1);
// The face with its skin colour settled: the face's own, else the look's, else the default.
export const faceWithSkin = (item) => ({ ...item.face, skin: item.face.skin ?? item.look?.skin ?? DEFAULT_SKIN });
// Head model origin, in world space, plus the turn about y (degrees) and the uniform scale.
export function headPlacement(item) {
  const s = (isNum(item.scale) ? item.scale : 1) * faceScale(item);
  const p = Array.isArray(item.position) && item.position.length === 3 && item.position.every(isNum) ? item.position : [0, 0, 0];
  const h = isNum(item.heading) ? item.heading : 0;
  return { position: [p[0], p[1] + (BODY_HEIGHT - NECK_Y) * s, p[2]], rotationY: h, scale: s };
}

// Where the middle of the head is, in world space (for the plain box shown until the model is loaded, and in a GLB when it is not).
export const HEAD_CENTRE = [0, 0.237, 0.03];
export function headBoxCentre({ position, rotationY = 0, scale = 1 }) {
  const r = (rotationY * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r), [x, y, z] = HEAD_CENTRE;
  const round = (v) => Math.round(v * 1e6) / 1e6;
  return [round(position[0] + scale * (x * c + z * sn)), round(position[1] + scale * y), round(position[2] + scale * (-x * sn + z * c))];
}

// Mesh pieces as parts for glb.mjs sceneToGlb ('trimesh' parts), one per piece, with the placement as node transform.
export function headGlbParts(pieces, { id, position, rotationY = 0, scale = 1 }) {
  return pieces.map((p) => ({ id: `${id}/${p.name}`, kind: 'trimesh', position: [...position], rotation: [0, rotationY, 0], scale: [scale, scale, scale],
    positions: Array.from(p.positions), normals: Array.from(p.normals), indices: Array.from(p.indices), color: p.colour, roughness: p.roughness }));
}

// ---- "Add a person with a face" button: the operations for it ----
// Picks a free id, a spot on a small grid around `at` ([x, z], default in front of the starting view), and cycles gender and ethnicity so a few clicks show different heads.
export function addFacePersonOps(world, { seed, at } = {}) {
  const items = world?.layers?.cast?.items ?? [];
  let n = 1; while (items.some((i) => i.id === `face-${n}`)) n++;
  const k = items.filter((i) => i.kind === 'person' && i.face).length, id = `face-${n}`;
  const face = { gender: GENDERS[k % GENDERS.length], ethnicity: ETHNICITIES[Math.floor(k / GENDERS.length) % ETHNICITIES.length],
    seed: seed ?? (n * 7919 + 11) % 100000, expression: k % 3 === 0 ? 'neutral' : 'happy', strength: 0.8 };
  const spot = Array.isArray(at) && at.length === 2 && at.every(isNum) ? at : [0, 6]; // x, z: where the 3D view is looking
  const position = [Math.round((spot[0] + (k % 6) * 1.6 - 4) * 1000) / 1000, 0, Math.round((spot[1] + Math.floor(k / 6) * 1.6) * 1000) / 1000];
  return { id, ops: [{ op: 'add_cast', id, kind: 'person', position, heading: 0, scale: 1, name: `Face ${n}` }, { op: 'set_face', id, ...face }] };
}
