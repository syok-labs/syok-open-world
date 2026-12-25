// What things are made of. THREE is handed in, as in worlddraw.mjs; nothing here touches the page.
//   SurfaceSpec = { colour:'#rrggbb', roughness?, metalness?, kind?: string, emissive?: '#rrggbb', glow?: 0..5,
//                   opacity?: 0..1, texture?: string, weather?: 0..1, doubleSide?: boolean }
//   ctx = { level, style, wear, vertexColors, instanced, sway }
// A surface registered for spec.kind makes the material instead of the basic one, above level 'plain' only:
//   registerSurface(kind, (THREE, spec, ctx) => ({ material, tick?(time, env) }) or null for the basic one)
//   env = { wind: -1..1, sunDir: [x,y,z], sunColour: [r,g,b], level }. A tick never reads a clock: everything moving follows `time`.
// Each call of a factory returns a material of its own (the page disposes it when the world is drawn again).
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

export function surfaceMaterial(THREE, spec, ctx = {}) {
  const special = ctx.level && ctx.level !== 'plain' && spec.kind ? factories.get(spec.kind) : null;
  const made = special?.(THREE, spec, ctx);
  if (made) return made;
  return { material: new THREE.MeshStandardMaterial({
    color: spec.colour, side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    ...(spec.roughness === undefined ? {} : { roughness: spec.roughness }), ...(spec.metalness === undefined ? {} : { metalness: spec.metalness }),
    ...(ctx.vertexColors ? { vertexColors: true } : {}),
    ...(spec.emissive ? { emissive: spec.emissive, emissiveIntensity: spec.glow ?? 1 } : {}),
    ...(spec.opacity < 1 ? { transparent: true, opacity: spec.opacity } : {}),
  }) };
}

// The shape of one plain part (a scene mesh of type box, cylinder, cone, sphere or plane) at this level; null = the usual unit shape.
// A geometry given here is in the same unit space as the usual one (within -0.5..0.5, stretched by part.size when drawn). It is kept and owned by
// whoever makes it: the drawing code never disposes it, so hand the same object back for the same shape.
export function partGeometry(THREE, part, ctx) {
  return null;
}

// What a plain part is made of.
export function partSurface(part, ctx) {
  return {
    colour: part.colour,
    ...(part.material ? { roughness: part.material.roughness, metalness: part.material.metalness } : {}),
    ...(part.type === 'plane' ? { doubleSide: true } : {}),
  };
}
