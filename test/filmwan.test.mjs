// Wan 2.2 on the person's own Modal (requests, answers, estimates, problems), the default engine of a new shot, and what happens when
// MiniMax H3 is refused for the person's country. Pure: fake answers, no network, no engine was run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, setEngine, buildJobPackage, estimateCost, engineInfo, serializeShots, applyKept, markSent, takeRows, ENGINE_IDS } from '../src/film.mjs';
import { adapterById, adapterFor, canEverSend, newShotEngine, pickEngine, afterH3Refusal, H3_SWITCH_LINE, H3_FALLBACK_ENGINE } from '../src/engines.mjs';
import { defaultFpsFor } from '../src/upscale.mjs';
import { TOOLS_BOOK } from '../src/toolbook.mjs';
import * as M from '../src/filmsend-modal.mjs';
import * as H from '../src/filmsend-h3.mjs';

const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', PNG = 'data:image/png;base64,iVBORw0KGgo=', JOB = 'eyJ' + 'a'.repeat(120);
const shot = (engine, end = 3) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end, engine }), 'make_draft');
const request = (id, over = {}) => adapterById(id).buildRequest(shot(id), { signedIn: true, startPicture: JPG, endPicture: PNG, aspect: 16 / 9, pkg: { prompt: ' The street wakes up. ' }, ...over });

test('Wan: both engines are listed after LTX, can send, and say what their one run was like', () => {   // updated: both have now been run once
  assert.deepEqual(M.WAN_IDS, ['wan-modal', 'wanhd-modal']);
  assert.equal(ENGINE_IDS.indexOf('wan-modal'), ENGINE_IDS.indexOf(M.MODAL_ID) + 1);
  for (const id of M.WAN_IDS) {
    assert.equal(canEverSend(id), true); assert.equal(adapterFor(id).id, id);
    assert.match(engineInfo(id).uiNote, /run once from this page, on 27 Dec 2026: 5 s at 480p took/);   // updated: it said "never run"; the owner ran each once on 27 Dec 2026
    assert.equal(adapterById(id).limits.accepts.lastFrame, false);
    assert.equal(adapterById(id).needs.key, 'modal');
  }
  assert.equal(engineInfo('wan-modal').name, 'Wan 2.2 on your own Modal account: start picture');
  assert.equal(engineInfo('wanhd-modal').name, 'Wan 2.2 A14B on your own Modal account: start picture, best quality, slow');
  assert.match(engineInfo('wanhd-modal').uiNote, /about 7 to 15 minutes, and costs the most of the Modal engines/);   // updated: the measured run (443 s) came in under 8 minutes
  assert.deepEqual([defaultFpsFor('wan-modal').fps, defaultFpsFor('wanhd-modal').fps], [24, 16]);
});

test('Wan: the router\'s shape, 480p and 5 s by default, and the end picture is never sent', () => {
  for (const [id, model] of [['wan-modal', 'wan-i2v'], ['wanhd-modal', 'wanhd-i2v']]) {
    const r = request(id);
    assert.equal(r.duration, 5); assert.equal(r.resolution, '480p'); assert.equal('endPicture' in r, false);
    assert.deepEqual(adapterById(id).start(r), { path: '/v1/gen/run', init: { method: 'POST', body: JSON.stringify({ provider: 'modal', model, raw: true, prompt: 'The street wakes up.', images: [JPG], aspect: '16:9', duration: 5, resolution: '480p' }) } });
    assert.equal(request(id, { aspect: 9 / 16, resolution: '720p' }).aspect, '9:16');
    const lines = adapterById(id).confirmLines(r, 0).join(' ');
    for (const re of [/your shot is 3 s; 5 s are made/, /No end picture is sent/, /your own Modal account/, /estimate, not a price/, /tick the box/]) assert.match(lines, re);
  }
});

test('Wan: canSend says what is missing, and the answers are read like the LTX engine\'s', () => {
  const a = adapterById('wan-modal'), why = (o) => a.canSend({ shot: shot('wan-modal'), signedIn: true, startPicture: JPG, ...o }).reasons.join(' | ');
  assert.equal(why({}), ''); assert.equal(why({ endPicture: 'not a picture' }), '', 'an end picture is ignored');
  assert.match(why({ signedIn: false }), /Sign in to Syok AI first/);
  assert.match(why({ startPicture: '' }), /Attach a realistic start picture/);
  assert.match(why({ shot: shot('wan-modal', 6) }), /5 s or less/);
  assert.throws(() => a.buildRequest(shot('wan-modal'), { startPicture: JPG, pkg: { prompt: '' } }), /Write one sentence/);
  assert.deepEqual(a.parseStart({ pending: true, status: 'running', job: JOB }), { taskId: JOB, job: JOB, done: null });
  assert.equal(a.parseStart({ url: 'data:video/mp4;base64,AAAA' }).done.state, 'done');
  assert.deepEqual(a.pollCall({ job: JOB }), { path: `/v1/gen/job?job=${JOB}`, init: { method: 'GET' } });
  assert.equal(a.pollOptions.timeoutMs > 30 * 60000, true, 'waits past the app\'s own limit');
  assert.equal(adapterById('wanhd-modal').pollOptions.timeoutMs > 60 * 60000, true);
  assert.equal(a.finalError(new Error("Your Modal GPU couldn't make this one.")), true);
});

