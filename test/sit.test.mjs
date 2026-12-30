// "Sits on the bench" (src/sit.mjs, src/acts.mjs): the posed body measured against the drawn seat, no jumps, sentences, and keeping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planSeat, sitOps, seatActs, seatLine, seatNamed, seatLoose, SETTLED } from '../src/sit.mjs';
import { validateActs, bodyAt, TURN } from '../src/acts.mjs';
import { seatAt, seatOf } from '../src/seats.mjs';
import { validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { poseAt, routeOf, addWaypointOps, setSpeedOps } from '../src/editor/shoot-panel.mjs';
import { planSentence } from '../src/motionjob.mjs';
import { thingBoxes } from '../src/director.mjs';
import { sampleRoute } from '../src/routes.mjs';
import { restOf, JOINT } from '../src/skeleton.mjs';
import { loadAll } from './movements-help.mjs';
import { SEAT_KINDS, turn, partsOver, drawnTop, room, thing, apply, entryOf, itemOf, sit, bodyInWorld } from './sit-help.mjs';

loadAll();
const cm = (v) => `${(v * 100).toFixed(1)} cm`;
const SHIN_UP = restOf({ height: 1.7, build: 'average', bottom: 'trousers' }).joints[JOINT.knee_L].pos[1];   // sole to knee of the standard figure
const PEOPLE = [['1.5 m', { height: 1.5 }], ['1.7 m', {}], ['1.9 m', { height: 1.9 }], ['1.7 m scaled 1.2', { scale: 1.2 }], ['1.7 m scaled 0.8', { scale: 0.8 }]];
const THIGH_R = 0.08, LEG = 0.76, ANKLE = 0.08;   // the figure in trousers (skeleton.mjs), metres at 1.7

// ---- the body on the seat ----
function sat(kind, person, rot = 0, pos = [0, 0, 0]) {
  const front = turn([0, 3], rot), w = room([thing(kind, 'seat-1', pos, rot)], { at: [pos[0] + front[0], pos[1], pos[2] + front[1]], ...person });
  const { plan, world, settled } = sit(w, { word: kind.replace(/_/g, ' ') });
  assert.ok(plan && !plan.problem, `${kind}: ${plan?.problem}`);
  const item = itemOf(world, 'seat-1'), seat = seatAt(item, plan.spot);
  return { world, plan, item, seat, b: bodyInWorld(entryOf(world), settled), top: drawnTop(item, seat.hips), settled };
}
for (const kind of SEAT_KINDS) {
  test(`${kind}: hips over the seat and above it, back to it, at turns 0 / 90 / 215 and raised`, () => {
    for (const [rot, pos] of [[0, [0, 0, 0]], [90, [2, 0, -1]], [215, [-3, 0.5, 4]]]) {
      const { b, item, seat, top } = sat(kind, {}, rot, pos), say = `${kind} turned ${rot}`;
      assert.ok(Math.hypot(b.hips[0] - seat.hips[0], b.hips[2] - seat.hips[1]) < 0.06, `${say}: hips ${[b.hips[0], b.hips[2]]} should be at ${seat.hips}`);
      assert.ok(partsOver(item, [b.hips[0], b.hips[2]]).length, `${say}: the seat is under the hips`);
      assert.ok(b.hips[1] > top, `${say}: hip joint ${b.hips[1].toFixed(3)} above the seat ${top.toFixed(3)}`);
      assert.ok(Math.abs((((b.heading - seat.heading) % 360) + 540) % 360 - 180) < 1e-6, `${say}: heading`);
    }
  });
  test(`${kind}: the underside of the thighs rests on the seat (3 cm), short, usual, tall and scaled people`, () => {
    const off = [];
    for (const [who, person] of PEOPLE) {
      const { b, top } = sat(kind, person);
      for (const hip of b.hip) { const gap = hip[1] - THIGH_R * b.size - top; if (Math.abs(gap) > 0.03) { off.push(`${who}: ${cm(gap)} from the drawn top`); break; } }
    }
    assert.deepEqual(off, [], kind);
  });
  // what the feet rest on: the floor in front, or the foot rest where the seat has one (the barber chair's step)
  test(`${kind}: no foot goes below what it rests on, and feet are on it unless the shin is shorter than the seat is high`, () => {
    const off = [];
    for (const [who, person] of PEOPLE) {
      // Feet of somebody whose shin (sole to knee) is clearly shorter than the seat is high hang a little, as in life: reaching the floor would push the
      // thighs through the seat. They hang no lower than the seat minus the shin allows.
      const { b, seat } = sat(kind, person), rest = seat.foot ?? seat.floor, shin = SHIN_UP * b.size, high = seat.y - rest, hangs = high > shin * 1.15;
      for (let i = 0; i < 2; i++) {
        const low = b.soles[i] - rest, ankle = b.ankle[i];
        const need = Math.hypot(ankle[0] - b.hip[i][0], rest + ANKLE * b.size - b.hip[i][1], ankle[2] - b.hip[i][2]);
        if (b.soles[i] - seat.floor < -0.01) off.push(`${who}: foot ${cm(seat.floor - b.soles[i])} under the floor`);
        else if (low < -0.01) off.push(`${who}: foot ${cm(-low)} under the foot rest`);
        else if (hangs && low > high - shin + 0.02) off.push(`${who}: foot ${cm(low)} in the air, more than the ${cm(high - shin)} a short shin explains`);
        else if (!hangs && need <= LEG * b.size * 0.98 && low > 0.02) off.push(`${who}: foot ${cm(low)} in the air, though its rest is ${need.toFixed(3)} m from the hip and the leg is ${(LEG * b.size).toFixed(3)} m`);
        else continue;
        break;
      }
    }
    assert.deepEqual(off, [], kind);
  });
}

test('barber chair: the feet rest on the drawn step in front, not beside or behind it', () => {
  for (const [who, person] of PEOPLE.filter(([, q]) => (q.height ?? 1.7) * (q.scale ?? 1) >= 1.45)) {   // a child's legs are too short to come out as far as the step
    const { b, item } = sat('barber_chair', person);
    for (const ankle of b.ankle) assert.ok(partsOver(item, [ankle[0], ankle[2]]).some(([, top]) => Math.abs(top - 0.22) < 1e-6), `${who}: ankle at ${ankle.map((v) => v.toFixed(2))} is not over the step`);
  }
});

// ---- no jumps ----
// Per 1/30 s: the person's place moves at most 8 cm (a walk is 4.3), hips and head at most 10 cm. A path's own corners turn a walker at once
// (routes.mjs sampleRoute, as for every path), so at those very frames only the place is measured.
function smoothOver(world, seconds, say) {
  const e = entryOf(world), route = routeOf(world, 'p'), head = (t) => (route ? sampleRoute(route.points, route.speed, t - (route.start ?? 0)).heading : 0);
  let last = bodyInWorld(e, 0);
  const bad = [];
  for (let i = 1; i <= seconds * 30; i++) {
    const t = i / 30, now = bodyInWorld(e, t), corner = route && Math.abs(head(t) - head((i - 1) / 30)) > 1;
    for (const [k, limit] of [['position', 0.08], ['hips', 0.1], ['head', 0.1]]) {
      const d = Math.hypot(...now[k].map((v, j) => v - last[k][j]));
      if (d > limit && !(corner && k !== 'position')) bad.push(`${k} leaps ${cm(d)} at ${t.toFixed(2)} s`);
    }
    if (!corner && Math.abs((((now.heading - last.heading) % 360) + 540) % 360 - 180) > 20) bad.push(`heading snaps at ${t.toFixed(2)} s`);
    last = now;
  }
  assert.deepEqual(bad.slice(0, 6), [], say);
}

test('walking there, turning round and sitting down has no jumps, from any side', () => {
  for (const [at, rot] of [[[0, 0, 5], 0], [[0, 0, -5], 0], [[4, 0, 0], 90], [[-4, 0, 3], 215], [[0, 0, 0.6], 0]]) {
    const { plan, world } = sit(room([thing('bench', 'bench-1', [0, 0, 0], rot)], { at, heading: 180 }), { from: 1, word: 'bench' });
    assert.ok(!plan.problem);
    smoothOver(world, plan.at + 4, `from ${at}, bench turned ${rot}`);
  }
});

test('already in front of the seat: they turn round, sit, stand up and walk off without a jump', () => {
  // 0.3 m in front of the sitting place is where they turn, before stepping back
  const made = sit(room([thing('bench')], { at: [-0.35, 0, 0.6] }), { from: 1, word: 'bench' });
  assert.deepEqual(made.plan.ops.map((o) => o.op), ['act_person'], 'no path is needed');
  const acts = [...made.world.layers.cast.items[0].acts, { do: 'stand-up', at: 6 }, { do: 'walk', at: 8 }];
  let w = apply(made.world, [{ op: 'act_person', id: 'p', acts }]);
  const [x, , z] = poseAt(entryOf(w), 7.9).position;
  for (const v of [[x, z], [x + 3, z + 3]]) w = apply(w, addWaypointOps(w, 'p', v));
  w = apply(w, setSpeedOps(w, 'p', 1.3, 8));
  smoothOver(w, 13, 'sit, stand up, walk off');
  assert.ok(Math.hypot(...[0, 2].map((k) => poseAt(entryOf(w), 12).position[k] - [x + 3, 0, z + 3][k])) < 0.05, 'they end at the end of the path');
  assert.ok(bodyInWorld(entryOf(w), 7.9).hips[1] > bodyInWorld(entryOf(w), 4).hips[1] + 0.15, 'standing is higher than sitting');
});

test('a sentence with sitting, waiting and standing up plays without a jump', () => {
  const w = room([thing('bench')], { at: [0, 0, 2] });
  const p = planSentence('sits down, waits, then stands up', { seat: (words, at) => planSeat(w, 'p', { from: at, word: seatNamed(words), boxes: thingBoxes }) });
  smoothOver(apply(w, [...p.ops, { op: 'act_person', id: 'p', acts: p.acts }]), p.end + 2, p.line);
});

test('a seat high above the person is not flown up to', () => {
  const made = sit(room([thing('bench', 'bench-1', [0, 3, 0])], { at: [0, 0, 3] }), { word: 'bench' });
  if (made.plan.problem) return;
  smoothOver(made.world, made.plan.at + 2, `planned: ${seatLine(made.plan)}`);
});

// ---- which seat, and when ----
const things2 = [thing('bench', 'bench-1', [0, 0, 0]), thing('chair', 'chair-1', [8, 0, 0])];
test('the nearest free seat near by; a named one from further; nothing when none is near', () => {
  const w = room(things2, { at: [0, 0, 2] });
  assert.equal(planSeat(w, 'p').on, 'bench-1');
  assert.equal(planSeat(w, 'p', { word: 'chair' }).on, 'chair-1');
  assert.equal(planSeat(room(things2, { at: [0, 0, 12] }), 'p'), null);
  assert.equal(planSeat(room(things2, { at: [8, 0, 3] }), 'p').on, 'chair-1');
  assert.equal(planSeat(room(things2, { at: [0, 0, 12] }), 'p', { word: 'bench' }).on, 'bench-1');
  assert.equal(planSeat(w, 'nobody'), null);
});

test('at the table: the seat that stands by the table', () => {
  const w = room([thing('table'), thing('chair', 'chair-1', [0, 0, -0.9]), thing('chair', 'chair-2', [6, 0, 2])], { at: [5, 0, 3] });
  assert.equal(planSeat(w, 'p', { word: 'table' }).on, 'chair-1');
});

test('nothing to sit on, a thing that is not there, and every place taken are said plainly', () => {
  assert.match(planSeat(room([]), 'p', { word: 'bench' }).problem, /nothing to sit on/i);
  assert.equal(planSeat(room([]), 'p'), null);
  assert.match(planSeat(room([thing('bench')]), 'p', { word: 'trampoline' }).problem, /trampoline/);
  let w = room([thing('chair', 'chair-1', [0, 0, 0])], { at: [0, 0, 2] });
  w = apply(apply(w, [{ op: 'add_cast', id: 'q', kind: 'person', position: [0, 0, 1] }]), [{ op: 'act_person', id: 'q', acts: [{ do: 'sit', at: 0, on: 'chair-1' }] }]);
  assert.match(planSeat(w, 'p', { word: 'chair' }).problem, /no free/);
  assert.equal(planSeat(w, 'p'), null);
});

test('two people on one bench get two places, and a third is told it is full', () => {
  let w = room([thing('bench')], { at: [-0.3, 0, 2] });
  w = apply(w, [{ op: 'add_cast', id: 'q', kind: 'person', position: [-0.4, 0, 2.4] }, { op: 'add_cast', id: 'r', kind: 'person', position: [1, 0, 2] }]);
  const a = sitOps(w, 'p', { word: 'bench' }); w = apply(w, a.ops);
  const b = sitOps(w, 'q', { word: 'bench' }); w = apply(w, b.ops);
  assert.ok(a.on === b.on && a.spot !== b.spot, `${a.spot} ${b.spot}`);
  const t = Math.max(a.at, b.at) + 3, x = bodyInWorld(entryOf(w, 'p'), t).hips, y = bodyInWorld(entryOf(w, 'q'), t).hips;
  assert.ok(Math.hypot(x[0] - y[0], x[2] - y[2]) >= 0.5, `hips ${Math.hypot(x[0] - y[0], x[2] - y[2])} apart`);
  assert.match(sitOps(w, 'r', { word: 'bench' }).problem, /no free/);
  assert.ok(!sitOps(w, 'p', { word: 'bench' }).problem, 'one\'s own place does not count as taken');
});

test('somebody who walks a path sits down at its end, and the line says how far they really walk', () => {
  let w = room([thing('bench')], { at: [0, 0, 3] });
  for (const v of [[0, 3], [6, 3]]) w = apply(w, addWaypointOps(w, 'p', v));
  const before = routeOf(w, 'p'), plan = sitOps(w, 'p', { from: 0, word: 'bench' });
  assert.ok(!plan.problem, plan.problem);
  const after = apply(w, plan.ops), route = routeOf(after, 'p');
  assert.deepEqual(route.points[0], before.points[0]); assert.equal(route.speed, before.speed);
  smoothOver(after, plan.at + 3, 'a walker sits');
  const walked = route.points.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - route.points[i][0], q[1] - route.points[i][1]), 0);
  assert.ok(Math.abs(plan.distance - walked) < 0.3, `"${seatLine(plan)}" but the path to the seat is ${walked.toFixed(1)} m`);
});

