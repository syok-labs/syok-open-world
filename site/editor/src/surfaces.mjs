// What things are made of. THREE is handed in, as in worlddraw.mjs; nothing here touches the page.
//   SurfaceSpec = { colour:'#rrggbb', roughness?, metalness?, kind?: string, emissive?: '#rrggbb', glow?: 0..5,
//                   opacity?: 0..1, texture?: string, weather?: 0..1, doubleSide?: boolean }
//   ctx = { level, style, wear, vertexColors, instanced, sway }
// Above level 'plain' the basic material also follows spec.texture (a name in surfacepatterns.mjs, laid out in real metres, no uvs needed) and
// spec.weather (0..1, how much of ctx.wear shows; 1 when a texture is named).
// A surface registered for spec.kind makes the material instead of the basic one, above level 'plain' only:
//   registerSurface(kind, (THREE, spec, ctx) => ({ material, tick?(time, env) }) or null for the basic one)
//   A factory may also return depthMaterial (its shadow, when it moves its points) and bounds(geometry) -> THREE.Sphere (how far it can move them).
//   env = { wind: -1..1, sunDir: [x,y,z], sunColour: [r,g,b], level }. A tick never reads a clock: everything moving follows `time`.
// Each call of a factory returns a material of its own (the page disposes it when the world is drawn again).
import { PATTERN_NAMES } from './surfacepatterns.mjs';
import { partShape } from './surfaceshapes.mjs';
import { ruleFor, wearAmounts, grassShade, SURFACES } from './surfacerules.mjs';
import { dress, nightTick, skyTexture } from './surfacedraw.mjs';

const factories = new Map();

// Returns a function that takes the registration back.
export function registerSurface(kind, factory) {
  const was = factories.get(kind);
  factories.set(kind, factory);
  return () => { if (was) factories.set(kind, was); else factories.delete(kind); };
}

// Takes every registration away and returns a function that puts them all back. For tests that need to say exactly what is plugged in.
export function resetSurfaces() {
  const was = new Map(factories);
  factories.clear();
  return () => { factories.clear(); for (const [kind, factory] of was) factories.set(kind, factory); };
}

// The names the build contract gave detailed shapes, whatever they are called here: 'tiles' is the roof-tile pattern, and a texture named
// 'glass' or 'glow' means the special surface of that kind.
const TEXTURE_ALIAS = { tiles: 'rooftile' }, KIND_OF_TEXTURE = { glass: 'glass', glow: 'glow' };
function named(spec) {
  const kind = spec.kind ?? KIND_OF_TEXTURE[spec.texture], texture = TEXTURE_ALIAS[spec.texture] ?? spec.texture;
  return kind === spec.kind && texture === spec.texture ? spec : { ...spec, ...(kind ? { kind } : {}), ...(texture ? { texture } : {}) };
}

export function surfaceMaterial(THREE, given, ctx = {}) {
  const spec = named(given);
  const special = ctx.level && ctx.level !== 'plain' && spec.kind ? factories.get(spec.kind) : null;
  const made = special?.(THREE, spec, ctx);
  if (made) return made;
  const material = new THREE.MeshStandardMaterial({
    color: spec.colour, side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    ...(spec.roughness === undefined ? {} : { roughness: spec.roughness }), ...(spec.metalness === undefined ? {} : { metalness: spec.metalness }),
    ...(ctx.vertexColors ? { vertexColors: true } : {}),
    ...(spec.emissive ? { emissive: spec.emissive, emissiveIntensity: spec.glow ?? 1 } : {}),
    ...(spec.opacity < 1 ? { transparent: true, opacity: spec.opacity } : {}),
  });
  if (!ctx.level || ctx.level === 'plain') return { material };
  const pattern = PATTERN_NAMES.includes(spec.texture) ? spec.texture : null;
  const weather = spec.weather ?? (pattern ? 1 : 0);
  if (!pattern && !(weather > 0) && !spec.age) return { material };
  const age = spec.age ?? scaled(wearAmounts(SURFACES[pattern] ?? SURFACES.plaster, ctx.wear), weather);
  // a mesh of a detailed shape comes with no size: its pattern is laid out from its own points, and nothing is drawn under a ledge
  dress(THREE, material, { pattern, level: ctx.level, size: spec.size ?? [1, 1, 1], offset: spec.offset ?? [0, 0, 0], round: spec.round, age, seed: ctx.seed ?? spec.seed ?? 0,
    top: spec.size ? null : -1e4 });
  if (!((spec.metalness ?? 0) > 0.3)) return { material };
  material.envMap = skyTexture(THREE); material.envMapIntensity = 1;
  return { material, tick: nightTick((d) => { material.envMapIntensity = 1 - 0.88 * d; }) };
}
const dimmed = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.32).toString(16).padStart(2, '0')).join('');   // a lamp of a traffic light that is off
const scaled = (age, k) => Object.fromEntries(Object.entries(age).map(([n, v]) => [n, v * k]));

