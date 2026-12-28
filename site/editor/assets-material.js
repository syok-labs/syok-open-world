// Free materials in the page: gets a material's pictures for the drawing (./src/assetsurfaces.mjs), and the 'material' action of the free-asset
// shelf. Importing this file hands the drawing its pictures; mountAssetMaterials() adds the action.
import { assetsService } from './assets-service.js';
import { registerAssetAction } from './assets-actions.js';
import { setMaterialLoader, onPictures, forgetFailed } from './src/assetsurfaces.mjs';
import { materialSize } from './src/polyhaven.mjs';
import { CHOICES, opsForThing, opsForChoice } from './src/assettargets.mjs';

const BIG = 10 * 1024 * 1024;
const MISSING = 'A material could not be downloaded, so that surface shows its plain colour.';
// turned the right way up for three.js here, because an image bitmap cannot be turned later
const bitmap = (bytes, type, colour) => createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'flipY', colorSpaceConversion: colour ? 'default' : 'none' });

setMaterialLoader(async (id) => {
  const service = assetsService(), got = await service.material(id, materialSize(navigator.deviceMemory));
  if (!got.ok) return { ok: false, message: got.code === 'connections_off' ? got.message : MISSING };
  const list = await service.catalogue('material');   // for the material's true size; without it, 2 m a side
  const [colour, normal, arm] = await Promise.all([got.colour, got.normal, got.arm].map((b, i) => (b ? bitmap(b, got.mimeType, i === 0) : null)));
  return { ok: true, sizeMm: (list.ok && list.entries.find((e) => e.id === id)?.sizeMm) || [2000, 2000], colour, normal, arm };
});

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const TIPS = { ground: 'Puts this material on the ground and pavements.', roads: 'Puts this material on every road.', walls: 'Puts this material on the walls of every building.', roofs: 'Puts this material on every roof.' };
// "What should it go on?" -> one of CHOICES, or null when the person closes it.
function ask(name) {
  return new Promise((resolve) => {
    let picked = null;
    const buttons = CHOICES.map(([id, label]) => el('button', { type: 'button', id: `material-on-${id}`, textContent: label, tip: TIPS[id], onclick: () => { picked = id; box.close(); } }));
    const cancel = el('button', { type: 'button', id: 'material-on-cancel', textContent: 'Cancel', tip: 'Closes this without changing anything.', onclick: () => box.close() });
    const box = el('dialog', { id: 'material-on', className: 'toolbook-dialog' }, el('p', { id: 'material-on-title', textContent: `What should “${name}” go on?` }), el('div', { className: 'bar' }, ...buttons, cancel));
    box.setAttribute('aria-labelledby', 'material-on-title');
    box.addEventListener('close', () => { box.remove(); resolve(picked); });
    document.body.append(box);
    box.showModal();
  });
}

export function mountAssetMaterials({ app, say, lookLevel = () => null }) {
  onPictures(({ ok, message }) => { if (!ok) say({ ok: false, message: message || MISSING }); });
  // the connection switch turned back ON: what could not be had while it was OFF is asked for again at the next drawing
  document.addEventListener('syok:connections', (e) => { if (!e.detail?.off) forgetFailed(); });
  registerAssetAction('material', async (entry, { say: tell = () => {} } = {}) => {
    const world = () => app.nlStore().getWorld(), selected = app.selectedItem();
    const choice = selected ? null : await ask(entry.name);
    if (!selected && !choice) return { ok: false, message: 'Nothing was changed.' };
    const planned = () => (selected ? opsForThing(world(), selected, entry) : opsForChoice(world(), choice, entry));
    let plan = planned();
    if (!plan.ok) return plan;
    tell(`Getting ${entry.name}...`);
    const got = await assetsService().material(entry.id, materialSize(navigator.deviceMemory), { onStart: (bytes) => { if (bytes > BIG) tell(`Downloading ${entry.name}, ${Math.round(bytes / 1048576)} MB...`); } });
    if (!got.ok) return got;
    // worked out again from the world as it is now: it may have changed during the download
    plan = planned();
    if (!plan.ok) return plan;
    forgetFailed();
    const done = app.applyInternal(plan.ops);
    if (!done.ok) return done;
    if (selected) app.clearSelection();   // the selection colour would hide what was just put on
    const hidden = lookLevel() === 'plain' ? ' It shows once the film look is on.' : '';
    return { ok: true, message: `${entry.name} is on ${plan.what ?? 'it'}. Undo takes it back.${hidden}` };
  });
}
