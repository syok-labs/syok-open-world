// THE ONE PLACE that says who must be credited for the models in a world: from Sketchfab (./sketchfab-refs.mjs) and from the Syok Community
// (./community-refs.mjs). Everything that carries a model out of the page asks here. Pure.
// A world with no Community model gets the same text, byte for byte, as before the Community existed. The line that names Sketchfab
// appears only when a Sketchfab model is there, and stands above the Sketchfab lines only.
import { SKETCHFAB, PROVIDED_LINE, checkSketchfabOrigin, creditLine, modelPage } from './sketchfab-refs.mjs';
import { SYOK, checkSyokOrigin, syokCreditLine, workPage } from './community-refs.mjs';

export const COMMUNITY_LINE = 'Models from the Syok Community';
const KINDS = Object.freeze({
  [SKETCHFAB]: { check: checkSketchfabOrigin, line: creditLine, page: modelPage },
  [SYOK]: { check: checkSyokOrigin, line: syokCreditLine, page: workPage },
});
const kindOf = (origin) => (Object.hasOwn(KINDS, origin?.from) ? KINDS[origin.from] : null);
export const isCredited = (origin) => !!kindOf(origin);
export const checkCreditOrigin = (origin) => (kindOf(origin) ? kindOf(origin).check(origin) : 'model origin.from is not one that carries a credit');
export const creditLineOf = (origin) => kindOf(origin)?.line(origin) ?? null;
export const creditPageOf = (origin) => (creditLineOf(origin) ? kindOf(origin).page(origin.id) : null);

// One entry for each different credit line, in layer order: { from, line }.
function entries(world) {
  const seen = new Map();
  for (const layer of Object.values(world?.layers ?? {})) for (const it of Array.isArray(layer?.items) ? layer.items : []) {
    const origin = it?.kind === 'model' ? it.origin : it?.model ? it.modelInfo?.origin : null;   // a thing, or a person drawn as a model
    const line = creditLineOf(origin);
    if (line && !seen.has(line)) seen.set(line, { from: origin.from, line });
  }
  return [...seen.values()];
}
export const modelCredits = (world) => entries(world).map((e) => e.line);
export function creditsBySource(world) {
  const all = entries(world), of = (from) => all.filter((e) => e.from === from).map((e) => e.line);
  return { sketchfab: of(SKETCHFAB), syok: of(SYOK) };
}
// The text of credits.txt / Credits.txt, '' when nobody has to be credited.
export function creditsFileText(world) {
  const { sketchfab, syok } = creditsBySource(world);
  return (syok.length ? `${syok.join('\n')}\n` : '') + (sketchfab.length ? `${PROVIDED_LINE}.\n${sketchfab.join('\n')}\n` : '');
}
// The sentence that goes inside a share link and beside it, null when nobody has to be credited.
export function creditNotice(world) {
  const { sketchfab, syok } = creditsBySource(world);
  return [syok.length ? `${COMMUNITY_LINE}: ${syok.join('; ')}` : null, sketchfab.length ? `${PROVIDED_LINE}: ${sketchfab.join('; ')}` : null].filter(Boolean).join('. ') || null;
}
