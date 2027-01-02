// "Photo picture": copies what the page is drawing into plain objects the path tracer understands. The page's own materials are
// shaders the path tracer cannot run, so each one is read as data and rebuilt as an ordinary material with ordinary pictures.
// Everything here runs inside one drawing of the page (pipe.grab), while the Look's sky, ground and lamps are in the scene, and
// nothing of the page is changed. T is the bundle in site/vendor/pathtracer (its own copy of three.js classes).
import { boxUv, bumpToNormal, rippleNormals, posed, flipWinding, groundTones, groundColours, groundGrey, paintOf, PAINT, GROUND_METRES, wetSnow, waterColour, WATER, windowShine, triangleLimit, MAX_DRAWN } from './src/photopic.mjs';
import { frontSolid } from './src/frontsolid.mjs';
import { linear, GROUND_LOOK } from './src/groundshapes.mjs';
import { copySky } from './photo-sky.js';

const TEXTURE_LIMIT = 1024, GROUND_PIXELS = 1024;
const SKIP = new Set(['finish-sky', 'sky-photo', 'sky-photo-shadows']);   // the sky is read by photo-sky.js
const GROUNDISH = /look-ground|weather-ground|look-patch/;
const FRONT_NEAR = 60;   // metres from the camera within which a building front gets its openings cut into the wall

const keyOf = (material) => material.customProgramCacheKey?.() ?? '';
const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

// Every visible mesh and light that belongs in a picture, and the kinds of thing that have to be left out. Helpers (outlines,
// camera glyphs, rings, labels) and everything under them are not part of the world.
export function gather(scene, camera, { falls = null } = {}) {
  const meshes = [], lights = [], leftOut = new Set(), splats = !!scene.userData.splatShown?.();
  const visit = (o) => {
    if (!o.visible || o.userData.helper) return;
    if (o.isLight) { if (o.intensity > 0) lights.push(o); }
    else if (o.isMesh && !SKIP.has(o.name) && o.layers.test(camera.layers)) {
      if (o.name === 'weather') leftOut.add(falls === 'snow' ? 'snow' : 'rain');
      else if (o.name === 'effects') leftOut.add('effects');
      else if (o.isBatchedMesh) leftOut.add('shader');
      else meshes.push(o);
    }
    for (const child of o.children) visit(child);
  };
  visit(scene);
  if (splats) leftOut.add('splats');
  if (scene.fog) leftOut.add('haze');
  return { meshes, lights, leftOut };
}

// ---- the fronts of the map's buildings ----
// Their windows and shops are painted by the page's own shader, which the path tracer cannot run, so each building is made again as ordinary shapes
// (src/frontsolid.mjs). All of one surface becomes one object.

const trianglesOf = (pieces) => pieces.reduce((n, p) => n + p.indices.length / 3, 0);
const freeWalls = (material) => material?.userData.pictures?.uPhReady?.value > 0.5;

// What a building's front looks like here and now: which of its plain boxes are hidden behind real parts, and which materials its walls and roof have.
function frontOf(o, near) {
  const front = o.userData.front, [walls, roof] = Array.isArray(o.material) ? o.material : [o.material];
  const { uFrontData, uFrontNear } = walls.userData.fronts.uniforms, ref = o.geometry.attributes.frontRef;
  const place = Math.round(uFrontData.value.image.data[(ref.getX(0) + 4) * 4 + 3]), hidden = uFrontNear.value.image.data[place] ?? 0;
  return frontSolid(front, { near, hidden, own: freeWalls(walls), ownRoof: freeWalls(roof) });
}

// Map(mesh -> pieces) for the meshes that are building fronts. Every building is made far off first; then the ones near the camera are made again
// with their openings, nearest first, for as long as the picture still holds them: a town that fitted before still fits.
export function solidFronts(meshes, camera, limits = {}) {
  const solid = new Map(), near = [], eye = camera.matrixWorld.elements, most = limits.memory > 0 && limits.memory <= 4 ? MAX_DRAWN / 2 : MAX_DRAWN;
  for (const o of meshes) {
    if (!o.userData.front || !(Array.isArray(o.material) ? o.material[0] : o.material)?.userData.fronts) continue;
    solid.set(o, frontOf(o, false));
    o.geometry.boundingBox || o.geometry.computeBoundingBox();
    const { min, max } = o.geometry.boundingBox, m = o.matrixWorld.elements;
    const far = Math.hypot(...[0, 1, 2].map((k) => { const at = eye[12 + k] - m[12 + k]; return Math.max(min.getComponent(k) - at, 0, at - max.getComponent(k)); }));
    if (far <= FRONT_NEAR) near.push([far, o]);
  }
  let { stored, drawn } = countTriangles(meshes, solid);
  for (const [, o] of near.sort((a, b) => a[0] - b[0])) {
    const pieces = frontOf(o, true), more = trianglesOf(pieces) - trianglesOf(solid.get(o));
    if (stored + more > triangleLimit(limits) || drawn + more > most) break;
    solid.set(o, pieces); stored += more; drawn += more;
  }
  return solid;
}

