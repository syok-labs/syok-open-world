// The words that go to a video engine for one shot: the person's own sentence first (never cut), then who is in frame (name, role, look) and
// any written action or spoken line the world holds for them, as far as the engine's character limit allows. Pure: no DOM, no network, no random.
// "In frame" means the shot's camera can see the head, middle or knees at one of a few moments of the shot. Walls in front are not tested.
import { sampleCamera } from './shoot.mjs';
import { buildCastPlan, poseAt } from './editor/shoot-panel.mjs';
import { bodyInFrame, SUBJECT_HEIGHT } from './shotcheck.mjs';
import { cuesInShot } from './soundshots.mjs';

const SAMPLES = 9;
const NAMED = [['red', 214, 40, 40], ['orange', 247, 127, 0], ['yellow', 255, 210, 63], ['green', 46, 158, 68], ['teal', 15, 139, 141], ['light blue', 110, 198, 255], ['blue', 29, 78, 216], ['dark blue', 34, 48, 79], ['purple', 123, 44, 191], ['pink', 255, 143, 179], ['white', 242, 242, 242], ['grey', 128, 128, 128], ['dark grey', 74, 74, 74], ['black', 28, 28, 28], ['brown', 110, 70, 40], ['tan', 190, 150, 100], ['dark red', 140, 47, 57]];
export function colourName(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex ?? ''));
  if (!m) return '';
  const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
  let best = '', d = Infinity;
  for (const [n, x, y, z] of NAMED) { const e = (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2; if (e < d) { d = e; best = n; } }
  return best;
}
const HAIR = { short_hair: 'short hair', long_hair: 'long hair', bun: 'hair in a bun', big_hair: 'big hair', bald: 'bald', cap: 'a cap', sun_hat: 'a sun hat', round_cap: 'a round cap', headscarf: 'a headscarf' };
export function lookWords(look) {
  if (!look) return '';
  const head = HAIR[look.head] ?? '';
  return [look.build ? `${look.build} build` : '', colourName(look.top) ? `${colourName(look.top)} top` : '', look.bottom ? `${colourName(look.bottomColour)} ${look.bottom}`.trim() : '',
    head && look.head !== 'bald' && colourName(look.headColour) ? (/^a /.test(head) ? `a ${colourName(look.headColour)} ${head.slice(2)}` : `${colourName(look.headColour)} ${head}`) : head,
    look.carry === 'backpack' ? 'a backpack' : look.carry === 'guitar_case' ? 'a guitar case' : ''].filter(Boolean).join(', ');
}
const clean = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// The cast members the shot's camera sees, in world order.
export function visibleCast(world, shot) {
  const cam = (world?.layers?.shoot?.items ?? []).find((i) => i && i.kind === 'camera' && i.id === shot?.cameraId);
  if (!cam) return [];
  let plan; try { plan = buildCastPlan(world); } catch { return []; }
  const times = Array.from({ length: SAMPLES }, (_, i) => shot.start + ((shot.end - shot.start) * i) / (SAMPLES - 1));
  const members = new Map((world.layers.cast?.items ?? []).map((m) => [m.id, m]));
  const views = [];
  for (const t of times) {
    try { const s = sampleCamera(cam, Math.min(t, shot.end - 1e-6)); views.push({ t, s: { ...s, cam, sensorHeight: cam.sensorWidth / cam.aspect } }); } catch { return []; }
  }
  return plan.filter((e) => {
    const m = members.get(e.id); if (!m) return false;
    const h = (e.look?.height ?? SUBJECT_HEIGHT[e.kind] ?? 1.7) * (e.scale ?? 1);
    return views.some(({ t, s }) => {
      const pose = poseAt(e, t);
      return (e.people ?? [{ dx: 0, dz: 0 }]).some((p) => bodyInFrame(s, [pose.position[0] + p.dx, pose.position[1], pose.position[2] + p.dz], h));
    });
  }).map((e) => ({ member: members.get(e.id), entry: e }));
}

// -> { text, added: [pieces put in], left: number of pieces that did not fit }
export function composeShotPrompt({ world, shot, sentence, limit = 800 } = {}) {
  const base = String(sentence ?? '').trim();
  const out = { text: base, added: [], left: 0 };
  if (!world || !shot) return out;
  const seen = visibleCast(world, shot);
  const events = world.layers?.events?.items ?? [];
  let cues = []; try { cues = cuesInShot(world, shot).filter((c) => c.type === 'dialogue'); } catch { cues = []; }
  const nameOf = (m) => clean(m.name, 60) || (m.kind === 'crowd' ? 'a crowd' : m.kind === 'vehicle' ? 'a vehicle' : 'a person');
  const who = [], did = [], said = [];
  for (const { member: m, entry: e } of seen) {
    const role = clean(m.role, 60), looks = m.kind === 'person' ? lookWords(e.look) : '';
    const count = m.kind === 'crowd' ? `${m.count} people` : '';
    const about = [role, count, looks].filter(Boolean).join('; ');
    if (about || clean(m.name)) who.push(`${nameOf(m)}${about ? ` (${about})` : ''}.`);
    if (clean(m.action)) did.push(`${nameOf(m)}: ${clean(m.action)}.`);
    for (const a of events) {
      if (!a || a.kind !== 'action_row' || a.cast !== m.id || !clean(a.text)) continue;
      if (Number.isFinite(a.start) && a.start >= shot.end) continue;
      if (Number.isFinite(a.end) && a.end <= shot.start) continue;
      did.push(`${nameOf(m)}: ${clean(a.text)}.`);
    }
    for (const c of cues) if (c.cast === m.id && clean(c.text, 500)) said.push(`${nameOf(m)} says "${clean(c.text, 500)}".`);
  }
  for (const piece of [...who, ...did, ...said]) {
    const next = out.text ? `${out.text} ${piece}` : piece;
    if (next.length > limit) { out.left += 1; continue; }
    out.text = next; out.added.push(piece);
  }
  return out;
}
