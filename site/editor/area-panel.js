// Area panel: type a latitude and longitude (or keep the example), press "Load this area", and real buildings, roads and terrain
// are loaded around that point. DOM only. The download is site/editor/mapload.js, which runs only when the button is pressed;
// the pure logic is in ./src/mapbuild.mjs. Everything is drawn into <div id="area-panel">.
import { offTip } from './src/editor/shell.mjs';
import { loadArea } from './mapload.js';
import { MIN_SIDE_METRES, MAX_SIDE_METRES } from './src/mapbuild.mjs';
import { searchStreets, MIN_QUERY } from './src/streetsearch.mjs';
import { saveLoadTime } from './src/drawarea.mjs';

export const EXAMPLE = Object.freeze({ lat: '3.1390', lon: '101.6869', side: '500', name: 'central Kuala Lumpur' });
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
// Plain-number check for a text box: refuses empty text, commas and words, which Number() would turn into 0 or NaN.
const parseNum = (text, name) => {
  const t = String(text).trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error(`${name} must be a plain number such as 3.1390 (use a dot, not a comma)`);
  return Number(t);
};

// What the load added besides buildings and roads, and what had to be left out.
export function saysMore(report) {
  const out = [], s = report.surroundings, n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  if (s) {
    const added = [s.water && n(s.water, 'water surface'), s.grass && n(s.grass, 'grass area'), s.wood && n(s.wood, 'wooded area'), s.trees && n(s.trees, 'tree'), s.pavedStreets && `pavements along ${n(s.pavedStreets, 'road piece')}`].filter(Boolean);
    out.push(added.length ? `Also added: ${added.join(', ')}. Where trees stand and how big they are is our guess.` : 'The map has no water, parks, trees or pavements to add here.');
    if (s.treesLeft) out.push(`Left out to keep it quick: ${n(s.treesLeft, 'tree')}.`);
    if (s.areasLeft) out.push(`The smallest water and green pieces were left out to keep the world small: ${s.areasLeft}.`);
    if (s.narrowWaterways) out.push('Streams and drains are not drawn.');
  }
  if (report.roofs) out.push(`${n(report.roofs, 'small house', 'small houses')} got a pitched roof, which is our guess.`);
  if (report.streetRoofs > 0) out.push(`${n(report.streetRoofs, 'covered street', 'covered streets')} got a roof on posts, which is our guess.`);
  if (report.shops) out.push(report.shops === 1 ? '1 shop, cafe or other place from the map is on the buildings.' : `${report.shops} shops, cafes and other places from the map are on the buildings.`);
  if (report.guessedHeights) out.push(report.guessedHeights === 1 ? 'The map has no height for 1 building, so its height is our guess.' : `The map has no height for ${report.guessedHeights} buildings, so theirs is our guess.`);
  return out;
}

