// The imported 3D models that stand for cast people, for one 3D view: each file is read once (and its skeleton worked out once), every person
// with the same model shares its shape and pictures, and each has bones of their own. Until a model is ready, or when its file is not in this
// browser, the simple figure is drawn and `get` says why in one plain line.
import { loadPerson } from './person-model.js';

export const LOADING_LINE = 'Your 3D person is loading. The simple figure stands in until then.';
export const MISSING_LINE = 'That 3D file is not in this browser, so the simple figure stands in. Open the file again below.';
const keyOf = (e) => `${e.model}|${e.look.height}|${e.facing ?? ''}`;

export function createPersonStore(onChange = () => {}) {
  const loaded = new Map();   // key -> { state: 'loading' | 'ready' | 'missing' | 'refused', person?, message, done }
  const copies = new Map();   // cast id -> { key, person }
  const drop = (id) => { copies.get(id)?.person.dispose(); copies.delete(id); };
  function load(e) {
    const key = keyOf(e);
    let t = loaded.get(key);
    if (t) return t;
    t = { state: 'loading', message: LOADING_LINE }; loaded.set(key, t);
    t.done = loadPerson(e.model, { height: e.look.height, facing: e.facing }).then((p) => {
      if (p.ok) Object.assign(t, { state: 'ready', message: '', person: p, figure: p.own(`own|${key}`) });
      else Object.assign(t, /not in this browser/.test(p.message) ? { state: 'missing', message: MISSING_LINE } : { state: 'refused', message: `${p.message} The simple figure stands in.` });
    }, () => Object.assign(t, { state: 'refused', message: 'That 3D model could not be drawn, so the simple figure stands in.' }))
      .then(() => { if (loaded.get(key) === t) onChange(t.state); });
    return t;
  }
  return {
    /** e = one entry of buildCastPlan with a model. -> { state, message, person?: this person's own copy, figure?: for bodyAt() } */
    get(e) {
      const t = load(e);
      if (t.state !== 'ready') { drop(e.id); return t; }
      let c = copies.get(e.id);
      if (c && c.key !== keyOf(e)) { drop(e.id); c = null; }
      if (!c) {
        const person = t.person.copy();
        person.object.traverse((o) => { o.userData.shown = o.visible; });
        copies.set(e.id, (c = { key: keyOf(e), person }));
      }
      return { state: 'ready', message: '', person: c.person, figure: t.figure };
    },
    /** Lets go of what this plan no longer uses. */
    keep(plan) {
      const people = new Map(plan.filter((e) => e.model).map((e) => [e.id, keyOf(e)])), keys = new Set(people.values());
      for (const id of [...copies.keys()]) if (people.get(id) !== copies.get(id).key) drop(id);
      for (const [key, t] of loaded) if (!keys.has(key) && t.state !== 'loading') { t.person?.dispose(); loaded.delete(key); }
    },
    /** Resolves when every model this plan names is loaded (or will not be): recording waits for it. */
    ready: (plan) => Promise.all(plan.filter((e) => e.model).map((e) => load(e).done)),
    /** A file has been brought in: what was missing is looked for again. */
    retry() { let any = false; for (const [key, t] of loaded) if (t.state === 'missing') { loaded.delete(key); any = true; } return any; },
  };
}
