// "Cut into 15 s shots": a shot longer than "Make it real" sends is cut into equal parts of 15 s or less, as one change of the cut list
// (one Undo step). Pure: no DOM, no network. The camera's path is not touched; only where one shot ends and the next begins.
import { validateCutList } from './shoot.mjs';
import { shotSegments, cutTrack } from './multicam.mjs';

export const LONG_SHOT_SECONDS = 15;
const r3 = (v) => Math.round(v * 1000) / 1000;
export const isLong = (shot) => shot.end - shot.start > LONG_SHOT_SECONDS + 1e-6;

// -> { ok: true, ops, parts, seconds } or { ok: false, message }.
export function cutLongShot(world, shot) {
  const layer = world?.layers?.shoot, no = (message) => ({ ok: false, message: `${message} Nothing was changed.` });
  if (!layer || !shot) return no('There is no shot to cut.');
  if (!isLong(shot)) return no(`This shot is already ${LONG_SHOT_SECONDS} s or less.`);
  const cameras = layer.items.filter((i) => i.kind === 'camera'), now = cutTrack(world).map((c) => ({ camera: c.camera, start: c.start, end: c.end }));
  const parts = Math.ceil((shot.end - shot.start) / LONG_SHOT_SECONDS - 1e-9), step = (shot.end - shot.start) / parts;
  const pieces = Array.from({ length: parts }, (_, i) => ({ camera: shot.cameraId, start: i ? r3(shot.start + i * step) : shot.start, end: i === parts - 1 ? shot.end : r3(shot.start + (i + 1) * step) }));
  let cuts, duration = layer.duration ?? (now.length ? now[now.length - 1].end : shot.end);
  if (now.length) {
    const at = now.findIndex((c) => c.camera === shot.cameraId && Math.abs(c.start - shot.start) < 1e-6 && Math.abs(c.end - shot.end) < 1e-6);
    if (at < 0) return no('This shot is no longer in the cut list.');
    cuts = [...now.slice(0, at), ...pieces, ...now.slice(at + 1)];
  } else {
    // with no cut list every camera is a shot of the whole clip; one list cannot hold two of them side by side
    if (cameras.length !== 1) return no('There are several cameras and no cut list yet. Add your cuts under Cut list first, then press this again.');
    cuts = pieces; duration = shot.end;
  }
  const bad = validateCutList(cuts, cameras, duration);
  if (bad) return no(`The cut list could not be changed: ${bad}.`);
  return { ok: true, ops: [{ op: 'set_cut_list', cuts, duration, fps: layer.fps ?? 24 }], parts, seconds: r3(step) };
}

// The shots after the cut, each with what the shot it came from had: an untouched shot keeps everything (its id may have moved, because
// parts of one camera are numbered in order); a new part starts afresh with the same words and the same hand-picked engine.
// -> { shots, moved: Map(old id -> new id) }
export function carryShots(world, before, fresh) {
  const moved = new Map(), rows = shotSegments(world);
  const shots = fresh.map((s) => {
    const row = rows.find((r) => r.id === s.id);
    const same = before.find((o) => o.cameraId === s.cameraId && Math.abs(o.start - row.start) < 1e-6 && Math.abs(o.end - row.end) < 1e-6);
    if (same) { moved.set(same.id, s.id); return { ...same, id: s.id, cameraName: s.cameraName, seconds: s.seconds, ...('slot' in s ? { slot: s.slot } : {}), ...('dropKey' in s ? { dropKey: s.dropKey } : {}) }; }
    const from = before.find((o) => o.cameraId === s.cameraId && o.start <= row.start + 1e-6 && o.end >= row.end - 1e-6);
    if (!from) return s;
    const { auto, ...rest } = s;
    return from.auto ? { ...s, prompt: from.prompt } : { ...rest, prompt: from.prompt, engine: from.engine };   // a hand-picked engine stays hand-picked
  });
  return { shots, moved };
}
