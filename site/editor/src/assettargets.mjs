// What a free material is put on: the chosen thing, or the ground, roads, walls or roofs of the world. Pure: a world in, operations out.
import { MATERIAL_LAYERS } from './materials.mjs';
import { TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';
import { SPLAT_KIND } from './splatlayer.mjs';
import { isModelItem } from './glbimport.mjs';
import { isDigItem } from './dig.mjs';
import { textureRef } from './polyhaven-refs.mjs';

export const CHOICES = Object.freeze([['ground', 'Ground'], ['roads', 'Roads'], ['walls', 'Walls'], ['roofs', 'Roofs']]);
const BUILDINGS = ['house', 'shop', 'tower', 'tower_block', 'warehouse', 'lighthouse', 'wall', 'window_frame', 'column', 'arch', 'extrusion'];
const ROOFED = ['house', 'shop', 'tower', 'warehouse', 'roof', 'extrusion'];
const PAVED_TONES = [0, 1, 2, 3, 4, 7, 8];   // city_ground: not water (6) and not white paint (9)
const CELL = 2, MARGIN = 12;

export const canTake = (item) => !!item && item.kind !== SPLAT_KIND && !isModelItem(item) && !isDigItem(item);
// A roofing material goes on the roof of the chosen building, any other on its walls.
export const isRoofing = (entry) => /roof/i.test([entry?.group, ...(entry?.tags ?? []), entry?.name].join(' '));
const set = (layer, id, texture, part) => ({ op: 'set_texture', layer, id, texture, ...(part ? { part } : {}) });
const each = (world, pick) => MATERIAL_LAYERS.flatMap((layer) => world.layers[layer].items.filter((it) => canTake(it) && pick(it)).map((it) => [layer, it]));

// The chosen thing -> { ok, ops } or { ok: false, message }.
export function opsForThing(world, selected, entry) {
  const item = MATERIAL_LAYERS.includes(selected?.layer) ? world.layers[selected.layer].items.find((i) => i.id === selected.id) : null;
  if (!canTake(item)) return { ok: false, message: 'That cannot take a material. Click a house, a wall or a road, or click empty sky and try again.' };
  const part = ROOFED.includes(item.kind) && item.kind !== 'roof' && isRoofing(entry) ? 'roof' : undefined;
  return { ok: true, ops: [set(selected.layer, item.id, textureRef(entry.id), part)] };
}

// A flat piece of ground under everything, for a world that has none yet.
function newGround(world) {
  let low = -30, high = 30;
  for (const layer of MATERIAL_LAYERS) for (const it of world.layers[layer].items) for (const v of [it.position?.[0], it.position?.[2]]) if (Number.isFinite(v)) { low = Math.min(low, v - MARGIN); high = Math.max(high, v + MARGIN); }
  const size = Math.min(129, Math.ceil((high - low) / CELL) + 1), mid = (low + high) / 2, at = mid - ((size - 1) * CELL) / 2;
  return [{ op: 'terrain_create', size, cell: CELL, amplitude: 0 }, { op: 'move_item', layer: 'ground', id: TERRAIN_ID, position: [at, 0, at] }];
}

// choice: one of CHOICES -> { ok, ops, what } or { ok: false, message }
export function opsForChoice(world, choice, entry) {
  const ref = textureRef(entry.id);
  if (choice === 'ground') {
    const paved = each(world, (it) => (it.kind === 'city_ground' && PAVED_TONES.includes(Math.round(it.params?.tone ?? 1))) || it.kind === 'raised_ground');
    const has = world.layers.ground.items.some((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND);
    return { ok: true, what: 'the ground', ops: [...(has ? [] : newGround(world)), set('ground', TERRAIN_ID, ref), ...paved.map(([l, it]) => set(l, it.id, ref))] };
  }
  const [list, part, what, none] = choice === 'roads' ? [each(world, (it) => it.kind === 'road' || it.kind === 'ribbon'), undefined, 'the roads', 'There is no road in this world yet.']
    : choice === 'walls' ? [each(world, (it) => BUILDINGS.includes(it.kind)), undefined, 'the walls', 'There are no walls or buildings in this world yet.']
      : choice === 'roofs' ? [each(world, (it) => ROOFED.includes(it.kind)), 'roof', 'the roofs', 'There is no building with a roof in this world yet.'] : [null];
  if (!list) return { ok: false, message: 'Pick the ground, roads, walls or roofs.' };
  if (!list.length) return { ok: false, message: none };
  return { ok: true, what, ops: list.map(([layer, it]) => set(layer, it.id, ref, part)) };
}
