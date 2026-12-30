// "What should this person do?" and "Describe a new movement" (src/motionjob.mjs): the sentence, the request, the refusals, and the answer of
// the movement model turned into one of the world's own movements. The model was NOT run: every answer here is made up, in the answer's shape
// (the joints of the contract, a T-pose person of another size than ours, turns about the world's axes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { restOf, outlineOf, JOINTS, PARENT, JOINT } from '../src/skeleton.mjs';
import { retarget, decodeClip, clipFromBase64, legLength, qMul, qNorm, qRot, SOURCE_LEG } from '../src/movements.mjs';
import { validateMoves, travelAt } from '../src/acts.mjs';
import { applyOperations, AGENT_OPS, OP_NAMES } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { toolById } from '../src/toolbook.mjs';
import { planSentence, readParts, motionRequest, pathFromRoute, pathSentences, motionRefusal, motionStatus, motionStarted, readMotionJob, convertResult, convertClip, motionEstimate, oneActionEach, PATH_LEG, MAX_SOURCE_FRAMES } from '../src/motionjob.mjs';
import { fakeMotion, turnAbout, ID, SCALE } from './helpers/fake-motion.mjs';
import { fk } from './movements-help.mjs';

const LOOK = { build: 'average', height: 1.7 };
const FIGURE = restOf(LOOK).joints;
// Our figure's joints at every frame of a converted movement, with its travel.
function onOurFigure(move) {
  const clip = { ...decodeClip(clipFromBase64(move.data), move.frames) };
  const out = retarget(clip, restOf(LOOK), { outline: outlineOf(LOOK) });
  return Array.from({ length: out.frames }, (_, f) => fk(LOOK, { rot: JOINTS.map((_, j) => Array.from(out.rot.subarray((f * JOINTS.length + j) * 4, (f * JOINTS.length + j) * 4 + 4))), root: [0, 1, 2].map((k) => out.root[f * 3 + k]) }).P);
}
const near = (got, want, what, limit = 0.02) => assert.ok(Math.hypot(...got.map((v, k) => v - want[k])) <= limit, `${what}: ${got.map((v) => v.toFixed(3))} should be ${want.map((v) => v.toFixed(3))}`);
const LIMBS = ['elbow_L', 'wrist_L', 'knee_L', 'ankle_L', 'elbow_R', 'wrist_R', 'knee_R', 'ankle_R'];
// The made-up person is our figure (arms straight out) SCALE times as large, so what is expected on ours is their joints divided by SCALE.
function matches(answer, frames = [0, 0.5, 1]) {
  const move = convertResult(answer), got = onOurFigure(move);
  for (const at of frames) {
    const n = Math.round(at * (move.frames - 1)), want = answer.world[n * 2];
    for (const name of LIMBS) near(got[n][JOINT[name]], want[JOINT[name]].map((v) => v / SCALE), `${name} at frame ${n}`);
  }
  return { move, got };
}

test('a raised left arm stays the left arm, and lands where it was', () => {
  const up = turnAbout([0, 0, 1], 90);
  const answer = fakeMotion({ frames: 31, pose: () => ({ turns: { shoulder_L: up, elbow_L: up, wrist_L: up } }) });
  const { got } = matches(answer);
  assert.ok(got[0][JOINT.wrist_L][1] > got[0][JOINT.shoulder_L][1] + 0.4 && got[0][JOINT.wrist_L][0] > 0, 'the left wrist is above the left shoulder, on +x');
  assert.ok(Math.abs(got[0][JOINT.wrist_R][1] - got[0][JOINT.shoulder_R][1]) < 0.02 && got[0][JOINT.wrist_R][0] < -0.4, 'the right arm is still straight out');
});

test('a person who sits comes out sitting, with feet on the floor', () => {
  const thigh = turnAbout([1, 0, 0], -90);
  const answer = fakeMotion({ frames: 61, sit: (f) => Math.min(1, f / 30), pose: (f) => { const a = Math.min(1, f / 30), q = turnAbout([1, 0, 0], -90 * a); return { turns: { hip_L: q, hip_R: q } }; } });
  const { got } = matches(answer);
  const end = got.at(-1);
  assert.ok(end[JOINT.hips][1] < got[0][JOINT.hips][1] - 0.3, 'the hips came down');
  for (const side of ['L', 'R']) { assert.ok(end[JOINT[`knee_${side}`]][2] > end[JOINT[`hip_${side}`]][2] + 0.3, `knee ${side} in front`); near([0, end[JOINT[`ankle_${side}`]][1], 0], [0, 0.08, 0], `ankle ${side} height`); }
  assert.ok(thigh);
});

