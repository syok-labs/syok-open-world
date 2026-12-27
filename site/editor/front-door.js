// Front door (browser layer): the first-view entry screen. DOM only. All text, facts and rules come from ./src/frontdoor.mjs (one data file),
// so nothing is written twice. No network, no timers, no new storage: whether it was closed is remembered through the same adapter as the
// project and the tour (key "door"). It is the start card in the middle of the Scene Builder's empty view, and never opens for a returning
// visitor. The facts and the privacy list sit in the "About this page" box, reached from Help.
import { SAVE_NAME } from './src/editor/app.mjs';
import { hasShare } from './src/share.mjs';
import { DOOR_KEY, PRODUCT, START, WAYS, FACTS, PRIVACY, LINKS, parseDoor, serializeDoor, shouldShowDoor, dismissDoor, reopenDoor, shareFragmentOf } from './src/frontdoor.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const labelled = (n, name, value) => { n.setAttribute(name, value); return n; };
const list = (items) => el('ul', { className: 'door-list' }, ...items.map((f) => el('li', { textContent: f.text, id: `door-fact-${f.id}` })));

// where the keyboard goes when the card or the About box closes: the Help button of the shared Syok header, else of the page's own bar
const toHelp = () => (document.getElementById('syhHelp') ?? document.getElementById('act-help'))?.focus();

