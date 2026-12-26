/* Library page: the heading around the Library panel (library-panel.js, mounted by editor.js, owns the data, the filters and the grid). */
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function mountPage({ root, frame }) {
  const assets = el('button', { type: 'button', id: 'library-assets', textContent: 'Free assets' });
  assets.dataset.tip = 'Shows free sky photos, materials and things in Scene Builder.';
  assets.addEventListener('click', () => frame.navigate('scene-builder', 'free-assets'));
  root.prepend(el('header', { className: 'ws-head' },
    el('h1', { textContent: 'Library' }),
    el('p', { className: 'ws-sub', textContent: 'Everything this world\'s runs have made, and what you uploaded.' }), assets));
  /* Escape closes the Add form */
  root.addEventListener('keydown', (e) => { const box = root.querySelector('#library-box'); if (e.key === 'Escape' && box?.open) { box.open = false; box.querySelector('summary').focus(); } });
}
