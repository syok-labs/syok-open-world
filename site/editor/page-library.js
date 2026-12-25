/* Library page: the heading around the Library panel (library-panel.js, mounted by editor.js, owns the data, the filters and the grid). */
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function mountPage({ root }) {
  root.prepend(el('header', { className: 'ws-head' },
    el('h1', { textContent: 'Library' }),
    el('p', { className: 'ws-sub', textContent: 'Everything this world\'s runs have made, and what you uploaded.' })));
  /* Escape closes the Add form */
  root.addEventListener('keydown', (e) => { const box = root.querySelector('#library-box'); if (e.key === 'Escape' && box?.open) { box.open = false; box.querySelector('summary').focus(); } });
}
