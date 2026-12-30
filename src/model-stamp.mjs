// The credit inside a model file, so it stays with the file wherever that goes (the Library, a world file, a download). Pure.
import { parseGlb, writeGlb } from './glbimport.mjs';
import { checkCreditOrigin, creditLineOf } from './model-credits.mjs';

export function stampCredit(glb, origin) {
  const { json, bin } = parseGlb(glb), extras = json.asset?.extras && typeof json.asset.extras === 'object' && !Array.isArray(json.asset.extras) ? json.asset.extras : {};
  json.asset = { ...json.asset, copyright: creditLineOf(origin), extras: { ...extras, syokCredit: origin } };
  return writeGlb(json, bin);
}
export function readStamp(glb) {
  try { const o = parseGlb(glb).json.asset?.extras?.syokCredit; return o && !checkCreditOrigin(o) ? structuredClone(o) : null; } catch { return null; }
}
