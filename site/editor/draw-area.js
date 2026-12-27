// "Draw the area on a map": a small flat map around the Area point, on which the person draws the shape to load. DOM only.
// Nothing is requested until "Show the map" is pressed, and the tiles come through mapload.js (same hosts, same guards).
// The geometry is in ./src/polygon.mjs and what the map shows in ./src/drawarea.mjs.
import { offTip } from './src/editor/shell.mjs';
import { getBytes } from './mapload.js';
import { planTileJson, versionFromTileJson, MAX_TOTAL_BYTES } from './src/mapplan.mjs';
import { planMapTiles, mapView, mapShapes, previewShape, previewText, readLoadTime, VIEW_METRES, MAP_CREDIT } from './src/drawarea.mjs';
import { shapeProblem, sizeProblem, MAX_CORNERS } from './src/polygon.mjs';

const root = document.getElementById('draw-area-box');
if (root) mount(root);

function mount(box) {
  const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
  const button = (id, textContent, tip) => { const b = el('button', { type: 'button', id, textContent, tip }); offTip(b, true, 'Press Show map and place corners first.'); return b; };
  const show = button('draw-show', 'Show the map', 'Downloads a small flat map around the Area point.');
  show.disabled = false;
  const finish = button('draw-finish', 'Finish shape', 'Joins the last corner to the first one.');
  const undo = button('draw-undo', 'Undo last corner', 'Takes away the corner you placed last.');
  const clear = button('draw-clear', 'Clear', 'Removes the whole drawn shape.');
  const use = button('draw-use', 'Use this area', 'Fills the Area fields and keeps your drawn shape.');
  const help = el('p', { id: 'draw-help', className: 'note', textContent: 'Drag to draw a rectangle, or tap each corner and then tap the first one. With a keyboard: arrows move the cross (Shift for bigger steps), Enter places a corner, Backspace undoes, F finishes, Escape clears.' });
  const canvas = el('canvas', { id: 'draw-map', hidden: true, tabIndex: 0, tip: 'Draw the area here by dragging or tapping corners.' });
  canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', 'Small map for drawing the area'); canvas.setAttribute('aria-describedby', 'draw-help');
  canvas.style.cssText = 'display:block;width:100%;max-width:460px;aspect-ratio:1/1;touch-action:none;cursor:crosshair;border:1px solid #E5E3DA;border-radius:8px';
  canvas.hidden = true; canvas.style.display = 'none';
  const credit = el('p', { id: 'draw-credit', className: 'note', textContent: MAP_CREDIT, hidden: true });
  const status = el('p', { id: 'draw-status', className: 'note', role: 'status', textContent: 'Press "Show the map" to see the streets around the latitude and longitude above.' });
  status.setAttribute('aria-live', 'polite');
  const preview = el('p', { id: 'draw-preview', className: 'note' });
  box.append(
    el('p', { className: 'note', textContent: 'Choose exactly which part of a real place to load.' }),
    el('div', { className: 'bar' }, show), status, help, canvas, credit, el('div', { className: 'bar' }, finish, undo, clear), preview, el('div', { className: 'bar' }, use));

  let view = null, shapes = null, base = null, size = 0, busy = false;
  let corners = [], closed = false, cross = [0, 0], keys = false, down = null, dragTo = null, used = false;   // corners: metres [x, z]
  const say = (t, state = 'idle') => { status.textContent = t; status.dataset.state = state; };
  const scale = () => size / VIEW_METRES;
  const px = ([x, z]) => [size / 2 + x * scale(), size / 2 + z * scale()];
  const metresAt = (e) => { const r = canvas.getBoundingClientRect(); const at = (v, lo, len) => Math.min(1, Math.max(0, (v - lo) / len)) * VIEW_METRES - VIEW_METRES / 2; return [at(e.clientX, r.left, r.width), at(e.clientY, r.top, r.height)]; };
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const fingers = (pixels) => (pixels * VIEW_METRES) / (canvas.getBoundingClientRect().width || 320);     // screen pixels as metres on the map
  const dpr = () => Math.min(2, globalThis.devicePixelRatio || 1);
  const path = (ctx, pts, close) => { ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = px(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); if (close) ctx.closePath(); };

  // The map itself is drawn once into its own canvas; the shape and the cross are drawn over a copy of it.
  function drawBase() {
    size = Math.round((canvas.clientWidth || 320) * dpr());
    canvas.width = canvas.height = size;
    base = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const c = base.getContext('2d'), d = dpr();
    c.fillStyle = '#F5F4ED'; c.fillRect(0, 0, size, size);
    c.fillStyle = '#D9CFBE';
    for (const ring of shapes.buildings) { path(c, ring, true); c.fill(); }
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [colour, extra] of [['#A9A59A', 2 * d], ['#FFFFFF', 0]]) for (const r of shapes.roads) { c.strokeStyle = colour; c.lineWidth = Math.max(d, r.width * scale()) + extra; path(c, r.line, false); c.stroke(); }
    // street names along the longest straight part of each street, left out where they would sit on another name
    const longest = new Map();
    for (const { name, line } of shapes.names) for (let i = 0; i + 1 < line.length; i++) {
      const a = px(line[i]), b = px(line[i + 1]), len = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      if (x < 0 || y < 0 || x > size || y > size) continue;
      if (!longest.has(name) || len > longest.get(name).len) longest.set(name, { len, x, y, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) });
    }
    c.font = `${11 * d}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3 * d; c.strokeStyle = '#FFFFFF'; c.fillStyle = '#3D3D3A';
    const taken = [];
    for (const [name, s] of [...longest].sort((a, b) => b[1].len - a[1].len)) {
      const half = c.measureText(name).width / 2;
      if (s.len < half || taken.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < t.half + half)) continue;
      taken.push({ x: s.x, y: s.y, half });
      c.save(); c.translate(s.x, s.y); c.rotate(Math.abs(s.angle) > Math.PI / 2 ? s.angle + Math.PI : s.angle); c.strokeText(name, 0, 0); c.fillText(name, 0, 0); c.restore();
    }
    // the point the map was shown for, a 100 m bar, and the credit
    const [cx, cy] = px([0, 0]); c.fillStyle = '#C6613F'; c.beginPath(); c.arc(cx, cy, 4 * d, 0, 2 * Math.PI); c.fill();
    c.fillStyle = '#141413'; c.fillRect(8 * d, 10 * d, 100 * scale(), 3 * d); c.textAlign = 'left'; c.fillText('100 m', 8 * d, 22 * d);
    c.font = `${9 * d}px system-ui, sans-serif`; c.textAlign = 'right';
    const lines = c.measureText(MAP_CREDIT).width > size - 8 * d ? [MAP_CREDIT.split(' · ')[0], MAP_CREDIT.split(' · ').slice(1).join(' · ')] : [MAP_CREDIT];
    lines.forEach((t, i) => { const y = size - 7 * d - (lines.length - 1 - i) * 11 * d; c.strokeText(t, size - 4 * d, y); c.fillText(t, size - 4 * d, y); });
  }
  function draw() {
    if (!base) return;
    const c = canvas.getContext('2d'), d = dpr();
    c.drawImage(base, 0, 0);
    const rect = down && dragTo ? rectangle(down.at, dragTo) : null, pts = rect ?? corners, done = closed || !!rect;
    if (pts.length) {
      path(c, pts, done); c.strokeStyle = '#C6613F'; c.lineWidth = 2.5 * d; c.fillStyle = 'rgba(217,119,87,.22)';
      if (done) c.fill();
      c.stroke();
      pts.forEach((p, i) => { const [x, y] = px(p); c.beginPath(); c.arc(x, y, (i === 0 && !done ? 6 : 4) * d, 0, 2 * Math.PI); c.fillStyle = i === 0 ? '#C6613F' : '#FFFFFF'; c.fill(); c.stroke(); });
    }
    if (keys) { const [x, y] = px(cross); c.strokeStyle = '#141413'; c.lineWidth = 1.5 * d; c.beginPath(); c.moveTo(x - 10 * d, y); c.lineTo(x + 10 * d, y); c.moveTo(x, y - 10 * d); c.lineTo(x, y + 10 * d); c.stroke(); }
  }
  const rectangle = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  const polygon = () => corners.map(([x, z]) => view.toLatLon(x, z));

  // Buttons and the preview follow the shape.
  function refresh() {
    offTip(finish, !view || closed || corners.length < 3, closed ? 'The shape is already finished; no corner is needed.' : 'Place at least three corners on the map first.'); offTip(undo, !view || !corners.length, 'Place a corner on the map first.'); offTip(clear, !view || !corners.length, 'Place a corner on the map first.');
    const p = view && closed ? previewShape(polygon(), view) : null;
    offTip(use, !p?.ok, 'Draw and finish a shape that fits first.');
    let store = null; try { store = globalThis.localStorage; } catch { /* no storage */ }
    preview.textContent = p?.ok ? previewText(p, readLoadTime(store)) : '';
    canvas.dataset.corners = String(corners.length); canvas.dataset.closed = String(closed);
    draw();
  }
  // Any change to the shape takes back a shape already given to the Area panel.
  function changed() {
    if (used) { used = false; document.dispatchEvent(new CustomEvent('syok:area-drawn', { detail: { polygon: null } })); }
  }
  function close(pts) {
    const why = shapeProblem(pts) || sizeProblem(pts);
    corners = pts; closed = !why;
    say(why ? `${why} ${pts.length ? 'Press "Undo last corner" or "Clear".' : ''}` : 'Shape ready. Press "Use this area".', why ? 'error' : 'done');
    refresh();
  }
  // near: how close (metres) counts as "on the first corner", which closes the shape; same: how close counts as a corner already there
  function addCorner(at, near, same) {
    if (closed) return say('The shape is already closed. Press "Undo last corner" or "Clear" to change it.');
    if (corners.length >= 3 && gap(at, corners[0]) <= near) { changed(); return close(corners); }
    if (corners.some((p) => gap(at, p) < same)) return say('There is already a corner there.', 'error');
    if (corners.length >= MAX_CORNERS) return say(`A shape can have at most ${MAX_CORNERS} corners. Press "Finish shape".`, 'error');
    changed(); corners = [...corners, at];
    say(`${corners.length} corner${corners.length === 1 ? '' : 's'} placed.${corners.length >= 3 ? ' Press the first corner or "Finish shape" to close.' : ''}`);
    refresh();
  }
  const finishShape = () => { if (view && !closed && corners.length >= 3) { changed(); close(corners); } };
  const undoCorner = () => { if (!view || !corners.length) return; changed(); corners = corners.slice(0, -1); closed = false; say(`Last corner removed. ${corners.length} left.`); refresh(); };
  const clearShape = () => { if (!view) return; changed(); corners = []; closed = false; say('Shape cleared. Drag a rectangle or tap corners.'); refresh(); };
  use.addEventListener('click', () => {
    const p = view && closed ? previewShape(polygon(), view) : null;
    if (!p?.ok) return;
    used = true;
    document.dispatchEvent(new CustomEvent('syok:area-drawn', { detail: { lat: p.lat, lon: p.lon, sideMetres: p.sideMetres, polygon: polygon() } }));
    say('The Area fields are filled in. Press "Load this area" above.', 'done');
  });
  finish.addEventListener('click', finishShape);
  undo.addEventListener('click', undoCorner);
  clear.addEventListener('click', clearShape);

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !view) return;
    e.preventDefault(); canvas.setPointerCapture?.(e.pointerId); keys = false;
    down = { at: metresAt(e), x: e.clientX, y: e.clientY }; dragTo = null;
  });
  canvas.addEventListener('pointermove', (e) => {
    // a drag draws a rectangle, unless corners are already being tapped out
    if (!down || (corners.length && !closed)) return;
    if (!dragTo && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) return;
    dragTo = metresAt(e); draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const from = down.at, to = dragTo && metresAt(e);
    down = null; dragTo = null;
    if (!to) return addCorner(from, fingers(14), fingers(4));
    changed(); close(rectangle(from, to));
    if (!closed) { corners = []; refresh(); say(`${sizeProblem(rectangle(from, to))} Drag again.`, 'error'); }   // a refused rectangle leaves nothing behind
  });
  canvas.addEventListener('pointercancel', () => { down = null; dragTo = null; draw(); });
  canvas.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 50 : 10, move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move) {
      cross = cross.map((v, i) => Math.min(VIEW_METRES / 2, Math.max(-VIEW_METRES / 2, v + move[i] * step))); keys = true;
      const [x, z] = cross.map(Math.round);
      say(`Cross: ${Math.abs(x)} m ${x < 0 ? 'west' : 'east'}, ${Math.abs(z)} m ${z < 0 ? 'north' : 'south'} of the point. ${corners.length} corners.`);
      draw();
    } else if (e.key === 'Enter' || e.key === ' ') { keys = true; addCorner([...cross], 5, 5); }
    else if (e.key === 'Backspace') undoCorner();
    else if (e.key === 'f' || e.key === 'F') finishShape();
    else if (e.key === 'Escape') { if (!corners.length) return; clearShape(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });

  show.addEventListener('click', async () => {
    if (busy) return;
    const read = (id) => { const t = document.getElementById(id)?.value.trim() ?? ''; return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
    const lat = read('area-lat'), lon = read('area-lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return say('Type the latitude and longitude above as plain numbers first.', 'error');
    busy = true; show.disabled = true; say('Loading the map...', 'loading');
    try {
      let total = 0;
      const spend = { requests: 0, add(n) { total += n; if (total > MAX_TOTAL_BYTES) throw new Error('the map is too large to download'); } };
      const version = versionFromTileJson(JSON.parse(new TextDecoder().decode((await getBytes(planTileJson(), spend)).bytes)));
      const plan = planMapTiles(lat, lon, version);
      const tiles = await Promise.all(plan.requests.map(async (req, i) => ({ ...plan.tiles[i], bytes: (await getBytes(req, spend)).bytes })));
      const next = mapView(lat, lon);
      shapes = mapShapes(tiles, next);
      changed(); view = next; corners = []; closed = false; cross = [0, 0]; keys = false;
      canvas.hidden = false; canvas.style.display = 'block'; credit.hidden = false;
      drawBase(); refresh();
      canvas.dataset.buildings = String(shapes.buildings.length); canvas.dataset.roads = String(shapes.roads.length);
      say(shapes.buildings.length || shapes.roads.length ? 'Map ready. Drag a rectangle or tap corners.' : 'The map data holds no streets or buildings here. You can still draw.', 'done');
    } catch (e) {
      say(`The map could not be shown: ${e.message}. Press "Show the map" to try again.`, 'error');
    } finally { busy = false; show.disabled = false; }
  });

  // redraw sharply when the panel or the window changes size
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (shapes && canvas.clientWidth && Math.round(canvas.clientWidth * dpr()) !== size) { drawBase(); draw(); } }).observe(canvas);
}