test('a path that was walked before something else was done is not stretched', () => {
  let w = room([thing('bench')], { at: [0, 0, 8] });
  for (const v of [[0, 8], [0, 6]]) w = apply(w, addWaypointOps(w, 'p', v));
  w = apply(w, [{ op: 'act_person', id: 'p', acts: [{ do: 'dance', at: 5 }] }]);
  assert.match(planSeat(w, 'p', { from: 9, word: 'bench' }).problem, /already walks a path/);
});

test('too far for one clip', () => {
  assert.match(planSeat(room([thing('bench', 'bench-1', [0, 0, 900])], { at: [0, 0, 0] }), 'p', { word: 'bench' }).problem, /too far/);
});

test('the way goes round a house that stands between', () => {
  const w = room([thing('bench'), thing('house', 'house-1', [0, 0, 8], 0, { width: 4, depth: 4 })], { at: [0, 0, 14] });
  const { plan, world } = sit(w, { word: 'bench' }), pts = routeOf(world, 'p').points;
  assert.ok(!plan.problem);
  for (let i = 1; i < pts.length; i++) for (let u = 0; u <= 1; u += 0.02) {
    const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u;
    assert.ok(!(Math.abs(x) < 2 && Math.abs(z - 8) < 2), `through the house at ${x.toFixed(2)},${z.toFixed(2)}`);
  }
});

