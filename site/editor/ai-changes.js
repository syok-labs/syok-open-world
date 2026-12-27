/* Says what the AI really changed, and writes it in the logbook (Settings > Logbook). The line is worked out from the world before and after
   (./src/worlddiff.mjs), never from what the AI said it would do. Nothing here changes a world, sends anything or spends anything. */
import { diffWorld, changeLine } from './src/worlddiff.mjs';
import { LOGBOOK_KEY, parseLogbook, addRow, serializeLogbook } from './src/logbook.mjs';
import { opWarnings, applyOperations } from './src/ops.mjs';
import { toolById } from './src/toolbook.mjs';

/* Talk sets this while it sends a sentence, so the words box's changes are written down under Talk's own name. */
export const aiInput = {
  talk: false,
  // Talk's Stop during a build: whatever that request was still doing is not applied. A new request starts clean.
  stopped: false,
  ctl: new AbortController(),
  begin() { this.stopped = false; this.ctl = new AbortController(); },
  stop() { this.stopped = true; this.ctl.abort(); },
  signal() { return this.ctl.signal; },
};
export const STOPPED = 'Stopped, so nothing was changed.';

/* True when these operations would leave the world exactly as it is: then nothing is applied, so Undo gets no empty step. */
export function changesNothing(world, ops, opts) {
  try { return JSON.stringify(applyOperations(world, ops, opts)) === JSON.stringify(world); } catch { return false; }   // a bad batch is left for the store to refuse
}

let queue = Promise.resolve();   // one write at a time, so rows written close together are all kept
function write(app, row) {
  queue = queue.then(async () => {
    const rows = addRow(parseLogbook(await app.keepGet(LOGBOOK_KEY)), row);
    if (await app.keepPut(LOGBOOK_KEY, serializeLogbook(rows))) document.dispatchEvent(new CustomEvent('syok:logbook'));
  }).catch(() => { /* a logbook row is never worth breaking the change it records */ });
}
export const logbookWritten = () => queue;   // lets "Clear logbook" wait for a row still on its way

/* A line already worked out (the agent interface): the logbook row only. */
export function logChange(app, { tool, sentence = '', line }) {
  write(app, { tool, name: toolById(tool)?.name ?? tool, sentence, line });
}

/* { changed, line }: line is "<tool name>: <what changed>". A real change is also written in the logbook. */
export function reportChange(app, { tool, sentence = '', before, after = app.nlStore().getWorld(), warnings = [] }) {
  const diff = diffWorld(before, after), said = changeLine(diff);
  if (!diff.same) logChange(app, { tool, sentence, line: said });
  const left = warnings.length ? ` Left out, not understood: ${[...new Set(warnings.map((w) => w.field))].slice(0, 4).join(', ')}.` : '';
  return { changed: !diff.same, line: `${toolById(tool)?.name ?? tool}: ${said}${left}` };
}

/* The one line under a status line. An empty text takes it away. */
export function changeNote(status, text = '') {
  let note = status.parentElement?.querySelector(`[data-change-for="${status.id}"]`);
  if (!note) {
    if (!text) return;
    note = Object.assign(document.createElement('p'), { id: `${status.id}-change`, className: 'note ai-change' });
    note.dataset.changeFor = status.id;
    note.setAttribute('role', 'status');
    status.after(note);
  }
  note.textContent = text;
  note.hidden = !text;
}

/* A store that remembers the world before and after the last batch it applied, and what in that batch it did not understand. */
export function trackStore(store) {
  let last = null;
  return {
    getWorld: store.getWorld,
    apply(ops) {
      if (aiInput.stopped) throw new Error(STOPPED);
      const before = store.getWorld();
      const result = changesNothing(before, ops) ? before : store.apply(ops);
      last = { before, after: store.getWorld(), warnings: opWarnings(ops) };
      return result;
    },
    take() { const t = last; last = null; return t; },
  };
}

/* The words controller (./src/editor/ui-nl.mjs) with the truthful line added: state.change after a change; when the AI's operations left the
   world as it was, the message is "<tool>: Nothing changed." and nothing claims success. `store` is the trackStore the words are applied to. */
export function reportWords(ctl, { app, store, tool = 'words-box' }) {
  const listeners = new Set();
  let own = null, sentence = '', unchanged = false;
  ctl.subscribe((st) => {
    let next = st;
    const done = st.phase === 'done' ? store.take() : null;
    if (done) {
      const r = reportChange(app, { tool: aiInput.talk ? 'talk' : tool, sentence, ...done });
      unchanged = !r.changed;
      next = r.changed ? { ...st, change: r.line } : { ...st, phase: 'idle', message: st.note ? `${r.line} ${st.note}` : r.line, applied: 0 };   // st.note: what the brief's Keep list left out
    }
    own = next;
    for (const f of listeners) f({ ...next });
  });
  return {
    ...ctl,
    state: () => (own ? { ...own } : ctl.state()),
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
    async submit(text) {
      if (ctl.state().phase !== 'working') { aiInput.begin(); sentence = typeof text === 'string' ? text.trim() : ''; unchanged = false; store.take(); }
      const r = await ctl.submit(text);
      return r.ok && unchanged ? { ok: false, unchanged: true } : r;
    },
  };
}
