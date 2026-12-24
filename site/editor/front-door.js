// Front door (browser layer): the first-view entry screen. DOM only. All text, facts and rules come from ./src/frontdoor.mjs (one data file),
// so nothing is written twice. No network, no timers, no new storage: whether it was closed is remembered through the same adapter as the
// project and the tour (key "door"). It sits in the page flow above the editor, never over it, and never opens for a returning visitor.
import { SAVE_NAME } from './src/editor/app.mjs';
import { hasShare } from './src/share.mjs';
import { DOOR_KEY, PRODUCT, WAYS, FACTS, PRIVACY, LINKS, parseDoor, serializeDoor, shouldShowDoor, dismissDoor, reopenDoor, shareFragmentOf } from './src/frontdoor.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const labelled = (n, name, value) => { n.setAttribute(name, value); return n; };
const list = (items) => el('ul', { className: 'door-list' }, ...items.map((f) => el('li', { textContent: f.text, id: `door-fact-${f.id}` })));

export async function mountFrontDoor({ adapter }) {
  const root = document.getElementById('front-door'), again = document.getElementById('door-again'), live = document.getElementById('guide-live');
  if (!root || !again) return;
  const arrivedWithShare = hasShare(location.hash); // read before any await: the share panel clears the address once it has used it
  let state;
  try { state = parseDoor(await adapter.get(DOOR_KEY)); } catch { state = parseDoor(null); }
  const savedProject = async () => { try { return !!(await adapter.get(SAVE_NAME)); } catch { return false; } };
  const persist = () => { try { adapter.put(DOOR_KEY, serializeDoor(state)); } catch { /* storage blocked: the door just will not be remembered */ } };

  const go = (id) => { const n = document.getElementById(id); if (n && !n.disabled) { n.scrollIntoView({ block: 'center' }); n.focus(); } };
  function close(goesTo, announce) {
    state = dismissDoor(state); persist();
    root.hidden = true; again.hidden = false; delete document.documentElement.dataset.doorOpen;
    if (live && announce) live.textContent = announce;
    if (goesTo) go(goesTo); else again.focus();
  }

  async function build() {
    const hasSave = await savedProject();
    const status = el('p', { id: 'door-share-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
    const skip = el('button', { id: 'door-skip', type: 'button', textContent: 'Skip to the editor' });
    skip.addEventListener('click', () => close(null, 'Entry screen closed. The editor is below.'));

    const cards = WAYS.map((w) => {
      const buttons = [el('button', { type: 'button', id: `door-way-${w.id}`, textContent: w.action })];
      buttons[0].addEventListener('click', () => {
        if (w.id === 'saved') document.getElementById(w.goes).click(); // the editor's own Load button: same code path, same messages
        close(w.goes, `${w.title}: the editor control is focused.`);
      });
      if (w.second) {
        const b2 = el('button', { type: 'button', id: `door-way-${w.id}-2`, textContent: w.second.action });
        b2.addEventListener('click', () => close(w.second.goes, `${w.second.action}: the editor control is focused.`));
        buttons.push(b2);
      }
      const card = el('li', { className: 'door-way', id: `door-card-${w.id}` }, el('h3', { id: `door-way-title-${w.id}`, textContent: w.title }), el('p', { textContent: w.text }));
      if (w.id === 'saved') {
        buttons[0].disabled = !hasSave;
        card.append(el('p', { className: 'note', id: 'door-saved-note', textContent: hasSave ? 'A saved project was found in this browser.' : 'No saved project in this browser yet.' }));
        const input = el('input', { id: 'door-share', type: 'text', size: 28, autocomplete: 'off', spellcheck: false });
        const openBtn = el('button', { id: 'door-share-open', type: 'button', textContent: 'Open link' });
        const open = () => {
          const frag = shareFragmentOf(input.value);
          if (!frag) { status.textContent = 'That does not look like a share link. It should contain #world= followed by letters and digits.'; status.dataset.ok = 'false'; input.focus(); return; }
          status.textContent = 'Opening the shared world as your own copy.'; status.dataset.ok = 'true';
          location.hash = frag; // the editor's share code listens for this change and opens it
          close('template', 'Opening a shared world. The editor is below.');
        };
        openBtn.addEventListener('click', open);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } });
        card.append(el('label', { htmlFor: 'door-share', textContent: 'Paste a share link' }), el('div', { className: 'bar' }, input, openBtn), status);
      }
      card.append(el('div', { className: 'bar' }, ...buttons));
      return card;
    });

    const facts = labelled(el('section', { id: 'door-facts', className: 'door-facts' },
      el('h3', { id: 'door-facts-title', textContent: 'What works today and what does not yet' }),
      el('div', { className: 'door-cols' },
        el('div', { id: 'door-works' }, el('h4', { textContent: 'Works today' }), list(FACTS.works)),
        el('div', { id: 'door-notyet' }, el('h4', { textContent: 'Not yet, or with limits' }), list(FACTS.notYet)))), 'aria-labelledby', 'door-facts-title');
    const privacy = el('details', { id: 'door-privacy', className: 'door-privacy' }, el('summary', { textContent: 'Privacy: what this page sends, and where' }), list(PRIVACY));
    const links = el('p', { id: 'door-links', className: 'door-links' }, ...LINKS.flatMap((l, i) => [i ? ' · ' : '', el('a', { href: l.href, textContent: l.label })]));

    root.replaceChildren(
      el('div', { className: 'door-head' }, el('h2', { id: 'door-title', textContent: PRODUCT.name }), skip),
      el('p', { id: 'door-line', textContent: PRODUCT.line }),
      labelled(el('ul', { id: 'door-ways', className: 'door-ways' }, ...cards), 'aria-label', 'Three ways in'),
      facts, privacy, links);
  }

  async function show() {
    await build();
    root.hidden = false; again.hidden = true; document.documentElement.dataset.doorOpen = 'true';
  }
  again.addEventListener('click', async () => {
    state = reopenDoor(); await show(); // shown for now only: the saved choice stays "closed" until the next visit decides again
    if (live) live.textContent = 'Entry screen shown again.';
    document.getElementById('door-title').scrollIntoView({ block: 'start' }); document.getElementById('door-skip').focus();
  });

  if (shouldShowDoor(state, { hasSavedProject: await savedProject(), arrivedWithShare })) await show();
  else again.hidden = false;
  document.documentElement.dataset.doorReady = 'true';
}
