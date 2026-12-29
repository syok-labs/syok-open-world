// The skeleton of the stand-in figure (src/look.mjs): 17 joints, and the figure's parts split at the joints so it can bend. PURE.
// The joint list and its parents are those of Syok 3D Studio's rig (app/mesh3d-rig.js, MIT).
// The figure faces +z, its LEFT side is +x, y is up. Metres, at the figure's own height (FIGURE_HEIGHT); the drawer scales it.
import { figureParts, limbPivots } from './look.mjs';

export const JOINTS = Object.freeze(['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'elbow_L', 'wrist_L', 'hip_L', 'knee_L', 'ankle_L', 'shoulder_R', 'elbow_R', 'wrist_R', 'hip_R', 'knee_R', 'ankle_R']);
export const PARENT = Object.freeze([-1, 0, 1, 2, 3, 2, 5, 6, 0, 8, 9, 2, 11, 12, 0, 14, 15]);
export const JOINT = Object.freeze(Object.fromEntries(JOINTS.map((n, i) => [n, i])));
const WIDE = { slim: 0.86, average: 1, heavy: 1.26 };
const HIPS_Y = 0.86, HIP_Y = 0.84, KNEE_Y = 0.45, ANKLE_Y = 0.08;
const ARM_TILT = (6 * Math.PI) / 180, UPPER = 0.3, ARM = 0.56, HAND = 0.645;
const r6 = (n) => { const v = Math.round(n * 1e6) / 1e6; return v === 0 ? 0 : v; };

// The joints of the figure drawn for `look`, at rest: [{ name, pos, end }].
export function restOf(look) {
  const w = WIDE[look?.build] ?? 1, P = limbPivots({ ...look, build: look?.build ?? 'average' });
  const pos = [[0, HIPS_Y, 0], [0, 1.0, 0], [0, 1.17, 0], [0, 1.41, 0], [0, 1.5, 0]], end = [pos[1], pos[2], pos[3], pos[4], [0, 1.7, 0]];
  const arm = (side) => {
    const [x, y] = P[side > 0 ? 'armR' : 'armL'], down = (n) => [r6(x + side * Math.sin(ARM_TILT) * n), r6(y - Math.cos(ARM_TILT) * n), 0];
    const s = down(0), e = down(UPPER), h = down(ARM);
    pos.push(s, e, h); end.push(e, h, down(HAND));
  };
  const leg = (side) => {
    const x = r6(side * 0.09 * w), hip = [x, HIP_Y, 0], knee = [x, KNEE_Y, 0], ankle = [x, ANKLE_Y, 0];
    pos.push(hip, knee, ankle); end.push(knee, ankle, [x, 0.02, 0.165]);
  };
  arm(1); leg(1); arm(-1); leg(-1);
  return { joints: JOINTS.map((name, i) => ({ name, pos: [...pos[i]], end: [...end[i]] })) };
}
const HEAD_PARTS = new Set(['head', 'nose', 'eyeL', 'eyeR', 'hair', 'hair-back', 'bun', 'cap', 'brim', 'crown', 'scarf']);
const CHEST_PARTS = new Set(['shoulders', 'drape', 'backpack', 'strapL', 'strapR', 'case', 'case-neck']);

// figureParts(look), each with the place it hangs from, arms and legs split at elbows and knees with a round joint in the gap.
// In the rest pose the result covers exactly what figureParts covers. The part of a skirt or sarong below the hips has shape 'wrap': it is not a
// rigid piece but follows the legs (wrapPoints below).
export function jointedParts(look, opts) {
  const out = [], w = WIDE[look.build] ?? 1;
  const add = (p, joint, change = {}) => out.push({ part: p.part, shape: p.shape, size: [...p.size], offset: [...p.offset], tilt: p.tilt, colour: p.colour, ...change, joint });
  const ball = (part, size, offset, colour, joint) => out.push({ part, shape: 'sphere', size, offset, tilt: 0, colour, joint, small: true });   // `small`: a round joint, drawn with few faces
  const all = figureParts(look, opts);
  const skin = look.skin;
  for (const p of all) {
    const side = p.limb === 'body' ? null : (p.offset[0] > 0 ? 'L' : 'R');   // the figure's left is +x
    if (p.limb.startsWith('leg')) {
      if (p.part.endsWith('-shoe')) { add(p, JOINT[`ankle_${side}`]); continue; }
      const [sx, len, sz] = p.size, [x, y, z] = p.offset, low = y - len / 2, high = y + len / 2;
      add(p, JOINT[`hip_${side}`], { part: `${p.part}-thigh`, size: [sx, r6(high - KNEE_Y), sz], offset: [x, r6((high + KNEE_Y) / 2), z] });
      add(p, JOINT[`knee_${side}`], { part: `${p.part}-shin`, size: [sx, r6(KNEE_Y - low), sz], offset: [x, r6((KNEE_Y + low) / 2), z] });
      ball(`${p.part}-top`, [sx, sx, sz], [x, HIP_Y, z], look.bottom === 'trousers' ? p.colour : look.bottomColour, JOINT[`hip_${side}`]);   // under a skirt or sarong it is the cloth's colour: it must not show through
      ball(`${p.part}-knee`, [sx, sx, sz], [x, KNEE_Y, z], p.colour, JOINT[`knee_${side}`]);
    } else if (p.limb.startsWith('arm')) {
      if (p.part.endsWith('-sleeve')) add(p, JOINT[`shoulder_${side}`]);
      else if (p.part.endsWith('-hand')) add(p, JOINT[`wrist_${side}`]);
      else {
        add(p, JOINT[`elbow_${side}`]);
        const P = restOf(look).joints[JOINT[`elbow_${side}`]].pos;
        ball(`${p.limb}-elbow`, [0.069, 0.069, 0.069], [...P], skin, JOINT[`elbow_${side}`]);
      }
    } else if (p.part === 'torso') {
      add(p, JOINT.spine);
      const d = p.size[2] / 0.22;
      ball('waist', [r6(0.34 * w), 0.12, r6(0.21 * d)], [0, 0.94, 0], p.colour, JOINT.spine);
    } else if (p.part === 'belly') add(p, JOINT.spine);
    else if (p.part === 'hips') add(p, JOINT.hips);
    else if (p.part === 'neck') add(p, JOINT.neck);
    else if (p.part === 'skirt') {
      // the cone, cut at the hips: the point above stays with the hips, the wide part below goes where the legs go
      const [sx, h, sz] = p.size, [x, y, z] = p.offset, apex = y + h / 2, low = y - h / 2, k = (apex - HIP_Y) / h;
      add(p, JOINT.hips, { part: 'skirt-top', size: [r6(sx * k), r6(apex - HIP_Y), r6(sz * k)], offset: [x, r6((apex + HIP_Y) / 2), z] });
      add(p, JOINT.hips, { shape: 'wrap', top: r6(k), sides: 20, size: [sx, r6(HIP_Y - low), sz], offset: [x, r6((HIP_Y + low) / 2), z] });
    } else if (p.part === 'sarong') {
      const [sx, h, sz] = p.size, [x, y, z] = p.offset, high = y + h / 2, low = y - h / 2;
      add(p, JOINT.hips, { part: 'sarong-top', size: [sx, r6(high - HIP_Y), sz], offset: [x, r6((high + HIP_Y) / 2), z] });
      add(p, JOINT.hips, { shape: 'wrap', top: 1, sides: 16, size: [sx, r6(HIP_Y - low), sz], offset: [x, r6((HIP_Y + low) / 2), z] });
    } else if (CHEST_PARTS.has(p.part)) add(p, JOINT.chest);
    else if (HEAD_PARTS.has(p.part)) add(p, JOINT.head);
    else add(p, JOINT.chest);
  }
  return out;
}

// The outline of the body for the floor correction (movements.mjs retarget): points around each part, each relative to its joint.
const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.cos((i * Math.PI) / 4) / 2, Math.sin((i * Math.PI) / 4) / 2]);
const SKIP = /^(skirt|sarong|hair-back|drape|case|backpack|strap)/;   // hanging cloth and carried things may touch the ground
export function outlineOf(look) {
  const rest = restOf(look).joints.map((j) => j.pos), pts = [];
  for (const p of jointedParts(look)) {
    if (SKIP.test(p.part)) continue;
    const [sx, sy, sz] = p.size;
    let local;
    if (p.shape === 'box') local = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => [x * sx, y * sy, z * sz])));
    else if (p.shape === 'cylinder') local = RING.flatMap(([x, z]) => [[x * sx, -sy / 2, z * sz], [x * sx, sy / 2, z * sz]]);
    else local = [[0, -sy / 2, 0], [0, sy / 2, 0], ...RING.flatMap(([x, z]) => [[x * sx, 0, z * sz], [x * sx * 0.71, -sy * 0.355, z * sz * 0.71], [x * sx * 0.71, sy * 0.355, z * sz * 0.71]])];
    const a = (p.tilt * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), at = rest[p.joint];
    for (const [x, y, z] of local) pts.push({ j: p.joint, by: [[p.joint, 1, [r6(x * c - y * s + p.offset[0] - at[0]), r6(x * s + y * c + p.offset[1] - at[1]), r6(z + p.offset[2] - at[2])]]] });
  }
  return { floor: 0, pts };
}

