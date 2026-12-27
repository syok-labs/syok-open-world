// How an animal moves its own body while it walks its path: legs (and a monkey's arms) swing, wings flap, a fish beats its tail and a snake
// slithers. Worked out from the time alone (no state, no clock, no random), so the view and every recording agree. Standing still = as built.
// src/kinds-animals.mjs marks the parts that move with `limb` and the `joint` they swing about. Pure: no DOM, no three.js.
export const SWIMMERS = Object.freeze({ animal_fish: 'side', animal_shark: 'side', animal_dolphin: 'updown' });
export const LEG_SWING = 0.5, WING_SWING = 0.6, TAIL_BEAT = 0.45, WRIGGLE = 0.07;   // radians, radians, radians, metres

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r6 = (n) => Math.round(n * 1e6) / 1e6 || 0;

// -> { style: 'walk'|'fly'|'swim'|'slither', limbs: [{ name, joint, parts: [index] }], leg: metres } or null when nothing of this kind moves.
export function gaitOf(kind, parts) {
  if (kind === 'animal_snake') return { style: 'slither', limbs: [], leg: 0.3 };
  const limbs = new Map();
  parts.forEach((p, i) => {
    if (!p.limb) return;
    const l = limbs.get(p.limb) ?? { name: p.limb, joint: [...p.joint], parts: [] };
    l.parts.push(i); limbs.set(p.limb, l);
  });
  if (SWIMMERS[kind]) return { style: 'swim', limbs: [], tail: SWIMMERS[kind], leg: 0.3 };
  if (!limbs.size) return null;
  const list = [...limbs.values()], flies = list.every((l) => l.name.startsWith('wing'));
  const legs = list.filter((l) => l.name.startsWith('leg'));
  return { style: flies ? 'fly' : 'walk', ...(kind === 'animal_rabbit' ? { hops: true } : {}), limbs: list, leg: legs.length ? Math.max(...legs.map((l) => l.joint[1])) : 0.3 };
}

// When each leg is in its cycle (0..1). Four legs walk one at a time (back, front of the same side, then the other side);
// faster than a walk for their size they trot, the two corners of a diagonal together. Two legs take turns; arms go against the legs.
function offsetOf(name, joint, four, trotting, hops) {
  if (hops) return name.startsWith('leg-f') ? 0 : 0.5;   // a rabbit: the two front together, then the two back together
  const right = joint[0] > 0, front = name.startsWith('leg-f');
  if (four) return trotting ? (right === front ? 0 : 0.5) : (right ? 0.5 : 0) + (front ? 0.25 : 0);
  if (name.startsWith('arm')) return right ? 0 : 0.5;
  return right ? 0.5 : 0;
}

// The angles at time t: { <limb name>: radians } plus, for a swimmer, { tail } and, for a snake, { wriggle: cycles so far }.
export function gaitAngles(gait, { moving, speed = 0, t, phase = 0, scale = 1 }) {
  const out = {};
  for (const l of gait.limbs) out[l.name] = 0;
  if (gait.style === 'swim') out.tail = 0;
  if (!moving) return out;
  const leg = Math.max(0.05, gait.leg * scale), v = clamp(speed, 0, 100);
  const k = clamp(v / 1.2, 0.35, 1);
  if (gait.style === 'slither') return { wriggle: r6(t * clamp(v / 0.8, 0.5, 2.5) + phase) };
  if (gait.style === 'swim') { out.tail = r6(TAIL_BEAT * k * Math.sin(TAU * (clamp(v / (gait.leg * scale * 2), 0.8, 3) * t + phase))); return out; }
  if (gait.style === 'fly') {
    const a = r6(WING_SWING * Math.sin(TAU * (2.2 * t + phase)));
    for (const l of gait.limbs) out[l.name] = l.joint[0] > 0 ? a : -a || 0;
    return out;
  }
  const rate = clamp(v / (leg * 2.6), 0.6, 3.2), four = gait.limbs.some((l) => l.name.startsWith('leg-b'));
  const trotting = v > 1.6 * Math.sqrt(leg * 2.5);
  for (const l of gait.limbs) out[l.name] = r6(LEG_SWING * k * (l.name.startsWith('arm') ? 0.7 : 1) * Math.sin(TAU * (rate * t + phase + offsetOf(l.name, l.joint, four, trotting, gait.hops))));
  return out;
}
// A snake's bend: how far sideways the piece that lies at z (metres along the body) is at this moment.
export const wriggleAt = (cycles, z) => WRIGGLE * Math.sin(TAU * (cycles + z * 1.3));