test('the acts: walking first only when something came before, then sitting down and sitting', () => {
  const plan = { on: 'b', spot: 0, at: 6, walkFrom: 2 };
  assert.deepEqual(seatActs(plan), [{ do: 'sit-down', at: 6, on: 'b' }, { do: 'sit', at: 7.33, on: 'b' }]);
  assert.deepEqual(seatActs(plan, [{ do: 'dance', at: 0 }]).map((a) => a.do), ['walk', 'sit-down', 'sit']);
  assert.deepEqual(seatActs({ ...plan, spot: 1 }, [], 'sit-talk'), [{ do: 'sit-talk', at: 6, on: 'b', spot: 1 }]);
  assert.equal(validateActs(seatActs(plan, [{ do: 'dance', at: 0 }])), null);
});

test('same world, same answer and the same pose', () => {
  const w = room(things2, { at: [1, 0, 3] });
  assert.ok(sitOps(w, 'p'), 'a seat is near');
  assert.deepEqual(sitOps(w, 'p', { from: 1 }), sitOps(w, 'p', { from: 1 }));
  const { world, settled } = sit(w);
  assert.deepEqual(bodyInWorld(entryOf(world), settled), bodyInWorld(entryOf(world), settled));
  assert.deepEqual(bodyAt(entryOf(world), 1.2), bodyAt(entryOf(world), 1.2));
});

