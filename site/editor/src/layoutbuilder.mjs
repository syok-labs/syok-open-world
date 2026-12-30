// Layout Builder: the pure rules behind the plan view. No DOM, no three.js, no storage, no network.
// Plan coordinates: x is east, z is south, so on screen x runs right and z runs down (north, -z, is up).
import { kindDef } from './kinds.mjs';
import { isPanelItem } from './editor/shoot-panel.mjs';
import { isCastKind } from './cast.mjs';
import { isAnimalKind } from './kinds-animals.mjs';

export const PREFS_KEY = 'layout-builder:prefs';
export const RECENT_KEY = 'layout-builder:recent';
export const COACH_KEY = 'layout-builder:coach';
export const PREFILL_KEY = 'picture-maker:prefill';
export const SNAP_SIZES = Object.freeze([0.25, 0.5, 1, 2, 5, 10]);
export const VIEW_MODES = Object.freeze(['blueprint', 'geometry', 'splat']);
export const MAX_RECENT = 5;
export const MAX_RECENT_CHARS = 1_500_000; // all kept scene copies together; a browser store holds about five million
export const MAX_COORD = 1000;             // the same limit the editor's move buttons use

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, lo, hi, d) => (Number.isFinite(v) ? clamp(v, lo, hi) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const r3 = (n) => { const v = Math.round(n * 1000) / 1000; return v === 0 ? 0 : v; };

// ---- Blueprint settings: every field drives one real render setting ----
export const BLUEPRINT_DEFAULTS = Object.freeze({
  gridOpacity: 20, contourLines: 20, lineOpacity: 100, hiddenLines: 35,
  extendLines: true, outlineOnly: true, extendDistance: 2, extendByLength: 53, colours: true,
});
export const BLUEPRINT_RANGES = Object.freeze({
  gridOpacity: [0, 100], contourLines: [0, 100], lineOpacity: [0, 100], hiddenLines: [0, 100], extendDistance: [0, 24], extendByLength: [0, 100],
});
export function normaliseBlueprint(v) {
  const o = v && typeof v === 'object' ? v : {};
  const out = {};
  for (const [k, d] of Object.entries(BLUEPRINT_DEFAULTS)) out[k] = typeof d === 'boolean' ? bool(o[k], d) : Math.round(num(o[k], ...BLUEPRINT_RANGES[k], d));
  return out;
}
// Line, ground and grid colours. "Blueprint colours" on: white lines on a light blue ground. Off: ink lines on paper.
export const blueprintColours = (on) => (on ? { ground: '#7fa6d6', line: '#ffffff', grid: '#ffffff', selected: '#ffe08a' } : { ground: '#faf9f5', line: '#141413', grid: '#141413', selected: '#d9480f' });

// ---- page preferences ----
export function normalisePrefs(v) {
  const o = v && typeof v === 'object' ? v : {};
  return {
    mode: VIEW_MODES.includes(o.mode) && o.mode !== 'splat' ? o.mode : 'geometry', // the splat file is not kept between visits
    grid: bool(o.grid, true), snap: bool(o.snap, true), gizmo: bool(o.gizmo, true), pip: bool(o.pip, false),
    snapSize: SNAP_SIZES.includes(o.snapSize) ? o.snapSize : 1,
    blueprint: normaliseBlueprint(o.blueprint),
  };
}
export function parsePrefs(text) { try { return normalisePrefs(JSON.parse(text)); } catch { return normalisePrefs(null); } }

export const snap = (v, step) => (step > 0 ? r3(Math.round(v / step) * step) : r3(v));
export const snapPoint = (x, z, step) => [clamp(snap(x, step), -MAX_COORD, MAX_COORD), clamp(snap(z, step), -MAX_COORD, MAX_COORD)];

// ---- plan camera: { cx, cz, ppm } = world point at the middle of the view, and screen pixels per metre ----
export const PPM_MIN = 0.05, PPM_MAX = 200;
export const DEFAULT_VIEW = Object.freeze({ cx: 0, cz: 0, ppm: 8 });
export function fitPlan(bounds, width, height, { margin = 0.12, maxPpm = 40 } = {}) {
  if (!bounds || !(width > 0) || !(height > 0)) return { ...DEFAULT_VIEW };
  const w = Math.max(bounds.maxX - bounds.minX, 4), d = Math.max(bounds.maxZ - bounds.minZ, 4);
  const usableW = width * (1 - 2 * margin), usableH = height * (1 - 2 * margin);
  return { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2, ppm: clamp(Math.min(usableW / w, usableH / d, maxPpm), PPM_MIN, PPM_MAX) };
}
export const worldToScreen = (view, width, height, x, z) => [width / 2 + (x - view.cx) * view.ppm, height / 2 + (z - view.cz) * view.ppm];
export const screenToWorld = (view, width, height, sx, sy) => [view.cx + (sx - width / 2) / view.ppm, view.cz + (sy - height / 2) / view.ppm];
export const panView = (view, dx, dy) => ({ ...view, cx: view.cx - dx / view.ppm, cz: view.cz - dy / view.ppm });
// Zoom by `factor`, keeping the world point under (sx, sy) where it is.
export function zoomAt(view, width, height, sx, sy, factor) {
  const [x, z] = screenToWorld(view, width, height, sx, sy);
  const ppm = clamp(view.ppm * factor, PPM_MIN, PPM_MAX);
  return { cx: x - (sx - width / 2) / ppm, cz: z - (sy - height / 2) / ppm, ppm };
}
// Grid step in metres: a multiple of the snap size whose lines are at least `minPx` apart on screen.
export function gridStep(ppm, snapSize = 1, minPx = 32) {
  let step = snapSize > 0 ? snapSize : 1;
  for (let i = 0; step * ppm < minPx && i < 40; i++) step *= (i % 3 === 1 ? 2.5 : 2);
  return step;
}

// ---- items ----
export const ITEM_LAYERS = Object.freeze(['ground', 'build', 'cast', 'shoot', 'events']);
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
export const kindLabel = (kind) => String(kind ?? '').replace(/^animal_/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

// Every placed thing a person can find in this view: not the height grid, the splat record, route points or sound cues.
export function listLayoutItems(world) {
  const out = [];
  for (const layer of ITEM_LAYERS) {
    for (const it of world?.layers?.[layer]?.items ?? []) {
      if (!it || typeof it.id !== 'string' || it.kind === 'heightgrid' || it.kind === 'splat' || it.kind === 'area') continue;
      if (layer === 'events' && (isPanelItem(layer, it) || String(it.kind).startsWith('sound_') || String(it.kind).startsWith('library_'))) continue;
      const position = isPoint(it.position) ? [...it.position] : [0, 0, 0];
      const name = typeof it.name === 'string' && it.name.trim() ? it.name.trim() : it.id;
      out.push({ layer, id: it.id, kind: it.kind, name, position, rotationY: Number.isFinite(it.rotationY) ? it.rotationY : 0, heading: Number.isFinite(it.heading) ? it.heading : null, params: it.params ?? null });
    }
  }
  return out;
}
// A camera's position is its first keyframe, so moving the item alone would change nothing real: it is moved in Scene Builder.
export const isMovable = (item) => !!item && !(item.layer === 'shoot' && item.kind === 'camera');

export function searchItems(items, query, limit = 20) {
  const q = String(query ?? '').trim().toLowerCase().replace(/_/g, ' ');
  if (!q) return items.slice(0, limit);
  const words = q.split(/\s+/);
  const hay = (i) => `${i.name} ${i.id} ${kindLabel(i.kind)}`.toLowerCase().replace(/_/g, ' ');
  return items.filter((i) => words.every((w) => hay(i).includes(w))).slice(0, limit);
}

export function newItemId(world, kind) {
  const used = new Set();
  for (const l of Object.values(world?.layers ?? {})) for (const it of l.items ?? []) used.add(it.id);
  const base = String(kind).replace(/_/g, '-');
  let n = 1;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
export function addItemOp(world, kind, x, z, step = 0) {
  if (!kindDef(kind)) throw new Error(`unknown kind "${kind}"`);
  const [px, pz] = snapPoint(x, z, step);
  // an animal joins the cast, so it can be given a walking path like a person
  if (isAnimalKind(kind)) return { op: 'add_cast', id: newItemId(world, kind), kind, name: kindLabel(kind), position: [px, 0, pz], heading: 0, scale: 1 };
  return { op: 'add_item', layer: 'build', id: newItemId(world, kind), kind, position: [px, 0, pz] };
}
// Moving an item as one operation. Cast members have their own operation; everything else uses move_item.
export function moveOp(item, x, y, z) {
  const position = [clamp(r3(x), -MAX_COORD, MAX_COORD), r3(y), clamp(r3(z), -MAX_COORD, MAX_COORD)];
  return item.layer === 'cast' && isCastKind(item.kind) ? { op: 'set_cast', id: item.id, position } : { op: 'move_item', layer: item.layer, id: item.id, position };
}
export function turnOp(item, degrees) {
  const d = ((degrees % 360) + 360) % 360;
  return item.layer === 'cast' && isCastKind(item.kind) ? { op: 'set_cast', id: item.id, heading: r3(d) } : { op: 'rotate_item', layer: item.layer, id: item.id, rotationY: r3(d) };
}

// ---- words about the layout, for Picture Maker ----
export function describeLayout(world, bounds = null, max = 480) {
  const counts = new Map();
  for (const i of listLayoutItems(world)) {
    if (i.layer === 'shoot' || i.layer === 'events') continue;
    const k = kindLabel(i.kind).toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const parts = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${n} x ${k}`);
  const size = bounds ? `, about ${Math.max(1, Math.round(bounds.maxX - bounds.minX))} by ${Math.max(1, Math.round(bounds.maxZ - bounds.minZ))} metres` : '';
  const text = `${world?.name || 'Untitled world'}: a place seen from above${size}. It has ${parts.length ? parts.join(', ') : 'nothing built yet'}.`;
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

// ---- recent scenes (copies of scenes that were replaced, newest first) ----
export function parseRecent(text) {
  try {
    const a = JSON.parse(text);
    return Array.isArray(a) ? a.filter((r) => r && typeof r.name === 'string' && typeof r.text === 'string' && Number.isFinite(r.at)).slice(0, MAX_RECENT) : [];
  } catch { return []; }
}
export function pushRecent(list, entry) {
  const out = [];
  let chars = 0;
  for (const r of [entry, ...list.filter((r) => r.text !== entry.text)]) {
    if (out.length >= MAX_RECENT || chars + r.text.length > MAX_RECENT_CHARS) continue;
    chars += r.text.length; out.push(r);
  }
  return out;
}
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 60) return 'just now';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'} ago`;
  if (s < 3600) return plural(Math.floor(s / 60), 'minute');
  if (s < 86400) return plural(Math.floor(s / 3600), 'hour');
  return plural(Math.floor(s / 86400), 'day');
}
export const fileSlug = (name) => (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'world');

// ---- blueprint line geometry ----
// Segments are flat arrays [x1,y1,z1,x2,y2,z2, ...] in world units.

// Convex hull (plan view, x/z) of a list of [x, z] points, without repeated or in-line points.
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half(p.reverse())];
}
// Which segments of one shape lie along its plan outline (the edges of its footprint).
export function outlineFlags(segments, eps = 1e-4) {
  const pts = [];
  for (let i = 0; i < segments.length; i += 3) pts.push([segments[i], segments[i + 2]]);
  const h = hull(pts);
  const onEdge = (ax, az, bx, bz) => h.some((a, i) => {
    const b = h[(i + 1) % h.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    const off = (x, z) => Math.abs((x - a[0]) * dz - (z - a[1]) * dx) / len;
    return off(ax, az) < eps && off(bx, bz) < eps;
  });
  const out = [];
  for (let i = 0; i < segments.length; i += 6) {
    const [ax, , az, bx, , bz] = segments.slice(i, i + 6);
    out.push(Math.hypot(bx - ax, bz - az) > eps && onEdge(ax, az, bx, bz)); // an upright edge has no length in plan, so it is never an outline
  }
  return out;
}
// How far each end of a line runs past its corner, in metres. distancePx is on screen (so it needs ppm); byLength is a share of the line's own length
// (100% = a tenth of it at each end).
export const overshoot = (length, ppm, { extendDistance = 0, extendByLength = 0 } = {}) => extendDistance / Math.max(ppm, PPM_MIN) + length * (extendByLength / 100) * 0.1;
export function extendSegments(segments, ppm, settings, flags = null) {
  const out = segments.slice();
  if (!settings.extendLines) return out;
  for (let i = 0, n = 0; i < out.length; i += 6, n++) {
    if (settings.outlineOnly && flags && !flags[n]) continue;
    const dx = out[i + 3] - out[i], dy = out[i + 4] - out[i + 1], dz = out[i + 5] - out[i + 2], len = Math.hypot(dx, dy, dz);
    if (!(len > 1e-9)) continue;
    const k = overshoot(len, ppm, settings) / len;
    out[i] -= dx * k; out[i + 1] -= dy * k; out[i + 2] -= dz * k; out[i + 3] += dx * k; out[i + 4] += dy * k; out[i + 5] += dz * k;
  }
  return out;
}

// Contour lines of a height grid (size x size vertices, `cell` metres apart, centred on 0,0; heights row by row, z first).
export function contourInterval(min, max, lines = 8) {
  const range = max - min;
  if (!(range > 1e-6)) return 0;
  const raw = range / lines, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
export function contourSegments({ size, cell, heights }, interval) {
  const out = [];
  if (!(interval > 0) || !(size > 1)) return out;
  const half = ((size - 1) * cell) / 2, at = (i, j) => heights[j * size + i];
  for (let j = 0; j < size - 1; j++) {
    for (let i = 0; i < size - 1; i++) {
      const x0 = i * cell - half, z0 = j * cell - half, x1 = x0 + cell, z1 = z0 + cell;
      const c = [[x0, z0, at(i, j)], [x1, z0, at(i + 1, j)], [x1, z1, at(i + 1, j + 1)], [x0, z1, at(i, j + 1)]];
      const lo = Math.min(c[0][2], c[1][2], c[2][2], c[3][2]), hi = Math.max(c[0][2], c[1][2], c[2][2], c[3][2]);
      for (let k = Math.floor(lo / interval) + 1; k * interval <= hi; k++) {
        const h = k * interval, cut = [];
        for (let e = 0; e < 4; e++) {
          const a = c[e], b = c[(e + 1) % 4];
          if ((a[2] < h) !== (b[2] < h)) { const t = (h - a[2]) / (b[2] - a[2]); cut.push([a[0] + (b[0] - a[0]) * t, h, a[1] + (b[1] - a[1]) * t]); }
        }
        for (let n = 0; n + 1 < cut.length; n += 2) out.push(...cut[n], ...cut[n + 1]);
      }
    }
  }
  return out;
}
