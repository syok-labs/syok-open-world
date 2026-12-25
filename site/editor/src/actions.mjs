// Scene Builder package P1 (people rows): what each cast person does, and when. Pure: no DOM, no three.js, no network.
// World file: events layer items { id, kind:'action_row', cast, start, end, text } (label and position like any item).
// A cast member may also carry `role` (checked in cast.mjs). A world without either loads unchanged.
// Seam stub: the shape and the reader are agreed; the set_actions operation is not built yet and is refused.
export const ACTION_ROW = 'action_row';
export const MAX_ACTION_TEXT = 200;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const isActionRow = (item) => !!item && item.kind === ACTION_ROW;

// Returns null when valid, otherwise a plain error message.
export function validateActionRow(it) {
  if (typeof it.cast !== 'string' || !it.cast) return 'action row needs cast (a cast id)';
  if (!isNum(it.start) || !isNum(it.end) || it.start < 0 || !(it.end > it.start)) return 'action row needs start and end seconds, end after start';
  if (typeof it.text !== 'string' || !it.text.trim() || it.text.length > MAX_ACTION_TEXT) return `action row needs text of at most ${MAX_ACTION_TEXT} characters`;
  return null;
}

// Every action row of the world, in time order.
export function actionRows(world) {
  return world.layers.events.items.filter(isActionRow).sort((a, b) => a.start - b.start);
}

export function checkActionItems(layer) {
  const out = [];
  if (!layer || !Array.isArray(layer.items)) return out;
  for (const it of layer.items) { const e = isActionRow(it) ? validateActionRow(it) : null; if (e) out.push(`events item "${it.id}": ${e}`); }
  return out;
}

// Internal operation set_actions (registered in ops.mjs). Return true when the op is well formed, or a reason string.
export function checkSetActions() { return 'not built yet'; }
// Changes the world copy `world` in place. Only reached when checkSetActions returns true.
export function applySetActions() {}