// Triangles kept once for each shape (memory) and counted once for each copy of it (work). solid: the fronts' own shapes, which are copied instead.
export function countTriangles(meshes, solid = null) {
  const seen = new Set();
  let stored = 0, drawn = 0;
  for (const o of meshes) {
    const pieces = solid?.get(o);
    if (pieces) { const n = trianglesOf(pieces); stored += n; drawn += n; continue; }
    const g = o.geometry, position = g?.attributes.position;
    if (!position) continue;
    const corners = g.index ? g.index.count : position.count;
    const triangles = Math.min(corners, g.drawRange.count) / 3;
    drawn += triangles * (o.isInstancedMesh ? o.count : 1);
    if (!seen.has(g)) { seen.add(g); stored += triangles; }
  }
  return { stored: Math.round(stored), drawn: Math.round(drawn) };
}

// ---- pictures ----

function makeKit(T, { wet, snow }) {
  const made = [], cache = new Map();
  const keep = (x) => { made.push(x); return x; };
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

  function dataTexture(data, width, height, { srgb = false, repeat = true } = {}) {
    const t = keep(new T.DataTexture(data, width, height, T.RGBAFormat));
    t.wrapS = t.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping;
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.magFilter = t.minFilter = T.LinearFilter; t.needsUpdate = true;
    return t;
  }

  // A texture of the page as a texture of ours, at most TEXTURE_LIMIT wide or high (they all share pages of the largest size).
  function texture(source, srgb, repeat = false) {
    const image = source?.image;
    if (!image) return null;
    return once(`t:${source.uuid}:${source.version}:${srgb}:${repeat}`, () => {
      let t;
      if (image.data) {
        if (!(image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray) || image.data.length !== image.width * image.height * 4) return null;
        t = new T.DataTexture(new Uint8Array(image.data), image.width, image.height, T.RGBAFormat);
      } else {
        if (!image.width || !image.height) return null;
        let picture = image;
        if (Math.max(image.width, image.height) > TEXTURE_LIMIT) {
          const by = TEXTURE_LIMIT / Math.max(image.width, image.height), canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * by)); canvas.height = Math.max(1, Math.round(image.height * by));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          picture = canvas;
        }
        t = new T.Texture(picture);
      }
      keep(t);
      const wrap = (w) => (repeat || w === 1000 ? T.RepeatWrapping : w === 1002 ? T.MirroredRepeatWrapping : T.ClampToEdgeWrapping);
      t.wrapS = wrap(source.wrapS); t.wrapT = wrap(source.wrapT); t.flipY = source.flipY; t.channel = source.channel;
      t.repeat.copy(source.repeat); t.offset.copy(source.offset); t.center.copy(source.center); t.rotation = source.rotation;
      t.magFilter = t.minFilter = T.LinearFilter; t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true;
      return t;
    });
  }

  const bump = (source, strength, tile) => once(`n:${source.uuid}:${strength}`, () => {
    const { data, width, height } = source.image;
    return dataTexture(bumpToNormal(data, width, height, strength, tile), width, height);
  });
  const ripple = () => once('ripple', () => dataTexture(rippleNormals(256), 256, 256));
  const tones = () => once('tones', () => groundTones(GROUND_PIXELS));
  const tint = (colour) => wetSnow(colour, wet, snow);

  // the ground's small bumps, one picture for every ground
  const groundBumps = () => once('gn', () => {
    const t = tones(), n = GROUND_PIXELS, bytes = new Uint8Array(n * n * 4);
    for (let i = 0; i < t.length; i++) bytes[i * 4] = Math.round(t[i] * 255);
    return dataTexture(bumpToNormal(bytes, n, n, 0.05, [GROUND_METRES, GROUND_METRES]), n, n);
  });
  const groundPicture = (paint) => once(`g:${paint}`, () => {
    const data = groundColours(tones(), GROUND_PIXELS, { dark: tint(PAINT[paint].dark), light: tint(PAINT[paint].light) });
    return dataTexture(data, GROUND_PIXELS, GROUND_PIXELS, { srgb: true });
  });
  const grey = (joints) => once(`grey:${joints}`, () => {
    const g = groundGrey(tones(), GROUND_PIXELS), n = GROUND_PIXELS;
    if (joints) {   // paving slabs of 1.2 m
      for (let k = 0; k < 30; k++) {
        const at = Math.round(k * n / 30);
        for (let i = 0; i < n; i++) for (const p of [(at * n + i) * 4, (i * n + at) * 4]) g.data[p] = g.data[p + 1] = g.data[p + 2] = Math.round(g.data[p] * 0.75);
      }
    }
    return { map: dataTexture(g.data, n, n, { srgb: true }), gain: g.gain };
  });

  // a patterned surface's brick joints are a different colour from the bricks: baked into the colour picture for each colour
  const mortar = (colour, pattern, joint) => once(`m:${pattern.uuid}:${colour.getHexString()}`, () => {
    const { width, height, data } = pattern.image, mask = joint.image.data, out = new Uint8Array(width * height * 4);
    const decode = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const encode = (v) => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    const own = [colour.r, colour.g, colour.b], between = [0.36, 0.34, 0.31];
    for (let i = 0; i < width * height; i++) {
      const b = mask[i * 4 + 2] / 255;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = encode(decode(data[i * 4 + c]) * (own[c] * (1 - b) + between[c] * b));
      out[i * 4 + 3] = 255;
    }
    return dataTexture(out, width, height, { srgb: true });
  });

  return { made, keep, once, texture, bump, ripple, groundBumps, groundPicture, grey, mortar, tint, wet, snow };
}

