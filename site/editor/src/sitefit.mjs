// Fitting what is placed to the shape of the ground. Pure: no DOM, no network, no clock, no random numbers, so every copy of a shared
// world works out the same numbers. ./ops.mjs runs it at the end of a change, so it is part of the same Undo step.
//  - a building put or moved onto a slope gets a level pad: the ground under it is flattened and the building stands on the pad;
//  - whatever else stood on that ground goes up or down with it;
//  - a rock block (./dig.mjs) that is moved settles onto the ground where it lands.
// Only a thing that stands on the ground is touched: one that a person lifted into the air, or set on a platform, keeps its height.
import { buildKind, ALIASES } from './kinds.mjs';
import { shapedGround } from './walkgrid.mjs';
import { sampleHeight, validateTerrain, TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';

export const BUILDING_KINDS = Object.freeze(['house', 'shop', 'warehouse', 'tower', 'lighthouse', 'tower_block', 'storage_tank', 'grandstand', 'gazebo', 'stage', 'food_stall', 'tent_marquee']);
export const isBuilding = (it) => !!it && BUILDING_KINDS.includes(ALIASES[it.kind] ?? it.kind);
const isRock = (it) => it?.kind === 'dig_block';

export const FLAT_ENOUGH = 0.25;   // metres of fall across a footprint that needs no pad
const STANDS = 0.6;                // a thing this close to the ground stands on it
const LIFT = 0.5;                  // a new thing given a height above this over the highest ground was lifted on purpose

const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const ground = (world) => (world.layers.ground.items ?? []).find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;

// The flat rectangle a thing stands on, in its own directions: { x0, x1, z0, z1 }.
export function footprint(it) {
  if (isRock(it)) return { x0: -it.size[0] / 2, x1: it.size[0] / 2, z0: -it.size[2] / 2, z1: it.size[2] / 2 };
  let parts;
  try { parts = buildKind(it.kind, it.params); } catch { return null; }
  const low = parts.filter((p) => p.offset[1] - p.size[1] / 2 < 0.5);   // what touches the ground: awnings and eaves do not count
  const use = low.length ? low : parts;
  return { x0: Math.min(...use.map((p) => p.offset[0] - p.size[0] / 2)), x1: Math.max(...use.map((p) => p.offset[0] + p.size[0] / 2)),
    z0: Math.min(...use.map((p) => p.offset[2] - p.size[2] / 2)), z1: Math.max(...use.map((p) => p.offset[2] + p.size[2] / 2)) };
}
const turnOf = (it) => ((it.rotationY ?? 0) * Math.PI) / 180;
// How far the spot (x, z) is from the footprint of `it`: 0 inside.
function distanceTo(it, f, x, z) {
  const a = turnOf(it), c = Math.cos(a), s = Math.sin(a), dx = x - it.position[0], dz = z - it.position[2];
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.hypot(Math.max(f.x0 - lx, 0, lx - f.x1), Math.max(f.z0 - lz, 0, lz - f.z1));
}
const heightAt = (t, x, z) => { const [ox, oy, oz] = t?.position ?? [0, 0, 0]; return t ? oy + sampleHeight(t, x - ox, z - oz) : 0; };
// The heights of the ground at a fine net of spots over the footprint, sorted.
function under(t, it, f) {
  const a = turnOf(it), c = Math.cos(a), s = Math.sin(a), out = [];
  const nx = Math.min(24, Math.max(2, Math.ceil(f.x1 - f.x0))), nz = Math.min(24, Math.max(2, Math.ceil(f.z1 - f.z0)));
  for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
    const lx = f.x0 + ((f.x1 - f.x0) * i) / nx, lz = f.z0 + ((f.z1 - f.z0) * k) / nz;
    out.push(heightAt(t, it.position[0] + lx * c + lz * s, it.position[2] - lx * s + lz * c));
  }
  return out.sort((p, q) => p - q);
}
const inside = (t, it) => { const [ox, , oz] = t.position ?? [0, 0, 0], e = (t.size - 1) * t.cell; return it.position[0] >= ox && it.position[0] <= ox + e && it.position[2] >= oz && it.position[2] <= oz + e; };

// Flattens the ground under `it` to height h, fading out into the land around it. Returns the new height grid; `t` is not changed.
// The ground under the other buildings is left as it is.
function levelled(t, it, f, h, others) {
  const out = { ...t, heights: t.heights.slice(), shaped: true }, [ox, oy, oz] = t.position ?? [0, 0, 0];
  const margin = t.cell * 1.42, blend = Math.max(4, t.cell * 2);   // every corner of every square the footprint touches is level
  const keep = others.map((o) => ({ o, f: footprint(o) })).filter((k) => k.f);
  for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) {
    const x = ox + i * t.cell, z = oz + j * t.cell, d = distanceTo(it, f, x, z);
    if (d >= margin + blend) continue;
    if (d > 0 && keep.some((k) => distanceTo(k.o, k.f, x, z) <= margin)) continue;
    const u = d <= margin ? 0 : (d - margin) / blend, w = u * u * (3 - 2 * u), k = j * t.size + i;
    out.heights[k] = r3((h - oy) * (1 - w) + t.heights[k] * w);
  }
  return out;
}

