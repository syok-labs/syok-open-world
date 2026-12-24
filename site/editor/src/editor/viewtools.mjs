/* View tools of the Scene Builder (pure rules, no DOM, no three.js): the Outline list, the Fly camera and typed positions. */
import { LAYERS } from '../world.mjs';

export const OUTLINE_LIMIT = 500;
const ICON_OF = Object.freeze({ ground: 'scene', build: 'box', cast: 'cast', shoot: 'camera', events: 'send' });
const HOMES = new Set(['house', 'cottage', 'shop', 'cabin', 'room', 'hut', 'barn']);

/* "lighthouse-1" reads as "Lighthouse 1", "road_2" as "Road 2". A given name wins. */
export function itemName(it) {
  if (it && typeof it.name === 'string' && it.name.trim()) return it.name.trim().slice(0, 60);
  const s = String(it?.id ?? '').replace(/[-_~]+/g, ' ').trim();
  return s ? (s[0].toUpperCase() + s.slice(1)).slice(0, 60) : 'Item';
}
export function kindName(kind) {
  const s = String(kind ?? '').replace(/[-_]+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Unknown';
}

/* Every item of the world in layer order, at most `limit` rows, and how many were left out. */
export function outlineItems(world, limit = OUTLINE_LIMIT) {
  const rows = [];
  let total = 0;
  for (const layer of LAYERS) for (const it of world?.layers?.[layer]?.items ?? []) {
    total++;
    if (rows.length < limit) rows.push({ layer, id: it.id, kind: it.kind, name: itemName(it), icon: layer === 'build' && HOMES.has(it.kind) ? 'home' : ICON_OF[layer] });
  }
  return { rows, total, more: total - rows.length };
}

/* A typed position value: a finite number, else null. */
export function typedNumber(text) {
  const s = String(text ?? '').trim();
  const n = Number(s);
  return s && Number.isFinite(n) ? n : null;
}
export const shortNumber = (n) => String(Math.round((Number(n) || 0) * 100) / 100);

// ---- Fly: W A S D move, Q and E down and up, right-drag looks ----
export const FLY_KEYS = Object.freeze(['w', 'a', 's', 'd', 'q', 'e']);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/* Camera and target move together, so the view direction does not change. `keys` is a set of pressed letters. */
export function flyStep(position, target, keys, seconds, speed = 12) {
  const d = sub(target, position), n = len(d) || 1, f = mul(d, 1 / n);
  const flat = Math.hypot(f[0], f[2]);
  const right = flat > 1e-6 ? [-f[2] / flat, 0, f[0] / flat] : [1, 0, 0];
  let move = [0, 0, 0];
  if (keys.has('w')) move = add(move, f);
  if (keys.has('s')) move = sub(move, f);
  if (keys.has('d')) move = add(move, right);
  if (keys.has('a')) move = sub(move, right);
  if (keys.has('e')) move = add(move, [0, 1, 0]);
  if (keys.has('q')) move = sub(move, [0, 1, 0]);
  const m = len(move);
  if (m < 1e-9) return { position: [...position], target: [...target] };
  const step = mul(move, (speed * Math.max(0, seconds)) / m);
  return { position: add(position, step), target: add(target, step) };
}

/* Turns the view around the camera by a mouse move in pixels; the camera stays where it is. */
export function lookStep(position, target, dx, dy, perPixel = 0.004) {
  const d = sub(target, position), r = len(d) || 1;
  const yaw = Math.atan2(d[0], d[2]) - dx * perPixel;
  const limit = 1.48;
  const pitch = Math.max(-limit, Math.min(limit, Math.asin(Math.max(-1, Math.min(1, d[1] / r))) - dy * perPixel));
  return { position: [...position], target: add(position, [r * Math.cos(pitch) * Math.sin(yaw), r * Math.sin(pitch), r * Math.cos(pitch) * Math.cos(yaw)]) };
}