// ---- materials ----

// One material of the page on one object, as { M: ours, uv: how to lay pictures on by position, colours: per-corner colours
// to use instead, leaf: true for a tree's leaves }, or null when it draws nothing of its own.
function material(T, kit, m, o, leftOut) {
  if (!m || m.visible === false || m.colorWrite === false || m.isShadowMaterial) return null;
  if (m.isShaderMaterial) { if (m.blending !== 2) leftOut.add(leftOut.has('splats') ? 'splats' : 'shader'); return null; }
  if (m.transparent && m.opacity < 0.05) return null;
  const key = keyOf(m), surface = m.userData.surface, water = /water-(pond|sea|fountain|jet)-/.exec(key), pictures = m.userData.pictures;
  const M = kit.keep(m.isMeshPhysicalMaterial ? new T.MeshPhysicalMaterial() : new T.MeshStandardMaterial());
  if (m.color) M.color.setRGB(m.color.r, m.color.g, m.color.b);
  M.roughness = m.roughness ?? 0.95; M.metalness = m.metalness ?? 0; M.side = m.side; M.vertexColors = !!m.vertexColors;
  M.opacity = m.opacity; M.transparent = m.transparent; M.alphaTest = m.alphaTest;
  if (m.emissive) { M.emissive.setRGB(m.emissive.r, m.emissive.g, m.emissive.b); M.emissiveIntensity = m.emissiveIntensity; }
  if (m.isMeshBasicMaterial) { M.emissive.setRGB(m.color.r, m.color.g, m.color.b); M.emissiveIntensity = 1; M.color.setRGB(0, 0, 0); }
  M.map = m.isMeshBasicMaterial ? null : kit.texture(m.map, true);
  M.emissiveMap = m.isMeshBasicMaterial ? kit.texture(m.map, true) : kit.texture(m.emissiveMap, true);
  M.normalMap = kit.texture(m.normalMap, false); if (m.normalScale) M.normalScale.set(m.normalScale.x, m.normalScale.y);
  M.roughnessMap = kit.texture(m.roughnessMap, false); M.metalnessMap = kit.texture(m.metalnessMap, false);
  if (M.isMeshPhysicalMaterial) for (const k of ['transmission', 'thickness', 'ior', 'clearcoat', 'clearcoatRoughness', 'sheen', 'specularIntensity', 'iridescence']) if (m[k] !== undefined) M[k] = m[k];
  const result = { M, uv: null, colours: null, leaf: false, casts: false };
  if (o.userData.frontPart) kitPart(M, m, o, result);

  if (o.userData.frontPart) return result;
  if (pictures?.uPhReady?.value > 0.5 && pictures.uPhColour.value) {   // a free material with photographed pictures
    M.map = kit.texture(pictures.uPhColour.value, true, true); M.color.setRGB(1, 1, 1); M.vertexColors = false;
    if (pictures.uPhHasNormal.value > 0.5) M.normalMap = kit.texture(pictures.uPhNormal.value, false, true);
    if (pictures.uPhHasArm.value > 0.5) { M.roughnessMap = M.metalnessMap = kit.texture(pictures.uPhArm.value, false, true); M.roughness = M.metalness = 1; }
    const size = pictures.uPhSize.value;
    result.uv = { tile: [size.x, size.y], round: pictures.uPhRound.value > 0.5, world: true };
  } else if (surface) {
    const u = surface.uniforms, size = u.uSize.value, offset = u.uOffset.value, tile = u.uTile.value;
    if (surface.pattern) {
      const colours = u.uColourMap.value, data = u.uDataMap.value;
      if (u.uJoint?.value > 0 && colours.image?.data && data.image?.data) { M.map = kit.mortar(m.color, colours, data); M.color.setRGB(1, 1, 1); }
      else M.map = kit.texture(colours, true, true);
      M.roughnessMap = kit.texture(data, false, true);
      if (data.image?.data) M.normalMap = kit.bump(data, u.uBump.value, [tile.x, tile.y]);
      result.uv = { tile: [tile.x, tile.y], size: [size.x, size.y, size.z], offset: [offset.x, offset.y, offset.z], round: u.uRound.value > 0.5, grain: u.uGrain.value > 0.5 };
    }
    if (u.uLit?.value > 0.5) M.emissiveIntensity *= windowShine([offset.x, offset.y, offset.z], [size.x, size.y, size.z], u.uSeed.value);
  } else if (water) {
    const flavour = water[1];
    M.color.setRGB(1, 1, 1); M.vertexColors = true; M.roughness = WATER[flavour].roughness; M.metalness = 0; M.map = null;
    if (flavour !== 'jet') { M.normalMap = kit.ripple(); M.normalScale.set(0.3, 0.3); result.uv = { tile: [5, 5], world: true }; }
    result.colours = (corners, count) => {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) out.set(waterColour(flavour, corners.uv ? corners.uv[i * 2 + 1] : 0.5), i * 3);
      return out;
    };
  } else if (GROUNDISH.test(key)) {
    ground(T, kit, result, m, o, key);
  } else if (key.startsWith('tree-leaf') || key.startsWith('tree-petal')) {
    // the page lets sunlight through leaves; the path tracer does not, so they are lifted by about that much
    result.leaf = true;
    M.color.setRGB(M.color.r * 1.35, M.color.g * 1.32, M.color.b * 1.1);
  }
  if (o.name === 'aerial-photo') result.lift = 0.012;   // it lies exactly on the ground, which only the page's depth offset can tell apart
  return result;
}

