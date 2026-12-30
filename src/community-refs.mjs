// How a saved world names a work from the Syok Community (the 3D pages of syok-ai.com), and the credit line that goes with it.
// Pure: its one import has none of its own. What the whole part does: docs/community.md.
//   an imported-model item's origin = { from: 'syok', id, author, licence: 'by', name }
// The licence (CC BY 4.0) says the credit goes wherever the work goes: everything that carries a model out of the page asks
// ./model-credits.mjs, which reads the Sketchfab names (./sketchfab-refs.mjs) and these.
import { cleanText, MAX_AUTHOR, MAX_TITLE } from './sketchfab-refs.mjs';

export const SYOK = 'syok';
export const SYOK_LICENCE = 'CC BY 4.0';
const WORK_ID = /^[a-z0-9]{20,40}$/;

export const isWorkId = (id) => typeof id === 'string' && WORK_ID.test(id);
export const workPage = (id) => (isWorkId(id) ? 'https:' + '//' + 'syok-ai.com/3d/' + id : null);

// null when valid, otherwise a plain message.
export function checkSyokOrigin(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'model origin must be an object';
  const extra = Object.keys(o).find((k) => !['from', 'id', 'author', 'licence', 'name'].includes(k));
  if (extra) return `model origin has unknown field "${extra}"`;
  if (o.from !== SYOK) return `model origin.from must be "${SYOK}"`;
  if (!isWorkId(o.id)) return 'model origin.id must be 20 to 40 small letters or digits';
  if (!o.author || cleanText(o.author, MAX_AUTHOR) !== o.author) return `model origin.author must be one line of at most ${MAX_AUTHOR} characters`;
  if (o.licence !== 'by') return 'model origin.licence must be by';
  if (!o.name || cleanText(o.name, MAX_TITLE) !== o.name) return `model origin.name must be one line of at most ${MAX_TITLE} characters`;
  return null;
}
export const syokCreditLine = (o) => (checkSyokOrigin(o) ? null : `${o.name} by ${o.author}, ${SYOK_LICENCE}, ${workPage(o.id)}`);
