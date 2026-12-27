// Animal stand-ins for the Templates catalogue: blocky figures made of the same primitive shapes as every other kind (src/kinds.mjs).
// Each one stands on the ground (y = 0), faces +z (the way a cast item with heading 0 looks) and is built at a real size in metres.
// Hidden kinds: kinds.mjs adds them to HIDDEN_KINDS, so no prompt and no picker count grows. No imports, no DOM, no random.
const part = (shape, size, offset, colour) => ({ shape, size, offset, colour });
const box = (w, h, d, x, y, z, c) => part('box', [w, h, d], [x, y, z], c);                 // y = CENTRE
const ball = (w, h, d, x, y, z, c) => part('sphere', [w, h, d], [x, y, z], c);             // an ellipsoid
const rod = (dia, h, x, y, z, c) => part('cylinder', [dia, h, dia], [x, y, z], c);
const spike = (w, h, d, x, y, z, c) => part('cone', [w, h, d], [x, y, z], c);
const BLACK = '#1c1a19', WHITE = '#f4f1ea', PINK = '#e8a0a8';

const pair = (make, x) => [make(-x), make(x)];
const lower = (by, parts) => parts.map((p) => ({ ...p, offset: [p.offset[0], p.offset[1] - by, p.offset[2]], ...(p.hinge ? { hinge: [p.hinge[0], p.hinge[1] - by, p.hinge[2]] } : {}) }));
// Parts that move while the animal walks its path (src/gait.mjs): `limb` names the leg, arm or wing and `joint` is where it swings from.
// A pair is named ...L (x below 0) and ...R. The marking changes nothing about how the animal looks at rest.
const limb = (name, [jx, jy, jz], ...parts) => parts.map((p) => {
  const side = Math.sign(p.offset[0]);
  return { ...p, limb: `${name}${side < 0 ? 'L' : 'R'}`, joint: [side * jx, jy, jz] };
});
const eyes = (x, y, z, size = 0.035, c = BLACK) => pair((sx) => ball(size, size, size, sx, y, z, c), x);
// Parts that hang loose and may sway (src/sway.mjs): `hinge` is where the part joins the body. A part off the middle line gets L or R and the
// hinge on its own side; 'tail2' hangs from the end of 'tail'. The marking changes nothing about how the animal looks at rest.
const loose = (name, [hx, hy, hz], ...parts) => parts.map((p) => {
  const side = Math.sign(p.offset[0]);
  return { ...p, loose: `${name}${side < 0 ? 'L' : side > 0 ? 'R' : ''}`, hinge: [side * hx, hy, hz] };
});
// Four legs under a body: hx half the spread left to right, zf / zb front and back, h leg length, w thickness, hoof colour for the foot.
function legs(hx, zf, zb, h, w, colour, foot = colour) {
  const out = [];
  for (const z of [zf, zb]) for (const x of [-hx, hx]) out.push(...limb(z === zf ? 'leg-f' : 'leg-b', [hx, h, z], box(w, h * 0.86, w, x, h * 0.14 + (h * 0.86) / 2, z, colour), box(w * 1.12, h * 0.14, w * 1.25, x, h * 0.07, z + w * 0.1, foot)));
  return out;
}