// Which things this change put down, moved across the ground, resized or turned: [{ id, how }].
function touched(before, after, ops) {
  const seen = new Map();
  for (const o of ops) {
    if (!['add_item', 'move_item', 'rotate_item', 'set_params', 'add_dig'].includes(o.op)) continue;
    const layer = o.op === 'add_dig' ? 'build' : o.layer;
    if (layer !== 'build') continue;
    const now = after.layers.build.items.find((i) => i.id === o.id), was = before.layers.build.items.find((i) => i.id === o.id);
    if (!now || !Array.isArray(now.position)) continue;
    if (o.op === 'move_item' && was && was.position?.[0] === now.position[0] && was.position?.[2] === now.position[2]) continue;   // only up or down: the person chose the height
    if (!seen.has(o.id)) seen.set(o.id, was ? 'changed' : 'new');
  }
  return [...seen].map(([id, how]) => ({ id, how }));
}

// ---- standing things on shaped ground ----
// Lie flat, are the ground, or are somewhere to stand themselves: these are not stood on anything.
const NOT_SEATED = ['road', 'pond', 'stream', 'lily_pads', 'city_ground', 'sea_water', 'zebra_crossing', 'ceiling', 'hill_marker', 'floor_slab', 'raised_ground',
  'pier', 'bridge', 'boat', 'rock', 'splat'];
const ON_IT = 0.05;   // this close to what is under it counts as standing on it

// A prop put down or moved goes on top of what is there. Somebody in the cast who was on the ground and is moved goes back to the stored
// height 0, which is drawn on the ground wherever that is (./walkgrid.mjs standY).
function seat(before, after, ops) {
  let now, old;
  for (const o of ops) {
    const cast = o.op === 'set_cast' || (o.op === 'move_item' && o.layer === 'cast');
    if (!(cast ? Array.isArray(o.position) : (o.op === 'add_item' || o.op === 'move_item') && (o.layer === 'build' || o.layer === 'ground'))) continue;
    const layer = cast ? 'cast' : o.layer;
    const it = after.layers[layer].items.find((i) => i.id === o.id), was = before.layers[layer].items.find((i) => i.id === o.id);
    if (!it || !Array.isArray(it.position) || it.ring || it.points || it.kind === 'area' || it.kind === TERRAIN_KIND) continue;
    if (!cast && (NOT_SEATED.includes(it.kind) || isBuilding(it) || isRock(it))) continue;
    if (was && was.position?.[0] === it.position[0] && was.position?.[2] === it.position[2]) continue;   // only up or down: the person chose the height
    old ??= shapedGround(before) ?? (() => 0);
    const [x, y, z] = it.position;
    const stood = was && was.position?.[1] === y && y !== 0 && Math.abs(y - old(was.position[0], was.position[2])) < ON_IT;
    if (y !== 0 && !stood) continue;
    now ??= shapedGround(after) ?? (() => 0);
    const h = cast ? 0 : now(x, z);
    if (h !== y) it.position = [x, h, z];
  }
}

/** Fits what `ops` put down or moved. Changes `after` in place (it is the caller's own new copy) and returns it. */
export function fitSites(before, after, ops) {
  for (const { id, how } of touched(before, after, ops)) {
    const it = after.layers.build.items.find((i) => i.id === id);
    if (!isBuilding(it) && !isRock(it)) continue;
    const t = ground(after), f = footprint(it);
    if (!f || (t && !inside(t, it))) continue;
    const y = it.position[1], here = under(t, it, f), lo = here[0], hi = here[here.length - 1];
    if (how === 'new') { if (y > hi + LIFT) continue; }
    else {
      const was = before.layers.build.items.find((i) => i.id === id), wf = footprint(was);
      const old = wf && Array.isArray(was.position) ? under(ground(before), was, wf) : null;
      const stood = old && was.position[1] <= old[old.length - 1] + STANDS && was.position[1] >= old[0] - STANDS;
      if (!stood) continue;
    }
    // a rock block settles on the lowest ground under it, so no gap shows beneath it; a building that needs no pad does the same
    if (isRock(it) || hi - lo <= FLAT_ENOUGH || !t || t.label === 'captured') {
      if (Math.abs(y - lo) > 0.05) it.position = [it.position[0], r3(lo), it.position[2]];
      continue;
    }
    const h = r3(here[Math.floor(here.length / 2)]);
    const others = after.layers.build.items.filter((o) => o !== it && isBuilding(o) && Array.isArray(o.position));
    const next = levelled(t, it, f, h, others);
    // what stood on the ground that moved goes with it
    for (const name of ['ground', 'build', 'cast']) for (const o of after.layers[name].items) {
      if (o === it || o === t || isBuilding(o) || !Array.isArray(o.position) || o.kind === 'splat' || o.kind === 'area') continue;
      const was = heightAt(t, o.position[0], o.position[2]);
      if (Math.abs(o.position[1] - was) > 0.3) continue;
      const d = heightAt(next, o.position[0], o.position[2]) - was;
      if (Math.abs(d) > 0.02) o.position = [o.position[0], r3(o.position[1] + d), o.position[2]];
    }
    after.layers.ground.items[after.layers.ground.items.indexOf(t)] = next;
    it.position = [it.position[0], h, it.position[2]];
  }
  seat(before, after, ops);
  return after;
}

// True when the ground itself differs between two worlds (so the page can say that it was levelled).
export function groundMoved(before, after) {
  const a = ground(before), b = ground(after);
  return !!a && !!b && a.heights.some((v, i) => v !== b.heights[i]);
}
export const LEVELLED = 'The ground under it was levelled.';
