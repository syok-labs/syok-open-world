// The text chat beside the live room: a button on the floating line over the view opens a small box. Friends talk through the owner's page
// (./src/livelink.mjs). Words are shown as plain text only, and are kept nowhere: the box is emptied when the session ends.
import { CHAT_MAX } from './src/livelink.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const KEEP = 100;

export function createChatBox({ host, chip, send }) {
  const open = el('button', { tip: 'Opens the chat with the people here.', id: 'live-chat-open', type: 'button', textContent: 'Chat' });
  const list = el('ul', { id: 'live-chat-list' }); list.setAttribute('aria-label', 'Chat messages'); list.setAttribute('aria-live', 'polite');
  const input = el('input', { tip: 'Type what you want to say.', id: 'live-chat-input', type: 'text', maxLength: CHAT_MAX, autocomplete: 'off' }); input.setAttribute('aria-label', 'Chat message');
  const go = el('button', { tip: 'Sends your message to everyone here.', id: 'live-chat-send', type: 'submit', textContent: 'Send' });
  const close = el('button', { tip: 'Closes the chat box.', id: 'live-chat-close', type: 'button', textContent: 'Close' });
  const form = el('form', { className: 'bar' }, input, go, close);
  const box = el('div', { id: 'live-chat', className: 'live-chat', hidden: true }, list, form);
  chip.append(open);
  host.append(box);
  let unread = 0;
  const label = () => { open.textContent = unread ? `Chat (${unread} new)` : 'Chat'; };
  const set = (on) => { box.hidden = !on; if (on) { unread = 0; label(); input.focus(); list.scrollTop = list.scrollHeight; } };
  open.addEventListener('click', () => set(box.hidden));
  close.addEventListener('click', () => set(false));
  form.addEventListener('submit', (e) => { e.preventDefault(); if (send(input.value)) input.value = ''; });
  // typing here must not reach the editor's keyboard shortcuts
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') set(false); });
  return {
    add(m, mine) {
      list.append(el('li', {}, el('b', { textContent: `${mine ? 'You' : m.name}: ` }), el('span', { textContent: m.text })));
      while (list.children.length > KEEP) list.firstChild.remove();
      list.scrollTop = list.scrollHeight;
      if (box.hidden && !mine) { unread++; label(); }
    },
    show(on) { if (!on) box.hidden = true; },
    clear() { list.replaceChildren(); box.hidden = true; unread = 0; label(); },
  };
}