// The shape of one plain part (a scene mesh of type box, cylinder, cone, sphere or plane) at this level; null = the usual unit shape.
// A geometry given here is in the same unit space as the usual one (within -0.5..0.5, stretched by part.size when drawn). It is kept and owned by
// whoever makes it: the drawing code never disposes it, so hand the same object back for the same shape.
const shapes = new WeakMap(), SHAPE_LIMIT = 3000;
export function partGeometry(THREE, part, ctx) {
  const level = ctx?.level;
  if (!level || level === 'plain' || !Array.isArray(part?.size)) return null;
  let kept = shapes.get(THREE);
  if (!kept) shapes.set(THREE, kept = new Map());
  const key = `${level}|${part.type}|${part.size.map((v) => Math.round(v * 1000)).join(',')}`;
  if (kept.has(key)) return kept.get(key);
  const made = partShape(part.type, part.size, level);
  let geometry = null;
  if (made) {
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(made.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(made.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(made.indices, 1));
    geometry.computeBoundingSphere();
  }
  if (kept.size >= SHAPE_LIMIT) { const first = kept.keys().next().value; kept.get(first)?.dispose(); kept.delete(first); }
  kept.set(key, geometry);
  return geometry;
}

// What a plain part is made of. A selected part keeps the flat selection colour, so it stands out. At 'plain' (or with no level) the answer is
// today's: the part's colour and, with a material picked, its roughness and metalness.
export function partSurface(part, ctx) {
  const basic = {
    colour: part.colour,
    ...(part.material ? { roughness: part.material.roughness, metalness: part.material.metalness } : {}),
    ...(part.type === 'plane' ? { doubleSide: true } : {}),
  };
  if (!ctx?.level || ctx.level === 'plain' || part.selected || !part.item) return basic;
  const rule = ruleFor({ kind: part.kind, type: part.type, colour: part.colour, material: part.material?.name });
  // where this part sits in its item, in metres and unturned: patterns and signs of age stay on the thing when it is moved or turned
  const { position: at, rotationY = 0 } = part.item, a = (rotationY * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  const d = [0, 1, 2].map((i) => part.position[i] - at[i]);
  const spec = {
    ...basic,
    ...(rule.is === 'grass' ? { colour: grassShade(part.colour) } : {}),
    roughness: part.material ? part.material.roughness : rule.roughness,
    metalness: part.material ? part.material.metalness : rule.metalness,
    size: [...part.size], offset: [d[0] * c - d[2] * sn, d[1], d[0] * sn + d[2] * c],
    round: part.type === 'cylinder' || part.type === 'cone',
  };
  if (rule.glass === 'see') return { ...spec, kind: 'glass' };
  const age = wearAmounts(rule, ctx.wear), glow = rule.glow;
  if (rule.glass === 'pane') return { ...spec, kind: 'window', age, ...(glow ? { glow: glow.strength, emissive: glow.colour } : {}) };
  if (glow) {
    // a traffic light shows one lamp at a time; which one is fixed by the item, so it is the same every time
    const signal = glow.role === 'signal', lit = !signal || ['#c0392b', '#e8c547', '#3f7d3a'].indexOf(part.colour) === (ctx.seed ?? 0) % 3;
    return { ...spec, kind: 'glow', emissive: glow.colour ?? part.colour, glow: lit ? glow.strength : glow.strength * 0.012, ...(lit ? {} : { colour: dimmed(part.colour) }), when: glow.when, ...(glow.role === 'lamp' ? { lamp: true } : {}) };
  }
  return { ...spec, ...(rule.texture ? { texture: rule.texture } : {}), age };
}