// ---- keeping ----
test('one Undo step, and save and load keep what they sit on', () => {
  const store = createStore(room([thing('bench')], { at: [0, 0, 4] })), before = store.getWorld();
  const plan = sitOps(before, 'p', { word: 'bench' });
  store.apply(plan.ops, { internal: true });
  const w = store.getWorld(), acts = w.layers.cast.items[0].acts;
  assert.deepEqual(acts.map((a) => [a.do, a.on, a.spot ?? 0]), [['sit-down', 'bench-1', plan.spot], ['sit', 'bench-1', plan.spot]]);
  assert.deepEqual(validateWorld(w), []);
  const back = loadWorld(saveWorld(w));
  assert.deepEqual(back.layers.cast.items[0].acts, acts);
  assert.deepEqual(bodyInWorld(entryOf(back), plan.at + 3), bodyInWorld(entryOf(w), plan.at + 3));
  assert.ok(store.undo()); assert.deepEqual(store.getWorld(), before);
});

test('the bench taken away afterwards: they sit where they stand and nothing throws', () => {
  for (const at of [[0, 0, 4], [-0.35, 0, 0.6]]) {
    const made = sit(room([thing('bench')], { at }), { word: 'bench' });
    const w = apply(made.world, [{ op: 'remove_item', layer: 'build', id: 'bench-1' }]);
    assert.deepEqual(validateWorld(w), []);
    const e = entryOf(w);
    assert.ok(!('seats' in e));
    for (let t = 0; t < made.settled + 2; t += 0.1) { assert.ok(poseAt(e, t).position.every(Number.isFinite)); assert.ok(bodyAt(e, t).rot.flat().every(Number.isFinite)); }
    const b = bodyInWorld(e, made.settled), r = routeOf(w, 'p'), end = r ? r.points.at(-1) : [at[0], at[2]];
    assert.ok(Math.hypot(b.position[0] - end[0], b.position[2] - end[1]) < 0.01, 'where they stand');
    assert.ok(Math.min(...b.soles) > -0.01);
  }
});

