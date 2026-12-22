// Operation schema: words become a list of operations; each one is checked
// before it touches a world. Unknown or malformed operations are refused.
import { LAYERS, LABELS, validateWorld } from './world.mjs';
import { createTerrain, applyBrush, checkBrush, TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';

const OPS = {
  add_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && isStr(o.kind) && LABELS.includes(o.label ?? 'hand_made'),
  remove_item: (o) => LAYERS.includes(o.layer) && isStr(o.id),
  set_label: (o) => LAYERS.includes(o.layer) && LABELS.includes(o.label),
  move_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && Array.isArray(o.position) && o.position.length === 3 && o.position.every(Number.isFinite),
  terrain_create: (o) => [o.size, o.cell, o.seed, o.amplitude].every((v) => v === undefined || Number.isFinite(v)),
  terrain_brush: (o) => !checkBrush(o),
};
const isStr = (s) => typeof s === 'string' && s.length > 0;

export function checkOperation(o) {
  if (!o || typeof o !== 'object') return 'operation is not an object';
  if (!Object.hasOwn(OPS, o.op)) return `unknown operation "${o.op}"`;
  return OPS[o.op](o) ? null : `bad fields for "${o.op}"`;
}

export function applyOperations(world, ops) {
  const w = structuredClone(world);
  for (const [i, o] of ops.entries()) {
    const err = checkOperation(o);
    if (err) throw new Error(`operation ${i}: ${err}`);
    if (o.op === 'terrain_create' || o.op === 'terrain_brush') {
      const items = w.layers.ground.items;
      const at = items.findIndex((x) => x.id === TERRAIN_ID);
      if (o.op === 'terrain_create') {
        let t; try { t = createTerrain(o); } catch (e) { throw new Error(`operation ${i}: ${e.message}`); }
        if (at >= 0) items[at] = t; else items.push(t);
      } else {
        if (at < 0 || items[at].kind !== TERRAIN_KIND) throw new Error(`operation ${i}: no terrain, use terrain_create first`);
        try { items[at] = applyBrush(items[at], o); } catch (e) { throw new Error(`operation ${i}: ${e.message}`); }
      }
      continue;
    }
    const layer = w.layers[o.layer];
    if (o.op === 'add_item') {
      if (layer.items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
      layer.items.push({ id: o.id, kind: o.kind, label: o.label ?? 'hand_made', position: o.position ?? [0, 0, 0] });
    } else if (o.op === 'remove_item') {
      const n = layer.items.length;
      layer.items = layer.items.filter((x) => x.id !== o.id);
      if (layer.items.length === n) throw new Error(`operation ${i}: no item "${o.id}"`);
    } else if (o.op === 'set_label') layer.label = o.label;
    else if (o.op === 'move_item') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      it.position = o.position;
    }
  }
  const errors = validateWorld(w);
  if (errors.length) throw new Error('result invalid: ' + errors.join('; '));
  return w;
}

// Names of the allowed operations, derived from the table above.
export const OP_NAMES = Object.keys(OPS);
// Field shapes shown to a model; kept beside OPS so they change together.
export const OP_SHAPES = {
  add_item: '{"op":"add_item","layer":LAYER,"id":"unique string","kind":"string","label":LABEL (optional),"position":[x,y,z] (optional)}',
  remove_item: '{"op":"remove_item","layer":LAYER,"id":"existing id"}',
  set_label: '{"op":"set_label","layer":LAYER,"label":LABEL}',
  move_item: '{"op":"move_item","layer":LAYER,"id":"existing id","position":[x,y,z]}',
  terrain_create: '{"op":"terrain_create","size":33 (optional, 2..513 vertices per side),"cell":1 (optional metres),"seed":0 (optional),"amplitude":0 (optional, 0..100 metres of hills)}',
  terrain_brush: '{"op":"terrain_brush","tool":"raise"|"lower"|"smooth"|"flatten"|"paint","x":number,"z":number,"radius":number>0,"strength":number (optional),"material":"grass"|"dirt"|"sand"|"rock"|"snow" (paint only),"height":number (flatten target, optional)}',
};
