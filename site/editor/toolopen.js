// Opens a tool of the tool book when the words box or Talk asks for one, and shows the "What can I do here?" list. DOM only.
// It goes to the page and brings the tool into view by giving a control the focus. It never clicks a button, so nothing is sent or spent.
import { TOOLS_BOOK, EFFECT_WORDS } from './src/toolbook.mjs';
import { HELP_ID } from './src/toolpick.mjs';
import { assetQuery, assetQueryNote } from './src/wordsinput.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), summary, a[href], [tabindex="0"]';
const PREFILL = 'picture-maker:prefill';   // the one tool with a documented way to receive words (site/editor/page-picture-maker.js)
const NOTE_MS = 9000, WAIT_MS = 100, TRIES = 50;

// special: { toolId: fn } for a tool that is a sheet rather than a place on a page
export function createToolOpener({ frame, special = {} }) {
  const note = el('p', { id: 'tool-opened', className: 'tool-opened', hidden: true });
  note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
  const title = el('h2', { id: 'toolbook-title', textContent: 'What can I do here?' });
  const list = el('ul', { id: 'toolbook-list' });
  const close = el('button', { id: 'toolbook-close', type: 'button', textContent: 'Close' });
  close.dataset.tip = 'Closes this list and goes back to the page.';
  const dialog = el('dialog', { id: 'toolbook-dialog', className: 'toolbook-dialog' }, title,
    el('p', { textContent: 'Press a name to open it, or say what you want in the words box.' }), list, close);
  dialog.setAttribute('aria-labelledby', 'toolbook-title');
  document.body.append(note, dialog);
  close.addEventListener('click', () => dialog.close());

  let timer = 0;
  function tell(message) {
    note.textContent = message; note.hidden = false;
    clearTimeout(timer); timer = setTimeout(() => { note.hidden = true; }, NOTE_MS);
  }
  // Waits for the block to exist (some pages build themselves when first opened), then moves to it.
  function reveal(id, tries = TRIES) {
    const block = document.getElementById(id);
    const target = block && (block.matches(FOCUSABLE) ? block : block.querySelector(FOCUSABLE));
    if (!target) { if (tries > 0) setTimeout(() => reveal(id, tries - 1), WAIT_MS); return; }
    if (block.tagName === 'DETAILS') block.open = true;
    target.focus();
    if (document.activeElement !== target && tries > 0) { setTimeout(() => reveal(id, tries - 1), WAIT_MS); return; }
    target.scrollIntoView({ block: 'nearest' });
  }
  function go(tool) {
    if (special[tool.id]) { special[tool.id](); return; }
    const { route, sub, control } = tool.where;
    // a part of a page (Settings > Logbook) is opened even when the page itself is already showing
    if (frame.current().route !== route || (sub && frame.current().sub !== sub)) frame.navigate(route, sub);
    if (control) setTimeout(() => reveal(control), WAIT_MS);
  }
  list.replaceChildren(...TOOLS_BOOK.filter((t) => t.id !== HELP_ID).map((t) => {
    const link = el('a', { href: `#/${t.where.route}${t.where.sub ? `/${t.where.sub}` : ''}`, textContent: t.name });
    link.dataset.tip = t.tip; link.dataset.tool = t.id;
    link.addEventListener('click', (e) => { e.preventDefault(); dialog.close(); go(t); });
    const effect = el('small', { className: 'tool-effect', textContent: EFFECT_WORDS[t.effect].word });
    effect.dataset.tip = EFFECT_WORDS[t.effect].tip; effect.dataset.effect = t.effect;
    return el('li', {}, link, el('span', { textContent: `: ${t.does} ` }), effect);
  }));

  async function open(tool, sentence = '') {
    if (tool.id === HELP_ID) { if (!dialog.open) dialog.showModal(); return; }
    tell(`Opened ${tool.name}: ${tool.does}`);
    // a plain "open ..." is not a description of a picture
    if (tool.id === 'picture-maker' && !/^(open|show|go|take)\b/i.test(sentence)) {
      try { await frame.keep.put(PREFILL, sentence); } catch { /* storage blocked: the page just opens empty */ }
    }
    // "find a wooden table": the shelf is opened and asked for it, on the right tab
    // "find a megascans rock": the Fab tab of the same shelf, its words filled in (nothing is asked of Fab until the person presses its button)
    const query = tool.id === 'free-assets' || tool.id === 'fab' ? assetQuery(sentence) : null;
    const shown = tool.id === 'fab' && query?.kind !== 'fab' ? { kind: 'fab', words: '' } : query;
    if (shown) document.dispatchEvent(new CustomEvent('syok:assets-search', { detail: shown }));
    go(tool);
    return query ? assetQueryNote(query) : undefined;
  }
  return { open, go };
}
