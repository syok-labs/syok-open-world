// Interiors panel (browser layer): width, depth and style of one rectangular room, and a Furnish room button.
// The layout is made by fixed rules in ./src/interiors.mjs: no AI call, no network, the same input always gives the same room.
// One press adds the walls, a door, a window and the furniture as ONE undo step (the internal furnish_room operation).
// DOM only: no three.js and no network call of its own. Mounts into <div id="interiors-panel">.
import { STYLES, WALLS, LIMITS, checkRoom, openingsFor, furnishRoomOp, layoutRoom } from './src/interiors.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const NAMES = { living: 'Living room', bedroom: 'Bedroom', kitchen: 'Kitchen', office: 'Office' };
const WALL_NAMES = { north: 'North wall', east: 'East wall', south: 'South wall', west: 'West wall' };
const SPACING = 24;   // metres between rooms, so a new room never lands on an earlier one

export function mountInteriorsPanel({ app, say }) {
  const root = document.getElementById('interiors-panel');
  if (!root) return;
  const status = el('p', { id: 'room-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const num = (id, label, value, [min, max]) => {
    const i = el('input', { tip: `Set the ${label.toLowerCase()} of the room in metres.`, id, type: 'number', step: 0.5, min, max, value }); i.setAttribute('aria-label', label);
    return [i, el('label', { textContent: `${label} (m) ` }, i)];
  };
  const [width, widthL] = num('room-width', 'Width', 5, LIMITS.size), [depth, depthL] = num('room-depth', 'Depth', 4, LIMITS.size);
  const style = el('select', { tip: 'Choose what kind of room it should be.', id: 'room-style' }); style.setAttribute('aria-label', 'Style');
  for (const s of STYLES) style.append(el('option', { value: s, textContent: NAMES[s] }));
  const wallSelect = (id, label, value) => {
    const sel = el('select', { tip: `Choose which wall gets the ${label.split(' ')[0].toLowerCase()}.`, id }); sel.setAttribute('aria-label', label);
    for (const w of WALLS) sel.append(el('option', { value: w, textContent: WALL_NAMES[w] }));
    sel.value = value; return [sel, el('label', { textContent: `${label} ` }, sel)];
  };
  const [doorWall, doorL] = wallSelect('room-door-wall', 'Door on', 'south'), [windowWall, windowL] = wallSelect('room-window-wall', 'Window on', 'north');
  const go = el('button', { tip: 'Fills a room with walls and furniture.', id: 'room-furnish', type: 'button', textContent: 'Furnish room' });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Interiors: furnish a room' }),
    el('p', { className: 'note', textContent: 'Makes four walls with a door and a window on the walls you choose (the door on the south wall and the window on the north wall to start with), then places furniture by fixed rules. No AI is used and nothing is sent anywhere. The same size and style always give the same room. One Undo takes the whole room back.' }),
    el('div', { className: 'bar' }, widthL, depthL, el('label', { textContent: 'Style ' }, style), doorL, windowL, go), status));

  const read = () => {
    const w = Number(width.value), d = Number(depth.value);
    const room = { width: w, depth: d, height: 2.6, style: style.value };
    return Number.isFinite(w) && Number.isFinite(d) ? { ...room, ...openingsFor(room, { doorWall: doorWall.value, windowWall: windowWall.value }) } : room;
  };
  const nextPrefix = () => {
    const ids = new Set(app.nlStore().getWorld().layers.build.items.map((i) => i.id));
    let n = 1; while (ids.has(`room-${n}-1`)) n++;
    return `room-${n}`;
  };
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); root.dataset.ok = String(ok); say({ ok, message }); };
  go.addEventListener('click', () => {
    const room = read(), bad = checkRoom(room);
    if (bad) return tell(false, `Could not furnish: ${bad}.`);
    try {
      const prefix = nextPrefix(), n = Number(prefix.slice(5)) - 1;
      const { skipped } = layoutRoom(room);
      const done = app.furnishRoom(furnishRoomOp(room, prefix, [n * SPACING, 0, 0]));
      if (!done.ok) return tell(false, done.message);
      root.dataset.rooms = String(n + 1); root.dataset.skipped = String(skipped.length);
      tell(true, skipped.length ? `${done.message} Left out (no room): ${skipped.map((s) => s.role).join(', ')}.` : done.message);
    } catch (e) { tell(false, e.message); }
  });
}
