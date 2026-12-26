// Free materials from Poly Haven on surfaces (world items' `texture` / `roofTexture` = 'ph:<id>'). THREE is handed in, as in worlddraw.mjs; nothing
// here touches the page or the network: the page hands in the function that gets the pictures (site/editor/assets-material.js).
//  - dressWithPictures() adds to a material that is already made: until its pictures are here (and for good when they cannot be had) the surface is
//    drawn exactly as without them; when they arrive only values change, so no scene is rebuilt and no shader program is built again.
//  - The pictures are laid out in real metres from world position: flat ground by its x and z, everything else by its own along and up directions.
//  - One set of pictures for each material, however many surfaces use it; let go when no drawing uses it any more.
import { textureId } from './polyhaven-refs.mjs';

// ---- which surfaces of a thing take the material ----
const ROOF = ['tiles', 'rooftile'], MASONRY = ['brick', 'plaster', 'stone', 'concrete'], ROOF_OF_KIND = { warehouse: ['metal'] };
const NEVER = ['glass', 'window', 'glow', 'flag', 'water', 'grass', 'ground'];   // surface kinds that keep their own look
export const roofNames = (kind) => ROOF_OF_KIND[kind] ?? ROOF;
// parts: [{ name, kind, colour, area }] of one item -> { main: [indexes], roof: [indexes] }. The main surface is the biggest masonry one, else the
// biggest; parts of another colour (white trim, a road's centre line) keep their own look.
export function chooseParts(parts, itemKind) {
  const roofs = roofNames(itemKind), usable = parts.map((p, i) => ({ ...p, i })).filter((p) => !NEVER.includes(p.kind));
  const roof = usable.filter((p) => roofs.includes(p.name)), rest = usable.filter((p) => !roofs.includes(p.name));
  const groups = new Map();
  for (const p of rest) {
    const key = `${p.name}|${p.colour}`, g = groups.get(key) ?? { area: 0, name: p.name, list: [] };
    g.area += p.area; g.list.push(p); groups.set(key, g);
  }
  const all = [...groups.values()], stone = all.filter((g) => MASONRY.includes(g.name));
  // a thing that is only a roof takes the material on it
  const main = all.length ? (stone.length ? stone : all).sort((a, b) => b.area - a.area)[0].list : roof;
  return { main: main.map((p) => p.i), roof: roof.map((p) => p.i) };
}

// ---- the pictures, one set for each material ----
let loader = null;                      // fn(id) -> Promise<{ ok, sizeMm?, colour, normal?, arm?, message? }>; pictures are image bitmaps
const sets = new Map(), claims = new Map(), heard = new Set();
let sweeping = false;
export function setMaterialLoader(fn) { loader = fn; }
export function onPictures(fn) { heard.add(fn); return () => heard.delete(fn); }
export const picturesHeld = () => [...sets.keys()];
// resolves when nothing is being fetched (a recording waits for this, so the pictures do not change in the middle of it)
export const picturesSettled = () => Promise.all([...sets.values()].map((s) => s.done)).then(() => {});
// Forgets a set that failed, so that the next drawing asks again.
export function forgetFailed() { for (const [id, set] of sets) if (set.state === 'failed') sets.delete(id); }
// `channel` (one drawing: the things, or the ground, of one view) now uses these materials. Sets nothing claims are let go, after every
// drawing of this change has had its say.
export function claimPictures(channel, ids) {
  if (ids.size) claims.set(channel, ids); else if (!claims.delete(channel)) return;
  if (sweeping) return;
  sweeping = true;
  queueMicrotask(() => {
    sweeping = false;
    const used = new Set([...claims.values()].flatMap((s) => [...s]));
    for (const [id, set] of sets) if (!used.has(id)) { sets.delete(id); set.free(); }
  });
}