test('a walk of 2 m: 30 pictures a second become 15, the travel is split from the hips, and feet are on the floor', () => {
  const answer = fakeMotion({ frames: 91, walk: 2 * SCALE });   // 2 metres of our figure
  const { move, got } = matches(answer, [0, 0.25, 0.5, 0.75, 1]);
  assert.equal(move.fps, 15); assert.equal(move.frames, 46); assert.equal(move.loop, false);
  assert.ok(Math.abs(got.at(-1)[JOINT.hips][2] - got[0][JOINT.hips][2] - 2) < 0.02, `walked ${got.at(-1)[JOINT.hips][2] - got[0][JOINT.hips][2]}`);
  const clip = decodeClip(clipFromBase64(move.data), move.frames);
  assert.ok(clip.travel.at(-1)[2] > 1.9 * SOURCE_LEG / legLength(FIGURE.map((j) => j.pos)), 'the travel carries the distance');
  assert.ok(clip.hips.every((h) => Math.abs(h[2]) < 0.2), 'the hips only sway');
  assert.ok(clip.low.every((l) => l[1] >= 0 && l[2] >= 0 && Math.min(l[1], l[2]) < 0.02), 'a foot is always down');
});

test('without a path the movement starts facing the person\'s own front', () => {
  const turned = turnAbout([0, 1, 0], 90);
  const answer = fakeMotion({ frames: 31, pose: () => ({ turns: Object.fromEntries(JOINTS.map((n) => [n, turned])) }) });
  const got = onOurFigure(convertResult(answer));
  assert.ok(got[0][JOINT.wrist_L][0] > 0.4 && Math.abs(got[0][JOINT.wrist_L][2]) < 0.05, `left wrist ${got[0][JOINT.wrist_L]}`);
});

test('a path: sized for the model\'s person, and the movement travels the world\'s own distance whatever that person measures', () => {
  const route = { points: [[1, 1], [3, 1]], speed: 1 }, p = pathFromRoute(route, 1);
  assert.equal(p.seconds, 2); assert.equal(p.heading, 90); assert.deepEqual(p.first, [1, 1]);
  const leg = legLength(FIGURE.map((j) => j.pos));
  assert.equal(p.path[0].join(), '0,0,0');
  assert.ok(Math.abs(p.path[1][1]) < 0.001 && Math.abs(p.path[1][2] - (2 * PATH_LEG) / leg) < 0.002, `in the person's own frame it goes straight ahead: ${p.path[1]}`);
  const answer = fakeMotion({ frames: 61, walk: p.path[1][2] });
  const move = convertResult(answer, { name: 'walks there', text: 'walks there', along: true });
  const entry = { id: 'p', kind: 'person', scale: 1, look: LOOK, base: { heading: p.heading }, acts: [{ do: 'my:aaaaaaaa', at: 0 }], moves: { aaaaaaaa: move } };
  const [x, z] = travelAt(entry, 10);
  near([x, 0, z], [2, 0, 0], 'where it ends');
  assert.match(pathFromRoute({ points: [[0, 0], [50, 0]], speed: 1 }, 1).problem, /at most 30 seconds/);
  const long = pathFromRoute({ points: [[0, 0], [60, 0]], speed: 3 }, 1), kept = convertResult(fakeMotion({ frames: 601, walk: long.path[1][2] }), { along: true });
  const [lx, lz] = travelAt({ ...entry, base: { heading: long.heading }, moves: { aaaaaaaa: kept } }, 30);
  near([lx, 0, lz], [60, 0, 0], 'where a long path ends', 0.1);
  assert.match(pathFromRoute(null, 1).problem, /no walking path/);
  assert.deepEqual(pathSentences('walks', 24).map((s) => s.seconds), [8, 8, 8]);
  assert.ok(motionRequest({ sentences: pathSentences('walks', 29.99), path: p.path }));
});

