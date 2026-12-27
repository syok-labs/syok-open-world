// A car that looks like a car: sloping bonnet, glass all round the cabin with pillars and a roof, round wheels with hubs, bumpers and lights.
// Pure, same rules as src/build-street.mjs. Length runs along x with the front at +x (as the plain car of src/kinds.mjs); the ground is y = 0.
// The same builder draws the car of the shelf and a vehicle of the cast (src/worlddraw.mjs).
import { COL, surf, paint, metal, body } from './buildsurfaces.mjs';

export const CAR_COLOURS = Object.freeze([COL.red, '#2f6fb0', COL.white]);
const GLASS = surf('#2b3f52', 'plaster', { roughness: 0.12, metalness: 0.1 });
const TYRE = surf('#1d1f22', 'plaster', { roughness: 0.95 });

// The closed shape whose side view is `side` ([x, y] points, anticlockwise seen from +z), from z = -hw to +hw.
function slab(part, side, hw) {
  for (let i = 1; i + 1 < side.length; i++) {
    part.tri([...side[0], hw], [...side[i], hw], [...side[i + 1], hw]);
    part.tri([...side[0], -hw], [...side[i + 1], -hw], [...side[i], -hw]);
  }
  side.forEach((a, i) => { const b = side[(i + 1) % side.length]; part.quad([...a, hw], [...a, -hw], [...b, -hw], [...b, hw]); });
}
// A wheel on an axle along z, its outer face toward `out` (+1 or -1).
function wheel(K, x, z, r, wide, out, seg) {
  const at = (i, radius, dz) => { const a = (i / seg) * Math.PI * 2; return [x + Math.cos(a) * radius, r + Math.sin(a) * radius, z + dz]; };
  const h = wide / 2, tyre = K.on(TYRE), hub = K.on(metal('#c4c8ce'));
  for (let i = 0; i < seg; i++) {
    tyre.quad(at(i, r, -h), at(i + 1, r, -h), at(i + 1, r, h), at(i, r, h));
    for (const s of [1, -1]) {
      const [p, q] = s > 0 ? [i, i + 1] : [i + 1, i];
      tyre.quad(at(p, r * 0.6, s * h), at(p, r, s * h), at(q, r, s * h), at(q, r * 0.6, s * h));
    }
    const [p, q] = out > 0 ? [i, i + 1] : [i + 1, i];
    hub.tri([x, r, z + out * h * 0.9], at(p, r * 0.6, out * h * 0.9), at(q, r * 0.6, out * h * 0.9));
  }
}

export function car(K, p, { item, best }) {
  const L = p.length, W = p.width, hl = L / 2, hw = W / 2;
  const skin = body(item, paint(CAR_COLOURS[Math.round(p.bodyColour ?? 0)] ?? CAR_COLOURS[0]));
  const trim = surf(COL.dark, 'plaster', { roughness: 0.7 });
  // the lower body: bumper height up to the bonnet, the window sills and the boot
  slab(K.on(skin), [[-hl * 0.97, 0.36], [hl * 0.97, 0.36], [hl, 0.74], [hl * 0.9, 0.88], [hl * 0.4, 1.02], [-hl * 0.86, 1.06], [-hl, 0.94]], hw * 0.94);
  // the cabin: glass that leans in toward the roof
  const zb = hw * 0.9, zt = hw * 0.76;
  const fb = [hl * 0.38, 1.02], ft = [hl * 0.1, 1.55], rt = [-hl * 0.55, 1.56], rb = [-hl * 0.8, 1.05];
  const at = (c, z) => [c[0], c[1], z];
  const glass = K.on(GLASS);
  glass.quad(at(fb, zb), at(fb, -zb), at(ft, -zt), at(ft, zt));                         // windscreen
  glass.quad(at(rb, -zb), at(rb, zb), at(rt, zt), at(rt, -zt));                         // rear window
  glass.quad(at(rb, zb), at(fb, zb), at(ft, zt), at(rt, zt));                           // side windows
  glass.quad(at(fb, -zb), at(rb, -zb), at(rt, -zt), at(ft, -zt));
  slab(K.on(skin), [[rt[0] - 0.03, 1.55], [ft[0] + 0.04, 1.53], [ft[0] - 0.08, 1.63], [rt[0] + 0.1, 1.65]], zt + 0.02);   // roof
  for (const s of [1, -1]) {
    const post = K.on(skin);
    post.beam(at(fb, s * zb), at(ft, s * zt), 0.07, 0.07).beam(at(rb, s * zb), at(rt, s * zt), 0.09, 0.09);
    const mid = -hl * 0.18; post.beam([mid, 1.04, s * zb * 1.004], [mid, 1.57, s * zt * 1.004], 0.06, 0.06);
    K.on(trim).box(-hl * 0.42, hl * 0.42, 0.36, 0.46, s * hw * 0.94 - 0.03, s * hw * 0.94 + 0.03);            // sill
    K.on(skin).box(hl * 0.3, hl * 0.3 + 0.14, 1.04, 1.16, s > 0 ? zb : -zb - 0.14, s > 0 ? zb + 0.14 : -zb);   // mirror
    K.on(surf('#fdf3c4', 'plaster', { roughness: 0.2 })).box(hl - 0.055, hl, 0.66, 0.78, s * hw * 0.62 - 0.14, s * hw * 0.62 + 0.14);   // headlight
    K.on(paint('#b3261e')).box(-hl, -hl + 0.055, 0.76, 0.9, s * hw * 0.66 - 0.12, s * hw * 0.66 + 0.12);   // tail light
    for (const x of [hl * 0.6, -hl * 0.6]) wheel(K, x, s * (hw - 0.09), 0.36, 0.24, s, best ? 24 : 14);
  }
  for (const [a, b] of [[hl - 0.13, hl], [-hl, -hl + 0.13]]) K.on(trim).box(a, b, 0.36, 0.56, -hw * 0.95, hw * 0.95);   // bumpers
}