test('Wan: the estimates use only the read prices and the stated times', () => {
  const v = adapterById('wan-modal').estimate({ seconds: 3 });
  assert.deepEqual([v.lowUsd, v.highUsd, v.label], [0.03, 0.29, 'estimate, not measured']);
  for (const re of [/a 3 s 480p clip that took about 48 s on an L40S/, /was not timed/, /US\$0\.000553 a second/, /2 to 5 minutes/, /3 idle minutes/]) assert.match(v.text, re);   // updated: the sentence now sits beside the measured run
  const hd = adapterById('wanhd-modal').estimate({ seconds: 3 });
  assert.deepEqual([hd.lowUsd, hd.highUsd], [0.33, 1.29]);   // updated: the low end is now the measured 443 s, not 480 s
  for (const re of [/US\$0\.33 to US\$0\.81 on an A100 80 GB, up to US\$1\.29/, /7 to 15 minutes/]) assert.match(hd.text, re);   // updated: same reason
  assert.equal(estimateCost({ seconds: 3, engine: 'wan-modal', retakes: 1 }).lowUsd, 0.05);
  assert.match(buildJobPackage(shot('wan-modal')).needs.join(), /start picture/);
});

test('default: a new shot gets MiniMax H3 on the own Modal, or Wan 2.2 once H3 was refused', () => {   // updated: the fallback is Wan 2.2 again (the owner's decision)
  assert.equal(newShotEngine(false), 'h3-modal');
  assert.equal(newShotEngine(true), 'wan-modal');   // updated: the fallback is Wan 2.2 again (the owner's decision, 27 Dec 2026)
  assert.equal(H3_FALLBACK_ENGINE, 'wan-modal');   // updated: same reason
});

test('refusal: a shot the page chose moves to Wan 2.2; a hand-picked or other one is left alone', () => {
  assert.equal(H3_SWITCH_LINE, 'MiniMax H3 is not available where you are, so this shot now uses Wan 2.2, which has no such limit.');   // updated: the fallback is Wan 2.2 again (the owner's decision)
  const auto = { ...shot('h3-modal'), auto: true }, next = afterH3Refusal(auto);
  assert.equal(next.engine, 'wan-modal'); assert.equal(next.takes[0].engine, 'wan-modal'); assert.equal(next.takeLog[0].engine, 'wan-modal'); assert.equal(next.auto, true);   // updated: the fallback is Wan 2.2 again (the owner's decision)
  assert.equal(afterH3Refusal(auto, { unsent: false }).takes[0].engine, 'h3-modal', 'a clip that was made keeps its record');
  const hand = pickEngine(auto, 'h3-modal');
  assert.equal('auto' in hand, false); assert.equal(afterH3Refusal(hand), null);
  assert.equal(afterH3Refusal({ ...auto, engine: M.MODAL_ID }), null);
  assert.equal(afterH3Refusal(transition(auto, 'approve')), null);
  assert.equal(afterH3Refusal(null), null);
  // the router's 451 is what stops the H3 engine, and the free question asks nothing of Modal
  const a = adapterById('h3-modal'), e = Object.assign(new Error('x'), { status: 451, code: 'territory' });
  assert.equal(a.stopped(e), true); assert.equal(a.territory, true);
  assert.deepEqual(H.h3WhereCall(), { path: '/v1/effects/modal/h3/mask/where', init: { method: 'GET' } });
});

test('saved shot lists: engines are kept; an untouched page choice is not stored, a hand pick is', () => {
  const world = { layers: { shoot: { items: [{ kind: 'camera', id: 'c1' }] } } };
  const fresh = (engine) => [{ ...createShot({ id: 's1', cameraId: 'c1', start: 0, end: 3, engine }), auto: true }];
  assert.equal(serializeShots(world, fresh('h3-modal')), null);
  assert.equal(serializeShots(world, fresh('wan-modal')), null);
  const hand = serializeShots(world, [pickEngine(fresh('h3-modal')[0], M.MODAL_ID)]);
  const back = applyKept(hand, world, fresh('h3-modal')).shots[0];
  assert.equal(back.engine, M.MODAL_ID); assert.equal('auto' in back, false);
  const made = serializeShots(world, [{ ...transition(fresh('h3-modal')[0], 'make_draft'), auto: true }]);
  const again = applyKept(made, world, fresh('wan-modal')).shots[0];
  assert.equal(again.engine, 'h3-modal', 'a saved shot keeps its engine'); assert.equal(again.auto, true);
  // a list saved before this change has no mark: whatever it holds is treated as the person's own and never changed
  const old = JSON.parse(made); delete old.shots[0].auto;
  assert.equal(afterH3Refusal(applyKept(JSON.stringify(old), world, fresh('h3-modal')).shots[0]), null);
  assert.equal(setEngine(shot('h3-modal'), 'wan-modal').engine, 'wan-modal');
});

