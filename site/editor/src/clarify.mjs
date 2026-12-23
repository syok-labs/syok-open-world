// One short clarifying question before a words request is sent to the Worker. Pure and deterministic: no model call, no network, no randomness.
// clarify(sentence) -> null (send it as it is) or { rule, question, choices: [{ label, append }] } with 2 to 4 choices.
// Picking a choice sends `withChoice(sentence, choice)`: the sentence with the choice's words added at the end. The page also offers Skip, which sends the sentence unchanged.
// Only the FIRST rule that matches asks, so a person is never asked two things. A sentence that already has a number, a direction or a place is never asked.
import { KINDS, ALIASES } from './kinds.mjs';

export const MAX_SENTENCE = 500;    // the words box maxlength
export const RULES = Object.freeze(['one_word', 'place', 'direction', 'size']);

const words = (s) => (s.toLowerCase().match(/[a-z0-9']+/g) ?? []);
const has = (s, re) => re.test(s.toLowerCase());
const KIND_WORDS = new Set([...Object.keys(KINDS), ...Object.keys(ALIASES)].flatMap((k) => [k.replace(/_/g, ' '), k.replace(/_/g, ' ') + 's']));
const ADD_VERB = /\b(add|put|place|build|make|create|drop|set up|plant|put up|stand|erect)\b/;
const MOVE_VERB = /\b(move|shift|push|slide|drag|nudge|relocate)\b/;
const BIG = /\b(bigger|larger|taller|wider|longer|enlarge|grow|expand|higher|increase)\b/;
const SMALL = /\b(smaller|shorter|narrower|tinier|shrink|reduce|lower|decrease)\b/;
const HAS_NUMBER = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|twice|double|triple|half|third|quarter)\b/;
const HAS_PLACE = /\b(left|right|front|back|behind|north|south|east|west|centre|center|middle|corner|edge|beside|next to|near|by the|in front of|on top of|above|below|under|between|around|along|across|opposite|top|bottom|forward|backward|up|down|closer|farther|further|away|towards?)\b|\b(at|to)\s+[-\d(\[]/;
const VAGUE_PLACE = /\b(there|here|somewhere|over there|over here|anywhere|wherever)\b/;

const choice = (label, append) => ({ label, append });
const plural = (n) => (/(s|sh|ch|x)$/.test(n) ? n + 'es' : n + 's');

export function clarify(sentence) {
  if (typeof sentence !== 'string') return null;
  const text = sentence.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const w = words(text);
  if (!w.length) return null;
  const low = text.toLowerCase();

  // 1. A single word: it could be "add one", "remove it" or "tell me about it".
  if (w.length === 1) {
    const known = KIND_WORDS.has(w[0]);
    const one = known ? w[0].replace(/s$/, '') : w[0];
    const many = known ? plural(one) : w[0];
    return { rule: 'one_word', question: `What should I do with ${known ? w[0] : `“${w[0]}”`}?`, choices: [
      choice('Add one in the middle', `Add ${known ? `a ${one}` : `“${w[0]}”`} in the middle of the world.`),
      choice('Add three in a row', `Add three ${many} in a row, five metres apart.`),
      choice('Add a small group', `Add a small group of ${many}, close together.`),
    ] };
  }

  // 2. Moving something without saying which way or how far.
  if (has(low, MOVE_VERB) && !has(low, HAS_PLACE) && !has(low, HAS_NUMBER)) {
    return { rule: 'direction', question: 'Which way should it move?', choices: [
      choice('Left', 'Move it to the left by 10 metres.'),
      choice('Right', 'Move it to the right by 10 metres.'),
      choice('Forward', 'Move it forward by 10 metres.'),
      choice('Back', 'Move it back by 10 metres.'),
    ] };
  }

  // 3. Adding something "there" or "somewhere": no place the checked operations could use.
  if (has(low, ADD_VERB) && has(low, VAGUE_PLACE) && !has(low, HAS_PLACE) && !has(low, HAS_NUMBER)) {
    return { rule: 'place', question: 'Where should it go?', choices: [
      choice('In the middle', 'Put it in the middle of the world.'),
      choice('On the left', 'Put it on the left side.'),
      choice('On the right', 'Put it on the right side.'),
      choice('At the front', 'Put it at the front, close to the camera.'),
    ] };
  }

  // 4. Making something bigger or smaller with no amount.
  const big = has(low, BIG), small = has(low, SMALL);
  if ((big || small) && !(big && small) && !has(low, HAS_NUMBER) && !/%|percent/.test(low)) {
    return { rule: 'size', question: 'How much should I change the size?', choices: big
      ? [choice('A little', 'Make it about 25 percent bigger.'), choice('About double', 'Make it about twice as big.'), choice('Triple', 'Make it about three times as big.')]
      : [choice('A little', 'Make it about 25 percent smaller.'), choice('About half', 'Make it about half the size.'), choice('A third', 'Make it about a third of the size.')] };
  }
  return null;
}

// The sentence with the picked choice added at the end, cut to the words box limit. An unknown choice leaves the sentence as it was.
export function withChoice(sentence, picked) {
  const text = typeof sentence === 'string' ? sentence.trim() : '';
  if (!picked || typeof picked.append !== 'string' || !picked.append) return text.slice(0, MAX_SENTENCE);
  return `${text} ${picked.append}`.trim().slice(0, MAX_SENTENCE);
}