export async function mountFrontDoor({ adapter }) {
  const root = document.getElementById('front-door'), again = document.getElementById('door-again'), live = document.getElementById('guide-live');
  const about = document.getElementById('about'), aboutBody = document.getElementById('about-body');
  if (!root || !again) return;
  const arrivedWithShare = hasShare(location.hash); // read before any await: the share panel clears the address once it has used it
  let state;
  try { state = parseDoor(await adapter.get(DOOR_KEY)); } catch { state = parseDoor(null); }
  const savedProject = async () => { try { return !!(await adapter.get(SAVE_NAME)); } catch { return false; } };
  const persist = () => { try { adapter.put(DOOR_KEY, serializeDoor(state)); } catch { /* storage blocked: the door just will not be remembered */ } };

  const go = (id) => { const n = document.getElementById(id); if (n && !n.disabled) { n.focus(); n.scrollIntoView({ block: 'nearest' }); } };
  const hide = () => { root.hidden = true; delete document.documentElement.dataset.doorOpen; };
  function close(goesTo, announce) {
    state = dismissDoor(state); persist();
    hide();
    if (live && announce) live.textContent = announce;
    if (goesTo) go(goesTo); else toHelp();
  }

  // the line icons are the frame's; the card asks for one by name
  const picture = (name, className = 'door-pic') => { const s = el('span', { className }); s.dataset.icon = name; s.setAttribute('aria-hidden', 'true'); return s; };

  function buildAbout() {
    const facts = labelled(el('section', { id: 'door-facts', className: 'door-facts' },
      el('h3', { id: 'door-facts-title', textContent: 'What works today and what does not yet' }),
      el('div', { className: 'door-cols' },
        el('div', { id: 'door-works' }, el('h4', { textContent: 'Works today' }), list(FACTS.works)),
        el('div', { id: 'door-notyet' }, el('h4', { textContent: 'Not yet, or with limits' }), list(FACTS.notYet)))), 'aria-labelledby', 'door-facts-title');
    const privacy = el('details', { id: 'door-privacy', className: 'door-privacy' }, el('summary', { tip: 'Shows what this page sends and where it goes.', textContent: 'Privacy: what this page sends, and where' }), list(PRIVACY));
    const links = el('p', { id: 'door-links', className: 'door-links' }, ...LINKS.flatMap((l, i) => [i ? ' · ' : '', el('a', { tip: `Opens the page about ${l.label.toLowerCase()} in this browser.`, href: l.href, textContent: l.label })]));
    aboutBody.replaceChildren(el('p', { className: 'about-name' }, el('b', { textContent: PRODUCT.name })), el('p', { textContent: PRODUCT.line }), facts, privacy, links);
  }

  async function build() {
    const hasSave = await savedProject();
    const status = el('p', { id: 'door-share-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
    const skip = el('button', { id: 'door-skip', type: 'button', className: 'icon-btn', tip: 'Close and go to the editor.', textContent: 'Skip to the editor' });
    skip.addEventListener('click', () => close(null, 'Start screen closed.'));

    let shareRow = null;
    const cards = WAYS.map((w) => {
      const main = el('button', { type: 'button', className: 'door-main', id: `door-way-${w.id}`, textContent: w.title, title: w.action, tip: `Starts this way: ${w.action}.` });
      main.addEventListener('click', () => {
        if (w.id === 'saved') document.getElementById(w.goes).click(); // the editor's own Load button: same code path, same messages
        close(w.goes, `${w.title}: the editor control is focused.`);
      });
      const card = el('li', { className: 'door-way', id: `door-card-${w.id}` }, picture(w.icon), el('h3', { id: `door-way-title-${w.id}` }, main), el('p', { textContent: w.text }));
      if (w.second) {
        const b2 = el('button', { type: 'button', className: 'linklike door-second', id: `door-way-${w.id}-2`, textContent: w.second.action, tip: `Another way in: ${w.second.action}.` });
        b2.addEventListener('click', () => close(w.second.goes, `${w.second.action}: the editor control is focused.`));
        card.append(b2);
      }
      if (w.id === 'saved') {
        main.disabled = !hasSave; if (!hasSave) main.dataset.tip = 'No saved project yet; save one first.';
        card.append(el('p', { className: 'note', id: 'door-saved-note', textContent: hasSave ? 'A saved project was found.' : 'No saved project yet.' }));
        const input = el('input', { tip: 'Paste a shared world link here.', id: 'door-share', type: 'text', size: 12, autocomplete: 'off', spellcheck: false });
        const openBtn = el('button', { tip: 'Opens the world behind the link you pasted.', id: 'door-share-open', type: 'button', textContent: 'Open link' });
        const open = () => {
          const frag = shareFragmentOf(input.value);
          if (!frag) { status.textContent = 'That does not look like a share link. It should contain #world= followed by letters and digits.'; status.dataset.ok = 'false'; input.focus(); return; }
          status.textContent = 'Opening the shared world as your own copy.'; status.dataset.ok = 'true';
          location.hash = frag; // the editor's share code listens for this change and opens it
          close(null, 'Opening a shared world.');
        };
        openBtn.addEventListener('click', open);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } });
        shareRow = el('div', { className: 'door-share-row' }, el('label', { htmlFor: 'door-share', textContent: 'Paste a share link' }), input, openBtn, status);
      }
      return card;
    });

    const walk = el('button', { tip: 'Shows you around the editor, one step at a time.', id: 'door-walk', type: 'button', className: 'door-walk' }, picture('play'), el('span', {}, el('b', { textContent: START.walk.title }), el('small', { textContent: START.walk.text }))); // wired where the guide is (a press of this button only)
    const hints = el('p', { className: 'door-hints' }, ...START.hints.map(([what, how]) => el('span', {}, `${what} `, el('kbd', { textContent: how }))));

    root.replaceChildren(
      el('div', { className: 'door-head' }, el('h2', { id: 'door-title' }, picture('scene'), START.title), skip),
      el('p', { id: 'door-line', textContent: START.line }),
      el('div', { className: 'door-from' }, el('b', { textContent: START.from }), el('span', { className: 'door-chip' }, picture('key', 'door-key'), START.chip)),
      labelled(el('ul', { id: 'door-ways', className: 'door-ways' }, ...cards), 'aria-label', 'Three ways in'),
      shareRow, walk, hints);
    document.dispatchEvent(new CustomEvent('syok:icons', { detail: root }));
  }

  async function show() {
    await build();
    root.hidden = false; document.documentElement.dataset.doorOpen = 'true';
  }
  const shut = () => { about.hidden = true; };
  again.addEventListener('click', () => {
    about.hidden = false; aboutBody.scrollTop = 0;
    document.getElementById('about-close').focus();
  });
  document.getElementById('about-close').addEventListener('click', () => { shut(); toHelp(); });
  document.getElementById('about-start').addEventListener('click', async () => {
    shut();
    document.dispatchEvent(new CustomEvent('syok:show-start'));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !about.hidden && !e.defaultPrevented) { e.preventDefault(); shut(); toHelp(); } });
  document.addEventListener('syok:show-start', async () => {
    state = reopenDoor(); await show(); // shown for now only: the saved choice stays "closed" until the next visit decides again
    if (live) live.textContent = 'Start screen shown.';
    document.getElementById('door-skip').focus();
  });
  // the world changed or a panel opened: the card is in the way, so it goes (nothing is remembered; the next visit decides again)
  document.addEventListener('syok:close-start', () => { if (!root.hidden) hide(); });

  buildAbout();
  again.hidden = false;
  if (shouldShowDoor(state, { hasSavedProject: await savedProject(), arrivedWithShare })) await show();
  document.documentElement.dataset.doorReady = 'true';
}
