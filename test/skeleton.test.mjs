// The stand-in figure's skeleton (src/skeleton.mjs): 17 joints, parts split at the joints, skirts and sarongs that follow the legs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JOINTS, PARENT, JOINT, restOf, jointedParts, wrapPoints, wrapIndex } from '../src/skeleton.mjs';
import { figureParts, lookFromId, BUILDS, BOTTOMS, HEADS, CARRIES } from '../src/look.mjs';

const looks = BUILDS.flatMap((build) => BOTTOMS.flatMap((bottom) => HEADS.map((head, i) => ({ ...lookFromId('a'), build, bottom, head, carry: CARRIES[i % CARRIES.length] }))));
const still = JOINTS.map(() => [0, 0, 0, 1]);
const near = (a, b, e = 1e-4) => Math.abs(a - b) <= e;

test('17 joints, each parent before its child, the left side at +x, y up', () => {
  assert.equal(JOINTS.length, 17); assert.equal(PARENT.length, 17); assert.equal(PARENT[0], -1);
  PARENT.forEach((p, i) => { if (i) assert.ok(p >= 0 && p < i); });
  for (const build of BUILDS) {
    const at = Object.fromEntries(restOf({ build }).joints.map((j) => [j.name, j.pos]));
    for (const n of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) assert.ok(at[`${n}_L`][0] > 0 && near(at[`${n}_L`][0], -at[`${n}_R`][0]), n);
    assert.ok(at.head[1] > at.neck[1] && at.neck[1] > at.chest[1] && at.hips[1] > at.knee_L[1] && at.knee_L[1] > at.ankle_L[1]);
  }
});

test('at rest the jointed figure is the figure of look.mjs: nothing moved, legs only cut at the knee', () => {
  for (const look of looks) {
    const parts = jointedParts(look), whole = figureParts(look);
    for (const p of whole) {
      if (p.part === 'skirt' || p.part === 'sarong') continue;
      if (p.limb.startsWith('leg') && !p.part.endsWith('-shoe')) {
        const thigh = parts.find((q) => q.part === `${p.part}-thigh`), shin = parts.find((q) => q.part === `${p.part}-shin`);
        assert.ok(near(thigh.size[1] + shin.size[1], p.size[1]) && near(shin.offset[1] - shin.size[1] / 2, p.offset[1] - p.size[1] / 2), 'the two halves fill the leg');
        continue;
      }
      const q = parts.find((x) => x.part === p.part);
      assert.deepEqual([q.shape, q.size, q.offset, q.tilt, q.colour], [p.shape, p.size, p.offset, p.tilt, p.colour], p.part);
    }
    for (const q of parts) assert.ok(q.joint >= 0 && q.joint < JOINTS.length, q.part);
    // under a skirt or sarong nothing of another colour can show through at the hips
    if (look.bottom !== 'trousers') for (const q of parts.filter((x) => /^leg.-top$/.test(x.part))) assert.equal(q.colour, look.bottomColour);
  }
});

test('a skirt and a sarong at rest are the cone and the cylinder they were; sitting, they lie over the lap', () => {
  for (const bottom of ['skirt', 'sarong']) {
    const look = { ...lookFromId('a'), build: 'average', bottom }, part = jointedParts(look).find((p) => p.shape === 'wrap');
    const old = figureParts(look).find((p) => p.part === bottom), low = old.offset[1] - old.size[1] / 2;
    const stood = wrapPoints(part, look, still, restOf(look).joints[0].pos);
    assert.ok(Math.max(...wrapIndex(part)) === stood.length / 3 - 1, 'every point is used');
    let widest = 0, lowest = 9;
    for (let i = 0; i < stood.length; i += 3) { widest = Math.max(widest, Math.abs(stood[i])); lowest = Math.min(lowest, stood[i + 1]); }
    assert.ok(near(widest, old.size[0] / 2, 1e-3) && near(lowest, low), `${bottom}: ${widest} ${lowest}`);
    // both thighs forward, shins down: a chair
    const turn = still.map((q) => [...q]), about = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
    for (const side of ['L', 'R']) { turn[JOINT[`hip_${side}`]] = about(-Math.PI / 2); turn[JOINT[`knee_${side}`]] = about(Math.PI / 2); }
    const sat = wrapPoints(part, look, turn, [0, 0.5, 0]);
    let forward = 0;
    for (let i = 0; i < sat.length; i += 3) forward = Math.max(forward, sat[i + 2]);
    assert.ok(forward > 0.35, `${bottom} goes out over the lap: ${forward}`);
    // the legs stay inside: at mid thigh the cloth is round the thigh, on every side
    const n = part.sides, ring = 2, pts = Array.from({ length: n }, (_, i) => sat.slice((ring * n + i) * 3, (ring * n + i) * 3 + 3));
    assert.ok(Math.max(...pts.map((p) => p[1])) > 0.5 + 0.04 && Math.min(...pts.map((p) => p[1])) < 0.5 - 0.04);
    assert.ok(Math.max(...pts.map((p) => p[0])) > 0.09 + 0.04 && Math.min(...pts.map((p) => p[0])) < -0.09 - 0.04);
  }
});
