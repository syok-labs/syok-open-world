// The Film panel's "Reference sheet" choice (browser layer): hands a character's or thing's sheet picture to an engine that takes one.
// It only fills the box that engine already has (the depth engines' look picture, or the reference link), so nothing about sending changes.
import { sheetsWithPictures } from './charsheet-panel.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
export function createSheetPick({ app, depthBox, refImage }) {
  const pick = el('select', { id: 'film-sheet', tip: 'Choose a character or thing the video should resemble.' });
  const note = el('p', { id: 'film-sheet-note', className: 'note' });
  const node = el('div', { id: 'film-sheet-box', hidden: true }, el('div', { className: 'bar' }, el('label', { textContent: 'Reference sheet (optional) ' }, pick)), note);
  let rows = [], mode = '';
  async function read() {
    rows = await sheetsWithPictures(app);
    const keep = pick.value;
    pick.replaceChildren(el('option', { value: '', textContent: rows.length ? 'None' : 'None yet: press "Reference sheet" on a person\'s card' }), ...rows.map((r) => el('option', { value: r.key, textContent: r.name })));
    if (rows.some((r) => r.key === keep)) pick.value = keep;
  }
  pick.addEventListener('change', () => {
    const r = rows.find((x) => x.key === pick.value);
    note.textContent = '';
    if (mode === 'look') {
      if (!depthBox.setLookClip(r?.picture.clip ?? '') && r) note.textContent = 'This sheet picture is only a web link, so it cannot be lent. Add the picture file on the sheet.';
      else if (r) note.textContent = `The look picture is now the sheet of ${r.name}.`;
      return;
    }
    const link = r?.picture.link ?? '';
    if (r && !link) { note.textContent = 'This engine takes a public web link only, and this sheet picture is kept in this browser. It was not added.'; return; }
    refImage.value = link; refImage.dispatchEvent(new Event('input'));
    if (r) note.textContent = `The reference link is now the sheet of ${r.name}.`;
  });
  for (const type of ['syok:sheets', 'syok:library']) document.addEventListener(type, () => { if (mode) read(); });
  app.subscribe(() => { if (mode) read(); });
  return {
    node,
    // what the chosen engine takes: 'look' (a picture file), 'link' (a web link), or '' (nothing: hidden)
    show(kind) { node.hidden = !kind; if (kind === mode) return; mode = kind; note.textContent = ''; pick.value = ''; if (kind) read(); },
  };
}
