// Area panel: type a latitude and longitude (or keep the example), press "Load this area", and real buildings, roads and terrain
// are loaded around that point. DOM only. The download is site/editor/mapload.js, which runs only when the button is pressed;
// the pure logic is in ./src/mapbuild.mjs. Everything is drawn into <div id="area-panel">.
import { loadArea } from './mapload.js';
import { MIN_SIDE_METRES, MAX_SIDE_METRES } from './src/mapbuild.mjs';

export const EXAMPLE = Object.freeze({ lat: '3.1390', lon: '101.6869', side: '500', name: 'central Kuala Lumpur' });
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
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
  const lat = el('input', { id: 'area-lat', type: 'text', inputMode: 'decimal', value: EXAMPLE.lat, size: 10 });
  const lon = el('input', { id: 'area-lon', type: 'text', inputMode: 'decimal', value: EXAMPLE.lon, size: 10 });
  const side = el('input', { id: 'area-side', type: 'number', min: MIN_SIDE_METRES, max: MAX_SIDE_METRES, step: 50, value: EXAMPLE.side });
  const clear = el('input', { id: 'area-clear', type: 'checkbox', checked: true });
  const go = el('button', { id: 'area-load', type: 'button', textContent: 'Load this area' });
  const status = el('p', { id: 'area-status', className: 'note', role: 'status', textContent: `Example: ${EXAMPLE.name}, ${EXAMPLE.side} m box. Pressing the button downloads map data from OpenFreeMap and Mapterhorn.` });
  status.setAttribute('aria-live', 'polite');
  const credit = el('p', { id: 'area-credit', className: 'note' });
  const box = el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Area' }),
    el('p', { className: 'note', textContent: 'Load the real buildings, roads and ground height around a point, in metres. The credit lines of the map data are saved in the project and written into the exported GLB.' }),
    el('div', { className: 'bar' }, field('Latitude', lat), field('Longitude', lon), field('Box side (metres)', side)),
    el('div', { className: 'bar' }, field('Replace the ground and buildings now in the world', clear), go), status, credit);
  root.append(box);

  // The city search box (cities-box.js) announces a picked city; only the two fields are filled, nothing is loaded until the button is pressed.
  document.addEventListener('syok:area-picked', (ev) => {
    const d = ev.detail;
    if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
    lat.value = String(Math.round(d.lat * 1e4) / 1e4); lon.value = String(Math.round(d.lon * 1e4) / 1e4);
    status.textContent = `${typeof d.name === 'string' ? d.name : 'The chosen place'}: latitude and longitude filled in. Press "Load this area" to download it.`; status.dataset.state = 'idle';
  });

  let busy = false;
  const show = (state, text) => { status.textContent = text; status.dataset.state = state; };
  go.addEventListener('click', async () => {
    if (busy) return;
    let input;
    try {
      input = { lat: parseNum(lat.value, 'Latitude'), lon: parseNum(lon.value, 'Longitude'), sideMetres: parseNum(side.value, 'Box side'), clearOthers: clear.checked };
    } catch (e) { show('error', e.message); return; }
    busy = true; go.disabled = true;
    show('loading', 'Loading...');
    try {
      const r = await loadArea({ ...input, onProgress: (t) => show('loading', t) });
      const done = app.loadMap(r.op);
      const left = Object.entries(r.report.skipped).filter(([k]) => !/outside/.test(k)).reduce((n, [, v]) => n + v, 0);
      show(done.ok ? 'done' : 'error', [done.message, ...r.notes, left ? `${left} map features were left out (tunnels, rail, hidden or unusable shapes).` : '', r.report.holesIgnored ? `${r.report.holesIgnored} courtyards are filled in.` : ''].filter(Boolean).join(' '));
      credit.textContent = done.ok ? `Credit saved with this project: ${r.report.credit}` : '';
      say(done);
      status.dataset.requests = String(r.requests);
    } catch (e) {
      show('error', e && e.code === 'connections_off' ? `${e.message}. Nothing was downloaded and nothing in the world was changed.` : `Could not load this area: ${e.message}. Nothing in the world was changed.`);
      credit.textContent = '';
    } finally { busy = false; go.disabled = false; }
  });
}