export function pictureSet(THREE, id) {
  let set = sets.get(id);
  if (set) return set;
  const blank = (bytes) => { const t = new THREE.DataTexture(new Uint8Array(bytes), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };
  const own = [blank([128, 128, 128, 255]), blank([128, 128, 255, 255]), blank([255, 255, 0, 255])];
  set = {
    state: 'loading',
    uniforms: {
      uPhColour: { value: own[0] }, uPhNormal: { value: own[1] }, uPhArm: { value: own[2] },
      uPhSize: { value: new THREE.Vector2(2, 2) }, uPhReady: { value: 0 }, uPhHasNormal: { value: 0 }, uPhHasArm: { value: 0 },
    },
    free() { this.gone = true; for (const t of own) t.dispose(); },
    done: null,
  };
  sets.set(id, set);
  const picture = (image, colour) => {
    const t = new THREE.Texture(image);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.flipY = false;   // the page hands the picture in already turned the right way up
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    own.push(t);
    return t;
  };
  set.done = (async () => {
    let got;
    try { got = loader ? await loader(id) : { ok: false }; } catch { got = { ok: false }; }
    if (set.gone) return;
    set.state = got?.ok ? 'ready' : 'failed';
    if (got?.ok) {
      const u = set.uniforms, [w, h = w] = got.sizeMm ?? [];
      if (w > 0 && h > 0) u.uPhSize.value.set(w / 1000, h / 1000);
      u.uPhColour.value = picture(got.colour, true);
      if (got.normal) { u.uPhNormal.value = picture(got.normal); u.uPhHasNormal.value = 1; }
      if (got.arm) { u.uPhArm.value = picture(got.arm); u.uPhHasArm.value = 1; }
      u.uPhReady.value = 1;
    }
    for (const fn of heard) fn({ id, ok: !!got?.ok, message: got?.message ?? '' });
  })();
  return set;
}

// ---- the addition to a material ----
const VERTEX = 'varying vec3 vPhPos;\nvarying vec3 vPhN;\n';
const VERTEX_MAIN = /* glsl */`
{
  vec4 phP = vec4(transformed, 1.0); vec3 phNn = objectNormal;
  #ifdef USE_INSTANCING
    phP = instanceMatrix * phP; phNn = mat3(instanceMatrix) * phNn;
  #endif
  vec3 phS = vec3(dot(modelMatrix[0].xyz, modelMatrix[0].xyz), dot(modelMatrix[1].xyz, modelMatrix[1].xyz), dot(modelMatrix[2].xyz, modelMatrix[2].xyz));
  vPhPos = (modelMatrix * phP).xyz;
  vPhN = normalize(mat3(modelMatrix) * (phNn / max(phS, vec3(1e-8))));
}
`;
const FRAGMENT = /* glsl */`
uniform sampler2D uPhColour, uPhNormal, uPhArm;
uniform vec2 uPhSize;
uniform vec3 uPhOrigin;
uniform float uPhReady, uPhHasNormal, uPhHasArm, uPhGround, uPhRound;
varying vec3 vPhPos;
varying vec3 vPhN;
`;
// after all the plain colouring (and before rain and snow, which are laid on top of it)
const FRAGMENT_COLOUR = /* glsl */`
vec3 phDx = dFdx(vPhPos), phDy = dFdy(vPhPos);
vec3 phF = normalize(cross(phDx, phDy)), phN = normalize(vPhN);
if (dot(phN, phF) < 0.0) phN = -phN;
if (dot(phN, phF) > 0.99) phF = phN;   // a flat face: its own exact direction
vec3 phT = vec3(1.0, 0.0, 0.0), phB = vec3(0.0, 0.0, -1.0), phQ = vPhPos - uPhOrigin;
if (uPhGround < 0.5 && abs(phF.y) < 0.999) { phT = normalize(cross(vec3(0.0, 1.0, 0.0), phF)); phB = cross(phF, phT); }
vec2 phUv = vec2(dot(phQ, phT), dot(phQ, phB));
if (uPhRound > 0.5 && abs(phF.y) < 0.75) {
  float ang = atan(phQ.x, phQ.z);
  phT = vec3(cos(ang), 0.0, -sin(ang)); phB = vec3(0.0, 1.0, 0.0);
  phUv = vec2(ang * length(phQ.xz), phQ.y);
}
phUv /= uPhSize;
vec2 phGx = vec2(dot(phDx, phT), dot(phDx, phB)) / uPhSize, phGy = vec2(dot(phDy, phT), dot(phDy, phB)) / uPhSize;
vec3 phArm = textureGrad(uPhArm, phUv, phGx, phGy).rgb;
diffuseColor.rgb = mix(diffuseColor.rgb, textureGrad(uPhColour, phUv, phGx, phGy).rgb, uPhReady);
`;
const FRAGMENT_LIGHT = /* glsl */`
if (uPhReady > 0.5) {
  if (uPhHasArm > 0.5) { roughnessFactor = phArm.g; metalnessFactor = phArm.b; }
  vec3 phBend = uPhHasNormal > 0.5 ? textureGrad(uPhNormal, phUv, phGx, phGy).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
  vec3 phAlong = normalize(phT - phN * dot(phT, phN));
  normal = normalize(mat3(viewMatrix) * (phAlong * phBend.x + cross(phN, phAlong) * phBend.y + phN * phBend.z));
}
`;

// how: { ground: true for the lie of the land, round: true for a cylinder, origin: [x, y, z] the pictures are counted from }
export function dressWithPictures(THREE, material, set, { ground = false, round = false, origin = [0, 0, 0] } = {}) {
  const before = material.onBeforeCompile;
  const key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey() : String(before);
  const uniforms = { ...set.uniforms, uPhGround: { value: ground ? 1 : 0 }, uPhRound: { value: round ? 1 : 0 }, uPhOrigin: { value: new THREE.Vector3(...origin) } };
  material.userData.pictures = uniforms;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = (VERTEX + shader.vertexShader).replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = (FRAGMENT + shader.fragmentShader)
      .replace('#include <alphamap_fragment>', `${FRAGMENT_COLOUR}\n#include <alphamap_fragment>`)
      .replace('#include <emissivemap_fragment>', `${FRAGMENT_LIGHT}\n#include <emissivemap_fragment>`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(1.0, phArm.r, uPhReady * uPhHasArm);');
  };
  material.customProgramCacheKey = () => `pictures|${key}`;
  return material;
}

// ---- used by worlddraw.mjs ----
// The two material names of a saved item, or null.
export function picturesOf(item) {
  const main = textureId(item?.texture), roof = textureId(item?.roofTexture);
  return main || roof ? { ...(main ? { main } : {}), ...(roof ? { roof } : {}) } : null;
}
// Area of a mesh's triangles, stretched as the object is.
export function areaOf(geometry, scale = { x: 1, y: 1, z: 1 }) {
  const p = geometry.attributes.position.array, ix = geometry.index?.array, n = ix ? ix.length : p.length / 3;
  let sum = 0;
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (ix ? ix[t + k] : t + k) * 3);
    const u = [(p[b] - p[a]) * scale.x, (p[b + 1] - p[a + 1]) * scale.y, (p[b + 2] - p[a + 2]) * scale.z];
    const v = [(p[c] - p[a]) * scale.x, (p[c + 1] - p[a + 1]) * scale.y, (p[c + 2] - p[a + 2]) * scale.z];
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
}
// A loaded building is one mesh: its walls first and its upward faces second, as two groups, so each can take its own material.
const split = new WeakMap();
export function wallsAndRoof(THREE, geometry) {
  let made = split.get(geometry);
  if (made) return made;
  const p = geometry.attributes.position.array, ix = geometry.index.array, walls = [], roof = [];
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    (n[1] > 0.5 * Math.hypot(...n) ? roof : walls).push(ix[t], ix[t + 1], ix[t + 2]);
  }
  made = new THREE.BufferGeometry();
  made.setAttribute('position', geometry.attributes.position);
  made.setAttribute('normal', geometry.attributes.normal);
  made.setIndex([...walls, ...roof]);
  made.addGroup(0, walls.length, 0);
  made.addGroup(walls.length, roof.length, 1);
  made.boundingSphere = geometry.boundingSphere;
  split.set(geometry, made);
  return made;
}
// hides what grows on a surface once its pictures are drawn, and shows it until then (a tick: run before each drawing)
export function hideWhenDrawn(object, set) {
  const was = object.userData.tick;
  const tick = (time, env) => { was?.(time, env); object.visible = set.uniforms.uPhReady.value === 0; };
  tick.still = was ? !!was.still : true;
  object.userData.tick = tick;
  object.visible = set.uniforms.uPhReady.value === 0;
}
