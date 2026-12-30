// Where people can sit: the sitting places of the things in a world, and how a sitting body meets them. PURE: no DOM, no network, no clock.
// A spot is measured from its thing, in metres, with the thing's front at +z:
//   { x, z: where the hips come, y: the top of the seat above the thing's foot, face: degrees the person looks away from the thing's front,
//     floor?: how high the floor in front of the seat is above the thing's foot,
//     foot?: how high what the feet rest on while sitting is above the thing's foot: a foot rest, or 0 for a high soft seat where they stay down }
import { isModelItem } from './glbimport.mjs';
import { clampParams } from './kinds.mjs';

// The ready "sit" movement, in metres of the standard figure: the hips come this far behind the person's own middle, and the underside of the
// thighs is this high. The feet stay where they stood.
export const SIT_BACK = 0.26, SIT_TOP = 0.385;
const SHIN = 0.32;       // from the hips to the back of the shins of somebody sitting: a seat closed to the floor may not stand further forward
const PLACE = 0.6;       // room for one person on a long seat
const BACK = 0.17;       // from the backrest to the middle of the hips
const FORE = 0.23;       // from the front edge of a seat that stands above the knee to the hips: further back, the thighs sink into the edge

const row = (length, make) => { const n = Math.max(1, Math.floor(length / PLACE + 1e-9)); return Array.from({ length: n }, (_, i) => make((i - (n - 1) / 2) * (length / n))); };
const SEATS = {
  bench: (p) => row(p.length - 0.2, (x) => ({ x, z: 0.25 - FORE, y: 0.55, face: 0 })),
  chair: (p) => [{ x: 0, z: Math.max(-p.size / 2 + 0.05 + BACK, p.size / 2 - FORE), y: 0.48, face: 0 }],
  sofa: (p) => row(p.width - 0.4, (x) => ({ x, z: Math.max(-p.depth / 2 + 0.2 + BACK, p.depth / 2 - SHIN), y: 0.4, face: 0 })),
  stool: (p) => [{ x: 0, z: 0, y: p.height, face: 0 }],
  barber_chair: () => [{ x: 0, z: 0.03, y: 0.58, face: 0, foot: 0.22 }],   // the feet rest on the step in front
  toilet: () => [{ x: 0, z: 0, y: 0.44, face: 0 }],
  seat_row: (p) => { const n = Math.round(p.seats); return Array.from({ length: n }, (_, i) => ({ x: (i + 0.5 - n / 2) * 0.55, z: 0.255 - FORE, y: 0.48, face: 0 })); },
  picnic_table: (p) => [0, 180].flatMap((face) => row(p.length - 0.48, (x) => ({ x, z: face ? -0.65 : 0.65, y: 0.48, face }))),
  bus_stop: (p) => row(p.length * 0.6, (x) => ({ x, z: -0.4, y: 0.53, face: 0 })),
  tram_stop: (p) => row(p.length * 0.4, (x) => ({ x, z: -0.45, y: 0.83, face: 0, floor: 0.3 })),
  bed: (p) => [90, -90].map((face) => ({ x: Math.sign(face) * (p.width / 2 - 0.15), z: 0.1, y: p.height + 0.09, face, foot: 0 })),
};
// What people call them. The first word of a list is the name used in messages.
const WORDS = { bench: ['bench'], chair: ['chair', 'armchair', 'seat'], sofa: ['sofa', 'couch', 'settee', 'seat'], stool: ['stool'], barber_chair: ['barber chair', 'chair', 'seat'], toilet: ['toilet'],
  seat_row: ['row of seats', 'seat', 'seats'], picnic_table: ['picnic table', 'bench', 'table'], bus_stop: ['bus stop', 'bench', 'bus shelter'], tram_stop: ['tram stop', 'bench'], bed: ['bed'] };