// A real part on a building front (src/frontrig.mjs). The fourth byte of its colours is how metallic and how rough it is, not how see-through.
function kitPart(M, m, o, result) {
  const colour = o.geometry.attributes.color, part = o.userData.frontPart;
  if (part === 'glass') return;   // see-through, as its own material says
  result.casts = true;            // the page spares itself their shadows; a photo picture draws them
  let metal = 0, rough = 0;
  const mean = [0, 0, 0];
  for (let i = 0; i < colour.count; i++) {
    const byte = colour.array[i * 4 + 3];
    metal += (byte >> 4) / 15 / colour.count; rough += (byte & 15) / 15 / colour.count;
    mean[0] += colour.getX(i) / colour.count; mean[1] += colour.getY(i) / colour.count; mean[2] += colour.getZ(i) / colour.count;
  }
  if (part === 'glow') {   // a lamp: it shines with its own colour and takes no light
    M.emissive.setRGB(mean[0] * m.color.r, mean[1] * m.color.g, mean[2] * m.color.b); M.emissiveIntensity = 1; M.color.setRGB(0, 0, 0); M.vertexColors = false;
    return;
  }
  M.roughness = Math.max(0.08, rough); M.metalness = metal;
  result.colours = (corners) => corners.color;
}

function ground(T, kit, result, m, o, key) {
  const M = result.M, patch = key.includes('look-patch');
  M.roughness = 0.95 - 0.5 * kit.wet; M.metalness = 0; M.normalMap = kit.groundBumps(); M.map = null;
  result.uv = { tile: [GROUND_METRES, GROUND_METRES], world: true, flat: true };
  const own = o.geometry.attributes.color;
  if (patch) {
    const { map, gain } = kit.grey(key.includes('look-patch-j'));
    const [r, g, b] = kit.tint([M.color.r, M.color.g, M.color.b]);
    M.map = map; M.color.setRGB(r * gain, g * gain, b * gain); M.normalScale.set(0.3, 0.3);
    return;
  }
  // which paints does this ground have?
  const paints = new Set();
  if (m.vertexColors && own) for (let i = 0; i < own.count && paints.size < 2; i++) paints.add(paintOf(own.getX(i), own.getY(i), own.getZ(i)));
  else paints.add(paintOf(M.color.r, M.color.g, M.color.b));
  if (paints.size === 1) {
    const [paint] = paints;
    M.map = kit.groundPicture(paint); M.color.setRGB(1, 1, 1); M.vertexColors = false; M.normalScale.setScalar(GROUND_LOOK[paint].bump);
  } else {
    const { map, gain } = kit.grey(false);
    M.map = map; M.color.setRGB(1, 1, 1); M.vertexColors = true;
    result.colours = (corners, count) => {
      const out = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const mean = kit.tint(PAINT[paintOf(corners.color[i * 3], corners.color[i * 3 + 1], corners.color[i * 3 + 2])].mean);
        for (let c = 0; c < 3; c++) out[i * 3 + c] = mean[c] * gain;
      }
      return out;
    };
  }
}