test('the answer is refused when broken, too long or not ours', () => {
  const good = fakeMotion({ frames: 31 });
  const bad = (change, why) => assert.throws(() => convertClip({ ...structuredClone(good), ...change }), why);
  bad({ version: 2 }, /another version/);
  bad({ fps: 24 }, /30 pictures/);
  bad({ frames: MAX_SOURCE_FRAMES + 1 }, /longer than 30 seconds/);
  bad({ frames: 1 }, /no movement/);
  bad({ frames: 30 }, /wrong size/);
  bad({ joints: [...good.joints].reverse() }, /joints/);
  bad({ rest: { pos: good.rest.pos.slice(1), end: good.rest.end } }, /joints of the body/);
  bad({ rest: { pos: good.rest.pos.map((p) => p.map((v) => v * 10)), end: good.rest.end } }, /not right/);
  bad({ turn: good.turn.slice(4) }, /turns are the wrong size/);
  bad({ turn: Buffer.alloc(31 * 17 * 8).toString('base64') }, /turn is not right/);
  const nan = Buffer.from(good.root, 'base64'); nan.writeFloatLE(NaN, 12);
  bad({ root: nan.toString('base64') }, /not a number/);
  bad({ contacts: '' }, /foot contacts/);
  assert.throws(() => convertClip(null), /cannot read/);
  assert.ok(convertResult(fakeMotion({ frames: 900, walk: 40 })).far > 1);
  assert.equal(convertResult(fakeMotion({ frames: 900 })).frames, 450);
});

test('a sentence becomes ready movements one after another, and the parts with none are named', () => {
  assert.deepEqual(readParts('sits down, waits, then waves').map((p) => p.id), ['sit-down', 'stand', null]);
  assert.deepEqual(readParts('walks and then dances and talks. Sits').map((p) => p.id), ['walk', 'dance', 'talk', 'sit']);
  assert.deepEqual(readParts('then, ,'), []);
  const p = planSentence('sits down, waits, then waves');
  assert.deepEqual(p.acts, [{ do: 'sit-down', at: 0 }, { do: 'sit', at: 1.3 }]);
  assert.deepEqual(p.missing, [{ words: 'waves', at: 5.3 }]);
  assert.match(p.line, /^I understood: Sit down at 0 s, Sit at 1.3 s, no ready movement for “waves”/);
  const after = planSentence('dance', { had: [{ do: 'sit-down', at: 2 }] });
  assert.equal(after.acts[0].at, 3.3);
  const walk = planSentence('sits down', { walk: { start: 0, end: 5.04 } });
  assert.equal(walk.acts[0].at, 5.1); assert.match(walk.line, /after they finish walking/);
  assert.equal(planSentence('jogs', { walk: { start: 0, end: 5 } }).acts[0].at, 0);
  assert.match(planSentence('  ').line, /Type what/);
});

test('the request: 1 to 5 sentences of 1 to 10 seconds, 30 in all', () => {
  assert.deepEqual(motionRequest({ sentences: [{ text: ' waves ', seconds: '4' }] }), { segments: [{ text: 'waves', seconds: 4 }], heading: 0 });
  const s = (n, seconds) => Array.from({ length: n }, () => ({ text: 'x', seconds }));
  for (const [list, why] of [[[], /Describe/], [s(6, 1), /at most 5/], [[{ text: '!!', seconds: 3 }], /some words/], [s(1, 11), /1 to 10/], [s(1, 0.5), /1 to 10/], [s(4, 9), /at most 30/], [[{ text: 'x'.repeat(201), seconds: 2 }], /200 characters/]]) assert.throws(() => motionRequest({ sentences: list }), why);
});

test('refusals say whether a run may have started; no time or price is made up', () => {
  const r = (status, message, data) => motionRefusal(Object.assign(new Error(message), { status, data }));
  assert.equal(r(409, 'x', { weights: 'downloading' }).unsure, false);
  assert.match(r(409, 'x', { weights: 'downloading' }).message, /still downloading/);
  assert.match(r(404, 'not found').message, /not available on your Syok account yet/);
  for (const m of ['Your Modal app is an older one without movements. To update it, open Providers.', 'Movements are not set up on this engine.']) assert.equal(r(502, m).unsure, false);
  assert.equal(r(400, 'Connect your app first.').unsure, false);
  assert.equal(r(502, 'Modal returned an error.').unsure, true);
  assert.match(r(undefined, 'Failed to fetch').message, /may have started/);
  assert.equal(motionStatus({ kind: 'motion', swap: { state: 'generating', step: 'Making the movement' } }).state, 'running');
  assert.throws(() => motionStatus({ kind: 'mesh', swap: { state: 'done' } }));
  assert.throws(() => motionStarted({}), /may have started/);
  assert.equal(readMotionJob('{"job":"nope"}'), null);
  assert.ok(readMotionJob(JSON.stringify({ job: '0123456789abcdef', person: 'p', at: 1, startedAt: 1, along: null })));
  assert.match(motionEstimate(), /took 42 seconds with its start, about US\$0\.02 with the minute the card stays on afterwards; yours can differ/);
  assert.deepEqual(motionEstimate().match(/US\$\d+\.\d+/g), ['US$0.02', 'US$0.000206']);
});

