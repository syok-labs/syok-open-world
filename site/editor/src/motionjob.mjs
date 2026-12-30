// "What should this person do?": a typed sentence matched to the ready movements, and "Describe a new movement" made by NVIDIA Kimodo on the
// person's OWN Modal account. PURE: no DOM, no storage, no network, no keys. This is the ONE place that knows the router's movement routes and
// how its answer becomes one of the world's own movements (acts.mjs / movements.mjs encodeClip). site/editor/act-panel.js draws it.
// No movement has been made through this code yet: the engine has not been run, so no time or cost per movement is known.
import { findMovement, BY_ID, GAITS, FPS, MY_FPS, SOURCE_REST, SOURCE_LEG, ALIGNED, legLength, encodeClip, clipToBase64, farOf, qMul, qInv, qNorm, qRot, qBetween } from './movements.mjs';
import { JOINTS, PARENT, restOf } from './skeleton.mjs';
import { MAX_FRAMES } from './acts.mjs';
import { seatActs, seatLine, seatNamed, isSeatWord, onFloor, SETTLED } from './sit.mjs';
import { figureScale } from './look.mjs';
import { sampleRoute } from './routes.mjs';

const JN = JOINTS.length;
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- a sentence -> ready movements ----------
export const LOOP_SECONDS = 4, WAIT_SECONDS = 3, NEW_SECONDS = 4;
export const readySeconds = (id) => { const e = BY_ID.get(id); return !e ? NEW_SECONDS : e.loop ? (id === 'stand' ? WAIT_SECONDS : LOOP_SECONDS) : Math.max(0.5, Math.ceil(e.seconds * 10) / 10); };
// How long one act of a person lasts when nothing follows it: what comes next is put after this.
export function actSeconds(act, moves) {
  if (act.do.startsWith('my:')) { const m = moves?.[act.do.slice(3)]; return (m ? (m.frames - 1) / m.fps : NEW_SECONDS) / (act.speed ?? 1); }
  return readySeconds(act.do) / (BY_ID.get(act.do)?.loop ? 1 : act.speed ?? 1);
}
// Split at commas, full stops, "then" and "and then"; a part that is not ready but is two ready ones joined by "and" is both.
export function readParts(text) {
  const parts = String(text ?? '').slice(0, 2000).split(/\s*(?:[,;!?]|\.(?=\s|$)|\band\s+then\b|\bthen\b)\s*/i).map((s) => s.replace(/^(?:and|then)\s+/i, '').trim()).filter((s) => s && !/^(?:and|then)$/i.test(s));
  return parts.flatMap((words) => {
    const both = words.split(/\s+and\s+/i), whole = onFloor(words) ? null : findMovement(words);   // the ready sitting is as high as a chair
    if (whole && !/ (?:on|in|at|to|by) (?:a|an|the) .* and /i.test(words)) return [{ words, id: whole.id }];   // "sit and talk" is one movement; "walks to the chair and sits" is two
    if (both.length > 1 && both.every((w) => findMovement(w))) return both.map((w) => ({ words: w, id: onFloor(w) ? null : findMovement(w).id }));
    if (whole) return [{ words, id: whole.id }];
    return [{ words, id: null }];
  });
}
// Somebody who sat down waits and talks sitting, and stands up before doing anything that is done standing.
const SITTING = new Set(['sit-down', 'sit', 'sit-talk']);
function seatedParts(parts, last) {
  let now = last?.do ?? '';
  return parts.flatMap((p) => {
    const before = now, waits = p.id === 'stand' && !/\bstand/i.test(p.words);
    let id = p.id;
    if (before === 'crouch' && waits) id = 'crouch';
    if (SITTING.has(before)) {
      if (waits) id = 'sit';
      else if (id === 'talk') id = 'sit-talk';
      else if (id === 'stand') id = 'stand-up';
      else if (id === 'sit-down') id = 'sit';
    }
    now = id ?? '';
    return id && SITTING.has(before) && !SITTING.has(id) && id !== 'stand-up' ? [{ words: 'stand up', id: 'stand-up' }, { ...p, id }] : [{ ...p, id }];
  });
}
// The acts a sentence asks for, one after another. from: the preview time; had: the person's acts; walk: { start, end } of their route or null.
// seat(words, at, acts): where they would sit (sit.mjs planSeat) when they do these acts before, or null for the spot they stand on. Its route operations come back as `ops`.
// -> { acts: [{ do, at }], missing: [{ words, at }], line } (a missing part keeps its place in time for "Make it with AI")
export function planSentence(text, { from = 0, had = [], moves = {}, walk = null, seat = null } = {}) {
  const parts = seatedParts(readParts(text), had.at(-1));
  if (!parts.length) return { acts: [], missing: [], line: 'Type what the person should do, for example: sits down, waits, then dances.' };
  const last = had.at(-1);
  let at = Math.max(from, last ? last.at + actSeconds(last, moves) : 0), afterWalk = false;
  // a movement that is not a walk, started while they are still on their way, would slide them along the ground
  if (walk && at < walk.end && !(parts[0].id && GAITS.includes(parts[0].id))) { at = walk.end; afterWalk = true; }
  at = Math.ceil(at * 10 - 1e-6) / 10 || 0;
  const acts = [], missing = [], said = [];
  let sat = null, seated = SITTING.has(last?.do), towards = null;
  for (const [n, p] of parts.entries()) {
    const when = r2(at), next = parts[n + 1], goal = seat && GAITS.includes(p.id) && SITTING.has(next?.id) && !seatNamed(next.words) && !onFloor(next.words) && /\b(?:to|towards?|over to|up to)\s+((?:a|an|the)\s+.+)$/i.exec(p.words)?.[1];
    const there = goal && !sat ? seat(`sits on ${goal}`, when, [...had, ...acts]) : null;
    if (there?.problem && isSeatWord(goal)) return { acts: [], missing: [], line: there.problem };
    if (there && !there.problem) { towards = `sits on ${goal}`; continue; }   // "walks to the chair and sits": one thing, the walk belongs to the sitting
    const asked = towards ?? p.words; towards = null;
    if (SITTING.has(p.id) && !seated && seat && !onFloor(p.words)) {
      const other = sat && seatNamed(p.words) ? seat(p.words, when, [...had, ...acts]) : null;
      if (other?.problem) return { acts: [], missing: [], line: other.problem };
      if (other && other.on !== sat.on) return { acts: [], missing: [], line: `A person can walk to one seat in a clip: ${sat.label} or ${other.label}. Nothing was added.` };
      const found = sat ? { ...sat, ops: [], at: when, walkFrom: undefined } : seat(asked, when, [...had, ...acts]);
      if (found?.problem) return { acts: [], missing: [], line: found.problem };
      if (found) {
        const rest = p.id === 'sit' || n === parts.length - 1;
        acts.push(...seatActs(found, [...had, ...acts], p.id, rest)); said.push(seatLine(found));
        at = found.at + SETTLED + (p.id === 'sit' ? LOOP_SECONDS : 0); at = Math.ceil(at * 10 - 1e-6) / 10;
        sat ??= found; seated = true; afterWalk = false;
        continue;
      }
    }
    seated = SITTING.has(p.id) || (seated && p.id === 'sit');
    if (p.id) { acts.push({ do: p.id, at: when }); said.push(`${BY_ID.get(p.id).name} at ${when} s`); at += readySeconds(p.id); }
    else { missing.push({ words: p.words.slice(0, 200), at: when }); said.push(`no ready movement for “${p.words.slice(0, 60)}” (place kept at ${when} s)`); at += NEW_SECONDS; }
  }
  return { acts, missing, end: r2(at), ...(sat?.ops.length ? { ops: sat.ops } : {}), line: `I understood: ${said.join(', ')}.${afterWalk ? ' This starts after they finish walking.' : ''}` };
}

