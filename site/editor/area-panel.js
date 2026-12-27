// Area panel: type a latitude and longitude (or keep the example), press "Load this area", and real buildings, roads and terrain
// are loaded around that point. DOM only. The download is site/editor/mapload.js, which runs only when the button is pressed;
// the pure logic is in ./src/mapbuild.mjs. Everything is drawn into <div id="area-panel">.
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

export function mountAreaPanel({ app, say }) {
  const root = document.getElementById('area-panel');
  if (!root) return;
  const lat = el('input', { tip: 'Type how far north or south the area is.', id: 'area-lat', type: 'text', inputMode: 'decimal', value: EXAMPLE.lat, size: 10 });
  const lon = el('input', { tip: 'Type how far east or west the area is.', id: 'area-lon', type: 'text', inputMode: 'decimal', value: EXAMPLE.lon, size: 10 });
  const side = el('input', { tip: 'Set how wide the square area is, in metres.', id: 'area-side', type: 'number', min: MIN_SIDE_METRES, max: MAX_SIDE_METRES, step: 50, value: EXAMPLE.side });
  const clear = el('input', { tip: 'Removes what is in the scene before loading.', id: 'area-clear', type: 'checkbox', checked: true });
  const go = el('button', { tip: 'Builds the real streets and buildings of that area.', id: 'area-load', type: 'button', textContent: 'Load this area' });
  const status = el('p', { id: 'area-status', className: 'note', role: 'status', textContent: `Example: ${EXAMPLE.name}, ${EXAMPLE.side} m box. Pressing the button downloads map data from OpenFreeMap and Mapterhorn.` });
  status.setAttribute('aria-live', 'polite');
  const credit = el('p', { id: 'area-credit', className: 'note' });
  // "Find a street in this area": searches the street names of the area already loaded above. No request is made; the camera flies there.
  const street = el('input', { tip: 'Type a street name to jump to it.', id: 'street-input', type: 'text', disabled: true, autocomplete: 'off', spellcheck: false, placeholder: 'Load an area first', role: 'combobox' });
  street.setAttribute('aria-expanded', 'false'); street.setAttribute('aria-controls', 'street-list'); street.setAttribute('aria-autocomplete', 'list');
  const streetList = el('ul', { id: 'street-list', role: 'listbox', hidden: true }); streetList.setAttribute('aria-label', 'Matching streets');
  const streetStatus = el('p', { id: 'street-status', className: 'note', role: 'status', textContent: 'Load an area, then type a street name here.' });
  streetStatus.setAttribute('aria-live', 'polite');
  const streetBox = el('div', { id: 'street-box', className: 'street-box' }, field('Find a street in this area', street), streetList, streetStatus);
  const box = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Area' }),
    el('p', { className: 'note', textContent: 'Load the real buildings, roads and ground height around a point, in metres. The credit lines of the map data are saved in the project and written into the exported GLB.' }),
    el('div', { className: 'bar' }, field('Latitude', lat), field('Longitude', lon), field('Box side (metres)', side)),
    el('div', { className: 'bar' }, field('Replace the ground and buildings now in the world', clear), go), status, credit, streetBox);
  root.append(box);

  // The city search box (cities-box.js) announces a picked city; only the two fields are filled, nothing is loaded until the button is pressed.
  document.addEventListener('syok:area-picked', (ev) => {
    const d = ev.detail;
    if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
    lat.value = String(Math.round(d.lat * 1e4) / 1e4); lon.value = String(Math.round(d.lon * 1e4) / 1e4);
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

  let busy = false;
  const show = (state, text) => { status.textContent = text; status.dataset.state = state; };
  go.addEventListener('click', async () => {
    if (busy) return;
    let input;
    try {
      input = { lat: parseNum(lat.value, 'Latitude'), lon: parseNum(lon.value, 'Longitude'), sideMetres: parseNum(side.value, 'Box side'), clearOthers: clear.checked };
    } catch (e) { show('error', e.message); return; }
    input.polygon = drawn && drawn.fields === fieldsNow() ? drawn.polygon : null;
    busy = true; go.disabled = true;
    const started = Date.now();
    show('loading', 'Loading...');
    try {
      const r = await loadArea({ ...input, onProgress: (t) => show('loading', t) });
      const done = app.loadMap(r.op);
      if (done.ok) {
        try { saveLoadTime(globalThis.localStorage, Date.now() - started, r.requests); } catch { /* no storage */ }
        document.dispatchEvent(new CustomEvent('syok:area-loaded', { detail: { lat: input.lat, lon: input.lon, sideMetres: input.sideMetres, polygon: input.polygon, streets: r.streets, report: r.report, notes: r.notes } }));
      }
      const left = Object.entries(r.report.skipped).filter(([k]) => !/outside/.test(k)).reduce((n, [, v]) => n + v, 0);
      show(done.ok ? 'done' : 'error', [done.message, ...r.notes, done.ok && input.polygon ? 'Only what lies inside your drawn shape was kept.' : '', left ? `${left} map features were left out (tunnels, rail, hidden or unusable shapes).` : '', r.report.holesIgnored ? `${r.report.holesIgnored} courtyards are filled in.` : ''].filter(Boolean).join(' '));
      credit.textContent = done.ok ? `Credit saved with this project: ${r.report.credit}` : '';
      if (done.ok) {
        streets = Array.isArray(r.streets) ? r.streets : []; street.value = ''; closeList(); street.disabled = streets.length === 0;
        street.placeholder = streets.length ? 'Type a street name' : 'No street names in this area';
        document.dispatchEvent(new CustomEvent('syok:area-loaded', { detail: { lat: input.lat, lon: input.lon, sideMetres: input.sideMetres, polygon: null, streets, report: r.report, notes: r.notes } }));
        sayStreet(streets.length ? `${streets.length} named streets ready. Type at least ${MIN_QUERY} letters.` : 'This area has no street names in the map data.');
      }
      say(done);
      status.dataset.requests = String(r.requests);
    } catch (e) {
      show('error', e && e.code === 'connections_off' ? `${e.message}. Nothing was downloaded and nothing in the world was changed.` : `Could not load this area: ${e.message}. Nothing in the world was changed.`);
      credit.textContent = '';
    } finally { busy = false; go.disabled = false; }
  });
}
