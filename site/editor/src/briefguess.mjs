// "Suggest lines from my words": the built-in AI reads "In your words" and proposes Keep, Avoid and Out of scope lines.
// Every line it writes is marked as the AI's ("guessed"), and nothing is saved until the person presses Save Bible.
// Pure: no DOM, no network. The page sends these messages through its own model route and hands the answer back.
import { extractJson } from './words.mjs';
import { clean, BRIEF_LISTS, MAX_BRIEF_LINE, MAX_BRIEF_LINES } from './bible.mjs';

export const PER_LIST = 4;

export const guessMessages = (words) => [
  { role: 'system', content: `The person describes a small 3D world and film they want. Answer with ONLY one JSON object: {"keep":[],"avoid":[],"outOfScope":[]}. keep: things that must stay in the scene. avoid: things they would not want. outOfScope: things not to try for now. At most ${PER_LIST} short lines in each, a few plain words each, only what their words support. Leave a list empty rather than invent.` },
  { role: 'user', content: String(words).slice(0, 1500) },
];

// The brief with the AI's lines added after the person's own. Their lines are never changed or replaced; repeats are skipped.
export function addGuesses(brief, reply) {
  let got;
  try { got = extractJson(reply); } catch { got = null; }
  if (!got || typeof got !== 'object' || Array.isArray(got)) return { ok: false, brief, added: 0 };
  const out = { ...brief };
  let added = 0;
  const have = new Set(BRIEF_LISTS.flatMap((k) => (brief?.[k] ?? []).map((l) => l.text.trim().toLowerCase())));
  for (const k of BRIEF_LISTS) {
    const rows = [...(brief?.[k] ?? [])];
    for (const raw of (Array.isArray(got[k]) ? got[k] : []).slice(0, PER_LIST)) {
      const text = clean(typeof raw === 'string' ? raw : raw?.text, MAX_BRIEF_LINE);
      if (!text || have.has(text.toLowerCase()) || rows.length >= MAX_BRIEF_LINES) continue;
      have.add(text.toLowerCase());
      rows.push({ text, by: 'ai' });
      added += 1;
    }
    if (rows.length) out[k] = rows;
  }
  return { ok: true, brief: out, added };
}
