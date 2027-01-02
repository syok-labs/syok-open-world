// "About this place": what world.place says about the map this world was loaded from, and a button that copies the credits. DOM only; every
// value is shown as text (the record can come from a file or a share link). The record and its checks are in ./src/place.mjs.
import { dataVersionDate, dayInWords, creditsText, guessNote } from './src/place.mjs';
import { photoWanted, photoKey, heldPhoto, AERIAL_CREDIT, AERIAL_NAME } from './src/groundphoto.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const line = (text) => el('p', { className: 'note', textContent: text });

export function mountPlacePanel({ app }) {
  const box = document.getElementById('about-place-box');
  if (!box) return;
  const body = el('div', { id: 'place-body' });
  body.style.overflowWrap = 'anywhere';
  box.append(body);
  let shown;
  function draw() {
    const world = app.nlStore().getWorld(), place = world.place ?? null;
    const photo = photoWanted(world) && heldPhoto(photoKey(place)) ? AERIAL_CREDIT : '';   // shown only while the photo is on the ground
    const guess = place ? guessNote(world) : '';
    const now = JSON.stringify([place, photo, guess]);
    if (now === shown) return;
    shown = now;
    if (!place) { body.replaceChildren(line('This world has no real place yet. Load an area to see it here.')); return; }
    const version = place.sources.map((s) => dataVersionDate(s.dataVersion)).find(Boolean);
    const all = () => [creditsText(place), photo, guess].filter(Boolean).join('\n');
    const copied = el('p', { id: 'place-copied', className: 'note', role: 'status' });
    const manual = el('textarea', { tip: 'Select this text and copy it yourself.', id: 'place-credits-text', readOnly: true, rows: 6, hidden: true });
    manual.setAttribute('aria-label', 'Map credits');
    manual.style.width = '100%';
    const copy = el('button', { tip: 'Copies the credit lines, ready to paste with your work.', id: 'place-copy', type: 'button', textContent: 'Copy credits' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(all()); manual.hidden = true; copied.textContent = 'Credits copied.'; }
      catch { manual.value = all(); manual.hidden = false; manual.select(); copied.textContent = 'This browser did not allow copying. Copy the text below.'; }
    });
    body.replaceChildren(
      el('p', { id: 'place-name' }, el('strong', { textContent: place.name })),
      line(`Centre: latitude ${place.lat}, longitude ${place.lon}. A square ${place.sideMetres} metres wide.`),
      ...(place.polygon ? [line(`Only what is inside the shape you drew (${place.polygon.length} corners) was asked for.`)] : []),
      line(`Loaded on ${dayInWords(place.loadedAt)}.`),
      line(version ? `Map data from ${dayInWords(version)}.` : 'The date of the map data is not known.'),
      line(`As loaded: ${place.counts.buildings} buildings and ${place.counts.roads} road pieces.`),
      el('p', { className: 'note', textContent: place.missing.length ? 'What is missing:' : 'Nothing was reported missing.' }),
      ...(place.missing.length ? [el('ul', { id: 'place-missing' }, ...place.missing.map((t) => el('li', { textContent: t })))] : []),
      ...(guess ? [el('p', { id: 'place-guess', className: 'note', textContent: guess })] : []),
      el('ul', { id: 'place-sources' }, ...place.sources.map((s) => el('li', {}, el('strong', { textContent: s.name }), line(`Licence: ${s.licence}.`), line(s.credit))),
        ...(photo ? [el('li', { id: 'place-aerial' }, el('strong', { textContent: AERIAL_NAME }), line('Licence: CC BY 4.0.'), line(photo))] : [])),
      copy, copied, manual);
  }
  app.subscribe(draw);
  document.addEventListener('syok:ground-photo', draw);
  draw();
}