test('the built-in AI can name the engines, and the panel remembers the refusal in the page\'s own storage', () => {
  const t = TOOLS_BOOK.find((x) => x.id === 'film-shots');
  assert.ok(t.asks.includes('use wan 2.2'));
  assert.match(t.does, /Wan 2\.2 \(your Modal\)/);
  const panel = readFileSync(new URL('../site/editor/film-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /keepPut\(H3_NOT_HERE_NAME, '1'\)/);
});

test('the one real run of each Wan engine is recorded, and the note and estimate say it as it was', () => {
  assert.deepEqual(M.WAN_MODAL_RUN, { date: '27 Dec 2026', seconds: 5, resolution: '480p', took: 134, usd: 0.2 });
  assert.deepEqual(M.WANHD_MODAL_RUN, { date: '27 Dec 2026', seconds: 5, resolution: '480p', took: 443, usd: 1.03 });
  assert.equal(Object.isFrozen(M.WAN_MODAL_RUN) && Object.isFrozen(M.WANHD_MODAL_RUN), true);
  for (const [id, took, usd, looked] of [
    ['wan-modal', 134, '0\\.20', /In the one test run, people came out smeared\./],
    ['wanhd-modal', 443, '1\\.03', /In the one test run the picture stayed clean and sharp, but the camera turned the other way from the words\./],
  ]) {
    const said = new RegExp(`On 27 Dec 2026, 5 s at 480p took ${took} seconds and cost about US\\$${usd} on the owner's account: one run is the only guide \\(estimate, not a bill\\)`);
    const note = engineInfo(id).uiNote, e = adapterById(id).estimate({ seconds: 3 });
    assert.match(note, looked); assert.match(note, new RegExp(`took ${took} seconds and cost about US\\$${usd}`)); assert.match(note, /One run, so it is a guide, not a price\./);
    assert.doesNotMatch(note, /never run/); assert.match(e.text, said);
    const r = id === 'wan-modal' ? M.WAN_MODAL_RUN : M.WANHD_MODAL_RUN;
    assert.equal(r.usd >= e.lowUsd && r.usd <= e.highUsd, true, 'the measured cost is inside the range shown');
  }
  assert.equal(M.WAN_TIMES.hdLow <= M.WANHD_MODAL_RUN.took && M.WANHD_MODAL_RUN.took <= M.WAN_TIMES.hdHigh, true);
});

test('a sent take names the engine it was sent with, not the one selected when its draft was made, also after a reload', () => {
  const world = { layers: { shoot: { items: [{ kind: 'camera', id: 'c1' }] } } };
  const fresh = [createShot({ id: 's1', cameraId: 'c1', start: 0, end: 3, engine: 'h3-modal' })];
  // take 1 drafted and sent with H3; take 2 drafted with H3, the engine then changed and the take sent with Wan 2.2
  let s = markSent(transition(fresh[0], 'make_draft'), 1, 'h3-modal');
  s = transition(transition(s, 'retake'), 'make_draft');
  s = setEngine(s, 'wan-modal');
  assert.equal(takeRows(s)[1].engine, 'h3-modal', 'nothing was sent yet: it is still the draft it was');
  s = markSent(s, 2, 'wan-modal');
  assert.deepEqual(takeRows(s).map((t) => t.engine), ['h3-modal', 'wan-modal']);
  assert.deepEqual(s.takeLog.map((t) => t.engine), ['h3-modal', 'wan-modal']);
  assert.deepEqual(s.takes[1].size, engineInfo('wan-modal').draftSize);
  assert.equal(markSent(s, 3, 'wan-modal'), s); assert.equal(markSent(s, 2, 'no-such-engine'), s);
  const back = applyKept(serializeShots(world, [s]), world, fresh).shots[0];
  assert.deepEqual(takeRows(back).map((t) => t.engine), ['h3-modal', 'wan-modal']);
  const old = JSON.parse(serializeShots(world, [s])); delete old.log;   // no usable log: the shot's engine is all there is
  assert.deepEqual(takeRows(applyKept(JSON.stringify(old), world, fresh).shots[0]).map((t) => t.engine), ['wan-modal', 'wan-modal']);
});