export function mountAreaPanel({ app, say }) {
  const root = document.getElementById('area-panel');
  if (!root) return;
  const lat = el('input', { tip: 'Type how far north or south the area is.', id: 'area-lat', type: 'text', inputMode: 'decimal', value: EXAMPLE.lat, size: 10 });
  const lon = el('input', { tip: 'Type how far east or west the area is.', id: 'area-lon', type: 'text', inputMode: 'decimal', value: EXAMPLE.lon, size: 10 });
  const side = el('input', { tip: 'Set how wide the square area is, in metres.', id: 'area-side', type: 'number', min: MIN_SIDE_METRES, max: MAX_SIDE_METRES, step: 50, value: EXAMPLE.side });
  const clear = el('input', { tip: 'Removes what is in the scene before loading.', id: 'area-clear', type: 'checkbox', checked: true });
  const around = el('input', { tip: 'Adds mapped water, parks, trees and pavements.', id: 'area-surroundings', type: 'checkbox', checked: true });
  const fronts = el('input', { tip: 'Draws floors, windows, doors, balconies and shops on the loaded blocks.', id: 'fronts-on', type: 'checkbox', checked: true });
  const go = el('button', { tip: 'Builds the real streets and buildings of that area.', id: 'area-load', type: 'button', textContent: 'Load this area' });
  const status = el('p', { id: 'area-status', className: 'note', role: 'status', textContent: `Example: ${EXAMPLE.name}, ${EXAMPLE.side} m box. Pressing the button downloads map data from OpenFreeMap and Mapterhorn.` });
  status.setAttribute('aria-live', 'polite');
  const credit = el('p', { id: 'area-credit', className: 'note' });
  // shown only when some building tiles did not arrive
  const again = el('button', { tip: 'Asks only for the parts that did not arrive.', id: 'area-retry', type: 'button', textContent: 'Try the missing parts again' });
  const arrived = el('button', { tip: 'Builds what arrived and writes down what is missing.', id: 'area-load-arrived', type: 'button', textContent: 'Load what arrived' });
  const choice = el('div', { id: 'area-choice', className: 'bar', hidden: true }, again, arrived);
  // "Find a street in this area": searches the street names of the area already loaded above. No request is made; the camera flies there.
  const street = el('input', { tip: 'Load an area with street names first.', id: 'street-input', type: 'text', disabled: true, autocomplete: 'off', spellcheck: false, placeholder: 'Load an area first', role: 'combobox' });
  street.setAttribute('aria-expanded', 'false'); street.setAttribute('aria-controls', 'street-list'); street.setAttribute('aria-autocomplete', 'list');
  const streetList = el('ul', { id: 'street-list', role: 'listbox', hidden: true }); streetList.setAttribute('aria-label', 'Matching streets');
  const streetStatus = el('p', { id: 'street-status', className: 'note', role: 'status', textContent: 'Load an area, then type a street name here.' });
  streetStatus.setAttribute('aria-live', 'polite');
  const streetBox = el('div', { id: 'street-box', className: 'street-box' }, field('Find a street in this area', street), streetList, streetStatus);
  const box = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Area' }),
    el('p', { className: 'note', textContent: 'Load the real buildings, roads and ground height around a point, in metres. The credit lines of the map data are saved in the project and written into the exported GLB.' }),
    el('div', { className: 'bar' }, field('Latitude', lat), field('Longitude', lon), field('Box side (metres)', side)),
    el('div', { className: 'bar' }, field('Replace the ground and buildings now in the world', clear), field('Water, parks, trees and pavements', around), field('Windows, doors and shops on buildings', fronts), go),
    el('p', { id: 'fronts-note', className: 'note', textContent: 'Floors, windows, doors and shop looks are our guess, not the real buildings.' }), status, choice, credit, streetBox);
  root.append(box);

  // Windows, doors and shops: before a load it is the choice for that load; with a loaded place in the world it also switches that world
  // at once, and it follows Undo and Redo (as the aerial photo box of aerial.js does).
  let frontsOff = false;
  const world = () => app.nlStore().getWorld();
  const loadedHere = (w) => !!w.place || w.layers.build.items.some((x) => x.kind === 'extrusion');
  const showFronts = () => { const w = world(); fronts.checked = loadedHere(w) ? w.fronts !== false : !frontsOff; };
  fronts.addEventListener('change', () => {
    frontsOff = !fronts.checked;
    if (loadedHere(world())) app.applyInternal([{ op: 'set_fronts', on: fronts.checked }]);
    showFronts();
  });
  app.subscribe(showFronts); showFronts();

  // The city search box (cities-box.js) announces a picked city; only the two fields are filled, nothing is loaded until the button is pressed.
  let picked = null; // the last named place that filled the fields, so the saved record can carry its name
  document.addEventListener('syok:area-picked', (ev) => {
    const d = ev.detail;
    if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
    lat.value = String(Math.round(d.lat * 1e4) / 1e4); lon.value = String(Math.round(d.lon * 1e4) / 1e4);
    picked = { lat: lat.value, lon: lon.value, name: typeof d.name === 'string' ? d.name : '' };
    status.textContent = `${typeof d.name === 'string' ? d.name : 'The chosen place'}: latitude and longitude filled in. Press "Load this area" to download it.`; status.dataset.state = 'idle';
  });

  // The shape drawn on the small map (draw-area.js). It holds only while the three fields still say what it filled in.
  let drawn = null;
  const fieldsNow = () => `${lat.value} ${lon.value} ${side.value}`;
  document.addEventListener('syok:area-drawn', (ev) => {
    const d = ev.detail;
    if (!d?.polygon) { drawn = null; return; }
    lat.value = String(d.lat); lon.value = String(d.lon); side.value = String(d.sideMetres);
    drawn = { fields: fieldsNow(), polygon: d.polygon };
    status.textContent = 'Your drawn area is filled in. Press "Load this area" to download it.'; status.dataset.state = 'idle';
  });

  // Street search: only the names of the area loaded above; nothing is downloaded here.
  let streets = [], found = [], active = -1;
  const sayStreet = (t) => { streetStatus.textContent = t; };
  const closeList = () => { streetList.hidden = true; street.setAttribute('aria-expanded', 'false'); street.removeAttribute('aria-activedescendant'); active = -1; };
  const setActive = (i) => {
    active = i;
    [...streetList.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) street.setAttribute('aria-activedescendant', streetList.children[i].id); else street.removeAttribute('aria-activedescendant');
  };
  function renderStreets() {
    streetList.replaceChildren();
    found = searchStreets(streets, street.value);
    found.forEach((s, i) => {
      const li = el('li', { tip: `Jumps to ${s.name}.`, id: 'street-opt-' + i, textContent: s.class ? `${s.name} (${s.class})` : s.name });
      li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pickStreet(i); });
      streetList.append(li);
    });
    streetList.hidden = found.length === 0; street.setAttribute('aria-expanded', String(found.length > 0)); active = -1; street.removeAttribute('aria-activedescendant');
    if (street.value.trim().length < MIN_QUERY) sayStreet(`${streets.length} named streets ready. Type at least ${MIN_QUERY} letters.`);
    else sayStreet(found.length ? `${found.length} found. Use the arrow keys, then Enter.` : 'No street with that name in the loaded area. Try fewer letters.');
  }
  function pickStreet(i) {
    const s = found[i];
    if (!s) return;
    street.value = s.name; closeList();
    sayStreet(`Flying to ${s.name}.`);
    document.dispatchEvent(new CustomEvent('syok:fly-to', { detail: { x: s.x, y: s.y, z: s.z, name: s.name } }));
  }
  street.addEventListener('input', renderStreets);
  street.addEventListener('blur', closeList);
  street.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && found.length) { e.preventDefault(); setActive((active + 1) % found.length); }
    else if (e.key === 'ArrowUp' && found.length) { e.preventDefault(); setActive((active - 1 + found.length) % found.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (found.length) pickStreet(active >= 0 ? active : 0); }
    else if (e.key === 'Escape') closeList();
  });

  // What this panel says about a load (the street list and the credit) belongs to that load. Undo takes the load out of the world, so it goes
  // from here too; Redo, or an Undo back to an earlier load, brings that load's list back. Each load is known by the record it left in the world.
  const loads = new Map();
  const markNow = () => JSON.stringify(app.nlStore().getWorld().place ?? null);
  let shown = markNow(), loading = false;
  function showLoad(info) {
    streets = info?.streets ?? []; street.value = ''; closeList(); street.dataset.onTip = 'Type a street name to jump to it.'; offTip(street, streets.length === 0, 'Load an area with street names first.');
    street.placeholder = streets.length ? 'Type a street name' : info ? 'No street names in this area' : 'Load an area first';
    sayStreet(!info ? 'Load an area, then type a street name here.' : streets.length ? `${streets.length} named streets ready. Type at least ${MIN_QUERY} letters.` : 'This area has no street names in the map data.');
    credit.textContent = info ? `Credit saved with this project: ${info.credit}` : '';
  }
  app.subscribe(() => {
    const now = markNow();
    if (now === shown || loading) return;
    shown = now;
    const info = loads.get(now);
    showLoad(info);
    status.textContent = info ? 'That loaded area is back in the world.' : 'No loaded area is in the world now. Press "Load this area" to load one.';
    status.dataset.state = 'idle';
  });

  let busy = false, pending = null; // pending: a load with parts missing, { input, build }
  const show = (state, text) => { status.textContent = text; status.dataset.state = state; };
  const setBusy = (on) => { busy = on; go.disabled = on; again.disabled = on; arrived.disabled = on; };
  const offer = (p) => { pending = p; choice.hidden = !p; };
  const nameFor = () => [picked, EXAMPLE].find((p) => p && p.lat === lat.value.trim() && p.lon === lon.value.trim())?.name ?? '';
  go.addEventListener('click', () => {
    if (busy) return;
    let input;
    try {
      input = { lat: parseNum(lat.value, 'Latitude'), lon: parseNum(lon.value, 'Longitude'), sideMetres: parseNum(side.value, 'Box side'), clearOthers: clear.checked, surroundings: around.checked, name: nameFor() };
    } catch (e) { show('error', e.message); return; }
    input.polygon = drawn && drawn.fields === fieldsNow() ? drawn.polygon : null;
    input.aerialOff = !!root.querySelector('#aerial-row:not([hidden]) #aerial-on:not(:checked)');   // the box of aerial.js
    input.frontsOff = !fronts.checked;
    offer(null);
    run(input, false);
  });
  again.addEventListener('click', () => { if (!busy && pending) run(pending.input, true); });
  arrived.addEventListener('click', () => {
    if (busy || !pending) return;
    try { finish(pending.input, pending.build(), 0); offer(null); } catch (e) { failed(e); }
  });
  const failed = (e) => {
    show('error', e && e.code === 'connections_off' ? `${e.message}. Nothing was downloaded and nothing in the world was changed.` : `Could not load this area: ${e.message}. Nothing in the world was changed.`);
    credit.textContent = '';
  };
  function finish(input, r, requests) {
    loading = true;
    if (input.aerialOff) r.op.aerialPhoto = false;   // unticked before the load: the same single Undo step
    if (input.frontsOff) r.op.fronts = false;
    let done;
    try { done = app.loadMap(r.op); } finally { loading = false; }
    const left = Object.entries(r.report.skipped).filter(([k]) => !/outside/.test(k)).reduce((n, [, v]) => n + v, 0);
    const gone = r.op.place.missing.filter((t) => /did not load for|more than the limit/.test(t));
    show(done.ok ? 'done' : 'error', [done.message, ...gone, ...r.notes, done.ok && input.polygon ? 'Only what lies inside your drawn shape was kept.' : '', left ? `${left} map features were left out (tunnels, rail, hidden or unusable shapes).` : '', r.report.holesIgnored ? `${r.report.holesIgnored} courtyards are filled in.` : '', ...(done.ok ? saysMore(r.report) : [])].filter(Boolean).join(' '));
    if (done.ok) {
      const info = { streets: Array.isArray(r.streets) ? r.streets : [], credit: r.report.credit };
      shown = markNow(); loads.set(shown, info); showLoad(info);
    } else credit.textContent = '';
    say(done);
    status.dataset.requests = String(requests);
    if (done.ok) document.dispatchEvent(new CustomEvent('syok:area-loaded', { detail: { lat: input.lat, lon: input.lon, sideMetres: input.sideMetres, polygon: input.polygon ?? null, streets, report: r.report, notes: r.notes } }));
    return done.ok;
  }
  async function run(input, resume) {
    setBusy(true);
    const started = Date.now();
    show('loading', 'Loading...');
    try {
      const r = await loadArea({ ...input, resume, onProgress: (t) => show('loading', t) });
      const ok = finish(input, r, r.requests); offer(null);
      if (ok && !resume) try { saveLoadTime(globalThis.localStorage, Date.now() - started, r.requests); } catch { /* no storage */ }   // a resumed load is only a part, so its time says nothing
    } catch (e) {
      if (e?.code === 'tiles_missing') {
        offer({ input, build: e.loadWhatArrived });
        status.dataset.requests = String(e.requests);
        show('partial', `${e.message} Nothing in the world has changed yet. Try the missing parts again, or load what arrived.`);
        credit.textContent = '';
      } else failed(e);
    } finally { setBusy(false); }
  }
}
