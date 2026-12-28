// Free 3D things from Poly Haven (docs/polyhaven.md): the 'thing' action of the free assets, fetching a thing again for a world opened
// where its file is not kept, and sentences such as "add a wooden picnic table". The file itself goes the same way as a model file from
// the person's own device (./glbimport-panel.js), so the limits, the storage, Undo and the drawing are the same ones.
import { assetsService } from './assets-service.js';
import { registerAssetAction, assetAction } from './assets-actions.js';
import { fitsImport, thingSize } from './src/polyhaven.mjs';
import { parseThing, bestThing } from './src/thingwords.mjs';
import { reportChange, aiInput, STOPPED } from './ai-changes.js';

const BIG = 10 * 1024 * 1024;
const mb = (n) => `${Math.round(n / 1048576)} MB`;

// place({ glb, name, origin }) -> { ok, message }: keeps the file and puts it in front of the camera (one Undo step).
export function registerThings({ place, items = () => [] }) {
  registerAssetAction('thing', async (entry, { say = () => {} } = {}) => {
    say(`Getting ${entry.name} from Poly Haven…`);
    const got = await assetsService().thing(entry.id, thingSize(navigator.deviceMemory, items()), { onStart: (n) => { if (n > BIG) say(`Downloading ${entry.name} (${mb(n)}) from Poly Haven…`); } });
    if (!got.ok) return got;
    return place({ glb: got.glb, name: got.name, origin: got.origin });   // with the world before and after, for the logbook
  });
}

// The file of a placed thing, downloaded again: { ok, glb } or { ok: false, message }.
export async function fetchThingAgain(item, say) {
  const name = item.model.name;
  say(`Downloading ${name} again from Poly Haven…`);
  return assetsService().thing(item.origin.id, item.origin.size, { onStart: (n) => { if (n > BIG) say(`Downloading ${name} (${mb(n)}) again from Poly Haven…`); } });
}

// The words controller with real things in front of it: same interface, like withPicker (./src/toolpick.mjs).
// A sentence that asks for a real thing places the best match; when nothing fits and the person did not say "real", it goes on unchanged.
export function withThings(ctl, { app }) {
  const listeners = new Set();
  let own = null, busy = false;
  const tell = (phase, message, applied = 0, change = '') => { own = { phase, message, applied, ...(change ? { change } : {}) }; for (const f of listeners) f({ ...own }); };
  const wanted = (sentence) => (assetAction('thing') && !ctl.handles?.(sentence) ? parseThing(sentence) : null);
  async function run(sentence, ask, said) {
    const on = () => { own = null; return ctl.submit(sentence); };
    busy = true;
    aiInput.begin();
    try {
      tell('working', 'Looking for that in the free assets…');
      const found = await assetsService().search(ask.noun.join(' '), 'thing', 100);
      const entry = found.ok ? bestThing(found.entries.filter(fitsImport), ask) : null;
      if (!entry) {
        if (!ask.sure) return await on();
        tell('error', found.ok ? `Poly Haven has no free ${ask.noun.join(' ')}. Try another word, or leave out “real” to have one drawn.` : found.message);
        return { ok: false };
      }
      if (aiInput.stopped) { tell('error', STOPPED); return { ok: false, applied: 0 }; }
      const r = await assetAction('thing')(entry, { say: (text) => tell('working', text) });
      if (aiInput.stopped) { if (r.ok) app.undo(); tell('error', STOPPED); return { ok: false, applied: 0 }; }   // stopped while it downloaded: taken back
      if (!r.ok) { tell('error', r.message); return { ok: false, applied: 0 }; }
      const what = reportChange(app, { tool: 'real-thing', sentence: said, before: r.before ?? app.nlStore().getWorld(), after: r.after });
      if (!what.changed) { tell('idle', what.line); return { ok: false, unchanged: true, applied: 0 }; }
      tell('done', r.message, 1, what.line);
      return { ok: true, applied: 1 };
    } finally { busy = false; }
  }
  return {
    voiceSupported: ctl.voiceSupported,
    state: () => own ?? ctl.state(),
    subscribe(f) { listeners.add(f); const off = ctl.subscribe((st) => { own = null; f(st); }); return () => { listeners.delete(f); off(); }; },
    listen() { own = null; return ctl.listen(); },
    handles: (sentence) => !!ctl.handles?.(sentence) || !!wanted(sentence),
    submit(sentence) {
      if (busy) return Promise.resolve({ ok: false, ignored: true });
      const text = typeof sentence === 'string' ? sentence.trim() : '';
      const ask = text && ctl.state().phase !== 'working' ? wanted(text) : null;
      if (ask) return run(text, ask, text);
      own = null;
      return ctl.submit(sentence);
    },
  };
}
