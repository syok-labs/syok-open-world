// Pure GLB (glTF 2.0 binary) writer. No dependencies, no three.js. Metres, Y-up, right-handed.
//
// Input: a scene is { name?: string, parts: Part[] } or just Part[].
// Part = {
//   id?: string,                      // used as node/mesh name
//   kind: 'box'|'cylinder'|'cone'|'sphere'|'plane',   // world items use "kind" too
//   position?: [x,y,z],               // metres, default [0,0,0]  (same field as world items)
//   rotation?: [x,y,z] | [x,y,z,w],   // 3 numbers = Euler degrees applied X then Y then Z; 4 = quaternion
//   scale?: [x,y,z],                  // default [1,1,1]
//   size?: [w,h,d],                   // box: width,height,depth (default 1,1,1); plane: w,_,d uses [w,d] too
//   radius?: number, height?: number, // cylinder/cone (default 0.5 / 1), sphere radius (default 0.5)
//   segments?: integer,               // round shapes, 3..64, default 24
//   color?: '#rrggbb' | [r,g,b] | [r,g,b,a],   // sRGB hex or linear 0..1 floats, default #b0b0b0
//   colours?: number[],               // trimesh only: one colour per vertex, r,g,b as on a screen (sRGB 0..1); multiplies color (COLOR_0)
//   metallic?: number, roughness?: number       // 0..1, defaults 0 and 0.8
// }
// Cylinder/cone are centred on their origin with the axis along Y. Plane lies in XZ, normal +Y.
// Optional scene.extras (a plain JSON object, for example the level manifest of levelexport.mjs) is written as the glTF scene's `extras`.
//   Without it the output is byte-identical to before. It must survive a JSON round trip unchanged (no NaN, no undefined, no functions).
// worldToParts(world) maps the build/cast/ground layers of a world file (src/world.mjs) to parts.
import { collectCredits } from './geo.mjs';

export const PRIMITIVES = ['box', 'cylinder', 'cone', 'sphere', 'plane'];
// Also accepted by sceneToGlb: 'trimesh' = { positions, normals, indices } flat arrays (used for terrain).
const GEOMETRY_KINDS = [...PRIMITIVES, 'trimesh'];
const LAYERS_EXPORTED = ['ground', 'build', 'cast'];

export function worldToParts(world, layers = LAYERS_EXPORTED) {
  const parts = [], skipped = [];
  for (const l of layers) for (const it of world?.layers?.[l]?.items ?? []) {
    if (PRIMITIVES.includes(it.kind)) parts.push({ ...it, id: `${l}/${it.id}` });
    else skipped.push(`${l}/${it.id} (kind "${it.kind}")`);
  }
  return { parts, skipped };
}

const isNum = Number.isFinite;
const vec = (v, n, name, def) => {
  if (v === undefined) return def;
  if (!Array.isArray(v) || v.length !== n || !v.every(isNum)) throw new Error(`${name} must be ${n} finite numbers`);
  return v;
};
const pos = (v, name, def) => { const r = vec(v, 3, name, def); return r; };

const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

function parseColor(c) {
  if (c === undefined) c = '#b0b0b0';
  if (typeof c === 'string') {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) throw new Error(`bad colour "${c}"`);
    const n = parseInt(m[1], 16);
    return [linear(((n >> 16) & 255) / 255), linear(((n >> 8) & 255) / 255), linear((n & 255) / 255), 1];
  }
  if (Array.isArray(c) && (c.length === 3 || c.length === 4) && c.every((x) => isNum(x) && x >= 0 && x <= 1)) return c.length === 3 ? [...c, 1] : [...c];
  throw new Error('colour must be "#rrggbb" or 3-4 floats in 0..1');
}

export function eulerToQuat([x, y, z]) {
  const d = Math.PI / 360;
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(x * d), Math.cos(x * d), Math.sin(y * d), Math.cos(y * d), Math.sin(z * d), Math.cos(z * d)];
  // intrinsic XYZ order (three.js default)
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
}

