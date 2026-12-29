// How a saved world names a model from Sketchfab (sketchfab.com), and the credit line that goes with it. Pure: no imports, so the world checks,
// the credit list and the share link can use it without a loop. What the whole part does: docs/sketchfab.md.
//   an imported-model item's origin = { from: 'sketchfab', id, author, licence: 'by'|'cc0', name }
// The licence says the credit goes wherever the model goes, so everything that carries a model out of the page asks sketchfabCredits(world).
export const SKETCHFAB = 'sketchfab';
export const PROVIDED_LINE = 'Models are provided by Sketchfab';
export const LICENCE_NAMES = Object.freeze({ by: 'CC BY 4.0', cc0: 'CC0 1.0' });
export const MAX_AUTHOR = 80, MAX_TITLE = 120;
const MODEL_ID = /^[0-9a-f]{32}$/;
// control characters, line separators and the marks that turn the reading direction: never inside a credit line
const BAD = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

export const isModelId = (id) => typeof id === 'string' && MODEL_ID.test(id);
// A name from Sketchfab, made safe to keep: one line, no more than `max` characters, never half of a character.
export function cleanText(value, max) {
  const one = (typeof value === 'string' ? value : '').toWellFormed().replace(BAD, ' ').replace(/\s+/g, ' ').trim();
  let out = '';
  for (const c of one) { if (out.length + c.length > max) break; out += c; }
  return out.trim();
}
export const modelPage = (id) => (isModelId(id) ? 'https:' + '//' + 'sketchfab.com/3d-models/' + id : null);

// null when valid, otherwise a plain message.
export function checkSketchfabOrigin(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'model origin must be an object';
  const extra = Object.keys(o).find((k) => !['from', 'id', 'author', 'licence', 'name'].includes(k));
  if (extra) return `model origin has unknown field "${extra}"`;
  if (o.from !== SKETCHFAB) return `model origin.from must be "${SKETCHFAB}"`;
  if (!isModelId(o.id)) return 'model origin.id must be 32 hex characters';
  if (!o.author || cleanText(o.author, MAX_AUTHOR) !== o.author) return `model origin.author must be one line of at most ${MAX_AUTHOR} characters`;
  if (!Object.hasOwn(LICENCE_NAMES, o.licence)) return 'model origin.licence must be by or cc0';
  if (!o.name || cleanText(o.name, MAX_TITLE) !== o.name) return `model origin.name must be one line of at most ${MAX_TITLE} characters`;
  return null;
}
export const creditLine = (o) => (checkSketchfabOrigin(o) ? null : `${o.name} by ${o.author}, ${LICENCE_NAMES[o.licence]}, ${modelPage(o.id)}`);

// One line for each different Sketchfab model in the world, in layer order.
export function sketchfabCredits(world) {
  const seen = new Set();
  for (const layer of Object.values(world?.layers ?? {})) for (const it of Array.isArray(layer?.items) ? layer.items : []) {
    const origin = it?.kind === 'model' ? it.origin : it?.model ? it.modelInfo?.origin : null;   // a thing, or a person drawn as a model
    const line = origin?.from === SKETCHFAB ? creditLine(origin) : null;
    if (line) seen.add(line);
  }
  return [...seen];
}
export const creditsFileText = (world) => { const lines = sketchfabCredits(world); return lines.length ? `${PROVIDED_LINE}.\n${lines.join('\n')}\n` : ''; };
