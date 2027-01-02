// Sentences that switch the windows, doors and shops on the map's buildings, read with no model. Whole sentences only, and they name
// the buildings (or shopfronts), so "add a shop by the road" and "remove the buildings" are never taken. parseFronts(sentence) -> { on } or null. Pure.
const ONE = '(?:(?:the|some) )?(?:windows|doors|shops|shop ?fronts|shop looks|balconies|building fronts|fronts)';
const PARTS = `(?:all )?${ONE}(?:(?: and| or)? ${ONE})*`;
const HOUSES = '(?:(?:all )?(?:the |my |these |those )?(?:map )?buildings)';
const AT = `(?: (?:on|to|onto|of|from) ${HOUSES})`;
const ALONE = '(?:(?:all )?(?:the )?(?:shop ?fronts|building fronts))';   // these can only mean the buildings
const ON_VERB = '(?:add|show|put|draw|bring back|turn on|switch on|i want|give me)';
const OFF_VERB = '(?:hide|remove|take away|take off|turn off|switch off|get rid of|delete|no)';
const whole = (list) => new RegExp(`^(?:${list.join('|')})$`);
const ON_RE = whole([`${ON_VERB} ${PARTS}${AT}`, `${ON_VERB} ${ALONE}`, `(?:turn|switch) ${PARTS}${AT}? (?:back )?on`, `give ${HOUSES} ${PARTS}`]);
const OFF_RE = whole([`${OFF_VERB} ${PARTS}${AT}`, `${OFF_VERB} ${ALONE}`, `(?:turn|switch) ${PARTS}${AT}? off`, `make ${HOUSES} (?:look )?plain(?: again)?`]);

export function parseFronts(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 80) return null;
  const s = sentence.toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\b(?:please|can you|could you|would you)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return OFF_RE.test(s) ? { on: false } : ON_RE.test(s) ? { on: true } : null;
}