test('add_move and remove_move: checked, one world, gone with every use; outside agents may use them; not typed words', () => {
  const move = convertResult(fakeMotion({ frames: 31 }), { name: 'waves', text: 'waves' });
  assert.equal(validateMoves({ abcdefgh: move }), null);
  const base = applyOperations(createWorld('w'), [{ op: 'add_cast', id: 'p', kind: 'person', position: [0, 0, 0] }]);
  const w = applyOperations(base, [{ op: 'add_move', key: 'abcdefgh', move }, { op: 'act_person', id: 'p', acts: [{ do: 'my:abcdefgh', at: 0 }, { do: 'sit', at: 3 }] }], { internal: true });
  assert.deepEqual(validateWorld(w).errors ?? [], []);
  const gone = applyOperations(w, [{ op: 'remove_move', key: 'abcdefgh' }], { internal: true });
  assert.equal(gone.moves, undefined); assert.deepEqual(gone.layers.cast.items[0].acts, [{ do: 'sit', at: 3 }]);
  for (const bad of [{ op: 'add_move', key: 'abcdefgh', move }, { op: 'add_move', key: 'BAD', move }, { op: 'add_move', key: 'bbbbbbbb', move: { ...move, frames: 9 } }, { op: 'remove_move', key: 'zzzzzzzz' }]) assert.throws(() => applyOperations(w, [bad], { internal: true }), JSON.stringify(bad).slice(0, 60));
  const full = applyOperations(base, Array.from({ length: 20 }, (_, i) => ({ op: 'add_move', key: `key000${String(i).padStart(2, '0')}`, move })), { internal: true });
  assert.throws(() => applyOperations(full, [{ op: 'add_move', key: 'onemore1', move }], { internal: true }), /at most 20/);
  assert.ok(AGENT_OPS.add_move && AGENT_OPS.remove_move && !OP_NAMES.includes('add_move'));
  const tool = toolById('person-make-move');
  assert.equal(tool.spends, true); assert.match(tool.does, /Only when none of the ready movements/);
  assert.ok(PARENT && ID && qMul && qNorm && qRot);
});

test('somebody who sat down waits and talks sitting, and stands up before dancing', () => {
  const ids = (text, had) => planSentence(text, { had }).acts.map((a) => a.do);
  assert.deepEqual(ids('sits down, waits, then dances'), ['sit-down', 'sit', 'stand-up', 'dance']);
  assert.deepEqual(ids('sits down, talks, stands up, waits'), ['sit-down', 'sit-talk', 'stand-up', 'stand']);
  assert.deepEqual(ids('waits', [{ do: 'sit-down', at: 0 }]), ['sit']);
  assert.deepEqual(ids('crouches, waits'), ['crouch', 'crouch']);
  assert.deepEqual(ids('waits, talks'), ['stand', 'talk']);
});

test('a paid movement is never refused for going far or for a few pictures over 30 seconds', () => {
  for (const metres of [5, 20, 90]) {
    const move = convertResult(fakeMotion({ frames: 904, walk: metres }), { name: 'far' });
    assert.equal(validateMoves({ abcdefgh: move }), null);
    assert.equal(move.far === undefined, metres === 5);
    const end = decodeClip(clipFromBase64(move.data), move.frames, move.far).travel.at(-1), went = Math.hypot(end[0], end[2]);
    const wanted = metres * (898 / 903) * SOURCE_LEG / legLength(fakeMotion({ frames: 4 }).rest.pos);
    assert.ok(Math.abs(went - wanted) < 0.3, `${metres} m: ${went} against ${wanted}`);
  }
  assert.match(validateMoves({ abcdefgh: { ...convertResult(fakeMotion({ frames: 30, walk: 1 }), {}), far: 99 } }), /far must be/);
  assert.equal(motionRequest({ sentences: [6.02, 6.02, 6.02, 6.02, 5.92].map((seconds) => ({ text: 'walks', seconds })) }).segments.length, 5);
});