// ---- shapes ----

const read = (attribute) => {
  const size = attribute.itemSize, out = new Float32Array(attribute.count * size), get = [attribute.getX, attribute.getY, attribute.getZ, attribute.getW];
  for (let i = 0; i < attribute.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = get[k].call(attribute, i);
  return { array: out, size };
};

// The corners of one shape as plain lists, { position: { array, size }, …, index }, for the part of it given by range.
function corners(source, range) {
  const out = {};
  for (const name of ['position', 'normal', 'uv', 'uv1', 'color', 'tangent']) if (source.attributes[name]) out[name] = read(source.attributes[name]);
  let index = source.index ? Uint32Array.from(source.index.array) : null;
  const total = index ? index.length : source.attributes.position.count;
  const start = Math.max(0, range.start), end = Math.min(total, start + range.count);
  if (index) index = index.slice(start, end);
  else if (start > 0 || end < total) for (const a of Object.values(out)) a.array = a.array.slice(start * a.size, end * a.size);
  return { lists: out, index };
}

// every triangle gets corners of its own (needed when pictures are laid on by the triangle's direction)
function unshare({ lists, index }) {
  if (!index) return { lists, index };
  for (const a of Object.values(lists)) {
    const out = new Float32Array(index.length * a.size);
    index.forEach((v, i) => { for (let k = 0; k < a.size; k++) out[i * a.size + k] = a.array[v * a.size + k]; });
    a.array = out;
  }
  return { lists, index: null };
}

// People, animals and morphing shapes: the pose as it is now.
function pose(T, o, shape) {
  const g = o.geometry, morphs = (g.morphAttributes.position ?? []).map((a) => read(a).array);
  const options = { morphs, influences: o.morphTargetInfluences ?? [], relative: g.morphTargetsRelative };
  if (o.isSkinnedMesh) {
    const { skeleton } = o;
    Object.assign(options, {
      skinIndex: read(g.attributes.skinIndex).array, skinWeight: read(g.attributes.skinWeight).array,
      matrices: skeleton.bones.map((bone, i) => new T.Matrix4().fromArray(bone.matrixWorld.elements).multiply(new T.Matrix4().fromArray(skeleton.boneInverses[i].elements)).elements),
      bind: o.bindMatrix.elements, bindInverse: o.bindMatrixInverse.elements,
    });
  }
  shape.lists.position.array = posed(shape.lists.position.array, options);
  delete shape.lists.normal; delete shape.lists.tangent;
}

function geometryFrom(T, kit, shape) {
  const g = kit.keep(new T.BufferGeometry());
  for (const [name, a] of Object.entries(shape.lists)) g.setAttribute(name, new T.BufferAttribute(a.array, a.size));
  if (shape.index) g.setIndex(new T.BufferAttribute(shape.index, 1));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

const det = (e) => e[0] * (e[5] * e[10] - e[6] * e[9]) - e[4] * (e[1] * e[10] - e[2] * e[9]) + e[8] * (e[1] * e[6] - e[2] * e[5]);

// One object with one material, as objects for the path tracer.
function build(T, kit, o, part, result) {
  const { M } = result, source = o.geometry, range = part;
  const world = new T.Matrix4().fromArray(o.matrixWorld.elements);
  const moves = o.isSkinnedMesh || !!(source.morphAttributes.position && o.morphTargetInfluences?.some((v) => v));
  const mirrored = !o.isInstancedMesh && det(world.elements) < 0;
  const own = !!(result.uv || result.colours || moves || mirrored || result.lift);
  const make = () => {
    let shape = corners(source, range);
    if (!M.vertexColors) delete shape.lists.color;
    if (moves) pose(T, o, shape);
    if (result.uv || mirrored) shape = unshare(shape);
    const count = shape.lists.position.array.length / 3;
    if (result.colours) {
      const plain = { uv: shape.lists.uv?.array, color: shape.lists.color?.array };
      if (plain.color && shape.lists.color.size === 4) plain.color = plain.color.filter((_, i) => i % 4 !== 3);
      shape.lists.color = { array: result.colours(plain, count), size: 3 };
    }
    if (result.leaf && shape.lists.color) shape.lists.color.array = shape.lists.color.array.map((v, i) => (shape.lists.color.size === 4 && i % 4 === 3 ? v : Math.min(0.9, v)));
    const g = geometryFrom(T, kit, shape);
    if (mirrored) {
      g.applyMatrix4(world);
      for (const a of Object.values(g.attributes)) flipWinding(a.array, a.itemSize);
    }
    if (result.uv) {
      const { tile, size = [1, 1, 1], offset = [0, 0, 0], round = false, grain = false } = result.uv;
      let positions = g.attributes.position.array, stretch = [1, 1, 1], settings = { size, offset };
      if (result.uv.world && !o.isInstancedMesh && !(round && M.map)) {
        if (!mirrored) { const w = g.clone().applyMatrix4(world); positions = w.attributes.position.array; w.dispose(); }
        settings = { size: [1, 1, 1], offset: [0, 0, 0] };
      } else if (!mirrored) {
        stretch = [0, 4, 8].map((c) => Math.hypot(world.elements[c], world.elements[c + 1], world.elements[c + 2]));
      }
      let uv;
      if (result.uv.flat) {
        uv = new Float32Array(positions.length / 3 * 2);
        for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = positions[i * 3] * stretch[0] / tile[0]; uv[i * 2 + 1] = positions[i * 3 + 2] * stretch[2] / tile[1]; }
      } else uv = boxUv(positions, { ...settings, stretch, tile, round: round && !result.uv.world, grain });
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    }
    if ((M.map || M.normalMap || M.roughnessMap) && !g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  };
  const geometry = own ? make() : kit.once(`s:${source.uuid}:${range.start}:${range.count}:${M.vertexColors}:${!!(M.map || M.normalMap || M.roughnessMap)}:${result.leaf}`, make);
  if (!geometry.attributes.position.count) return [];

  // things the page never lets cast a shadow, and clear glass, let the light by
  const casts = result.casts || !(o.castShadow === false && (o.userData.finishOnly || (M.transparent && M.opacity < 0.5)));
  const place = (mesh, matrix) => {
    mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); mesh.matrixWorldNeedsUpdate = true; mesh.visibleToShadowRays = casts;
    if (result.lift) mesh.matrix.elements[13] += result.lift;
    return mesh;
  };
  if (!o.isInstancedMesh) {
    if (Math.abs(det(world.elements)) < 1e-12) return [];
    return [place(new T.Mesh(geometry, M), mirrored ? new T.Matrix4() : world)];
  }

  // copies: flat ones are dropped, mirrored ones become objects of their own, and half of a tree's leaves let light through
  const matrices = o.instanceMatrix.array, colours = o.instanceColor?.array, groups = [[], []], singles = [];
  const one = new T.Matrix4();
  for (let i = 0; i < o.count; i++) {
    one.fromArray(matrices, i * 16);
    const d = det(one.elements) * det(world.elements);
    if (Math.abs(d) < 1e-12) continue;
    if (d < 0) singles.push(i); else groups[result.leaf && i % 2 ? 1 : 0].push(i);
  }
  const out = [];
  groups.forEach((list, n) => {
    if (!list.length) return;
    const mesh = new T.InstancedMesh(geometry, M, list.length);
    kit.made.push(mesh);
    const array = new Float32Array(list.length * 16), tints = colours ? new Float32Array(list.length * 3) : null;
    list.forEach((i, k) => { array.set(matrices.slice(i * 16, i * 16 + 16), k * 16); if (tints) tints.set(colours.slice(i * 3, i * 3 + 3), k * 3); });
    mesh.instanceMatrix = new T.InstancedBufferAttribute(array, 16);
    if (tints) mesh.instanceColor = new T.InstancedBufferAttribute(tints, 3);
    place(mesh, world);
    if (n === 1) mesh.visibleToShadowRays = false;
    out.push(mesh);
  });
  for (const i of singles) {
    const at = new T.Matrix4().multiplyMatrices(world, one.fromArray(matrices, i * 16));
    const g = kit.keep(geometry.clone().applyMatrix4(at));
    for (const a of Object.values(g.attributes)) flipWinding(a.array, a.itemSize);
    let paint = M;
    if (colours) { paint = kit.keep(M.clone()); paint.color.multiply(new T.Color(colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2])); }
    out.push(place(new T.Mesh(g, paint), new T.Matrix4()));
  }
  return out;
}

