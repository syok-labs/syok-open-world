// Edit export panel (browser layer): three buttons that download the shoot's kept cuts as an EDL, an OpenTimelineIO file and a Final Cut XML file.
// The files are built here from the shoot with ./src/editexport.mjs and handed to the browser through a Blob and a temporary link: nothing is sent anywhere.
// A cut is kept unless its camera's shot was dropped in the Film panel above. The buttons stay off until at least one cut is kept.
// Mounts into <div id="edit-export">.
import { EDIT_FORMATS, buildEditFile, keptCutCount, editMediaName, upscaleFromData } from './src/editexport.mjs';
import { soundExportOf } from './src/soundshots.mjs';
import { shootFromWorld } from './src/recorder-ui.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountEditExport({ app, say }) {
  const root = document.getElementById('edit-export');
  if (!root) return;
  const status = el('p', { id: 'edit-export-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const buttons = new Map(EDIT_FORMATS.map((f) => [f.id, el('button', { tip: `Saves the cut list for ${f.label} editing software.`, id: `edit-export-${f.id}`, type: 'button', textContent: `Download ${f.label}`, disabled: true })]));
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Edit: download the cut list' }),
    el('p', { className: 'note', textContent: 'Saves the kept cuts of the shoot as a file for your video editor. The file is made on this page and saved to your computer; nothing is sent anywhere. A shot you dropped in the Film panel is left out. Sound cues from the Sound panel are written in as plain text notes.' }),
    el('div', { className: 'bar' }, ...buttons.values()), status));

  const dropped = () => { try { const v = JSON.parse(document.getElementById('film-panel')?.dataset.dropped || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
  const current = () => { try { const world = app.nlStore().getWorld(), shoot = shootFromWorld(world); const gone = dropped(); let sound = []; try { sound = soundExportOf(world); } catch { sound = []; } return { shoot, gone, sound, kept: keptCutCount(shoot, gone) }; } catch (e) { return { error: e.message, kept: 0 }; } };
  function draw() {
    const c = current();
    for (const b of buttons.values()) b.disabled = c.kept < 1;
    root.dataset.kept = String(c.kept);
    status.textContent = c.kept < 1 ? `Nothing to export yet. ${c.error || 'Every shot is dropped.'}` : `${c.kept} kept cut${c.kept === 1 ? '' : 's'} ready to download.`;
  }
  const clipName = () => editMediaName(document.getElementById('film-panel')?.dataset.clipName || '');   // { media, problem }: '' media = unknown, the usual default name is used
  const upscale = () => upscaleFromData(document.getElementById('film-panel')?.dataset.upscale || '');   // { plan, problem }: the Film panel's tick box; no plan = no upscale notes
  function save(id) {
    const c = current();
    if (c.kept < 1) { say({ ok: false, message: 'There are no kept cuts to export.' }); return draw(); }
    const m = clipName();
    if (m.problem) { say({ ok: false, message: m.problem }); status.textContent = m.problem; return; }
    const up = upscale();
    try {
      const f = buildEditFile(c.shoot, id, { droppedCameras: c.gone, sound: c.sound, ...(m.media ? { media: m.media } : {}), ...(up.plan ? { upscale: up.plan } : {}) });
      const url = URL.createObjectURL(new Blob([f.text], { type: f.mime }));
      const a = Object.assign(document.createElement('a'), { href: url, download: f.filename });
      a.dataset.tip = 'Saves the edit file to your computer.';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      say({ ok: true, message: `Saved ${f.filename} (${c.kept} kept cut${c.kept === 1 ? '' : 's'}${m.media ? `, linked to ${m.media}` : ''}${up.plan ? ', with the upscale recipe as notes; nothing was upscaled' : ''}). Nothing was sent anywhere.${up.problem ? ` ${up.problem}` : ''}` });
    } catch (e) { say({ ok: false, message: e.message }); }
  }
  for (const [id, b] of buttons) b.addEventListener('click', () => save(id));
  document.addEventListener('syok-film-changed', draw);
  app.subscribe(draw);
  draw();
}
