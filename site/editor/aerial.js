// The Dutch aerial photo on the ground: one tick box in the Area panel, its status line, and the download of the tiles. The rules (which places,
// which tiles, the limits, the credit) are in ./src/groundphoto.mjs; every tile is asked through mapload.js (GET only, no cookies, no referrer,
// size limit, time limit, the connection switch). Nothing is asked before the person has pressed something on the page. Only the setting is saved.
import { getBytes } from './mapload.js';
import { planAerial, inNetherlands, isDutchPlace, photoKey, keepPhoto, heldPhoto, clearNoData, tileNearBorder, MAX_AERIAL_BYTES, AERIAL_IN_FLIGHT, BLANK_TILE_BYTES, AERIAL_CREDIT } from './src/groundphoto.mjs';
import { TERRAIN_KIND } from './src/terrain.mjs';

export const AERIAL_DEADLINE_MS = 60000;   // for the whole photo
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

// A picture of the whole ground square, or an Error with a plain reason. `wanted()` turning false stops the download.
async function downloadPhoto(place, wanted) {
  const plan = planAerial(place);
  const image = Object.assign(document.createElement('canvas'), { width: plan.cols * 256, height: plan.rows * 256 });
  const ctx = image.getContext('2d', { willReadFrequently: true });
  let total = 0, next = 0, drawn = 0, failure = null;
  const budget = { requests: 0, add(n) { total += n; if (total > MAX_AERIAL_BYTES) throw new Error('the photo is larger than the download limit'); } };
  const end = Date.now() + AERIAL_DEADLINE_MS;
  const one = async ({ col, row, request }) => {
    const { bytes } = await getBytes(request, budget);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    try {
      if (bmp.width !== 256 || bmp.height !== 256) throw new Error('a photo tile has the wrong size');
      ctx.drawImage(bmp, col * 256, row * 256);
    } finally { bmp.close(); }
    // where the service has no photo it sends white: those pixels are made see-through, so the painted ground shows there
    if (bytes.length < BLANK_TILE_BYTES || tileNearBorder(plan.zoom, plan.x0 + col, plan.y0 + row)) {
      const tile = ctx.getImageData(col * 256, row * 256, 256, 256), cleared = clearNoData(tile.data);
      if (cleared) ctx.putImageData(tile, col * 256, row * 256);
      if (cleared < 256 * 256) drawn++;
    } else drawn++;
  };
  await Promise.all(Array.from({ length: AERIAL_IN_FLIGHT }, async () => {
    while (!failure && next < plan.tiles.length && wanted()) {
      if (Date.now() > end) { failure = new Error('PDOK took too long'); break; }
      try { await one(plan.tiles[next++]); } catch (e) { failure ??= e; }
    }
  }));
  if (failure) throw failure;
  if (!wanted()) return null;
  if (!drawn) throw new Error('PDOK has no photo for this spot');
  return { image, plan, place: { lat: place.lat, lon: place.lon, sideMetres: place.sideMetres } };
}

// Puts the tick box into the Area panel, above its Load button. Call it after mountAreaPanel.
export function mountAerial({ app }) {
  const panel = document.querySelector('#area-panel fieldset'), lat = panel?.querySelector('#area-lat'), lon = panel?.querySelector('#area-lon');
  if (!lon) return;
  const asNumber = (input) => (/^-?\d+(\.\d+)?$/.test(input.value.trim()) ? Number(input.value) : NaN);
  const fields = () => ({ lat: asNumber(lat), lon: asNumber(lon) });
  const box = el('input', { tip: 'Shows the official Dutch aerial photo on the ground; untick to see the painted ground.', id: 'aerial-on', type: 'checkbox', checked: true });
  const label = el('label', { textContent: 'Aerial photo on the ground' }); label.append(box);
  const show = el('button', { tip: 'Downloads the aerial photo of this place from PDOK.', id: 'aerial-show', type: 'button', hidden: true, textContent: 'Show the aerial photo' });
  const status = el('p', { id: 'aerial-status', className: 'note', role: 'status' });
  const element = el('div', { id: 'aerial-row', hidden: true }, el('div', { className: 'bar' }, label, show), status);

  let preOff = false;                        // unticked before any Dutch place is in the world: the next load leaves the photo off
  const loading = new Set(), failed = new Map();
  const world = () => app.nlStore().getWorld();
  const hasGround = (w) => w.layers.ground.items.some((x) => x.kind === TERRAIN_KIND && (x.label ?? w.layers.ground.label) === 'map_data');
  const wants = (key) => { const w = world(); return isDutchPlace(w.place) && photoKey(w.place) === key && w.aerialPhoto !== false; };
  const changed = () => document.dispatchEvent(new CustomEvent('syok:ground-photo'));

  async function load(place) {
    const key = photoKey(place);
    if (loading.has(key)) return;
    loading.add(key); failed.delete(key); refresh();
    try {
      const photo = await downloadPhoto(place, () => wants(key));
      if (photo) keepPhoto(key, photo);
    } catch (e) {
      failed.set(key, `The aerial photo could not be loaded (${e.message}), so the ordinary ground is kept.`);
    } finally { loading.delete(key); refresh(); changed(); }
  }

  function refresh() {
    const w = world(), here = isDutchPlace(w.place), typed = fields(), typedDutch = inNetherlands(typed.lat, typed.lon);
    element.hidden = !here && !typedDutch;   // elsewhere there is no control at all
    box.checked = here ? w.aerialPhoto !== false : !preOff;
    let text = '', offer = '';
    if (!here) text = box.checked ? 'This place is in the Netherlands, so loading it also downloads the official aerial photo from PDOK.' : 'The aerial photo is switched off and will not be downloaded.';
    else if (!box.checked) text = 'The aerial photo is switched off.';
    else if (!hasGround(w)) text = 'There is no loaded ground height to put the aerial photo on.';
    else {
      const key = photoKey(w.place);
      if (heldPhoto(key)) text = `The aerial photo is on the ground. ${AERIAL_CREDIT} Recordings and pictures show it, so keep that credit with them; Record saves it in Credits.txt. GLB and Godot downloads carry the credit, not the photo.`;
      else if (loading.has(key)) text = 'Downloading the aerial photo from PDOK...';
      else if (failed.has(key)) { text = failed.get(key); offer = 'Try the aerial photo again'; }
      // a world that was opened before anything was pressed (a link, a restored page) asks nothing by itself
      else if (navigator.userActivation?.hasBeenActive) { load(w.place); return; }
      else { text = 'This world is in the Netherlands. The button downloads its aerial photo from PDOK.'; offer = 'Show the aerial photo'; }
    }
    status.textContent = text;
    show.hidden = !offer; if (offer) show.textContent = offer;
  }

  box.addEventListener('change', () => {
    const w = world();
    preOff = !box.checked;
    if (isDutchPlace(w.place)) { failed.delete(photoKey(w.place)); app.applyInternal([{ op: 'set_ground_photo', on: box.checked }]); }
    refresh();
  });
  show.addEventListener('click', () => { const w = world(); if (isDutchPlace(w.place)) load(w.place); });
  app.subscribe(refresh);
  lat.addEventListener('input', refresh); lon.addEventListener('input', refresh);
  // a picked city or a drawn area fills the two fields (area-panel.js listens first, so they are filled by now)
  for (const type of ['syok:area-picked', 'syok:area-drawn']) document.addEventListener(type, refresh);
  panel.querySelector('#area-load').closest('.bar').before(element);
  refresh();
}