// ---- skirts and sarongs ----
// Below the hips the cloth is a tube of rings that goes where the two legs go: down the thighs (over the lap of a person sitting), round the
// knees and down the shins. A ring is never narrower than the cloth is at that height, and widens to keep both legs inside. In the rest pose it
// is exactly the cone or cylinder of look.mjs. Where the cloth has turned away from hanging (a lap, a crouch)
// its underside is drawn in close to the legs, as cloth that is sat on: without that it stuck out behind and below the hips.
const THIGH = HIP_Y - KNEE_Y, SHIN = KNEE_Y - ANKLE_Y, LEG_ROOM = 0.058;
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qr = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
const add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a, or) => { const n = Math.hypot(a[0], a[1], a[2]); return n > 1e-6 ? [a[0] / n, a[1] / n, a[2] / n] : or; };
// The heights (at rest) of the rings of a wrap that ends at `low`.
const rings = (low) => [HIP_Y, 0.77, 0.69, 0.61, 0.53, 0.49, KNEE_Y, 0.41, 0.36, 0.24].filter((y) => y > low + 0.03).concat(low);
// The triangles of a wrap part (they never change): the tube, then the hem closed from below with its own points.
export function wrapIndex(part) {
  const n = part.sides, count = rings(part.offset[1] - part.size[1] / 2).length, out = [];
  for (let r = 0; r + 1 < count; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + ((i + 1) % n), c = a + n, d = b + n; out.push(a, c, b, b, c, d); }
  const hem = count * n, middle = hem + n;
  for (let i = 0; i < n; i++) out.push(middle, hem + ((i + 1) % n), hem + i);
  return out;
}
// Where the points of a wrap part are, in the figure's own space, for `turn` (the 17 local quaternions) and `hips` (where the hips are).
export function wrapPoints(part, look, turn, hips) {
  const x = 0.09 * (WIDE[look.build] ?? 1), H = turn[JOINT.hips], n = part.sides;
  const legs = ['L', 'R'].map((side, i) => {
    const hip = add3(hips, qr(H, [i ? -x : x, HIP_Y - HIPS_Y, 0])), thigh = qm(H, turn[JOINT[`hip_${side}`]]), shin = qm(thigh, turn[JOINT[`knee_${side}`]]);
    const down = qr(thigh, [0, -1, 0]), lower = qr(shin, [0, -1, 0]), knee = add3(hip, down, THIGH);
    return { hip, down, knee, lower };
  });
  const low = part.offset[1] - part.size[1] / 2, hipDown = qr(H, [0, -1, 0]), side = qr(H, [1, 0, 0]), out = [];
  const [rx, rz] = [part.size[0] / 2, part.size[2] / 2], blend = (a, b, k) => unit(add3(a.map((v) => v * (1 - k)), b, k), a);
  let last = null;
  for (const y of rings(low)) {
    const at = legs.map((l) => (y >= KNEE_Y ? add3(l.hip, l.down, HIP_Y - y) : add3(l.knee, l.lower, KNEE_Y - y)));
    const centre = [0, 1, 2].map((k) => (at[0][k] + at[1][k]) / 2), apart = [0, 1, 2].map((k) => (at[0][k] - at[1][k]) / 2);
    // which way the cloth runs here: with the hips at the top, then with the thighs, then round the knee with the shins
    const thighs = unit(add3(legs[0].down, legs[1].down), hipDown), shins = unit(add3(legs[0].lower, legs[1].lower), thighs);
    let down = blend(hipDown, thighs, Math.min(1, Math.max(0, (HIP_Y - y) / 0.12)));
    down = blend(down, shins, Math.min(1, Math.max(0, (KNEE_Y + 0.09 - y) / 0.18)));
    const up = down.map((v) => -v), front = unit(cross(side, up), [0, 0, 1]), across = unit(cross(up, front), side);
    const wider = 1 + (part.top - 1) * ((y - low) / (HIP_Y - low));
    const dot = (a) => Math.abs(apart[0] * a[0] + apart[1] * a[1] + apart[2] * a[2]);
    const w = Math.max(rx * wider, dot(across) + LEG_ROOM), d = Math.max(rz * wider, dot(front) + LEG_ROOM);
    // how far the cloth here has turned from hanging straight: 0 standing, 1 from about 60 degrees
    const turned = Math.min(1, Math.max(0, (1 - down[0] * hipDown[0] - down[1] * hipDown[1] - down[2] * hipDown[2]) * 2));
    const under = d + (dot(front) + LEG_ROOM - d) * turned;
    last = [];
    for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n, c = Math.cos(a), p = add3(add3(centre, across, Math.sin(a) * w), front, c * (c < -1e-9 ? under : d)); last.push(p); out.push(...p); }
  }
  for (const p of last) out.push(...p);
  out.push(...[0, 1, 2].map((k) => last.reduce((sum, p) => sum + p[k], 0) / n));
  return out;
}