// ---------- the job ----------
export const MOTION_PATH = '/v1/effects/modal/motion';
export const MOTION_KEY = 'modalh3';
export const MOTION_JOB_KEY = 'syok-open-world:motion-job';   // a paid run that is not in the world yet (a job code names a job; it holds no key)
export const MOTION_POLL_FOR_MS = 25 * 60000;
export const MAX_SENTENCES = 5, MIN_SECONDS = 1, MAX_SECONDS = 10, MAX_TOTAL = 30, MAX_TEXT = 200;
export const MAX_PATH_POINTS = 60, MAX_PATH_METRES = 100;
export const MAX_SOURCE_FRAMES = MAX_TOTAL * FPS + MAX_SENTENCES;   // the app rounds every sentence to whole pictures, so 30 s can be a few more
// modal.com/pricing as read on 14 Dec 2026; prices change. The app's default card for movements is the L4; its one run is capped at 10 minutes.
export const L4_USD_PER_SECOND = 0.000206;
// A leg of the movement model's own person, metres. Measured from its own skeleton: it only sets how long a walking path looks to the model; the path followed in the
// world is exact whatever the model's person measures.
export const PATH_LEG = 0.856;
export const MOTION_NOTE = 'Made with NVIDIA Kimodo. It makes one person’s body movement from your words; it does not make fingers or faces.';
export const MOTION_NOT_CONNECTED = 'Your Modal app is not connected: connect it in the main Syok app under Providers (the same Modal app MiniMax H3 uses).';
export const motionEstimate = () => `This runs once on your own Modal account, which bills you. The one run timed so far (6 seconds of movement, 30 Dec 2026) took 42 seconds with its start, about US$0.02 with the minute the card stays on afterwards; yours can differ. The app’s card for this (L4, unless you changed it) costs US$${L4_USD_PER_SECOND} a second (modal.com/pricing, read 14 Dec 2026), and one run is stopped after 10 minutes. The first time, the model files (about 2.4 GB) download to your account before anything can run.`;

