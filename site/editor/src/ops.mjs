// Operation schema: words become a list of operations; each one is checked
// before it touches a world. Unknown or malformed operations are refused.
import { LAYERS, LABELS, validateWorld } from './world.mjs';
import { KINDS, ALIASES, clampParams } from './kinds.mjs';
import { WEATHER } from './sky.mjs';
import { createTerrain, applyBrush, checkBrush, TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';

// Each check returns true (ok), false (generic "bad fields") or a string (specific reason, fed back to the model).
// Parameter policy (same style as clampParams / terrain amplitude): a number outside a documented range is CLAMPED
// into it; a name that is not a parameter of the kind, or a value that is not a finite number, is REFUSED.
// rotationY is degrees about the vertical axis; any finite number is accepted and wrapped into [0, 360).
// set_sky: hour is clamped to 0..24, amount to 0..1, weather must be one of WEATHER.
const kindOf = (k) => KINDS[ALIASES[k] ?? k];
export function checkParams(kind, params) {
  const k = kindOf(kind);
  if (!k) return `unknown kind "${kind}"`;
  if (!params || typeof params !== 'object' || Array.isArray(params)) return 'params must be an object';
  const names = k.params.map((s) => s.name);
  for (const [n, v] of Object.entries(params)) {
    if (!names.includes(n)) return `kind "${kind}" has no parameter "${n}" (allowed: ${names.join(', ')})`;
    if (typeof v !== 'number' || !Number.isFinite(v)) return `parameter "${n}" must be a finite number`;
  }
  return null;
}
const clampGiven = (kind, params) => { const c = clampParams(kind, params); return Object.fromEntries(Object.keys(params).map((n) => [n, c[n]])); };
const wrapDeg = (d) => ((d % 360) + 360) % 360;
const rotErr = (v) => (Number.isFinite(v) ? null : 'rotationY must be a finite number (degrees)');
const OPS = {
  add_item: (o, opts) => {
    if (!(LAYERS.includes(o.layer) && isStr(o.id) && isStr(o.kind) && LABELS.includes(o.label ?? 'hand_made'))) return false;
    if (o.position !== undefined && !(Array.isArray(o.position) && o.position.length === 3 && o.position.every(Number.isFinite))) return 'position must be [x,y,z] numbers';
    if ((opts.strictKinds || o.params !== undefined) && !kindOf(o.kind)) return `unknown kind "${o.kind}" (allowed: ${Object.keys(KINDS).join(', ')})`;
    if (o.params !== undefined) { const e = checkParams(o.kind, o.params); if (e) return e; }
    if (o.rotationY !== undefined) return rotErr(o.rotationY) ?? true;
    return true;
  },
  remove_item: (o) => LAYERS.includes(o.layer) && isStr(o.id),
  set_label: (o) => LAYERS.includes(o.layer) && LABELS.includes(o.label),
  move_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && Array.isArray(o.position) && o.position.length === 3 && o.position.every(Number.isFinite),
  rotate_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && (rotErr(o.rotationY) ?? true),
  set_params: (o) => LAYERS.includes(o.layer) && isStr(o.id) && !!o.params && typeof o.params === 'object' && !Array.isArray(o.params) || 'set_params needs layer, id and a params object',
  set_sky: (o) => (o.hour === undefined || Number.isFinite(o.hour)) && (o.amount === undefined || Number.isFinite(o.amount)) && (o.weather === undefined || WEATHER.includes(o.weather)) && (o.hour !== undefined || o.weather !== undefined || o.amount !== undefined) || `set_sky needs hour (number) and/or weather (${WEATHER.join('|')}) and/or amount (number)`,
  terrain_create: (o) => [o.size, o.cell, o.seed, o.amplitude].every((v) => v === undefined || Number.isFinite(v)),
  terrain_brush: (o) => !checkBrush(o),
};
const isStr = (s) => typeof s === 'string' && s.length > 0;

// opts.strictKinds: add_item must use a kind from kinds.mjs (or an alias). The model-facing loop (words.mjs) sets it;
// the editor keeps legacy free-form kinds working. add_item with params always requires a known kind.
export function checkOperation(o, opts = {}) {
  if (!o || typeof o !== 'object') return 'operation is not an object';
  if (!Object.hasOwn(OPS, o.op)) return `unknown operation "${o.op}"`;
  const r = OPS[o.op](o, opts);
  if (typeof r === 'string') return `bad fields for "${o.op}": ${r}`;
  return r ? null : `bad fields for "${o.op}"`;
}

export function applyOperations(world, ops, opts = {}) {
  const w = structuredClone(world);
  for (const [i, o] of ops.entries()) {
    const err = checkOperation(o, opts);
    if (err) throw new Error(`operation ${i}: ${err}`);
    if (o.op === 'set_sky') {
      const prev = w.sky ?? { hour: 12, weather: 'clear', amount: 1 };
      w.sky = { hour: o.hour === undefined ? prev.hour : Math.min(24, Math.max(0, o.hour)), weather: o.weather ?? prev.weather,
        amount: o.amount === undefined ? prev.amount : Math.min(1, Math.max(0, o.amount)) };
      continue;
    }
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
      const item = { id: o.id, kind: o.kind, label: o.label ?? 'hand_made', position: o.position ?? [0, 0, 0] };
      if (o.params !== undefined) item.params = clampGiven(o.kind, o.params);
      if (o.rotationY !== undefined) item.rotationY = wrapDeg(o.rotationY);
      layer.items.push(item);
    } else if (o.op === 'remove_item') {
      const n = layer.items.length;
      layer.items = layer.items.filter((x) => x.id !== o.id);
      if (layer.items.length === n) throw new Error(`operation ${i}: no item "${o.id}"`);
    } else if (o.op === 'set_label') layer.label = o.label;
    else if (o.op === 'move_item') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      it.position = o.position;
    } else if (o.op === 'rotate_item') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      it.rotationY = wrapDeg(o.rotationY);
    } else if (o.op === 'set_params') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      const e = checkParams(it.kind, o.params);
      if (e) throw new Error(`operation ${i}: ${e}`);
      it.params = { ...(it.params ?? {}), ...clampGiven(it.kind, o.params) };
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
  add_item: '{"op":"add_item","layer":LAYER,"id":"unique string","kind":KIND,"label":LABEL (optional),"position":[x,y,z] (optional, metres, y up),"params":{"name":number} (optional, only names listed for that KIND, values clamped to the range),"rotationY":degrees (optional)}',
  remove_item: '{"op":"remove_item","layer":LAYER,"id":"existing id"}',
  set_label: '{"op":"set_label","layer":LAYER,"label":LABEL}',
  move_item: '{"op":"move_item","layer":LAYER,"id":"existing id","position":[x,y,z]}',
  rotate_item: '{"op":"rotate_item","layer":LAYER,"id":"existing id","rotationY":degrees about the vertical axis}',
  set_params: '{"op":"set_params","layer":LAYER,"id":"existing id","params":{"name":number}} (only parameter names listed for the item kind; changes just those)',
  set_sky: '{"op":"set_sky","hour":0..24 (optional),"weather":"clear"|"overcast"|"rain"|"snow"|"fog" (optional),"amount":0..1 (optional, weather strength)}',
  terrain_create: '{"op":"terrain_create","size":33 (optional, 2..513 vertices per side),"cell":1 (optional metres),"seed":0 (optional),"amplitude":0 (optional, 0..100 metres of hills)}',
  terrain_brush: '{"op":"terrain_brush","tool":"raise"|"lower"|"smooth"|"flatten"|"paint","x":number,"z":number,"radius":number>0,"strength":number (optional),"material":"grass"|"dirt"|"sand"|"rock"|"snow" (paint only),"height":number (flatten target, optional)}',
};