function lamp(T, light) {
  const at = (o) => new T.Vector3().setFromMatrixPosition(new T.Matrix4().fromArray(o.matrixWorld.elements));
  let l;
  if (light.isDirectionalLight) l = new T.DirectionalLight(0xffffff, light.intensity);
  else if (light.isSpotLight) l = new T.SpotLight(0xffffff, light.intensity, light.distance, light.angle, light.penumbra, light.decay);
  else if (light.isPointLight) l = new T.PointLight(0xffffff, light.intensity, light.distance, light.decay);
  else return [];
  l.color.setRGB(light.color.r, light.color.g, light.color.b);
  l.position.copy(at(light));
  if (!l.target) return [l];
  l.target.position.copy(at(light.target));
  return [l, l.target];
}

// The fronts of all the buildings as a few objects: one for each surface, and one for each free material on walls or roofs.
function buildFronts(T, kit, solid, leftOut) {
  const groups = new Map();
  let shared = null;
  for (const [o, pieces] of solid) {
    const [walls, roof] = Array.isArray(o.material) ? o.material : [o.material], world = o.matrixWorld.elements;
    shared = walls.userData.fronts.uniforms;
    const night = shared.uFrontNight.value;
    for (const piece of pieces) {
      const surface = piece.surface === 'lit' && night <= 0.05 ? 'glass' : piece.surface;
      const free = piece.own ? material(T, kit, piece.own === 'roof' ? roof : walls, o, leftOut) : null;
      if (piece.own && !free) continue;
      const key = free ? `own:${free.M.map?.uuid}:${free.M.color.getHexString()}:${free.uv?.tile}` : surface;
      if (!groups.has(key)) groups.set(key, { surface, free, list: [] });
      groups.get(key).list.push({ piece, world });
    }
  }
  const out = [], night = shared?.uFrontNight.value ?? 0;
  for (const { surface, free, list } of groups.values()) {
    const corners = list.reduce((n, l) => n + l.piece.positions.length / 3, 0), indices = list.reduce((n, l) => n + l.piece.indices.length, 0);
    const position = new Float32Array(corners * 3), normal = new Float32Array(corners * 3), index = new Uint32Array(indices);
    const colour = list[0].piece.colours && !free ? new Float32Array(corners * 3) : null;
    let uv = list[0].piece.uvs ? new Float32Array(corners * 2) : null, at = 0, i = 0;
    for (const { piece, world } of list) {
      const e = world, n = piece.positions.length / 3;
      for (let k = 0; k < n; k++) {
        const [x, y, z] = piece.positions.subarray(k * 3, k * 3 + 3), [a, b, c] = piece.normals.subarray(k * 3, k * 3 + 3);
        for (let r = 0; r < 3; r++) { position[(at + k) * 3 + r] = e[r] * x + e[r + 4] * y + e[r + 8] * z + e[r + 12]; normal[(at + k) * 3 + r] = e[r] * a + e[r + 4] * b + e[r + 8] * c; }
      }
      if (colour) colour.set(piece.colours, at * 3);
      if (uv) uv.set(piece.uvs, at * 2);
      for (const v of piece.indices) index[i++] = v + at;
      at += n;
    }
    let shape = { lists: { position: { array: position, size: 3 }, normal: { array: normal, size: 3 } }, index };
    if (colour) shape.lists.color = { array: colour, size: 3 };
    let M;
    if (free) {   // a free material's pictures, laid on by position
      M = free.M;
      shape = unshare(shape);
      uv = boxUv(shape.lists.position.array, { tile: free.uv?.tile ?? [1, 1] });
    } else M = kit.keep(surface === 'glass' ? new T.MeshPhysicalMaterial() : new T.MeshStandardMaterial());
    if (uv) shape.lists.uv = { array: uv, size: 2 };
    if (!free) {
      M.metalness = 0; M.vertexColors = !!colour; M.side = 2;   // both sides, so that the sun does not get into a shop through its ceiling
      M.roughness = { wall: 0.9, inside: 1, frame: 0.6, sign: 0.45, glass: 0.05, lit: 0.6 }[surface];
      // a pane is dark and mirrors the sky and the street; nothing is seen through it, which also keeps the work quick
      if (surface === 'glass') { M.color.setRGB(0.012, 0.016, 0.02); M.ior = 1.9; }
      if (surface === 'lit') { M.color.setRGB(0.02, 0.018, 0.015); M.emissive.setRGB(1, 0.72, 0.42); M.emissiveIntensity = 0.6 * night; }
      if (surface === 'sign') {
        M.map = kit.texture(shared.uFrontSigns.value, true);
        if (night > 0.05) { M.emissiveMap = M.map; M.emissive.setRGB(1, 1, 1); M.emissiveIntensity = 0.9 * night; }
      }
    }
    const mesh = new T.Mesh(geometryFrom(T, kit, shape), M);
    mesh.name = `front-${free ? 'own' : surface}`;
    out.push(mesh);
  }
  return out;
}