const JOB = /^[0-9a-f]{16}$/;
export const isMotionJob = (job) => typeof job === 'string' && JOB.test(job);
const jobCode = (job) => { if (!isMotionJob(job)) throw new Error('bad job code'); return job; };

// sentences [{ text, seconds }] (and a path) -> the request body, or an Error with a plain line.
export function motionRequest({ sentences, path, seed } = {}) {
  if (!Array.isArray(sentences) || !sentences.length) throw new Error('Describe the movement in a few words first.');
  if (sentences.length > MAX_SENTENCES) throw new Error(`Use at most ${MAX_SENTENCES} sentences.`);
  const segments = sentences.map((s) => {
    const text = String(s?.text ?? '').trim();
    if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('Every sentence needs some words.');
    if (text.length > MAX_TEXT) throw new Error(`A sentence can be at most ${MAX_TEXT} characters.`);
    const seconds = Number(s.seconds);
    if (!(seconds >= MIN_SECONDS && seconds <= MAX_SECONDS)) throw new Error(`Each sentence takes ${MIN_SECONDS} to ${MAX_SECONDS} seconds.`);
    return { text, seconds: r2(seconds) };
  });
  const total = segments.reduce((n, s) => n + s.seconds, 0);
  if (total > MAX_TOTAL + 1e-9) throw new Error(`Together the sentences can take at most ${MAX_TOTAL} seconds.`);
  const body = { segments, heading: 0 };   // always facing the person's own front; the world turns the result their way
  if (path !== undefined) body.path = path;
  if (seed !== undefined) body.seed = seed;
  return body;
}

// The model does only the first thing a sentence says ("waves, then bows" came back without the bow, 30 Dec 2026), so every action gets a
// sentence of its own, written the way its own examples are ("A person bows."). The seconds typed are shared out; never more than the limit.
const WHO = /^(?:an?|the|he|she|they|his|her|their|someone|somebody|one)\b/i;
export function oneActionEach(sentences) {
  let room = MAX_SENTENCES - sentences.length;
  return sentences.flatMap(({ text, seconds }) => {
    const words = String(text ?? '').trim(), parts = words.split(/\s*[,;.]?\s*\b(?:and\s+)?then\b[\s,]*/i).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
    const who = (s) => (!WHO.test(s) && /^[a-z]+(?:s|ing)\b/.test(s) ? `a person ${s}` : s), all = Number(seconds), n = parts.length;
    if (n < 2 || n - 1 > room || !(all / n >= MIN_SECONDS)) return [{ text: who(words), seconds }];
    room -= n - 1;
    const each = Math.floor((all / n) * 100) / 100;
    return parts.map((s, i) => ({ text: who(s), seconds: i ? each : r2(all - each * (n - 1)) }));
  });
}