test('every action gets a sentence of its own: the model does only the first thing a sentence says', () => {
  const cut = (text, seconds) => oneActionEach([{ text, seconds }]).map((s) => [s.text, s.seconds]);
  assert.deepEqual(cut('a person waves happily with the right hand, then bows politely', 6), [['a person waves happily with the right hand', 3], ['a person bows politely', 3]]);
  assert.deepEqual(cut('waves and then sits down then claps', 10), [['a person waves', 3.34], ['a person sits down', 3.33], ['a person claps', 3.33]]);
  assert.deepEqual(cut('she strengthens her grip', 4), [['she strengthens her grip', 4]]);
  assert.deepEqual(cut('bows, then waves', 1.5), [['a person bows, then waves', 1.5]], 'too short to share out');
  assert.deepEqual(cut('Mei waves', 3), [['Mei waves', 3]]);
  const many = oneActionEach(Array.from({ length: 4 }, () => ({ text: 'waves, then bows', seconds: 4 })));
  assert.equal(many.length, 5, 'never more than the app takes');
  assert.equal(motionRequest({ sentences: many }).segments.reduce((n, s) => n + s.seconds, 0), 16);
});

// ---------- sitting on a seat ----------
const onBench = { on: 'bench-1', spot: 0, at: 6, walkFrom: 0, distance: 5, label: 'the bench', ops: [{ op: 'add_item' }] };
const seatIs = (by) => (words, at) => ({ ...by, at: Math.max(by.at, at) });

test('a sentence that sits uses the seat: sit down, sit, and the way there comes back as ops', () => {
  const p = planSentence('sits on the bench', { seat: seatIs(onBench) });
  assert.deepEqual(p.acts, [{ do: 'sit-down', at: 6, on: 'bench-1' }, { do: 'sit', at: 7.33, on: 'bench-1' }]);
  assert.deepEqual(p.ops, onBench.ops);
  assert.match(p.line, /walks 5\.0 m to the bench and sits down at 6 s/);
  assert.deepEqual(planSentence('sits', { seat: () => null }).acts, [{ do: 'sit', at: 0 }], 'no seat near: where they stand');
  assert.deepEqual(planSentence('sits', { seat: () => ({ problem: 'no seat free' }) }), { acts: [], missing: [], line: 'no seat free' });
});

test('"walks to the chair and sits" sits on the chair', () => {
  const asked = [];
  const p = planSentence('walks to the chair and sits', { seat: (words, at) => { asked.push(words); return { ...onBench, on: 'chair-1' }; } });
  assert.ok(p.acts.some((a) => a.on === 'chair-1'), `acts ${JSON.stringify(p.acts)}; line: ${p.line}`);
  assert.ok(asked.some((w) => /chair/.test(w)), `the chair is asked for: ${JSON.stringify(asked)}`);
});

test('what follows the sitting is not lost: "sits on the bench and talks"', () => {
  const p = planSentence('sits on the bench and talks', { seat: seatIs(onBench) });
  assert.ok(p.acts.some((a) => a.do === 'sit-talk' || a.do === 'talk'), `acts ${JSON.stringify(p.acts)}`);
});

test('a second seat that is named is asked for, not swapped for the first one', () => {
  const p = planSentence('sits on the bench, stands up, then sits on the chair', { seat: (words, at) => (/chair/.test(words) ? { ...onBench, on: 'chair-1', ops: [], walkFrom: undefined, at } : { ...onBench, at: Math.max(at, 6) }) });
  const last = p.acts.filter((a) => a.do === 'sit-down').at(-1);
  assert.ok(!last || last.on === 'chair-1', `sits again on ${last?.on}; line: ${p.line}`);
});
test('sitting on the floor is not the ready sitting, which is as high as a chair', () => {
  const p = planSentence('dances, then sits on the floor and talks');
  assert.deepEqual(p.acts.filter((a) => /^sit/.test(a.do)), []);
  assert.equal(p.missing.length, 1); assert.match(p.missing[0].words, /floor/);
});