// Brought-in 3D models say what they are only by their name ("Wooden Chair 02"). Their front is +z, the rule of the glTF format.
const MODEL = [[/\b(?:park ?|garden ?)?bench(?:es)?\b/, 'bench'], [/\b(?:sofa|couch|settee)s?\b/, 'sofa'], [/\b(?:bar ?)?stools?\b|\bottomans?\b|\bpouf\w*/, 'stool'], [/\b(?:arm|desk|office|garden|rocking)? ?chairs?\b|\bseats?\b/, 'chair']];
const wordsOf = (name) => String(name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}]+/gu, ' ').toLowerCase();   // "WoodenChair_02" -> "wooden chair "
function modelSeat(it) {
  const b = it.model?.bounds, kind = b && MODEL.find(([re]) => re.test(`${wordsOf(it.name)} ${wordsOf(it.model.name)}`))?.[1];
  if (!kind) return null;
  const k = it.scale ?? 1, [w, h, d] = b.map((v) => v * k);
  if (!(w > 0.25 && w < 8 && d > 0.2 && d < 3 && h > 0.25 && h < 2.5)) return null;   // a toy chair or a chair lift is not a seat
  const y = kind === 'stool' || h < 0.6 ? Math.min(h, 1) : Math.min(kind === 'sofa' ? 0.44 : 0.47, h * 0.6);
  const at = (x) => ({ x, z: h < 0.6 || kind === 'stool' ? 0 : Math.max(-d / 2 + 0.12 + BACK, kind === 'sofa' ? d / 2 - SHIN : -0.05), y, face: 0 });
  return { kind, spots: kind === 'bench' || kind === 'sofa' ? row(kind === 'sofa' ? w - 0.3 : w - 0.1, at) : [at(0)] };
}
// -> { kind, spots } or null when nobody can sit on it
export function seatOf(item) {
  if (!item || !Array.isArray(item.position)) return null;
  if (isModelItem(item)) return item.stand ? null : modelSeat(item);
  return Object.hasOwn(SEATS, item.kind) ? { kind: item.kind, spots: SEATS[item.kind](clampParams(item.kind, item.params)) } : null;
}
export const seatWords = (kind) => WORDS[kind] ?? [kind];
const turn = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
// One spot in the world: { hips: [x, z], y: top of the seat, floor: height of the feet, foot?: height of a foot rest, heading } or null when the thing or the spot is gone.
export function seatAt(item, spot = 0) {
  const s = Number.isInteger(spot) ? seatOf(item)?.spots[spot] : null;
  if (!s) return null;
  const rot = Number(item.rotationY) || 0, [dx, dz] = turn([s.x, s.z], rot), base = item.position[1] || 0;
  return { hips: [item.position[0] + dx, item.position[2] + dz], y: base + s.y, floor: base + (s.floor ?? 0), ...(s.foot === undefined ? {} : { foot: base + s.foot }), heading: (((rot + s.face) % 360) + 360) % 360 };
}
// Where somebody stands to sit down there: their hips go back by `back` metres from it.
export function standFor(seat, back) { const [dx, dz] = turn([0, back], seat.heading); return [seat.hips[0] + dx, seat.hips[1] + dz]; }
const itemsOf = (world) => ['build', 'ground'].flatMap((l) => world?.layers?.[l]?.items ?? []);
export const seatItem = (world, id) => itemsOf(world).find((it) => it.id === id) ?? null;
// Every free spot: { id, spot, kind, item, seat }. Taken = another person sits there at some time (by). all: the taken ones too.
export function freeSeats(world, by, all = false) {
  const taken = new Set((world?.layers?.cast?.items ?? []).filter((c) => c.id !== by).flatMap((c) => (c.acts ?? []).filter((a) => a.on).map((a) => `${a.on} ${a.spot ?? 0}`)));
  const out = [];
  for (const item of itemsOf(world)) seatOf(item)?.spots.forEach((_, spot) => { if (all || !taken.has(`${item.id} ${spot}`)) out.push({ id: item.id, spot, kind: seatOf(item).kind, item, seat: seatAt(item, spot) }); });
  return out;
}
// The seats the acts of one person use, for the cast plan: { "id spot": seat }, or null.
export function seatsUsed(world, acts) {
  const out = {};
  for (const a of acts ?? []) if (a.on) { const s = seatAt(seatItem(world, a.on), a.spot ?? 0); if (s) out[`${a.on} ${a.spot ?? 0}`] = s; }
  return Object.keys(out).length ? out : null;
}