// The whole copy. page: { THREE, scene, camera, renderer } of the page, mid-drawing. sky: the world's own sky settings (for rain
// and snow on the ground). Returns { scene, camera, exposure, tone, leftOut, groundPhoto, credits, dispose }.
export function copyScene(T, page, { falls = null, amount = 0, found = null } = {}) {
  const { THREE, scene, camera, renderer } = page;
  scene.updateMatrixWorld(true);
  const { meshes, lights, leftOut } = found ?? gather(scene, camera, { falls });
  const kit = makeKit(T, { wet: falls === 'rain' ? amount : 0, snow: falls === 'snow' ? amount : 0 });
  const out = new T.Scene(), credits = [];
  for (const light of lights) { const made = lamp(T, light); if (made.length) out.add(...made); }

  const solid = found?.solid ?? solidFronts(meshes, camera);
  const fronts = buildFronts(T, kit, solid, leftOut);
  if (fronts.length) out.add(...fronts);

  for (const o of meshes) {
    const g = o.geometry;
    if (!g?.attributes.position || solid.has(o)) continue;
    const draw = g.drawRange, whole = { start: draw.start, count: draw.count };
    const parts = Array.isArray(o.material) ? g.groups.map((group) => [o.material[group.materialIndex], group]) : [[o.material, whole]];
    for (const [m, range] of parts) {
      const result = material(T, kit, m, o, leftOut);
      if (!result) continue;
      const built = build(T, kit, o, { start: range.start, count: range.count }, result);
      if (built.length) out.add(...built);
    }
    if (o.name === 'aerial-photo') credits.push('aerial');
  }

  const sky = copySky(T, { THREE, scene, camera, renderer, lights }, kit);
  out.background = sky.background; out.environment = sky.environment;
  out.environmentIntensity = sky.intensity;
  out.environmentRotation.y = sky.turn; out.backgroundRotation.y = sky.backTurn;

  const eye = new T.PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far);
  eye.zoom = camera.zoom;
  new T.Matrix4().fromArray(camera.matrixWorld.elements).decompose(eye.position, eye.quaternion, eye.scale);
  eye.updateMatrixWorld(true); eye.updateProjectionMatrix();

  return {
    scene: out, camera: eye, tone: renderer.toneMapping, exposure: renderer.toneMappingExposure,
    leftOut, groundPhoto: sky.groundPhoto, aerial: credits.length > 0,
    dispose() { for (const x of kit.made) x.dispose?.(); out.clear(); },
  };
}