// The person's walking route as the path of a request: seconds by its speed, in the person's own frame (front = +z), sized for the model's
// person. size = the member's scale x the figure's height factor. -> { path, seconds, heading, first } or { problem }.
const figureLeg = () => legLength(restOf({ build: 'average' }).joints.map((j) => j.pos));
export function figureSize(entry) { return (entry?.scale ?? 1) * (entry?.look ? figureScale(entry.look) : 1); }
export function pathFromRoute(route, size = 1) {
  if (!route || !(route.points?.length > 1) || !(route.speed > 0)) return { problem: 'This person has no walking path yet.' };
  const points = route.points.filter((p, i) => !i || Math.hypot(p[0] - route.points[i - 1][0], p[1] - route.points[i - 1][1]) > 0.01);
  if (points.length < 2) return { problem: 'This walking path has no length.' };
  if (points.length > MAX_PATH_POINTS) return { problem: `This walking path has more than ${MAX_PATH_POINTS} points, so a movement cannot follow it.` };
  let length = 0;
  const along = points.map((p, i) => { if (i) length += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]); return length; });
  const seconds = length / route.speed;
  if (seconds > MAX_TOTAL) return { problem: `Walking this path takes ${Math.ceil(seconds)} seconds. A movement can follow a path of at most ${MAX_TOTAL} seconds: make it shorter or faster.` };
  if (seconds < MIN_SECONDS) return { problem: 'This walking path takes less than a second, too short to follow.' };
  const heading = sampleRoute(points, route.speed, 0).heading, h = (heading * Math.PI) / 180, c = Math.cos(h), s = Math.sin(h);
  const k = PATH_LEG / (figureLeg() * size), end = Math.round(seconds * 100) / 100;
  const path = points.map((p, i) => {
    const x = p[0] - points[0][0], z = p[1] - points[0][1];
    return [i === points.length - 1 ? end : r3(along[i] / route.speed), r3((x * c - z * s) * k) || 0, r3((x * s + z * c) * k) || 0];
  });
  if (path.some((p, i) => (i && !(p[0] > path[i - 1][0])) || Math.abs(p[1]) > MAX_PATH_METRES || Math.abs(p[2]) > MAX_PATH_METRES)) return { problem: 'This walking path cannot be used: two points are too close together, or it is too long.' };
  return { path, seconds: end, heading, first: [points[0][0], points[0][1]] };
}
// The sentences that fill a path: one description, cut into parts of at most 10 seconds that together take as long as the path.
export function pathSentences(text, seconds) {
  const n = Math.max(1, Math.ceil(seconds / MAX_SECONDS - 1e-9)), each = Math.ceil((seconds / n) * 100) / 100;
  return Array.from({ length: n }, () => ({ text, seconds: each }));
}

export const keyCall = () => ({ path: '/v1/effects/keys', init: { method: 'GET' } });
export const motionConnected = (answer) => Array.isArray(answer?.services) && answer.services.some((s) => s?.provider === MOTION_KEY && s.connected === true);
export const motionSend = (body) => ({ path: MOTION_PATH, init: { method: 'POST', body: JSON.stringify(body) } });
export function motionStarted(answer) {
  if (!isMotionJob(answer?.job)) throw new Error('Your Modal app did not return a job. It may have started: look in your Modal dashboard before you send again.');
  return { job: answer.job };
}
export const motionPoll = (job) => ({ path: `${MOTION_PATH}/status/${jobCode(job)}`, init: { method: 'GET' } });
export const motionResult = (job) => ({ path: `${MOTION_PATH}/result/${jobCode(job)}`, init: { method: 'GET' } });
export function motionStatus(answer) {
  const stage = answer?.kind === 'motion' ? answer.swap : null;
  if (stage?.state === 'queued') return { state: 'queued', error: null, step: null };
  if (stage?.state === 'generating') return { state: 'running', error: null, step: typeof stage.step === 'string' ? stage.step.slice(0, 120) : null };
  if (stage?.state === 'done') return { state: 'done', error: null, step: null };
  if (stage?.state === 'error') return { state: 'failed', error: String(stage.message || 'It could not finish this one.').slice(0, 300), step: null };
  throw new Error(answer?.error ? String(answer.error).slice(0, 300) : 'The router sent an answer this page does not know.');
}
// What a failed send means: the line to show, and whether a paid run may have started all the same.
export function motionRefusal(error) {
  const status = error?.status, said = String(error?.message || 'The send failed.').slice(0, 300);
  if (status === 409 && error.data?.weights === 'downloading') return { message: 'The movement model files (about 2.4 GB) are still downloading to your Modal account. No movement was started and no graphics card is charged. Try again in a few minutes.', unsure: false };
  if (status === 404) return { message: 'Making new movements is not available on your Syok account yet, so nothing was started.', unsure: false };
  if (status === 413) return { message: 'That request is too long, so nothing was started. Use shorter sentences or a simpler path.', unsure: false };
  if (/older one without movements|not set up on this engine/i.test(said)) return { message: `${said} Nothing was started.`, unsure: false };
  const unsure = !(status >= 400 && status < 500) || /may (still )?have started/.test(said);
  if (!unsure) return { message: `${said} Nothing was started.`, unsure };
  return { message: `${said} It may have started, so look in your Modal dashboard before you send again.`, unsure };
}

