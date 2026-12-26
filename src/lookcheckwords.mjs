// Sentences for the Look check, read with no model. Whole sentences only, so "make it look real" (the film look) and ordinary
// building sentences are never taken. parseLookCheck(sentence) -> { act: 'check' | 'fix' } or null. Pure.
const SCENE = '(?:it|this|everything|(?:the |my |this )?(?:scene|world|picture|place))';
const CHECK = [
  '(?:(?:check|open|run|show)(?: me)? )?(?:the )?look check', `check (?:the look|how ${SCENE} looks)(?: of ${SCENE})?`,
  '(?:(?:find|show me|list|tell me) )?what looks fake(?: here| in (?:it|this|the (?:scene|world)|my (?:scene|world)))?',
  `why does ${SCENE} (?:still )?look (?:so )?fake`,
];
const FIX = ['fix what looks fake(?: here)?', `fix the look(?: of ${SCENE})?`, 'fix (?:the )?fake (?:parts|things|stuff)'];
const whole = (list) => new RegExp(`^(?:${list.join('|')})$`);
const CHECK_RE = whole(CHECK), FIX_RE = whole(FIX);

export function parseLookCheck(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 80) return null;
  const s = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[.!?,]+/g, ' ').replace(/\b(?:please|can you|could you|would you)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return FIX_RE.test(s) ? { act: 'fix' } : CHECK_RE.test(s) ? { act: 'check' } : null;
}
