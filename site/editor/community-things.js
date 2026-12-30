// Things from the Syok Community (docs/community.md): sentences such as "add a wooden boat" or "add a boat from the community", placing
// the work, and downloading it again for a world opened where its file is not kept. Syok's server is asked through the page's bridge only
// (its address, its sign-in). The file goes the same way as a model file from the person's own device (./glbimport-panel.js).
import { registerAssetAction, assetAction } from './assets-actions.js';
import { createCommunity, originOf, MESSAGES, ASKED_WAIT_MS, PLAIN_WAIT_MS } from './src/community.mjs';
import { parseCommunity } from './src/community-words.mjs';
import { communityBlocked } from './src/advsettings.mjs';
import { reportChange, aiInput, STOPPED } from './ai-changes.js';

const savedStorage = () => { try { return window.localStorage; } catch { return null; } };
const blocked = () => communityBlocked(savedStorage());
let service = null;
function community() {
  const bridge = window.SyokOpenWorldBridge;
  service ??= createCommunity({ ask: (path, init) => bridge.apiRaw(path, init), signedIn: () => bridge.signedIn(), blocked });
  return service;
}

const QUIET_MS = 5 * 60_000;   // after no answer, plain sentences go straight on for this long
const BIG = 10 * 1024 * 1024;
const mb = (n) => `${Math.round(n / 1048576)} MB`;
export const addedText = (origin) => `Added ${origin.name} by ${origin.author} from the Syok Community. Its credit goes with your world. Undo takes it back.`;

// place({ glb, name, origin, done }) -> { ok, message, before, after }: keeps the file and puts it in front of the camera (one Undo step).
export function registerCommunityThings({ place }) {
  registerAssetAction('community', async (entry, { say = () => {} } = {}) => {
    const origin = originOf(entry);
    say(`Getting ${origin.name} from the Syok Community…`);
    const got = await community().model(origin, { entry, signal: aiInput.signal(), onStart: (n) => { if (n > BIG) say(`Downloading ${origin.name} (${mb(n)}) from the Syok Community…`); } });
    if (!got.ok) return got;
    if (aiInput.stopped) return { ok: false, message: STOPPED };
    return place({ glb: got.glb, name: origin.name, origin, done: addedText(origin) });
  });
}

export async function fetchCommunityAgain(item, say) {
  say(`Downloading ${item.model.name} again from the Syok Community…`);
  return community().model(item.origin);
}

// The words controller with the community in front of it: same interface, like withThings (./assets-things.js).
// taken(sentence) is true when a plain sentence belongs to another part of the page (the director, the tool picker).
export function withCommunity(ctl, { app, taken }) {
  const listeners = new Set();
  let own = null, busy = false, closed = false, quiet = 0;   // closed: the server said so; plain sentences do not ask again during this visit. quiet: it did not answer; not asked until then
  const tell = (phase, message, applied = 0, change = '') => { own = { phase, message, applied, ...(change ? { change } : {}) }; for (const f of listeners) f({ ...own }); };
  const wanted = (sentence) => {
    const ask = parseCommunity(sentence);
    if (!ask || !assetAction('community')) return null;
    return ask.explicit || (!closed && Date.now() > quiet && !blocked() && !taken(sentence)) ? ask : null;
  };
  async function run(ask, sentence) {
    const on = () => { own = null; return ctl.submit(sentence); };   // a plain sentence goes on as it always did
    const fail = (message) => { tell('error', message); return { ok: false, applied: 0 }; };
    busy = true;
    aiInput.begin();
    try {
      tell('working', 'Looking in the Syok Community…');
      const found = await community().find(ask.words, { wait: ask.explicit ? ASKED_WAIT_MS : PLAIN_WAIT_MS, signal: aiInput.signal() });
      if (aiInput.stopped) return fail(STOPPED);
      if (!found.ok) quiet = Date.now() + QUIET_MS;
      if (found.ok && !found.open) { closed = true; return ask.explicit ? fail(MESSAGES.closed) : await on(); }
      const entry = found.ok ? found.items.find((i) => i.match === 'good') : null;
      if (!entry) {
        if (!ask.explicit) return await on();
        if (!found.ok) return fail(found.message);
        const near = found.items[0];
        return fail(near ? `The Syok Community has no good match for “${ask.words}”. The closest is “${near.name}” by ${near.author}.` : `The Syok Community has nothing for “${ask.words}” yet.`);
      }
      const r = await assetAction('community')(entry, { say: (text) => tell('working', text) });
      if (aiInput.stopped) { if (r.ok) app.undo(); return fail(STOPPED); }   // stopped while it downloaded: taken back
      if (!r.ok) return fail(r.message);
      community().used(entry.id);
      const what = reportChange(app, { tool: 'community-thing', sentence, before: r.before, after: r.after });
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
    handles: (sentence) => !!wanted(sentence) || !!ctl.handles?.(sentence),
    submit(sentence) {
      if (busy) return Promise.resolve({ ok: false, ignored: true });
      const text = typeof sentence === 'string' ? sentence.trim() : '';
      const ask = text && ctl.state().phase !== 'working' ? wanted(text) : null;
      if (ask) return run(ask, text);
      own = null;
      return ctl.submit(sentence);
    },
  };
}