const DEFS = {
  dog: ['Dog', () => { const c = '#a8713f', d = '#6e4424'; return [
    ball(0.3, 0.32, 0.62, 0, 0.44, -0.02, c), ball(0.3, 0.32, 0.3, 0, 0.47, 0.18, c), ...legs(0.1, 0.2, -0.24, 0.34, 0.08, c, d),
    box(0.14, 0.2, 0.14, 0, 0.6, 0.27, c), box(0.22, 0.2, 0.22, 0, 0.72, 0.34, c), box(0.11, 0.09, 0.14, 0, 0.68, 0.5, d), ball(0.05, 0.05, 0.05, 0, 0.71, 0.58, BLACK),
    ...loose('ear', [0.12, 0.82, 0.3], ...pair((x) => box(0.05, 0.16, 0.1, x, 0.75, 0.3, d), 0.13)), ...eyes(0.06, 0.76, 0.45),
    ...loose('tail', [0, 0.55, -0.3], box(0.06, 0.06, 0.16, 0, 0.55, -0.38, c)), ...loose('tail2', [0, 0.55, -0.45], box(0.05, 0.18, 0.05, 0, 0.64, -0.45, d))]; }],
  cat: ['Cat', () => { const c = '#8b8d92', d = '#55565c'; return [
    ball(0.17, 0.18, 0.38, 0, 0.23, -0.02, c), ...legs(0.055, 0.11, -0.13, 0.18, 0.04, c, WHITE),
    ball(0.17, 0.15, 0.15, 0, 0.36, 0.18, c), ...loose('ear', [0.05, 0.42, 0.18], ...pair((x) => spike(0.06, 0.08, 0.04, x, 0.46, 0.18, d), 0.05)), ...eyes(0.035, 0.375, 0.25, 0.025, '#3f8f3a'), ball(0.025, 0.02, 0.02, 0, 0.34, 0.255, PINK),
    ...loose('tail', [0, 0.27, -0.18], box(0.035, 0.035, 0.14, 0, 0.27, -0.25, c)), ...loose('tail2', [0, 0.27, -0.31], box(0.035, 0.24, 0.035, 0, 0.38, -0.31, d))]; }],
  horse: ['Horse', () => { const c = '#8a4f2a', d = '#2e1c12'; return [
    ball(0.62, 0.72, 1.7, 0, 1.28, 0, c), ...legs(0.2, 0.55, -0.58, 1.05, 0.15, c, d),
    box(0.3, 0.45, 0.34, 0, 1.6, 0.72, c), box(0.27, 0.45, 0.3, 0, 1.9, 0.88, c), box(0.26, 0.28, 0.36, 0, 2.12, 1.02, c), box(0.2, 0.2, 0.28, 0, 2.04, 1.3, c), box(0.2, 0.14, 0.06, 0, 2.02, 1.46, d),
    ...loose('ear', [0.09, 2.25, 0.94], ...pair((x) => spike(0.08, 0.18, 0.06, x, 2.34, 0.94, c), 0.09)), ...eyes(0.135, 2.18, 1.08, 0.05),
    box(0.09, 0.75, 0.16, 0, 1.92, 0.68, d), ...loose('tail', [0, 1.55, -0.8], box(0.16, 0.34, 0.14, 0, 1.4, -0.86, d)), ...loose('tail2', [0, 1.25, -0.9], box(0.14, 0.6, 0.12, 0, 1.0, -0.94, d))]; }],
  cow: ['Cow', () => { const c = WHITE, d = BLACK; return [
    box(0.72, 0.74, 1.6, 0, 1.08, 0, c), ...legs(0.25, 0.6, -0.62, 0.72, 0.17, c, d),
    box(0.74, 0.4, 0.45, 0, 1.2, 0.12, d), box(0.45, 0.76, 0.34, 0.15, 1.085, -0.5, d),
    box(0.34, 0.38, 0.3, 0, 1.33, 0.9, c), box(0.4, 0.42, 0.36, 0, 1.45, 1.14, c), box(0.42, 0.18, 0.37, 0, 1.6, 1.13, d), box(0.3, 0.2, 0.16, 0, 1.33, 1.36, PINK), ...eyes(0.17, 1.52, 1.33, 0.05),
    ...loose('ear', [0.2, 1.55, 1.05], ...pair((x) => box(0.2, 0.07, 0.08, x, 1.55, 1.05, d), 0.3)), ...pair((x) => spike(0.07, 0.18, 0.07, x, 1.75, 1.1, '#d9c9a0'), 0.14),
    box(0.28, 0.16, 0.34, 0, 0.64, -0.3, PINK), ...loose('tail', [0, 1.42, -0.82], box(0.06, 0.75, 0.06, 0, 1.05, -0.83, c)), ...loose('tail2', [0, 0.68, -0.83], box(0.1, 0.18, 0.1, 0, 0.6, -0.83, d))]; }],
  sheep: ['Sheep', () => { const c = '#ece6d8', d = '#3a332e'; return [
    ball(0.6, 0.55, 0.95, 0, 0.66, 0, c), ball(0.5, 0.45, 0.45, 0, 0.72, 0.28, c), ball(0.5, 0.45, 0.45, 0, 0.72, -0.28, c), ...legs(0.16, 0.26, -0.28, 0.45, 0.09, d, BLACK),
    box(0.22, 0.24, 0.3, 0, 0.88, 0.55, d), ball(0.26, 0.16, 0.22, 0, 1.02, 0.5, c), ...loose('ear', [0.1, 0.92, 0.5], ...pair((x) => box(0.14, 0.05, 0.08, x, 0.92, 0.5, d), 0.17)), ...eyes(0.08, 0.92, 0.7, 0.04, WHITE), ...loose('tail', [0, 0.76, -0.46], ball(0.12, 0.14, 0.12, 0, 0.72, -0.52, c))]; }],
  pig: ['Pig', () => { const c = '#eea5a8', d = '#c9767e'; return [
    ball(0.58, 0.56, 1.05, 0, 0.53, 0, c), ...legs(0.17, 0.3, -0.32, 0.32, 0.13, c, d),
    box(0.38, 0.36, 0.32, 0, 0.66, 0.55, c), box(0.2, 0.15, 0.1, 0, 0.6, 0.76, d), ...pair((x) => ball(0.04, 0.05, 0.03, x, 0.6, 0.815, BLACK), 0.045),
    ...loose('ear', [0.13, 0.84, 0.54], ...pair((x) => spike(0.14, 0.16, 0.08, x, 0.92, 0.54, d), 0.13)), ...eyes(0.1, 0.74, 0.715), ...loose('tail', [0, 0.6, -0.54], rod(0.05, 0.14, 0, 0.66, -0.56, d), ball(0.08, 0.08, 0.08, 0, 0.75, -0.57, d))]; }],
  chicken: ['Chicken', () => { const c = '#f3efe4', y = '#e39b22'; return [
    ball(0.24, 0.24, 0.32, 0, 0.27, -0.02, c), ...limb('leg', [0.055, 0.18, 0], ...pair((x) => rod(0.03, 0.16, x, 0.09, 0, y), 0.055), ...pair((x) => box(0.07, 0.02, 0.1, x, 0.01, 0.025, y), 0.055)),
    box(0.09, 0.14, 0.09, 0, 0.39, 0.1, c), ball(0.13, 0.13, 0.13, 0, 0.48, 0.12, c), box(0.04, 0.035, 0.08, 0, 0.47, 0.21, y), box(0.03, 0.06, 0.09, 0, 0.565, 0.12, '#cc2b22'), box(0.025, 0.055, 0.025, 0, 0.415, 0.18, '#cc2b22'),
    ...eyes(0.055, 0.5, 0.165, 0.022), ...pair((x) => ball(0.05, 0.14, 0.22, x, 0.29, -0.03, '#ded8c6'), 0.12), ...loose('tail', [0, 0.32, -0.16], box(0.05, 0.16, 0.09, 0, 0.4, -0.18, c))]; }],
  duck: ['Duck', () => { const c = '#f2d33c', o = '#e8741c'; return [
    ball(0.26, 0.22, 0.42, 0, 0.21, -0.03, c), ...limb('leg', [0.065, 0.13, 0], ...pair((x) => rod(0.035, 0.1, x, 0.06, 0, o), 0.065), ...pair((x) => box(0.09, 0.02, 0.12, x, 0.01, 0.03, o), 0.065)),
    box(0.09, 0.16, 0.09, 0, 0.34, 0.12, c), ball(0.16, 0.14, 0.16, 0, 0.45, 0.14, c), box(0.11, 0.035, 0.12, 0, 0.43, 0.26, o), ...eyes(0.065, 0.48, 0.19, 0.025),
    ...pair((x) => ball(0.05, 0.12, 0.28, x, 0.23, -0.05, '#dcb923'), 0.13), ...loose('tail', [0, 0.28, -0.2], box(0.14, 0.08, 0.1, 0, 0.28, -0.25, c))]; }],
  bird: ['Bird in flight', () => { const c = '#f4f4f2', g = '#9aa0a8'; return [
    ball(0.16, 0.15, 0.46, 0, 0.14, 0, c), ball(0.13, 0.13, 0.14, 0, 0.2, 0.26, c), spike(0.05, 0.05, 0.12, 0, 0.19, 0.37, '#e39b22'), ...eyes(0.055, 0.22, 0.3, 0.022),
    ...limb('wing', [0.07, 0.19, 0], ...pair((x) => box(0.34, 0.03, 0.22, x, 0.2, 0.02, c), 0.24), ...pair((x) => box(0.28, 0.025, 0.16, x, 0.27, -0.02, g), 0.54), ...pair((x) => box(0.14, 0.02, 0.09, x, 0.32, -0.05, BLACK), 0.74)),
    ...loose('tail', [0, 0.14, -0.21], box(0.16, 0.025, 0.18, 0, 0.14, -0.3, g)), ...pair((x) => box(0.025, 0.025, 0.14, x, 0.07, -0.2, '#e39b22'), 0.04)]; }],
  deer: ['Deer', () => { const c = '#a86b35', d = '#4a2e1a', t = '#d8c39a'; return [
    ball(0.42, 0.48, 1.15, 0, 0.99, 0, c), ...legs(0.13, 0.38, -0.4, 0.82, 0.085, c, d),
    box(0.17, 0.4, 0.2, 0, 1.24, 0.5, c), box(0.15, 0.35, 0.17, 0, 1.45, 0.6, c), box(0.2, 0.2, 0.26, 0, 1.66, 0.68, c), box(0.12, 0.12, 0.2, 0, 1.62, 0.89, t), ball(0.07, 0.06, 0.05, 0, 1.65, 0.99, BLACK),
    ...loose('ear', [0.09, 1.75, 0.6], ...pair((x) => box(0.18, 0.09, 0.05, x, 1.77, 0.6, c), 0.17)), ...eyes(0.1, 1.7, 0.76, 0.04),
    ...pair((x) => rod(0.04, 0.42, x, 1.96, 0.62, d), 0.09), ...pair((x) => box(0.18, 0.035, 0.04, x, 2.02, 0.62, d), 0.19), ...pair((x) => rod(0.035, 0.2, x, 2.12, 0.62, d), 0.27),
    ...loose('tail', [0, 1.17, -0.56], ball(0.16, 0.18, 0.12, 0, 1.1, -0.6, WHITE))]; }],
  bear: ['Bear', () => { const c = '#5d3a20', d = '#3a2414', t = '#b98d63'; return [
    ball(0.82, 0.86, 1.45, 0, 0.82, -0.05, c), ball(0.66, 0.6, 0.6, 0, 1.08, 0.3, c), ...legs(0.26, 0.42, -0.48, 0.55, 0.26, c, d),
    ball(0.5, 0.46, 0.46, 0, 1.2, 0.76, c), box(0.22, 0.17, 0.24, 0, 1.12, 1.03, t), ball(0.1, 0.08, 0.07, 0, 1.18, 1.16, BLACK), ...eyes(0.11, 1.3, 0.97, 0.05),
    ...loose('ear', [0.18, 1.38, 0.72], ...pair((x) => ball(0.17, 0.17, 0.1, x, 1.45, 0.72, d), 0.18)), ...loose('tail', [0, 0.98, -0.69], ball(0.18, 0.18, 0.16, 0, 0.95, -0.76, c))]; }],
  elephant: ['Elephant', () => { const c = '#8f9096', d = '#77787f', w = '#efe8d4'; return [
    ball(1.7, 1.75, 2.8, 0, 2.05, -0.15, c), ...legs(0.5, 0.75, -0.95, 1.45, 0.48, c, d),
    ball(1.2, 1.25, 1.05, 0, 2.55, 1.45, c), ...loose('ear', [0.66, 2.75, 1.55], ...pair((x) => ball(0.14, 1.2, 0.95, x, 2.55, 1.2, d), 0.72)), ...eyes(0.42, 2.7, 1.9, 0.11),
    // the trunk: overlapping balls, thinner towards the tip, which curls forward
    ...[[0.5, 2.3, 1.9], [0.45, 2.05, 2.03], [0.4, 1.8, 2.12], [0.36, 1.55, 2.17], [0.32, 1.3, 2.19], [0.28, 1.06, 2.2], [0.25, 0.85, 2.22], [0.23, 0.66, 2.28], [0.21, 0.55, 2.4], [0.19, 0.55, 2.52]].map(([d2, y, z]) => ball(d2, d2 * 1.15, d2, 0, y, z, c)),
    // the tusks: a close chain of balls on each side, curving forward
    ...[[0.17, 1.98, 1.85], [0.163, 1.915, 1.9], [0.155, 1.85, 1.95], [0.148, 1.785, 2.0], [0.14, 1.72, 2.05], [0.133, 1.68, 2.107], [0.125, 1.64, 2.165], [0.118, 1.6, 2.222], [0.11, 1.56, 2.28], [0.1, 1.565, 2.34], [0.09, 1.57, 2.4], [0.08, 1.575, 2.46], [0.07, 1.58, 2.52]].flatMap(([d2, y, z]) => pair((x) => ball(d2, d2, d2, x, y, z, w), 0.34)),
    ...loose('tail', [0, 2.4, -1.55], box(0.1, 1.0, 0.1, 0, 1.9, -1.58, d)), ...loose('tail2', [0, 1.42, -1.58], box(0.16, 0.24, 0.16, 0, 1.3, -1.58, BLACK))]; }],
  lion: ['Lion', () => { const c = '#d4a04c', d = '#8a5220', t = '#e8cf98'; return [
    ball(0.52, 0.54, 1.35, 0, 0.82, -0.05, c), ...legs(0.18, 0.42, -0.52, 0.64, 0.15, c, t),
    ball(0.76, 0.76, 0.36, 0, 1.14, 0.6, d), box(0.38, 0.38, 0.32, 0, 1.15, 0.78, c), box(0.23, 0.17, 0.16, 0, 1.06, 0.98, t), ball(0.09, 0.07, 0.06, 0, 1.12, 1.07, BLACK), ...eyes(0.1, 1.23, 0.955, 0.05),
    ...loose('ear', [0.2, 1.4, 0.7], ...pair((x) => ball(0.13, 0.13, 0.09, x, 1.46, 0.7, c), 0.21)), ...loose('tail', [0, 0.92, -0.66], box(0.07, 0.07, 0.34, 0, 0.92, -0.82, c)), ...loose('tail2', [0, 0.92, -0.98], box(0.07, 0.45, 0.07, 0, 0.72, -0.98, c), ball(0.16, 0.2, 0.16, 0, 0.45, -0.98, d))]; }],
  monkey: ['Monkey', () => { const c = '#6b4327', t = '#d9ae85'; return [
    ball(0.32, 0.42, 0.26, 0, 0.52, 0, c), ball(0.2, 0.26, 0.1, 0, 0.5, 0.1, t),
    ...limb('leg', [0.1, 0.36, 0], ...pair((x) => box(0.09, 0.32, 0.09, x, 0.2, 0, c), 0.1), ...pair((x) => box(0.11, 0.06, 0.18, x, 0.03, 0.04, t), 0.1)),
    ...limb('arm', [0.19, 0.66, 0.03], ...pair((x) => box(0.075, 0.42, 0.075, x, 0.45, 0.03, c), 0.21), ...pair((x) => ball(0.09, 0.09, 0.09, x, 0.22, 0.03, t), 0.21)),
    ball(0.3, 0.28, 0.27, 0, 0.86, 0.02, c), ball(0.2, 0.2, 0.1, 0, 0.845, 0.13, t), ...eyes(0.045, 0.89, 0.18, 0.032), box(0.08, 0.02, 0.02, 0, 0.8, 0.18, BLACK),
    ...loose('ear', [0.14, 0.88, 0.01], ...pair((x) => ball(0.07, 0.12, 0.1, x, 0.88, 0.01, t), 0.17)), ...loose('tail', [0, 0.36, -0.11], box(0.05, 0.05, 0.28, 0, 0.36, -0.24, c)), ...loose('tail2', [0, 0.36, -0.38], box(0.05, 0.42, 0.05, 0, 0.55, -0.38, c), box(0.05, 0.05, 0.12, 0, 0.77, -0.34, c))]; }],
  fish: ['Fish', () => { const c = '#f07d1a', d = '#c4560c'; return [
    ball(0.13, 0.24, 0.4, 0, 0.14, 0.04, c), ...loose('tail', [0, 0.14, -0.15], box(0.025, 0.2, 0.09, 0, 0.14, -0.2, d), box(0.025, 0.28, 0.05, 0, 0.14, -0.265, d)), box(0.02, 0.08, 0.16, 0, 0.29, 0.02, d),
    ...pair((x) => box(0.08, 0.02, 0.09, x, 0.09, 0.07, d), 0.08), ...eyes(0.05, 0.17, 0.18, 0.045, WHITE), ...eyes(0.07, 0.17, 0.195, 0.022), box(0.05, 0.015, 0.02, 0, 0.11, 0.235, d)]; }],
  shark: ['Shark', () => { const c = '#6d7b8a', w = '#dfe4e8'; return lower(0.2, [
    ball(0.62, 0.66, 2.5, 0, 0.62, 0.1, c), ball(0.54, 0.42, 2.1, 0, 0.48, 0.18, w), spike(0.14, 0.62, 0.55, 0, 1.2, 0.05, c),
    ...pair((x) => box(0.65, 0.07, 0.36, x, 0.45, 0.35, c), 0.52), ...loose('tail', [0, 0.62, -1.0], box(0.14, 0.3, 0.55, 0, 0.62, -1.25, c)), ...loose('tail2', [0, 0.65, -1.45], box(0.08, 1.15, 0.24, 0, 0.78, -1.55, c), box(0.08, 0.3, 0.2, 0, 1.32, -1.72, c)),
    ...eyes(0.24, 0.72, 0.95, 0.08), box(0.34, 0.05, 0.14, 0, 0.36, 0.9, '#7a2b2b'), ...[-0.12, -0.04, 0.04, 0.12].map((x) => box(0.035, 0.05, 0.02, x, 0.385, 0.975, WHITE))]); }],
  dolphin: ['Dolphin', () => { const c = '#4f86b8', w = '#cfe2ee'; return lower(0.15, [
    ball(0.48, 0.52, 1.6, 0, 0.5, 0.05, c), ball(0.4, 0.34, 1.3, 0, 0.4, 0.12, w), ball(0.36, 0.38, 0.42, 0, 0.6, 0.72, c), ball(0.15, 0.12, 0.4, 0, 0.52, 0.98, c),
    spike(0.09, 0.34, 0.32, 0, 0.9, -0.02, c), ...pair((x) => ball(0.4, 0.06, 0.2, x, 0.36, 0.3, c), 0.32), ...loose('tail', [0, 0.52, -0.66], box(0.17, 0.2, 0.45, 0, 0.52, -0.88, c)), ...loose('tail2', [0, 0.54, -1.08], box(0.72, 0.06, 0.26, 0, 0.56, -1.18, c)), ...eyes(0.17, 0.66, 0.86, 0.05)]); }],
  crocodile: ['Crocodile', () => { const c = '#4f7a33', d = '#34541f', t = '#b9c27a'; const out = [
    ball(0.66, 0.34, 1.5, 0, 0.3, 0, c), box(0.46, 0.1, 1.2, 0, 0.17, 0, t),
    ...legs(0.36, 0.45, -0.45, 0.24, 0.15, c, d),
    box(0.4, 0.22, 0.45, 0, 0.33, 0.92, c), box(0.26, 0.09, 0.6, 0, 0.33, 1.42, c), box(0.24, 0.06, 0.6, 0, 0.22, 1.42, d), ...pair((x) => ball(0.1, 0.11, 0.1, x, 0.48, 0.98, c), 0.12), ...eyes(0.15, 0.49, 1.02, 0.05, '#e8c547'),
    ...loose('tail', [0, 0.27, -0.7], box(0.3, 0.2, 0.55, 0, 0.27, -0.95, c)), ...loose('tail2', [0, 0.22, -1.2], box(0.18, 0.15, 0.55, 0, 0.2, -1.45, c), box(0.08, 0.1, 0.5, 0, 0.13, -1.92, d))];
    for (let i = 0; i < 9; i++) { const s = spike(0.1, 0.11, 0.12, 0, 0.5 - (i > 6 ? (i - 6) * 0.05 : 0), 0.6 - i * 0.18, d); out.push(...(i > 7 ? loose('tail', [0, 0.27, -0.7], s) : [s])); }   // the last ridge rides on the tail
    for (const z of [1.25, 1.4, 1.55, 1.68]) out.push(...pair((x) => box(0.02, 0.05, 0.03, x, 0.27, z, WHITE), 0.125));
    return out; }],
  snake: ['Snake', () => { const c = '#3f8a3a', d = '#e8c547'; const out = [];
    // a wave of overlapping balls along z, thinner towards the tail, with the head lifted
    for (let i = 0; i < 26; i++) { const t = i / 25, dia = 0.05 + 0.08 * Math.sin((Math.PI / 2) * Math.min(1, t * 1.6));
      out.push(ball(dia, dia, dia * 1.3, Math.round(0.17 * Math.sin(t * Math.PI * 3.2) * 1000) / 1000, dia / 2 + 0.002, -0.85 + t * 1.45, i % 4 === 1 ? d : c)); }
    const hx = 0.17 * Math.sin(Math.PI * 3.2), x = Math.round(hx * 1000) / 1000;
    out.push(ball(0.11, 0.13, 0.11, x, 0.13, 0.63, c), ball(0.11, 0.13, 0.11, x, 0.22, 0.66, c), ball(0.15, 0.11, 0.2, x, 0.3, 0.72, c),
      ...pair((s) => ball(0.035, 0.035, 0.035, x + s, 0.34, 0.78, BLACK), 0.05), box(0.015, 0.01, 0.12, x, 0.28, 0.87, '#cc2b22'));
    return out; }],
  rabbit: ['Rabbit', () => { const c = '#d9d2c4', d = '#b9b0a0'; return [
    ball(0.22, 0.24, 0.3, 0, 0.16, -0.05, c), ...limb('leg-b', [0.08, 0.12, -0.05], ...pair((x) => box(0.07, 0.05, 0.18, x, 0.025, 0.0, d), 0.08)), ...limb('leg-f', [0.05, 0.14, 0.09], ...pair((x) => box(0.045, 0.14, 0.045, x, 0.07, 0.09, c), 0.05)),
    ball(0.17, 0.16, 0.16, 0, 0.31, 0.11, c), ...loose('ear', [0.045, 0.37, 0.08], ...pair((x) => ball(0.05, 0.22, 0.035, x, 0.47, 0.08, c), 0.045), ...pair((x) => ball(0.025, 0.17, 0.02, x, 0.47, 0.095, PINK), 0.045)),
    ...eyes(0.055, 0.34, 0.175, 0.028), ball(0.03, 0.025, 0.025, 0, 0.3, 0.19, PINK), ...loose('tail', [0, 0.18, -0.17], ball(0.1, 0.1, 0.1, 0, 0.18, -0.21, WHITE))]; }],
};

