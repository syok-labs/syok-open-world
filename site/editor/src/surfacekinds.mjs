// The two special surfaces: glass you can see through, and things that glow. Listed in richkinds.mjs.
//   spec.kind 'glass'   see-through, reflects the sky; at 'best' it bends what is behind it a little (a thick pane).
//   spec.kind 'window'  a shiny dark pane with a wall behind it; with spec.glow it is lit after dark.
//   spec.kind 'glow'    bright in its own colour: spec.glow is how bright, spec.when 'dark' (the default) or 'always'; spec.lamp gives a real
//                       light to the ground under it at night.
import { registerSurface } from './surfaces.mjs';
import { dress, nightTick, skyTexture } from './surfacedraw.mjs';

const reflect = (THREE, material, amount) => { material.envMap = skyTexture(THREE); material.envMapIntensity = amount; return material; };
const dimmed = (material, amount) => (d) => { material.envMapIntensity = amount * (1 - 0.88 * d); };

registerSurface('glass', (THREE, spec, ctx) => {
  const common = { color: spec.colour, roughness: 0.04, metalness: 0, side: spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide };
  const material = ctx.level === 'best'
    ? new THREE.MeshPhysicalMaterial({ ...common, transmission: 0.96, thickness: 0.05, ior: 1.5 })
    : new THREE.MeshStandardMaterial({ ...common, transparent: true, opacity: 0.24, depthWrite: false });
  material.color.lerp(new THREE.Color(1, 1, 1), ctx.level === 'best' ? 0.45 : 0);
  const amount = ctx.level === 'best' ? 1 : 1.6;
  reflect(THREE, material, amount);
  return { material, tick: nightTick(dimmed(material, amount)) };
});

registerSurface('window', (THREE, spec, ctx) => {
  const lit = spec.glow > 0;
  const material = new THREE.MeshStandardMaterial({ color: spec.colour, roughness: 0.07, metalness: 0.55, ...(lit ? { emissive: spec.emissive ?? '#ffc977', emissiveIntensity: 0 } : {}) });
  material.color.multiplyScalar(0.48);
  reflect(THREE, material, 1.3);
  dress(THREE, material, { level: ctx.level, size: spec.size, offset: spec.offset, age: spec.age, seed: ctx.seed ?? 0, lit });
  const dim = dimmed(material, 1.3);
  return { material, tick: nightTick((d) => { dim(d); if (lit) material.emissiveIntensity = spec.glow * d; }) };
});

registerSurface('glow', (THREE, spec) => {
  const glow = spec.glow ?? 1, always = spec.when === 'always';
  const material = new THREE.MeshStandardMaterial({ color: spec.colour, roughness: spec.roughness ?? 0.35, metalness: 0, emissive: spec.emissive ?? spec.colour, emissiveIntensity: always ? glow : glow * 0.04 });
  if (spec.lamp) material.userData.lamp = spec.emissive ?? spec.colour;
  return always ? { material } : { material, tick: nightTick((d) => { material.emissiveIntensity = glow * Math.max(0.04, d); }) };
});