test('before the turn starts the pose is the walk\'s own', () => {
  const { plan, world } = sit(room([thing('bench')], { at: [0, 0, 6] }), { word: 'bench' }), e = entryOf(world), route = routeOf(world, 'p');
  const t = plan.at - TURN - 0.5, s = sampleRoute(route.points, route.speed, t);
  assert.deepEqual([poseAt(e, t).position[0], poseAt(e, t).position[2]], s.position);
  assert.ok(seatOf(itemOf(world, 'bench-1')) && SETTLED > 0);
});

// ---- sentences, with the seats of a real world ----
const say = (text, things, at) => { const w = room(things, { at }); return planSentence(text, { seat: (words, t) => planSeat(w, 'p', { from: t, word: seatNamed(words), boxes: thingBoxes }) }); };
test('"sits" near a seat takes it, far from one stays put', () => {
  assert.equal(say('sits', [thing('bench')], [0, 0, 2]).acts[0].on, 'bench-1');
  assert.deepEqual(say('sits', [thing('bench')], [0, 0, 9]).acts, [{ do: 'sit', at: 0 }]);
});
test('"sits on the floor" and "on the ground" beside a bench stay off the bench', () => {
  for (const text of ['sits on the floor', 'sits down on the ground']) {
    const p = say(text, [thing('bench')], [0, 0, 2]);
    assert.ok(p.acts.every((a) => !a.on), `"${text}" -> ${p.line}`);
  }
});

test('the walk and the seat named in it are one thing, and one clip has one seat', () => {
  const things = [thing('bench', 'bench-1', [0, 0, 0]), thing('chair', 'chair-1', [5, 0, 0])], at = [0, 0, 3];
  const chair = say('walks to the chair and sits', things, at);
  assert.equal(chair.acts.find((a) => a.on)?.on, 'chair-1', chair.line);
  const two = say('sits on the bench, stands up, then sits on the chair', things, at);
  assert.equal(two.acts.length, 0); assert.match(two.line, /one seat in a clip/);
  const again = say('sits on the bench, stands up, then sits down', things, at);
  assert.deepEqual([...new Set(again.acts.filter((a) => a.on).map((a) => a.on))], ['bench-1'], again.line);
});