const SIZE = { name: 'size', min: 0.5, default: 1, max: 2 };
const r4 = (n) => { const v = Math.round(n * 1e4) / 1e4; return v === 0 ? 0 : v; };
export const ANIMAL_KINDS = {};
for (const [key, [label, make]] of Object.entries(DEFS)) {
  const name = `animal_${key}`;
  ANIMAL_KINDS[name] = { name, description: `${label}: a simple blocky figure that faces the front.`, params: [SIZE],
    build: (p) => make().map((q) => ({ ...q, size: q.size.map((v) => r4(v * p.size)), offset: q.offset.map((v) => r4(v * p.size)), ...(q.hinge ? { hinge: q.hinge.map((v) => r4(v * p.size)) } : {}) })) };
}
export const ANIMAL_KIND_NAMES = Object.freeze(Object.keys(ANIMAL_KINDS));
export const isAnimalKind = (kind) => ANIMAL_KIND_NAMES.includes(kind);
// How tall an animal stands, in metres, at scale 1: the top of its highest part.
const HEIGHTS = new Map();
export function animalHeight(kind) {
  if (!HEIGHTS.has(kind)) HEIGHTS.set(kind, isAnimalKind(kind) ? Math.max(...ANIMAL_KINDS[kind].build({ size: 1 }).map((q) => q.offset[1] + q.size[1] / 2)) : undefined);
  return HEIGHTS.get(kind);
}
