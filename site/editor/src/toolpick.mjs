// Which tool is a sentence asking for? Whole-word matching against the tool book (./toolbook.mjs): no model, no network, the same answer every time.
// It is deliberately shy. A sentence only counts when it says (nearly) nothing but one tool's phrase, so an ordinary build sentence such as
// "add a house by the road" matches nothing and goes on to the words box as before. Nothing here opens, presses or spends anything.
import { TOOLS_BOOK, toolById, toolForRoute } from './toolbook.mjs';
import { assetQuery } from './wordsinput.mjs';

const MAX_CHARS = 80;
// words that carry no meaning for the choice
const FILLER = new Set(('a an the my your our me i to of this that these those it its please can could would will shall you want need like lets let just ' +
  'now here there some how do does did is are am be with for on in into and new page tool').split(' '));
// words a person may put in front of a tool's own name
const OPENERS = new Set(['open', 'show', 'go', 'take', 'see', 'launch', 'view', 'bring', 'up']);

// "cutting", "cuts" and "cut" are one word; so are "make" and "making".
export function stem(word) {
  let w = String(word).toLowerCase().replace(/'s$|'/g, '');
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 3 && w[w.length - 1] === w[w.length - 2] && !/[sl]/.test(w[w.length - 1])) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}
const words = (s) => String(s).toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9']+/g) ?? [];
const content = (list) => list.filter((w) => !FILLER.has(w)).map(stem);
const plain = (s) => words(s).join(' ');

// every phrase of every tool, ready to compare. A name also counts, with or without an opening word such as "open".
const PHRASES = TOOLS_BOOK.map((t) => ({
  tool: t,
  exact: new Set(t.asks.map(plain)),
  name: content(words(t.name)),
  asks: t.asks.map((a) => content(words(a))).filter((a) => a.length > 1),
}));

// How well one phrase's words are found, in order, in the sentence: the number of words matched, or 0. Extra words are allowed only beside long phrases.
function fit(phrase, said) {
  let at = 0;
  for (const w of said) if (w === phrase[at]) at += 1;
  if (at < phrase.length) return 0;
  const extra = said.length - phrase.length;
  if (extra > (phrase.length >= 3 ? 1 : 0)) return 0;
  return phrase.length - extra * 0.5;
}

function score(p, said, sentence) {
  if (p.exact.has(sentence)) return 100;
  let best = 0;
  const bare = said.filter((w) => !OPENERS.has(w));
  if (p.name.length && bare.join(' ') === p.name.join(' ')) best = p.name.length + 0.5;
  for (const a of p.asks) best = Math.max(best, fit(a, said));
  // one word is only enough when it is the tool's own name, checked above
  return best >= 1.5 ? best : 0;
}

/** The tool a sentence clearly asks for, as { tool, score }, or null. `route` is the page the person is on: that page itself is never "opened" again. */
export function pickTool(sentence, { route = '' } = {}) {
  if (typeof sentence !== 'string' || !sentence.trim() || sentence.length > MAX_CHARS) return null;
  const all = words(sentence), said = content(all), whole = all.join(' ');
  const ranked = PHRASES.map((p) => ({ tool: p.tool, score: score(p, said, whole) })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  if (!ranked.length || (ranked[1] && ranked[0].score - ranked[1].score < 0.5)) return null;
  const { tool } = ranked[0];
  if (tool === toolForRoute(route)) return null;
  return ranked[0];
}

export const openedMessage = (tool) => `Opened ${tool.name}: ${tool.does}`;
export const HELP_ID = 'what-can-i-do';
export const helpTool = () => toolById(HELP_ID);

// The words controller with the picker in front of it. Same interface as ./editor/ui-nl.mjs, so the box, the Mic and Talk need no other change.
//   ctl     the words controller (with the director's handles())
//   route() the page the person is on
//   open(tool, sentence) opens it; it must never press a button that sends or spends
export function withPicker(ctl, { route, open }) {
  const listeners = new Set();
  let own = null;   // the last message the picker itself gave, until the words controller says something newer
  const picked = (sentence) => {
    const text = typeof sentence === 'string' ? sentence.trim() : '';
    const asset = text ? assetQuery(text) : null;
    if (asset) return { tool: toolById(asset.kind === 'fab' ? 'fab' : 'free-assets'), score: 100 };   // "find a wooden chair": the free shelf, searched
    if (!text || ctl.handles?.(text)) return null;   // a request the director already does is left to the director
    return pickTool(text, { route: route() });
  };
  return {
    voiceSupported: ctl.voiceSupported,
    state: () => own ?? ctl.state(),
    subscribe(f) { listeners.add(f); const off = ctl.subscribe((st) => { own = null; f(st); }); return () => { listeners.delete(f); off(); }; },
    listen: () => ctl.listen(),
    handles: (sentence) => !!picked(sentence) || !!ctl.handles?.(sentence),
    submit(sentence) {
      const hit = ctl.state().phase === 'working' ? null : picked(sentence);
      if (!hit) return ctl.submit(sentence);
      const help = hit.tool.id === HELP_ID;
      own = { phase: 'idle', message: help ? 'Here is what you can do.' : openedMessage(hit.tool), applied: 0, opened: hit.tool.id };
      for (const f of listeners) f({ ...own });
      // a tool may answer with one more line (Check my world gives its summary); it joins the line that names the tool
      const said = own;
      Promise.resolve(open(hit.tool, sentence.trim())).then((more) => {
        if (typeof more !== 'string' || !more || own !== said) return;
        own = { ...said, message: `${said.message} ${more}` };
        for (const f of listeners) f({ ...own });
      }, () => {});
      return Promise.resolve({ ok: true, opened: hit.tool.id });
    },
  };
}