test('somebody who sits already stays there, without a second path or sitting down again', () => {
  let w = room([thing('bench'), thing('chair', 'chair-1', [6, 0, 0])], { at: [0, 0, 3] });
  const first = sitOps(w, 'p', { word: 'bench' }); w = apply(w, first.ops);
  for (const [what, options] of [['sit-talk', {}], ['sit-down', {}], ['sit-talk', { word: 'bench' }]]) {
    const next = sitOps(w, 'p', { from: first.at + 4, ...options }, what);
    assert.ok(next && !next.problem, next?.problem);
    assert.deepEqual(next.ops.map((o) => o.op), ['act_person']);
    const last = next.ops[0].acts.at(-1);
    assert.deepEqual([last.do, last.on], [what === 'sit-talk' ? 'sit-talk' : 'sit', 'bench-1']);
    smoothOver(apply(w, next.ops), first.at + 6, what);
  }
  assert.ok(sitOps(w, 'p', { from: first.at + 4, word: 'chair' }).problem, 'one walk in a clip');
});
test('a place is not a seat: "in the sun", "by the window", "and waits at the door"', () => {
  assert.equal(seatNamed('Mei sits down and waits at the door'), null);
  const w = room([thing('bench')], { at: [0, 0, 2] });
  for (const words of ['sits down in the sun', 'sits by the window']) {
    assert.equal(seatLoose(words), true, words);
    assert.equal(planSeat(w, 'p', { word: seatNamed(words), loose: true }).on, 'bench-1', words);
  }
  for (const words of ['sits on the trampoline', 'sits in the armchair', 'sits at the table', 'sits']) assert.equal(seatLoose(words), false, words);
});

// ---- a second wish (found by the final review) ----
const typed = (w, text, from) => {
  const had = w.layers.cast.items[0].acts ?? [], plan = planSentence(text, { from, had, moves: w.moves, seat: (words, at, acts) => planSeat(w, 'p', { from: at, acts, word: seatNamed(words), loose: seatLoose(words), boxes: thingBoxes }) });
  return { plan, world: plan.acts.length ? apply(w, [...(plan.ops ?? []), { op: 'act_person', id: 'p', acts: [...had, ...plan.acts].sort((a, b) => a.at - b.at) }]) : w };
};
const pair = (at) => room([thing('bench'), thing('chair', 'chair-1', [8, 0, 0])], { at });
test('from one seat to another: they walk there, no leap back to the first', () => {
  let w = pair([-0.35, 0, 0.6]);
  const a = sitOps(w, 'p', { boxes: thingBoxes }); assert.equal(a.on, 'bench-1'); w = apply(w, a.ops);
  const b = sitOps(w, 'p', { from: 5, word: 'chair', boxes: thingBoxes }); assert.ok(!b.problem, b.problem); w = apply(w, b.ops);
  smoothOver(w, b.at + 3, 'bench, then chair');
  assert.ok(Math.abs(poseAt(entryOf(w), b.at + 2).position[0] - 8) < 0.1);
});
test('another seat chosen while on the way: only the new one is left', () => {
  for (const from of [0, 1]) {
    let w = room([thing('bench', 'bench-1', [-5, 0, 0]), thing('chair', 'chair-1', [5, 0, 0])], { at: [0, 0, 6] });
    w = apply(w, sitOps(w, 'p', { word: 'chair', boxes: thingBoxes }).ops);
    const b = sitOps(w, 'p', { from, word: 'bench', boxes: thingBoxes }); w = apply(w, b.ops);
    assert.deepEqual([...new Set(w.layers.cast.items[0].acts.map((a) => a.on))], ['bench-1']);
    assert.ok(b.distance < 8.5, `straight there, not past the chair: ${b.distance}`);
    smoothOver(w, b.at + 3, `changed at ${from}`);
  }
});
test('a wish that cannot be met is said, not dropped; they do not count as seated after standing up', () => {
  const first = typed(pair([0, 0, 1.4]), 'sits on the bench', 0), chair = typed(first.world, 'walks to the chair and sits', 5);
  assert.equal(chair.plan.acts.length, 0); assert.match(chair.plan.line, /already walks a path/);
  const up = typed(first.world, 'stands up, walks, sits', 5);
  assert.doesNotMatch(up.plan.line, /stays sitting/); assert.match(up.plan.line, /sits down on the bench/);
});
test('nobody sits before the asked time', () => {
  let w = room([thing('bench')], { at: [0, 0, 8] });
  for (const v of [[0, 8], [0, 5]]) w = apply(w, addWaypointOps(w, 'p', v));
  const plan = sitOps(w, 'p', { from: 20, boxes: thingBoxes, word: 'bench' });
  assert.ok(plan.at >= 20, `${plan.at}`);
  smoothOver(apply(w, plan.ops), 24, 'late');
  assert.match(typed(w, 'dances, then sits on the bench', 10).plan.line, /already walks a path/);
});
test('a movement keeps its own name with an "and" in it', () => {
  for (const [words, id] of [['Stand and talk', 'talk'], ['Sit and talk', 'sit-talk'], ['Crouch and wait', 'crouch'], ['sit and chat', 'sit-talk']]) assert.deepEqual(planSentence(words).acts.map((a) => a.do), [id], words);
});
