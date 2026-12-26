// Wan 2.2 on the person's own Modal (requests, answers, estimates, problems), the default engine of a new shot, and what happens when
// MiniMax H3 is refused for the person's country. Pure: fake answers, no network, no engine was run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, setEngine, buildJobPackage, estimateCost, engineInfo, serializeShots, applyKept, ENGINE_IDS } from '../src/film.mjs';
import { adapterById, adapterFor, canEverSend, newShotEngine, pickEngine, afterH3Refusal, H3_SWITCH_LINE, H3_FALLBACK_ENGINE } from '../src/engines.mjs';
import { defaultFpsFor } from '../src/upscale.mjs';
import { TOOLS_BOOK } from '../src/toolbook.mjs';
import * as M from '../src/filmsend-modal.mjs';
import * as H from '../src/filmsend-h3.mjs';

const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', PNG = 'data:image/png;base64,iVBORw0KGgo=', JOB = 'eyJ' + 'a'.repeat(120);
const shot = (engine, end = 3) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end, engine }), 'make_draft');
const request = (id, over = {}) => adapterById(id).buildRequest(shot(id), { signedIn: true, startPicture: JPG, endPicture: PNG, aspect: 16 / 9, pkg: { prompt: ' The street wakes up. ' }, ...over });

test('Wan: both engines are listed after LTX, can send, and say they were never run', () => {
  assert.deepEqual(M.WAN_IDS, ['wan-modal', 'wanhd-modal']);
  assert.equal(ENGINE_IDS.indexOf('wan-modal'), ENGINE_IDS.indexOf(M.MODAL_ID) + 1);
  for (const id of M.WAN_IDS) {
    assert.equal(canEverSend(id), true); assert.equal(adapterFor(id).id, id);
    assert.match(engineInfo(id).uiNote, /never run from this page/);
    assert.equal(adapterById(id).limits.accepts.lastFrame, false);
    assert.equal(adapterById(id).needs.key, 'modal');
  }
  assert.equal(engineInfo('wan-modal').name, 'Wan 2.2 on your own Modal account: start picture');
  assert.equal(engineInfo('wanhd-modal').name, 'Wan 2.2 A14B on your own Modal account: start picture, best quality, slow');
  assert.match(engineInfo('wanhd-modal').uiNote, /about 8 to 15 minutes, and costs the most of the Modal engines/);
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
  for (const re of [/a 3 s 480p clip took about 48 s on an L40S/, /was not timed/, /US\$0\.000553 a second/, /2 to 5 minutes/, /3 idle minutes/]) assert.match(v.text, re);
  const hd = adapterById('wanhd-modal').estimate({ seconds: 3 });
  assert.deepEqual([hd.lowUsd, hd.highUsd], [0.36, 1.29]);
  for (const re of [/US\$0\.36 to US\$0\.81 on an A100 80 GB, up to US\$1\.29/, /8 to 15 minutes/]) assert.match(hd.text, re);
  assert.equal(estimateCost({ seconds: 3, engine: 'wan-modal', retakes: 1 }).lowUsd, 0.05);
  assert.match(buildJobPackage(shot('wan-modal')).needs.join(), /start picture/);
});

test('default: a new shot gets MiniMax H3 on the own Modal, or Wan 2.2 once H3 was refused', () => {
  assert.equal(newShotEngine(false), 'h3-modal');
  assert.equal(newShotEngine(true), 'wan-modal');
  assert.equal(H3_FALLBACK_ENGINE, 'wan-modal');
});

test('refusal: a shot the page chose moves to Wan 2.2; a hand-picked or other one is left alone', () => {
  assert.equal(H3_SWITCH_LINE, 'MiniMax H3 is not available where you are, so this shot now uses Wan 2.2, which has no such limit.');
  const auto = { ...shot('h3-modal'), auto: true }, next = afterH3Refusal(auto);
  assert.equal(next.engine, 'wan-modal'); assert.equal(next.takes[0].engine, 'wan-modal'); assert.equal(next.takeLog[0].engine, 'wan-modal'); assert.equal(next.auto, true);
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
