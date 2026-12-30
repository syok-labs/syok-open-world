// What the words box does with things that are not a change to the world: "find a wooden table", a pasted web link, an attached file.
// Pure: no DOM, no network, no model. Nothing here ever opens or reads a web link.

import { parseCommunity } from './community-words.mjs';

const MAX_CHARS = 80;
const FIND = /^(?:(?:please|can you|could you|would you|now) )*(?:find|search(?: for)?|look for|browse for)(?: me)? (.+?)( (?:in|on|from) (?:the )?(?:free assets|free shelf|poly ?haven))?(?: please)?$/;
const FROM_SHELF = /^(?:(?:please|can you|could you) )*search (?:the )?(?:free assets|poly ?haven) for (.+?)(?: please)?$/;
// words that name something the page finds elsewhere (a street, a place, a tool) or that is not on the shelf
const ELSEWHERE = new Set(('street road place address landmark city town village country area map tool button page way file clip video film picture photo ' +
  'sound music voice setting camera shot person people route path template scan mistake problem name word').split(' '));
const JOINS = new Set('by near next beside behind in on at around along to with and or of under over above below between for from into onto where that which called named'.split(' '));

// "find a wooden table" -> { kind: 'thing', words: 'wooden table' }; "find a sunset sky" -> { kind: 'sky', words: 'sunset' }; else null.
// It needs "a", "an", "some", "any", "free" or "real" (or the shelf named), so "find the bench" and "find Mei" are left alone.
export function assetQuery(sentence) {
  if (typeof sentence !== 'string' || sentence.length > MAX_CHARS) return null;
  if (parseCommunity(sentence)?.explicit) return null;   // "find a shared boat" is the Syok Community's (./community-words.mjs)
  const s = sentence.toLowerCase().replace(/[.!?,]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  const fab = fabQuery(s);
  if (fab) return fab;
  const shelf = FROM_SHELF.exec(s), m = shelf ? null : FIND.exec(s);
  if (!shelf && !m) return null;
  let words = (shelf ? shelf[1] : m[1]).split(' ');
  let named = !!shelf || !!m[2];
  while (words.length && /^(?:a|an|some|any|another|free|real|realistic)$/.test(words[0])) { words = words.slice(1); named = true; }
  if (!named || !words.length || words.length > 5 || !words.every((w) => /^[a-z]+(?:-[a-z]+)?$/.test(w) && !JOINS.has(w))) return null;
  let kind = 'thing';
  const take = (re) => { const had = words.some((w) => re.test(w)); words = words.filter((w) => !re.test(w)); return had; };
  if (take(/^(?:sky|skies)$/)) { kind = 'sky'; take(/^(?:photos?|pictures?|free|real)$/); }
  else if (take(/^(?:materials?|textures?|surfaces?)$/)) kind = 'material';
  else {
    take(/^(?:things?|models?|objects?|assets?)$/);
    if (words.length && ELSEWHERE.has(words.at(-1).replace(/s$/, ''))) return null;
  }
  return { kind, words: words.filter((w) => !/^(?:free|real|a|an)$/.test(w)).join(' ') };
}
// "bring a chair from fab", "find a megascans rock" -> { kind: 'fab', words }. Fab, Megascans or Quixel must be named as a place to get
// things from, so "make it look fab" is left alone.
const ASK = '(?:(?:please|can you|could you|would you|now) )*(?:find|search for|look for|browse for|bring|get|add|import|show)(?: me| in)?';
const SHOP = '(?:quixel megascans|megascans|megascan|quixel|fab)';
const FAB_FORMS = [
  new RegExp(`^${ASK} (.+?) (?:from|on|in) (?:the )?${SHOP}(?: tab| shelf)?(?: please)?$`),
  new RegExp(`^${ASK} (?:(?:a|an|some|any) )?(?:free )?(?:quixel megascans|megascans|megascan|quixel)(?: (.+?))?(?: please)?$`),
  new RegExp(`^(?:(?:please|can you|could you) )*(?:search|browse) ${SHOP} for (.+?)(?: please)?$`),
  new RegExp(`^(?:(?:please|can you|could you) )*(?:open|show|go to) (?:the )?${SHOP}(?: tab)?(?: please)?$`),
];
function fabQuery(s) {
  for (const form of FAB_FORMS) {
    const m = form.exec(s);
    if (!m) continue;
    let words = (m[1] ?? '').split(' ').filter(Boolean);
    while (words.length && /^(?:a|an|some|any|another|free|the)$/.test(words[0])) words = words.slice(1);
    words = words.filter((w) => !/^(?:scans?|models?|things?|objects?|assets?)$/.test(w));
    if (words.length > 5 || !words.every((w) => /^[a-z0-9]+(?:-[a-z0-9]+)?$/.test(w))) return null;
    return { kind: 'fab', words: words.join(' ') };
  }
  return null;
}

export function assetQueryNote({ kind, words }) {
  if (kind === 'fab') return words ? `The Fab tab is ready to search for “${words}”: press Search Fab in a new tab.` : 'Showing the Fab tab.';
  const what = kind === 'sky' ? 'sky photos' : kind === 'material' ? 'materials' : 'things';
  return words ? `Searching ${what} for “${words}”.` : `Showing the ${what}.`;
}

// ---- web links ----
const LINK = /(?:\bhttps?:\/\/|\bwww\.)[^\s<>"']+/i;
const NEVER = 'Open World never opens or reads web links.';
const KINDS_OF_LINK = [
  [(u) => /(?:^|\.)(?:youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com|facebook\.com|x\.com|twitter\.com)$/.test(u.host),
    'It cannot watch a video from a link. Save the video to your computer, then use View Maker to make a place from it.'],
  [(u) => /(?:^|\.)(?:maps\.app\.goo\.gl|openstreetmap\.org)$/.test(u.host) || /google\.[a-z.]+$/.test(u.host) && /\/maps/.test(u.pathname),
    'It cannot read a map link. Say the place name in “Find a place by name” instead.'],
  [(u) => /(?:^|\.)syok-ai\.com$/.test(u.host) && /^#(?:world|w)=/.test(u.hash), 'This looks like a shared world: put it in the address bar of your browser to open it.'],
  [(u) => /\.(?:png|jpe?g|webp|gif)$/i.test(u.pathname), 'Save that picture to your computer, then press Attach.'],
  [(u) => /\.(?:txt|md|fountain|pdf|docx)$/i.test(u.pathname), 'Save that document to your computer, then press Attach.'],
  [(u) => /\.(?:glb|gltf)$/i.test(u.pathname), 'Download that model, then use “Import my model (GLB)” in Build.'],
  [(u) => /\.(?:ply|splat|spz)$/i.test(u.pathname), 'Download that scan, then open it in the Splat Viewer.'],
];
// The plain line for a sentence that holds a web link, or '' when it holds none. The whole sentence is left unsent and unchanged.
export function linkNote(sentence) {
  const found = typeof sentence === 'string' ? LINK.exec(sentence) : null;
  if (!found) return '';
  const raw = found[0].replace(/[),.;!?]+$/, '');
  let url = null;
  try { url = new URL(/^www\./i.test(raw) ? `https:${'/'.repeat(2)}${raw}` : raw); } catch { /* not a full address */ }
  const how = (url && KINDS_OF_LINK.find(([test]) => test(url))?.[1])
    ?? 'What works: save the page’s text or picture to your computer and press Attach, or type what you want in your own words.';
  const only = sentence.trim() === found[0];
  return `${NEVER} ${how}${only ? '' : ' Nothing was built: take the link out and press Build again.'}`;
}
// The words controller with links held back. Same interface as the other wrappers; it goes outermost.
export function withLinks(ctl) {
  const listeners = new Set();
  let own = null;
  return {
    voiceSupported: ctl.voiceSupported,
    state: () => own ?? ctl.state(),
    subscribe(f) { listeners.add(f); const off = ctl.subscribe((st) => { own = null; f(st); }); return () => { listeners.delete(f); off(); }; },
    listen() { own = null; return ctl.listen(); },
    handles: (sentence) => !!linkNote(sentence) || !!ctl.handles?.(sentence),
    submit(sentence) {
      const note = ctl.state().phase === 'working' ? '' : linkNote(sentence);
      if (!note) { own = null; return ctl.submit(sentence); }
      own = { phase: 'idle', message: note, applied: 0 };
      for (const f of listeners) f({ ...own });
      return Promise.resolve({ ok: false, link: true });
    },
  };
}

// ---- attached files ----
// Which existing tool takes this file: 'picture' (Start from a picture), 'bible' (Story bible reference), or a plain line saying where it goes.
export function attachRoute({ name = '', type = '' } = {}) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
  if (/^image\/(?:png|jpeg|webp)$/.test(type) || (!type && /^(?:png|jpe?g|webp)$/.test(ext))) return { to: 'picture' };
  if (type === 'image/gif' || ext === 'gif' || /^(?:txt|md|markdown|fountain|text|pdf|docx)$/.test(ext) || /^text\/(?:plain|markdown|x-fountain)$/.test(type)) return { to: 'bible' };
  if (type.startsWith('video/') || /^(?:mp4|mov|webm|avi|mkv)$/.test(ext)) return { to: '', note: 'A video goes to View Maker: open it in the sidebar and pick “photos or a video”.' };
  if (/^(?:glb|gltf)$/.test(ext)) return { to: '', note: 'A 3D model goes to “Import my model (GLB)” in Build.' };
  if (/^(?:ply|splat|spz)$/.test(ext)) return { to: '', note: 'A 3D scan goes to the Splat Viewer in the sidebar.' };
  return { to: '', note: 'That kind of file cannot be attached here. Attach a picture, or a text, PDF or Word document.' };
}
