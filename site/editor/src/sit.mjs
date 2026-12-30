// "Sits on the bench": which seat is meant, how the person gets there, and when they sit. PURE: returns operations, changes nothing.
import { castList, buildCastPlan, poseAt, routeOf, addWaypointOps, clearRouteOps, setSpeedOps } from './editor/shoot-panel.mjs';
import { applyOperations } from './ops.mjs';
import { rerouteAroundBoxes, MAX_POINTS } from './routes.mjs';
import { MAX_DURATION } from './shoot.mjs';
import { figureScale } from './look.mjs';
import { TURN, OUT, SITS, MAX_ACTS } from './acts.mjs';
import { freeSeats, seatWords, standFor, SIT_BACK } from './seats.mjs';

export const WALK = 1.3;        // metres a second, an easy walk
export const NEARBY = 4;        // how far somebody who is only told to sit looks for a seat
const STEP = 0.55;              // how far in front of the seat the way there ends before the last steps
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "sits down on the old bench" -> "old bench"; "sits" -> null
function named(words) {
  const said = /\b(?:sit|sits|sitting|seat|seated|takes?|down)\b.*/i.exec(String(words ?? '').slice(0, 500))?.[0].split(/\s*(?:[,;.!?]|\band\b|\bthen\b)/i)[0].trim();   // what comes after "and" is another thing
  const m = said && /\b(on|onto|in|into|at|by)\s+(?:(?:a|an|the|that|this|his|her|their|its|some|one of the|nearest|closest)\s+)*(.+)$/i.exec(said);
  const w = m && plain(m[2]).replace(/ (?:quietly|slowly|now|again|there)$/, '');
  return w && !/^(?:floor|ground|grass|sand|it|there)$/.test(w) ? { word: w, on: /^on/i.test(m[1]) } : null;
}
export const seatNamed = (words) => named(words)?.word ?? null;
// "Sits in the sun", "sits by the window": a place, not a seat. When no seat answers to it, any seat near by will do.
const SEAT_WORD = new RegExp(`\\b(?:${['bench', 'chair', 'armchair', 'seat', 'sofa', 'couch', 'settee', 'stool', 'toilet', 'bed', 'table'].join('|')})s?$`);
export const isSeatWord = (word) => SEAT_WORD.test(plain(word));
export const seatLoose = (words) => { const n = named(words); return !!n && !n.on && !SEAT_WORD.test(n.word); };
// "sits on the floor": beside a bench they still sit down where they stand.
export const onFloor = (words) => /\b(?:sit|sits|sitting|seated|down)\b.*\b(?:on|onto|in)\s+(?:the\s+|a\s+)?(?:bare\s+|wet\s+|green\s+)?(?:floor|ground|grass|sand|carpet|rug|lawn)\b/i.test(String(words ?? '').slice(0, 500));
const nameOf = (s) => s.item.name || (s.item.kind === 'model' ? String(s.item.model?.name ?? '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ') : seatWords(s.kind)[0]);
// The free seats the words mean: by the name of the thing, by what it is, or standing beside a named thing ("at the table").
function meant(world, free, word) {
  const w = plain(word), one = w.replace(/s$/, ''), last = one.split(' ').pop();
  const by = (f) => { const hit = free.filter(f); return hit.length ? hit : null; };
  return by((s) => s.id === word || plain(s.id) === w || plain(nameOf(s)) === w) ?? by((s) => seatWords(s.kind).includes(one)) ?? by((s) => seatWords(s.kind).includes(last) || plain(nameOf(s)).split(' ').includes(last))
    ?? (() => {
      const things = ['build', 'ground'].flatMap((l) => world.layers[l].items).filter((it) => Array.isArray(it.position) && [plain(it.id).replace(/(?: \d+)+$/, ''), plain(it.kind), plain(it.name), plain(it.model?.name)].some((n) => n && (n === one || n.split(' ').includes(last))));
      return by((s) => things.some((it) => gap(s.seat.hips, [it.position[0], it.position[2]]) < 2.5));
    })();
}
// The seat somebody is sitting on at a time: the act that put them there, or null.
function seatNow(acts = [], t) {
  let n = acts.length - 1;
  while (n >= 0 && acts[n].at > t) n--;
  while (n >= 0 && SITS.includes(acts[n].do) && !acts[n].on) n--;
  return n >= 0 && SITS.includes(acts[n].do) ? acts[n] : null;
}
// Where the person `id` sits when told so at `from` seconds.
//   word: what they sit on, in the user's words, or null for whatever is near. loose: the word may be a place (seatLoose), then it is never refused. walk(world, [a, b]) -> { points }: the page's walking map, if there is one.
//   acts: what they do, when more is planned than the world holds yet.
//   boxes(world) -> [{ id, minX, maxX, minZ, maxZ, h }]: the things that stand around, for the way there.
// -> null (nothing named and nothing near: they sit where they are), { problem } or
//    { ops, on, spot, at, walkFrom?: seconds, label, distance } : ops change the route only; `at` = when the sitting starts.
export function planSeat(world, id, { from = 0, word = null, loose = false, acts = null, walk = null, boxes = () => [] } = {}) {
  const m = castList(world).find((c) => c.id === id);
  if (!m || m.kind !== 'person') return null;
  const all = freeSeats(world, id), doing = acts ?? m.acts ?? [], sitsAt = seatNow(doing, from), here0 = sitsAt && all.find((s) => s.id === sitsAt.on && s.spot === (sitsAt.spot ?? 0));
  if (here0 && (!word || loose || (meant(world, all, word) ?? []).some((s) => s.id === here0.id))) return { on: here0.id, spot: here0.spot, label: `the ${nameOf(here0)}`, distance: 0, ops: [], at: r2(from), seated: true };
  if (word && loose && !meant(world, all, word)) word = null;
  const free = all, entry = buildCastPlan(world).find((e) => e.id === id), route = routeOf(world, id);
  const end = entry.route ? (route.start ?? 0) + route.points.slice(1).reduce((n, p, i) => n + gap(p, route.points[i]), 0) / route.speed : 0;
  const between = doing.some((a) => a.at > end && a.at < from - 1e-6 && a.do !== 'stand');
  const on = !!entry.route && (end >= from || !between), when = on ? Math.max(from, end) : from;   // the seat becomes the end of the walk they have
  const redo = on && word && doing.some((a) => a.on && a.at >= Math.max(from, end) - 1e-6);   // another seat than the one they were on their way to: a new way from the start
  const p = redo ? { position: [route.points[0][0], poseAt(entry, 0).position[1], route.points[0][1]] } : poseAt(entry, when), here = [p.position[0], p.position[2]];
  let list = word ? meant(world, free, word) : free.filter((s) => gap(s.seat.hips, here) <= NEARBY);
  if (!list?.length) return word ? { problem: free.length || freeSeats(world, id, true).length ? `There is no free “${word}” to sit on in this world.` : 'There is nothing to sit on in this world yet. Type “add a bench” first.' } : null;
  const level = list.filter((s) => Math.abs(s.seat.floor - p.position[1]) < 1);   // nobody climbs or flies to a seat
  if (word && !level.length) return { problem: `The “${word}” is much higher or lower than ${m.name ?? m.id}. Put the person on the same level first.` };
  list = level;
  const back = SIT_BACK * m.scale * (entry.look ? figureScale(entry.look) : 1);
  const best = list.map((s) => ({ s, stand: standFor(s.seat, back + OUT) })).sort((a, b) => gap(a.stand, here) - gap(b.stand, here) || a.s.spot - b.s.spot)[0];
  if (!best) return null;
  const { s, stand } = best, label = `the ${nameOf(s)}`, distance = gap(stand, here), out = { on: s.id, spot: s.spot, label, distance };
  if (distance < 0.35) { const t = redo ? from : when; return { ...out, ops: redo ? clearRouteOps(world, id) : [], at: r2(t > 0 ? t + TURN : 0) }; }
  if (entry.route && !on) return { problem: `${m.name ?? m.id} already walks a path before that, and one person can walk one path in a clip. Remove the path, or put them beside ${label}.` };
  // round the things in the way to just in front of the seat (beside it when a table stands there), then the last steps up to it
  const around = boxes(world), h = (s.seat.heading * Math.PI) / 180, side = (d) => [stand[0] + Math.cos(h) * d, stand[1] - Math.sin(h) * d];
  const clear = ([x, z]) => !around.some((b) => b.id !== s.id && x > b.minX - 0.15 && x < b.maxX + 0.15 && z > b.minZ - 0.15 && z < b.maxZ + 0.15);
  const doors = [standFor(s.seat, back + OUT + STEP), ...[side(STEP + 0.1), side(-STEP - 0.1)].sort((a, b) => gap(a, here) - gap(b, here))], front = doors.find(clear) ?? doors[0], had = redo ? [here] : on ? route.points.slice(0, -1) : [here], start = had.at(-1) ?? here;
  const leg = (a, b) => {
    if (gap(a, b) < 0.05) return [a];
    const way = walk?.(world, [a, b]);
    if (way?.points?.length > 1) return way.points;
    try { return rerouteAroundBoxes([a, b], around.filter((x) => x.h > 0.9), { margin: 0.3 }); } catch { return [a, b]; }
  };
  const ways = [...had, ...leg(start, front).slice(1), stand].map((v) => v.map(r3)).filter((v, i, all) => !i || gap(v, all[i - 1]) > 0.02);
  if (ways.length > MAX_POINTS) return { problem: `The way to ${label} has too many corners. Move the person closer first.` };
  const speed = on ? route.speed : WALK, begin = on ? route.start ?? 0 : r2(from);
  const secs = ways.slice(1).reduce((n, v, i) => n + gap(v, ways[i]), 0) / speed;
  if (begin + secs + TURN > MAX_DURATION) return { problem: `${label[0].toUpperCase()}${label.slice(1)} is too far away to reach within one clip.` };
  const ops = [];
  let w = world;
  const run = (list2) => { ops.push(...list2); w = applyOperations(w, list2, { internal: true }); };
  if (route) run(clearRouteOps(w, id));
  for (const v of ways) run(addWaypointOps(w, id, v));
  run(setSpeedOps(w, id, speed, begin));
  return { ...out, distance: ways.slice(1).reduce((n, v, i) => n + gap(v, ways[i]), 0), ops, at: Math.max(r2(from), Math.ceil((begin + secs + TURN) * 100) / 100), ...(on ? {} : { walkFrom: begin }) };
}
// The acts for it: walking there when something else was going on before, and sitting down. SETTLED seconds later they are down.
export const SETTLED = 1.33;
export function seatActs(plan, had = [], what = 'sit-down', settle = true) {
  const at = plan.at, first = SITS.includes(what) && what !== 'sit' ? what : 'sit-down', on = { on: plan.on, ...(plan.spot ? { spot: plan.spot } : {}) };
  if (plan.seated) return [{ do: what === 'sit-talk' ? what : 'sit', at, ...on }];   // already down
  const kept = had.filter((a) => a.at < (plan.walkFrom ?? at) - 1e-9);
  return [...(plan.walkFrom !== undefined && kept.length ? [{ do: 'walk', at: plan.walkFrom }] : []), { do: first, at, ...on }, ...(settle && first === 'sit-down' ? [{ do: 'sit', at: r2(at + SETTLED), ...on }] : [])];
}
// "Sit down" chosen for a person at a time: everything in one list of operations, or { problem }, or null (no seat near).
export function sitOps(world, id, options = {}, what = 'sit-down') {
  const plan = planSeat(world, id, options);
  if (!plan || plan.problem) return plan;
  const had = castList(world).find((c) => c.id === id).acts ?? [], add = seatActs(plan, had, what), times = new Set(add.map((a) => a.at)), from = plan.walkFrom ?? plan.at, asked = Math.min(options.from ?? 0, from);
  const acts = [...had.filter((a) => !times.has(a.at) && !(a.on && !plan.seated && a.at >= asked - 1e-9) && !(a.at >= from - 1e-9 && a.at < plan.at + (plan.seated ? 0 : SETTLED))), ...add].sort((a, b) => a.at - b.at);
  if (acts.length > MAX_ACTS) return { problem: `A person can do at most ${MAX_ACTS} things. Remove some first.` };
  return { ...plan, ops: [...plan.ops, { op: 'act_person', id, acts }] };
}
// What was planned, in words: "walks 3.2 m to the bench and sits down at 4.1 s"
export const seatLine = (plan) => (plan.seated ? `stays sitting on ${plan.label} from ${plan.at} s` : plan.ops.some((o) => o.op !== 'act_person') ? `walks ${plan.distance.toFixed(1)} m to ${plan.label} and sits down at ${plan.at} s` : `sits down on ${plan.label} at ${plan.at} s`);
