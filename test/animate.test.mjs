import test from 'node:test';
import assert from 'node:assert/strict';
import { animatePose, poseAngles, phaseOf, MAX_LEG, MAX_ARM, STRIDE } from '../src/animate.mjs';
import { buildCastPlan, poseAt } from '../src/editor/shoot-panel.mjs';

const walker = { id: 'p1', route: { points: [[0, 0], [10, 0]], speed: 1.4 } };

test('same inputs, same pose: deterministic, no clock, no random', () => {
  for (const t of [0, 0.37, 1, 2.5, 7.1]) assert.deepEqual(animatePose(walker, t), animatePose(structuredClone(walker), t));
  assert.equal(phaseOf('p1'), phaseOf('p1'));
  assert.notEqual(phaseOf('p1'), phaseOf('p2'));
  assert.ok(phaseOf('x') >= 0 && phaseOf('x') < 1);
});

test('walking: legs and arms swing in opposition, within the stated limits, repeating once per stride', () => {
  let maxLeg = 0;
  for (let t = 0; t < 5; t += 0.05) {
    const a = animatePose(walker, t);
    assert.equal(a.moving, true);
    assert.equal(a.legL, -a.legR); assert.equal(a.armL, -a.armR); assert.equal(a.legL === 0 || Math.sign(a.legL) !== Math.sign(a.armL), true, 'arm opposes the same-side leg');
    assert.ok(Math.abs(a.legL) <= MAX_LEG && Math.abs(a.armL) <= MAX_ARM && a.bob >= 0 && a.bob <= 0.05);
    maxLeg = Math.max(maxLeg, Math.abs(a.legL));
  }
  assert.ok(maxLeg > 0.5 * MAX_LEG, 'it actually swings');
  const period = STRIDE / walker.route.speed;
  assert.deepEqual(poseAngles({ moving: true, speed: 1.4, t: 0.3 }), poseAngles({ moving: true, speed: 1.4, t: 0.3 + period }));
});

test('a faster walker steps faster and swings at least as far', () => {
  const swing = (speed) => { let m = 0; for (let t = 0; t < 4; t += 0.01) m = Math.max(m, Math.abs(poseAngles({ moving: true, speed, t }).legL)); return m; };
  assert.ok(swing(2.4) >= swing(0.5));
  assert.notDeepEqual(poseAngles({ moving: true, speed: 0.6, t: 1 }), poseAngles({ moving: true, speed: 3, t: 1 }));
});

test('no route, or the route has ended: idle (legs still, a small breathing bob); different ids are out of step', () => {
  const still = { id: 'p1', route: null };
  const a = animatePose(still, 3);
  assert.equal(a.moving, false); assert.equal(a.legL, 0); assert.equal(a.legR, 0); assert.equal(a.lean, 0);
  assert.ok(Math.abs(a.bob) <= 0.01 && Math.abs(a.armL) <= 0.05);
  const ended = animatePose(walker, 1000); // 10 m at 1.4 m/s is over long before
  assert.equal(ended.moving, false); assert.equal(ended.legL, 0);
  assert.equal(animatePose(walker, 0).moving, true);
  assert.notDeepEqual(animatePose({ id: 'a', route: null }, 1), animatePose({ id: 'b', route: null }, 1));
});

test('works on a real cast plan, and refuses a bad time', () => {
  const world = { layers: { cast: { items: [{ id: 'p1', kind: 'person', position: [0, 0, 0], heading: 0, scale: 1 }] }, events: { items: [] } } };
  const plan = buildCastPlan({ ...world, layers: { ...world.layers, shoot: { items: [] }, ground: { items: [] }, build: { items: [] } } });
  assert.equal(plan.length, 1);
  assert.equal(animatePose(plan[0], 1).moving, false);
  assert.deepEqual(poseAt(plan[0], 1).position, [0, 0, 0], 'the animation changes no position: the route pose is untouched');
  assert.throws(() => animatePose(walker, NaN), /t must be a number/);
  assert.throws(() => poseAngles({ moving: true, t: Infinity }), /t must be a number/);
});