// ---- geometry: each returns { p:[...], n:[...], i:[...] } ----
function box([w, h, d]) {
  const p = [], n = [], i = [];
  const faces = [ // normal, u axis, v axis
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const half = [w / 2, h / 2, d / 2];
  for (const [nn, u, v] of faces) {
    const b = p.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) p.push((nn[k] + u[k] * su + v[k] * sv) * half[k]);
      n.push(...nn);
    }
    i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { p, n, i };
}
function plane([w, d]) {
  const x = w / 2, z = d / 2;
  return { p: [-x, 0, z, x, 0, z, x, 0, -z, -x, 0, -z], n: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], i: [0, 1, 2, 0, 2, 3] };
}
function sphere(r, seg) {
  const p = [], n = [], i = [], rings = Math.max(2, Math.ceil(seg / 2));
  for (let a = 0; a <= rings; a++) {
    const t = (a / rings) * Math.PI;
    for (let s = 0; s <= seg; s++) {
      const q = (s / seg) * 2 * Math.PI;
      const nx = Math.sin(t) * Math.cos(q), ny = Math.cos(t), nz = Math.sin(t) * Math.sin(q);
      p.push(nx * r, ny * r, nz * r); n.push(nx, ny, nz);
    }
  }
  for (let a = 0; a < rings; a++) for (let s = 0; s < seg; s++) {
    const A = a * (seg + 1) + s, B = A + seg + 1;
    if (a !== 0) i.push(A, A + 1, B);
    if (a !== rings - 1) i.push(A + 1, B + 1, B);
  }
  return { p, n, i };
}
function cylinder(r, h, seg, cone) {
  const p = [], n = [], i = [], y = h / 2, r1 = cone ? 0 : r;
  const slope = r / h; // side normal tilt (cone: radius shrinks over h)
  const nl = Math.hypot(1, cone ? slope : 0);
  for (let s = 0; s <= seg; s++) {
    const q = (s / seg) * 2 * Math.PI, c = Math.cos(q), sn = Math.sin(q);
    const nx = c / nl, ny = cone ? slope / nl : 0, nz = sn / nl;
    p.push(c * r, -y, sn * r); n.push(nx, ny, nz);
    p.push(c * r1, y, sn * r1); n.push(nx, ny, nz);
  }
  for (let s = 0; s < seg; s++) {
    const a = s * 2;
    if (cone) i.push(a, a + 2, a + 1); else i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const cap = (yy, ny) => {
    const b = p.length / 3; p.push(0, yy, 0); n.push(0, ny, 0);
    for (let s = 0; s <= seg; s++) { const q = (s / seg) * 2 * Math.PI; p.push(Math.cos(q) * r, yy, Math.sin(q) * r); n.push(0, ny, 0); }
    for (let s = 0; s < seg; s++) ny > 0 ? i.push(b, b + s + 2, b + s + 1) : i.push(b, b + s + 1, b + s + 2);
  };
  if (!cone) cap(y, 1);
  cap(-y, -1);
  return { p, n, i };
}

function buildGeometry(part, idx) {
  const where = `part ${idx} (${part.id ?? part.kind})`;
  if (!part || typeof part !== 'object') throw new Error(`part ${idx} is not an object`);
  if (!GEOMETRY_KINDS.includes(part.kind)) throw new Error(`${where}: unsupported kind "${part.kind}"`);
  const seg = part.segments ?? 24;
  if (!Number.isInteger(seg) || seg < 3 || seg > 64) throw new Error(`${where}: segments must be an integer 3..64`);
  const posNum = (v, name, def) => { const x = v ?? def; if (!isNum(x) || x <= 0) throw new Error(`${where}: ${name} must be a positive number`); return x; };
  try {
    if (part.kind === 'trimesh') {
      const { positions: p, normals: n, indices: ix } = part;
      if (![p, n, ix].every(Array.isArray) || p.length === 0 || p.length % 3 || n.length !== p.length || ix.length === 0 || ix.length % 3) throw new Error('trimesh needs positions, normals (3 per vertex) and indices (3 per triangle)');
      if (!p.every(isNum) || !n.every(isNum)) throw new Error('trimesh positions and normals must be finite numbers');
      if (!ix.every((v) => Number.isInteger(v) && v >= 0 && v < p.length / 3)) throw new Error('trimesh index out of range');
      const c = part.colours;
      if (c !== undefined && (!Array.isArray(c) || c.length !== p.length || !c.every((v) => isNum(v) && v >= 0 && v <= 1))) throw new Error('trimesh colours need 3 numbers from 0 to 1 per vertex');
      return { p, n, i: ix, c };
    }
    if (part.kind === 'box') { const s = vec(part.size, 3, 'size', [1, 1, 1]); s.forEach((x) => { if (x <= 0) throw new Error('size must be positive'); }); return box(s); }
    if (part.kind === 'plane') { const s = part.size ?? [1, 1]; const wd = s.length === 3 ? [s[0], s[2]] : s; if (!Array.isArray(wd) || wd.length !== 2 || !wd.every((x) => isNum(x) && x > 0)) throw new Error('size must be [w,d] or [w,h,d] positive'); return plane(wd); }
    if (part.kind === 'sphere') return sphere(posNum(part.radius, 'radius', 0.5), seg);
    return cylinder(posNum(part.radius, 'radius', 0.5), posNum(part.height, 'height', 1), seg, part.kind === 'cone');
  } catch (e) { throw new Error(e.message.startsWith('part ') ? e.message : `${where}: ${e.message}`); }
}

// glTF says extras SHOULD be a JSON object. Refuse anything that would not come back identical from JSON.
function checkExtras(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('scene.extras must be a plain object');
  let text;
  try { text = JSON.stringify(x); } catch { throw new Error('scene.extras cannot be written as JSON'); }
  if (typeof text !== 'string') throw new Error('scene.extras cannot be written as JSON');
  const back = JSON.parse(text);
  const same = (a, b) => (a === b) || (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => same(a[k], b[k])));
  if (!same(x, back)) throw new Error('scene.extras must hold only plain JSON values (no NaN, undefined or functions)');
  return back;
}

