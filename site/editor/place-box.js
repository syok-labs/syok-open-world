/* "Find a place by name": the words are sent once per press of Search (Enter counts), never while typing. The rules (one a second, kept answers,
 * strict reading) are in ./src/placesearch.mjs; the request goes through getBytes of mapload.js, the page's one way to the map hosts.
 * Choosing a result dispatches "syok:area-picked" with { lat, lon, name }; the Area panel fills its fields. Nothing is loaded.
 */
import { getBytes } from './mapload.js';
import { createPlaceSearch, failureText, placeLabel, PHOTON, MIN_QUERY } from './src/placesearch.mjs';

const box = document.getElementById('place-box');
if (box) {
  const input = document.getElementById('place-input'), go = document.getElementById('place-go');
  const list = document.getElementById('place-list'), status = document.getElementById('place-status');
  document.getElementById('place-credit').textContent = PHOTON.credit;
  let storage = null;
  try { storage = window.localStorage; } catch { /* blocked: answers are kept until the page closes */ }
  const places = createPlaceSearch({ getBytes, storage });
  const say = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); };

  function show(found) {
    list.replaceChildren(...found.map((p) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.textContent = [p.name, p.kind, p.city, p.country].filter(Boolean).join(' · ');
      b.dataset.tip = 'Fills the Area fields with this place.';
      b.addEventListener('click', () => {
        const name = placeLabel(p);
        say(`Area set to ${name} (${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}). Press "Load this area" to download it.`);
        box.dispatchEvent(new CustomEvent('syok:area-picked', { bubbles: true, detail: { lat: p.lat, lon: p.lon, name } }));
      });
      li.append(b);
      return li;
    }));
    list.hidden = found.length === 0;
  }
  async function search() {
    if (places.busy) return;
    show([]);
    say('Searching…');
    go.setAttribute('aria-disabled', 'true');   // not "disabled", which would drop the keyboard focus
    try {
      const r = await places.search(input.value);
      if (!r) return;
      show(r.places);
      say(r.places.length ? `${r.places.length} found${r.kept ? ' (kept from an earlier search)' : ''}. Choose one.` : 'No place found. Try another spelling, or add the city name.');
    } catch (e) {
      say(e.code === 'short' ? `Type at least ${MIN_QUERY} letters, then press Search.` : failureText(e), false);
    } finally { go.removeAttribute('aria-disabled'); }
  }
  go.addEventListener('click', search);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.repeat) return;   // not the Enter that picks a Chinese or Japanese word, and not a held key
    e.preventDefault();
    search();
  });
}
