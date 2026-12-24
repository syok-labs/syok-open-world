/* Splat Viewer, pure part: undo and redo for view changes, camera framing, and the picture frame. No DOM, no three.js. */
export const BACKGROUNDS = {
  white: { text: 'White', stops: null, color: '#ffffff' },
  grey: { text: 'Light grey', stops: null, color: '#e8e6dc' },
  black: { text: 'Black', stops: null, color: '#141413' },
  sky: { text: 'Sky', stops: ['#8fb8ea', '#e9f1fb'], color: null },
};
export const ASPECTS = { whole: null, wide: 16 / 9, square: 1, tall: 9 / 16 };
export const HISTORY_MAX = 100;

export function makeHistory(first, max = HISTORY_MAX) {
  let list = [first], at = 0;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    reset(state) { list = [state]; at = 0; },
    push(state) {
      if (same(list[at], state)) return false;
      list = [...list.slice(0, at + 1), state].slice(-max);
      at = list.length - 1;
      return true;
    },
    undo() { if (at === 0) return null; at -= 1; return list[at]; },
    redo() { if (at >= list.length - 1) return null; at += 1; return list[at]; },
    get canUndo() { return at > 0; },
    get canRedo() { return at < list.length - 1; },
    get now() { return list[at]; },
  };
}

/* Camera position that shows the whole box from the front, a little above and to the right. fov is vertical, in degrees. */
export function fitCamera({ min, max }, fov, aspect) {
  const target = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
  const radius = Math.max(0.5 * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]), 0.05);
  const v = (fov * Math.PI) / 360, h = Math.atan(Math.tan(v) * aspect), dist = (radius / Math.sin(Math.min(v, h))) * 1.05;
  const dir = [0.45, 0.4, 1], len = Math.hypot(...dir);
  return { target, position: target.map((t, k) => t + (dir[k] / len) * dist), radius, distance: dist };
}

/* The largest centred rectangle of the given shape inside width x height, leaving a margin. null aspect = everything. */
export function frameRect(width, height, aspect, margin = 0) {
  if (!aspect) return { x: 0, y: 0, width, height };
  const w0 = Math.max(1, width - margin * 2), h0 = Math.max(1, height - margin * 2);
  const w = Math.min(w0, h0 * aspect), h = w / aspect;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

export const pictureName = (fileName) => `${String(fileName ?? 'splat').replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'splat'}-view.png`;
export const meshName = (fileName) => `${String(fileName ?? 'splat').replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'splat'}-mesh.glb`;
export const sizeText = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