// The points, directions and triangles a part is written with (for src/lod.mjs).
export const partGeometry = (part, idx = 0) => buildGeometry(part, idx);

const pad4 = (n) => (n + 3) & ~3;

export function sceneToGlb(scene) {
  const parts = Array.isArray(scene) ? scene : scene?.parts;
  if (!Array.isArray(parts)) throw new Error('scene must be an array of parts or { parts: [...] }');
  const name = (!Array.isArray(scene) && scene.name) || 'scene';

  const materials = [], matKey = new Map(), nodes = [], meshes = [], accessors = [], bufferViews = [], chunks = [];
  let offset = 0;
  const addView = (bytes, target) => {
    const start = offset; chunks.push(bytes); offset += bytes.length;
    const padLen = pad4(offset) - offset; if (padLen) { chunks.push(new Uint8Array(padLen)); offset += padLen; }
    bufferViews.push({ buffer: 0, byteOffset: start, byteLength: bytes.length, target });
    return bufferViews.length - 1;
  };

  parts.forEach((part, idx) => {
    const g = buildGeometry(part, idx);
    const where = `part ${idx} (${part.id ?? part.kind})`;
    const color = parseColor(part.color);
    const metallic = part.metallic ?? 0, roughness = part.roughness ?? 0.8;
    if (![metallic, roughness].every((x) => isNum(x) && x >= 0 && x <= 1)) throw new Error(`${where}: metallic/roughness must be 0..1`);
    const key = JSON.stringify([color, metallic, roughness]);
    if (!matKey.has(key)) {
      matKey.set(key, materials.length);
      const m = { pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: metallic, roughnessFactor: roughness } };
      if (color[3] < 1) m.alphaMode = 'BLEND';
      materials.push(m);
    }
    const P = new Float32Array(g.p), N = new Float32Array(g.n);
    const vcount = P.length / 3;
    const useU32 = vcount > 65535;
    const I = useU32 ? new Uint32Array(g.i) : new Uint16Array(g.i);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < P.length; k++) { min[k % 3] = Math.min(min[k % 3], P[k]); max[k % 3] = Math.max(max[k % 3], P[k]); }
    const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const vp = addView(bytes(P), 34962), vn = addView(bytes(N), 34962), vi = addView(bytes(I), 34963);
    accessors.push({ bufferView: vp, componentType: 5126, count: vcount, type: 'VEC3', min, max });
    accessors.push({ bufferView: vn, componentType: 5126, count: vcount, type: 'VEC3' });
    accessors.push({ bufferView: vi, componentType: useU32 ? 5125 : 5123, count: I.length, type: 'SCALAR' });
    const a = accessors.length - 3;
    const nm = String(part.id ?? `${part.kind}_${idx}`);
    const attributes = { POSITION: a, NORMAL: a + 1 };
    if (g.c) {
      // COLOR_0 is linear light; four 16-bit numbers per vertex keep dark colours apart and stay aligned
      const C = new Uint16Array(vcount * 4);
      for (let v = 0; v < vcount; v++) { for (let j = 0; j < 3; j++) C[v * 4 + j] = Math.round(linear(g.c[v * 3 + j]) * 65535); C[v * 4 + 3] = 65535; }
      attributes.COLOR_0 = accessors.length;
      accessors.push({ bufferView: addView(bytes(C), 34962), componentType: 5123, normalized: true, count: vcount, type: 'VEC4' });
    }
    meshes.push({ name: nm, primitives: [{ attributes, indices: a + 2, material: matKey.get(key), mode: 4 }] });

    const node = { name: nm, mesh: meshes.length - 1 };
    const t = pos(part.position, 'position', [0, 0, 0]);
    if (t.some((x) => x !== 0)) node.translation = [...t];
    if (part.rotation !== undefined) {
      const r = part.rotation;
      if (!Array.isArray(r) || !r.every(isNum) || (r.length !== 3 && r.length !== 4)) throw new Error(`${where}: rotation must be 3 Euler degrees or a quaternion of 4`);
      let q = r.length === 3 ? eulerToQuat(r) : [...r];
      const len = Math.hypot(...q); if (len < 1e-9) throw new Error(`${where}: zero quaternion`);
      q = q.map((x) => x / len); node.rotation = q;
    }
    if (part.scale !== undefined) { const s = vec(part.scale, 3, `${where}: scale`); if (s.some((x) => x === 0)) throw new Error(`${where}: scale cannot be 0`); node.scale = [...s]; }
    nodes.push(node);
  });

  // Optional scene.cameras (src/exportrest.mjs cameraMoves): one glTF camera and node each; the ones that move share one animation.
  const cameras = [], channels = [], samplers = [];
  for (const cam of (!Array.isArray(scene) && scene.cameras) || []) {
    cameras.push({ type: 'perspective', name: cam.name, perspective: { yfov: cam.yfov, aspectRatio: cam.aspect, znear: cam.near, zfar: cam.far } });
    const first = cam.samples[0], node = nodes.length;
    nodes.push({ name: cam.name, camera: cameras.length - 1, translation: [...first.position], rotation: [...first.rotation] });
    if (cam.samples.length < 2) continue;
    const floats = (list, type) => {
      const a = new Float32Array(list.flat()), view = addView(new Uint8Array(a.buffer));
      const acc = { bufferView: view, componentType: 5126, count: list.length, type };
      if (type === 'SCALAR') { acc.min = [a[0]]; acc.max = [a[a.length - 1]]; }
      accessors.push(acc); return accessors.length - 1;
    };
    const input = floats(cam.samples.map((s) => [s.t]), 'SCALAR');
    for (const [path, key, type] of [['translation', 'position', 'VEC3'], ['rotation', 'rotation', 'VEC4']]) {
      samplers.push({ input, output: floats(cam.samples.map((s) => s[key]), type), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path } });
    }
  }
  const bin2 = new Uint8Array(offset);
  { let at = 0; for (const c of chunks) { bin2.set(c, at); at += c.length; } }

  const json = {
    asset: { version: '2.0', generator: 'syok-open-world glb.mjs' },
    scene: 0, scenes: [nodes.length ? { name, nodes: nodes.map((_, i) => i) } : { name }],
  };
  if (cameras.length) json.cameras = cameras;
  if (channels.length) json.animations = [{ name: 'Camera moves', channels, samplers }];
  if (!Array.isArray(scene) && scene.extras !== undefined) json.scenes[0].extras = checkExtras(scene.extras);
  if (nodes.length) json.nodes = nodes; // glTF forbids empty arrays
  if (meshes.length) Object.assign(json, { meshes, materials });
  if (accessors.length) Object.assign(json, { accessors, bufferViews, buffers: [{ byteLength: bin2.length }] });
  // Credits (map data licences, attributions) travel with the file: asset.extras.credits (list) and asset.copyright (one line).
  const credits = (!Array.isArray(scene) && Array.isArray(scene.credits) ? scene.credits : []).filter((c) => typeof c === 'string' && c.trim());
  if (credits.length) { json.asset.extras = { credits: [...credits] }; json.asset.copyright = credits.join(' | '); }
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length);
  const bin = bin2, hasBin = bin.length > 0;
  const total = 12 + 8 + jsonLen + (hasBin ? 8 + bin.length : 0);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20); out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
  if (hasBin) { const b = 20 + jsonLen; dv.setUint32(b, bin.length, true); dv.setUint32(b + 4, 0x004e4942, true); out.set(bin, b + 8); }
  return out;
}

export function worldToGlb(world, layers) {
  const { parts, skipped } = worldToParts(world, layers);
  return { glb: sceneToGlb({ name: world?.name, parts, credits: collectCredits(world) }), skipped };
}
