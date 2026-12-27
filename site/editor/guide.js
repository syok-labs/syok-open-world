// First-run tour panel and keyboard shortcuts. Touches the DOM only; the rules live in ./src/editor/guide.mjs and keys.mjs.
// It watches the editor app: a step ticks when the app really does the thing (no fake clicks counted).
import { SAVE_NAME } from './src/editor/app.mjs';
import { GUIDE_KEY, parseGuide, serializeGuide, shouldShowGuide, reportEvent, dismissGuide, restartGuide, guideView, stepDoneMessage } from './src/editor/guide.mjs';
import { keyAction, isTypingTarget } from './src/editor/keys.mjs';

export async function mountGuide({ app, adapter, say }) {
  const panel = document.getElementById('guide'), list = document.getElementById('guide-steps'), summary = document.getElementById('guide-summary');
  const live = document.getElementById('guide-live'), skip = document.getElementById('guide-skip'), again = document.getElementById('guide-again');

  let state;
  try { state = parseGuide(await adapter.get(GUIDE_KEY)); } catch { state = parseGuide(null); }
  let hasSave = false;
  try { hasSave = !!(await adapter.get(SAVE_NAME)); } catch { hasSave = false; }
  let open = shouldShowGuide(state, hasSave);

  const persist = () => { try { adapter.put(GUIDE_KEY, serializeGuide(state)); } catch { /* storage blocked: the tour just will not be remembered */ } };
  function render() {
    const v = guideView(state);
    list.replaceChildren(...v.steps.map((s) => {
      const li = document.createElement('li');
      li.dataset.step = s.id; li.dataset.done = String(s.done);
      li.textContent = `${s.label}. ${s.done ? 'Done.' : 'Not yet.'}`;
      return li;
    }));
    summary.textContent = v.summary;
    panel.dataset.complete = String(v.complete);
    panel.hidden = !open;
    again.hidden = open;
  }
  function report(event) {
    const next = reportEvent(state, event);
    if (next === state) return;
    state = next; persist(); render();
    live.textContent = stepDoneMessage(event) + ' ' + guideView(state).summary;
  }
  skip.addEventListener('click', () => { open = false; state = dismissGuide(state); persist(); render(); live.textContent = 'Tour hidden. Use Show tour again to bring it back.'; again.focus(); });
  again.addEventListener('click', () => { open = true; state = restartGuide(); persist(); render(); live.textContent = 'Tour shown again.'; panel.focus(); });

  // Wrap the app's actions: report only when the action really succeeded. Buttons, keys and panels all go through these.
  const wrap = (name, ok, event) => {
    const orig = app[name];
    app[name] = function (...a) { const r = orig.apply(app, a); if (ok(r)) report(event); return r; };
  };
  wrap('newFromTemplate', (r) => r?.ok, 'template');
  wrap('select', () => !!app.selectedItem(), 'select');
  wrap('nudgeSelected', (r) => r?.ok, 'move');
  wrap('undo', (r) => r === true, 'undo');
  wrap('exportGlb', (r) => r?.ok, 'export');
  const save = app.save; // async: wait for the result before reporting
  app.save = async function (...a) { const r = await save.apply(app, a); if (r?.ok) report('export'); return r; };

  // Keyboard: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, Delete removes the selected object, arrows move it.
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if ((document.documentElement.dataset.route || 'scene-builder') !== 'scene-builder') return; // keys act on the world only while it is on screen
    const act = keyAction(e, { typing: isTypingTarget(e.target), hasSelection: !!app.selectedItem() });
    if (!act) return;
    e.preventDefault();
    if (act.type === 'undo') say(app.undo() ? { ok: true, message: 'Undid the last change.' } : { ok: false, message: 'Nothing to undo.' });
    else if (act.type === 'redo') say(app.redo() ? { ok: true, message: 'Redid the change.' } : { ok: false, message: 'Nothing to redo.' });
    else if (act.type === 'delete') say(app.removeSelected());
    else if (act.type === 'duplicate') say(app.duplicateSelected());
    else say(app.nudgeSelected(act.dx, act.dz));
  });
  render();
  document.documentElement.dataset.guideReady = 'true';
}