// The kept record of a paid run -> the record, or null for anything damaged.
export function readMotionJob(text) {
  try {
    const j = JSON.parse(text);
    if (!isMotionJob(j.job) || typeof j.person !== 'string' || !isNum(j.at) || j.at < 0 || !isNum(j.startedAt)) return null;
    const a = j.along;
    if (a !== null && !(a && isNum(a.heading) && Array.isArray(a.first) && a.first.length === 2 && a.first.every(isNum) && isNum(a.start) && a.start >= 0)) return null;
    return { job: j.job, person: j.person, at: r2(j.at), name: String(j.name || 'New movement').slice(0, 60), text: String(j.text || '').slice(0, 300), along: a, startedAt: j.startedAt };
  } catch { return null; }
}

// ---------- the answer -> one of the world's own movements ----------
const BAD = 'Your Modal app sent back a movement this page cannot read';
const fail = (why) => { throw new Error(`${BAD}: ${why}.`); };
function bytesOf(text, length, what) {
  if (typeof text !== 'string' || text.length !== Math.ceil(length / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) fail(`the ${what} are the wrong size`);
  const s = atob(text);
  if (s.length !== length) fail(`the ${what} are the wrong size`);
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
const points = (list, what) => {
  if (!Array.isArray(list) || list.length !== JN || list.some((p) => !Array.isArray(p) || p.length !== 3 || p.some((v) => !isNum(v) || Math.abs(v) > 5))) fail(`the ${what} of the body are not right`);
  return list;
};
// Checks everything, then -> { frames, turn: [frame][joint] quaternions, root: [frame] [x,y,z], rest: { pos, end } }.
export function readResult(json) {
  if (!json || typeof json !== 'object' || json.version !== 1) fail('it is another version');
  if (json.fps !== FPS) fail(`it is not ${FPS} pictures a second`);
  const F = json.frames;
  if (!Number.isInteger(F) || F < 4) fail('it has no movement in it');
  if (F > MAX_SOURCE_FRAMES) fail(`it is longer than ${MAX_TOTAL} seconds`);
  if (!Array.isArray(json.joints) || json.joints.length !== JN || json.joints.some((n, i) => n !== JOINTS[i])) fail('its joints are not the ones this page knows');
  const rest = { pos: points(json.rest?.pos, 'joints'), end: points(json.rest?.end, 'bone ends') };
  const leg = legLength(rest.pos);
  if (!(leg > 0.3 && leg < 2) || !(rest.pos[0][1] > 0.3 && rest.pos[0][1] < 2)) fail('its body is not the size of a person');
  const q = new DataView(bytesOf(json.turn, F * JN * 8, 'turns').buffer), p = new DataView(bytesOf(json.root, F * 12, 'positions').buffer);
  bytesOf(json.contacts, F * 4, 'foot contacts');
  const turn = [], root = [];
  for (let f = 0; f < F; f++) {
    const at = [0, 1, 2].map((k) => p.getFloat32((f * 3 + k) * 4, true));
    if (at.some((v) => !Number.isFinite(v) || Math.abs(v) > 200)) fail('a position is not a number');
    root.push(at);
    const row = [];
    for (let j = 0; j < JN; j++) {
      const v = [0, 1, 2, 3].map((k) => q.getInt16((f * JN + j) * 8 + k * 2, true) / 32767), n = Math.hypot(...v);
      if (!(n > 0.9 && n < 1.1)) fail('a turn is not right');
      row.push(qNorm(v));
    }
    turn.push(row);
  }
  return { frames: F, turn, root, rest };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
// how thick the body is round each joint, metres of the model's person: its lowest point when sitting or lying
const THICK = [0.1, 0.11, 0.11, 0.05, 0.09, 0.05, 0.04, 0.03, 0.08, 0.05, 0, 0.05, 0.04, 0.03, 0.08, 0.05, 0];
// The answer -> the movement format's clip (15 frames a second, turns from the ready movements' own rest pose, sizes by leg length).
// along: the movement was made with a path, so how far it travels is measured by the path's size, not the model's.
export function convertClip(json, { along = false } = {}) {
  const m = readResult(json), P = m.rest.pos, leg = legLength(P), size = SOURCE_LEG / leg, far = along ? SOURCE_LEG / PATH_LEG : size;
  // first turn each limb from the way the ready movements' figure rests to the way the model's person rests, then turn it as the model says
  const A = JOINTS.map((_, j) => (ALIGNED.includes(j) ? qBetween(sub(SOURCE_REST.end[j], SOURCE_REST.pos[j]), sub(m.rest.end[j], P[j])) : [0, 0, 0, 1]));
  // without a path the movement starts facing the person's own front
  let front = [0, 0, 0, 1];
  if (!along) { const h = m.turn[0][0], n = Math.hypot(h[1], h[3]); if (n > 0.2) front = qInv([0, h[1] / n, 0, h[3] / n]); }
  const root = m.root.map((r) => { const v = qRot(front, [r[0] - m.root[0][0], 0, r[2] - m.root[0][2]]); return [v[0], r[1], v[2]]; });
  // travel is the smooth part of the way across the ground, the rest is the hips swaying; the window shrinks at the ends so both ends are exact
  const smooth = root.map((_, f) => {
    const w = Math.min(15, f, m.frames - 1 - f);
    let x = 0, z = 0;
    for (let i = f - w; i <= f + w; i++) { x += root[i][0]; z += root[i][2]; }
    return [x / (2 * w + 1), z / (2 * w + 1)];
  });
  const clip = { frames: Math.min(MAX_FRAMES, Math.floor((m.frames - 1) / (FPS / MY_FPS)) + 1), D: [], hips: [], travel: [], low: [] };
  for (let n = 0; n < clip.frames; n++) {
    const f = n * (FPS / MY_FPS), T = m.turn[f].map((q) => qNorm(qMul(front, q)));
    const at = [[root[f][0], root[f][1], root[f][2]]];
    for (let j = 1; j < JN; j++) at.push(add(at[PARENT[j]], qRot(T[PARENT[j]], sub(P[j], P[PARENT[j]]))));
    // the lowest point of each foot (heel, ball and toe of a sole under the ankle), and of the whole body
    const feet = [];
    for (let i = 0; i < 2; i++) {
      const a = JOINTS.indexOf(i ? 'ankle_R' : 'ankle_L'), toe = sub(m.rest.end[a], P[a]), y = P[a][1];
      feet.push(Math.max(0, Math.min(...[[0, -y, -0.06], [toe[0], -y, toe[2]], toe].map((s) => at[a][1] + qRot(T[a], s)[1]))));
    }
    let body = Math.min(...feet);
    for (let j = 0; j < JN; j++) if (THICK[j]) body = Math.min(body, at[j][1] - THICK[j]);
    body = Math.min(body, add(at[4], qRot(T[4], sub(m.rest.end[4], P[4])))[1]);
    clip.D.push(T.map((q, j) => qNorm(qMul(q, A[j]))));
    clip.hips.push([(root[f][0] - smooth[f][0]) * size, (root[f][1] - P[0][1]) * size, (root[f][2] - smooth[f][1]) * size]);
    clip.travel.push([smooth[f][0] * far, 0, smooth[f][1] * far]);
    clip.low.push([Math.max(0, body), feet[0], feet[1]].map((v) => v * size));
  }
  return clip;
}
// The answer -> a world.moves entry.
export function convertResult(json, { name = 'New movement', text = '', along = false } = {}) {
  const clip = convertClip(json, { along });
  // Paid for, so never refused for going far: a long way is kept in larger steps, and a body part out of range is held at the edge.
  const far = farOf(clip.travel), edge = (rows) => rows.map((r) => r.map((v) => Math.max(-3.2, Math.min(3.2, v))));
  const data = clipToBase64(encodeClip({ ...clip, hips: edge(clip.hips), low: edge(clip.low) }, far));
  return { name: String(name).trim().slice(0, 60) || 'New movement', text: String(text).slice(0, 300), fps: MY_FPS, frames: clip.frames, loop: false, data, ...(far > 1 ? { far } : {}) };
}
