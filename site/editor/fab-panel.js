// The "Fab" tab of the Free assets shelf (docs/fab.md): the free Quixel Megascans scans. Browser layer only. Fab has no way for another page
// to ask it for anything, so this page asks it nothing: the person searches there in a new tab, downloads a file, and opens that file here.
// The file then goes the way an own model goes (./glbimport-panel.js registers what "fab" does).
import { searchAddress, FAB_SENTENCE } from './src/fab-refs.mjs';
import { ACCEPT } from './src/modelfiles.mjs';
import { assetAction } from './assets-actions.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
export const FAB_TAB = { id: 'fab', label: 'Fab', tip: 'Shows how to bring in free scanned objects.', many: 'scans' };

export function createFabTab({ say, box, active }) {
  const words = el('input', { type: 'text', id: 'fab-words', maxLength: 80, autocomplete: 'off', tip: 'Type what you want to find, such as rock.' });
  words.setAttribute('aria-label', 'What to search for on Fab'); words.placeholder = 'rock, chair, crate...';
  const link = el('a', { id: 'fab-search', className: 'btn', target: '_blank', rel: 'noopener noreferrer', textContent: 'Search Fab in a new tab', tip: 'Opens the free scans on Fab, searched for your words.' });
  const what = el('p', { id: 'fab-what', className: 'note' });
  const point = () => {
    const w = words.value.trim();
    link.href = searchAddress(w);
    what.textContent = w ? `The button searches the free Quixel Megascans models for “${w}”.` : 'The button shows all the free Quixel Megascans models.';
  };
  words.addEventListener('input', point);
  words.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); link.click(); } });
  const file = el('input', { type: 'file', id: 'fab-file', hidden: true, accept: `${ACCEPT},.zip,model/gltf-binary,model/gltf+json`, tip: 'Choose the file you downloaded from Fab.' });
  const open = el('button', { type: 'button', id: 'fab-open', textContent: 'Open the file I downloaded', tip: 'Puts the scan you downloaded into your world.' });
  open.addEventListener('click', () => file.click());
  async function take(files) {
    const action = assetAction('fab');
    if (!action) { say('Models cannot be added here, because the 3D part of the page did not start.'); return; }
    open.disabled = true;
    try { const r = await action({ files }, { say }); say(r.message); }
    catch (e) { say(`That file could not be opened: ${e.message}`); }
    finally { open.disabled = false; }
  }
  file.addEventListener('change', () => { const files = [...file.files]; file.value = ''; if (files.length) take(files); });
  const step = (...kids) => el('li', {}, ...kids);
  const bar = el('div', { id: 'fab-bar', hidden: true },
    el('p', { className: 'note', textContent: 'Free scans of real things from Quixel Megascans, on Fab. You download them there yourself; this page asks Fab nothing.' }),
    el('label', { htmlFor: 'fab-words', textContent: 'What do you want?' }), words, el('div', { className: 'bar' }, link), what,
    el('ol', { id: 'fab-steps', className: 'note' },
      step('Sign in to Fab with a free Epic account.'),
      step('Open an item you like and press Download.'),
      step('Under Converted files, choose the .glb marked "high".'),
      step('Come back here and open the file with the button below, or drop it on this panel.')),
    el('div', { className: 'bar' }, open, file),
    el('p', { id: 'fab-terms', className: 'note', textContent: `${FAB_SENTENCE} Use this button, not Import my model, so that the page knows the file is from Fab.` }));
  point();
  box.addEventListener('dragover', (e) => { if (active() && e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  box.addEventListener('drop', (e) => {
    const files = active() ? [...(e.dataTransfer?.files ?? [])] : [];
    if (!files.length) return;
    e.preventDefault();
    take(files);
  });
  return {
    bar,
    show(on) { bar.hidden = !on; },
    fill(text) { words.value = String(text ?? '').slice(0, 80); point(); },
  };
}
