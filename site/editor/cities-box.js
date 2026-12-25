/* "Jump to a city": a search box over the GeoNames cities15000 list (credit: GeoNames, CC BY 4.0).
 * The list is a same-origin file, ../data/cities15000.js, that is loaded once, on the first focus of the box, by adding a
 * <script type="module"> element. The file hands its text to this code through the "syok:cities-loaded" event.
 * There is deliberately no network call written in this file: the page's test allows those only in mapload.js.
 * Choosing a city dispatches "syok:area-picked" with { lat, lon, name } (bubbles from #city-box); the Area panel listens and fills its fields.
 */
import { parseCompactCities, searchCities } from './src/city-search.mjs';

const box = document.getElementById('city-box');
if (box) {
  const input = document.getElementById('city-input'), list = document.getElementById('city-list'), status = document.getElementById('city-status');
  const DATA = new URL('../data/cities15000.js', import.meta.url).href;
  let state = 'idle', cities = [], results = [], active = -1;

  const say = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); };
  const label = (c) => `${c.name}, ${c.country}`;
  const detail = (c) => (c.population > 0 ? `${c.population.toLocaleString('en-US')} people` : 'population not listed');
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const setActive = (i) => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView?.({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  function render() {
    list.replaceChildren();
    results = state === 'ready' ? searchCities(cities, input.value, { limit: 10 }) : [];
    results.forEach((c, i) => {
      const li = document.createElement('li');
      li.id = 'city-opt-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false'); li.dataset.id = String(c.id);
      li.textContent = `${label(c)} (${detail(c)})`;
      li.dataset.tip = `Sets the area to ${c.name} in ${c.country}.`;
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });   // mousedown, so the input does not lose focus first
      list.append(li);
    });
    const any = results.length > 0;
    list.hidden = !any; input.setAttribute('aria-expanded', String(any)); active = -1; input.removeAttribute('aria-activedescendant');
    if (state === 'ready') say(input.value.trim() === '' ? `${cities.length.toLocaleString('en-US')} cities ready. Type a name.` : any ? `${results.length} found. Use the arrow keys, then Enter.` : 'No city found. Try another spelling.');
  }
  function pick(i) {
    const c = results[i];
    if (!c) return;
    input.value = label(c);
    close();
    say(`Area set to ${label(c)} (${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}).`);
    box.dispatchEvent(new CustomEvent('syok:area-picked', { bubbles: true, detail: { lat: c.lat, lon: c.lon, name: label(c) } }));
  }
  function load() {
    if (state === 'loading' || state === 'ready') return;
    state = 'loading'; say('Loading the city list…');
    const onData = (e) => {
      removeEventListener('syok:cities-loaded', onData);
      const parsed = parseCompactCities(e.detail.tsv);
      cities = parsed.cities; state = 'ready';
      if (parsed.errors.length) say(`City list loaded with ${parsed.errors.length} unreadable rows skipped.`, false);
      render();
    };
    addEventListener('syok:cities-loaded', onData);
    const s = document.createElement('script');
    s.type = 'module'; s.src = DATA;
    s.addEventListener('error', () => { removeEventListener('syok:cities-loaded', onData); s.remove(); state = 'idle'; say('The city list could not be loaded. Focus the box to try again.', false); });
    document.head.append(s);
  }

  input.addEventListener('focus', load);
  input.addEventListener('input', () => { load(); render(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (list.hidden) render();
      if (!results.length) return;
      e.preventDefault();
      setActive(e.key === 'ArrowDown' ? (active + 1) % results.length : (active <= 0 ? results.length - 1 : active - 1));
    } else if (e.key === 'Enter') {
      if (!list.hidden && results.length) { e.preventDefault(); pick(active >= 0 ? active : 0); }
    } else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); close(); }
  });
}
