// How a saved world names an asset from Poly Haven (polyhaven.com). Pure: no imports, so the world checks can use it without a loop.
//   world.sky.picture = { from: 'polyhaven', id, size: '1k'|'2k'|'4k', turn?: degrees -180..180, ground?: true = things stand in the photo }
//   a ground or build item's texture = 'ph:<id>'
//   an imported-model item's origin = { from: 'polyhaven', id, size }
// Only the name of the asset is saved, never its bytes. Service code: src/polyhaven.mjs.
export const FROM = 'polyhaven';
export const ASSET_ID = /^[A-Za-z0-9_-]{1,50}$/;
export const SKY_SIZES = ['1k', '2k', '4k'];
const SIZE = /^\d{1,2}k$/;
const TEXTURE_PREFIX = 'ph:';

export const isAssetId = (id) => typeof id === 'string' && ASSET_ID.test(id);
// 'ph:<id>' for a saved surface, and back again (null when the value is not such a name).
export const textureRef = (id) => (isAssetId(id) ? TEXTURE_PREFIX + id : null);
export const textureId = (value) => (typeof value === 'string' && value.startsWith(TEXTURE_PREFIX) && isAssetId(value.slice(TEXTURE_PREFIX.length)) ? value.slice(TEXTURE_PREFIX.length) : null);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const extraField = (v, allowed) => Object.keys(v).find((k) => !allowed.includes(k));

// Each returns null when valid, otherwise a plain message.
export function checkSkyPicture(p) {
  if (!isObject(p)) return 'sky.picture must be an object';
  const extra = extraField(p, ['from', 'id', 'size', 'turn', 'ground']);
  if (extra) return `sky.picture has unknown field "${extra}"`;
  if (p.from !== FROM) return `sky.picture.from must be "${FROM}"`;
  if (!isAssetId(p.id)) return 'sky.picture.id must be a Poly Haven name (letters, numbers, _ and -, at most 50)';
  if (!SKY_SIZES.includes(p.size)) return `sky.picture.size must be one of ${SKY_SIZES.join(', ')}`;
  if (p.turn !== undefined && !(Number.isFinite(p.turn) && p.turn >= -180 && p.turn <= 180)) return 'sky.picture.turn must be a number from -180 to 180';
  if (p.ground !== undefined && typeof p.ground !== 'boolean') return 'sky.picture.ground must be true or false';
  return null;
}
export function checkOrigin(o) {
  if (!isObject(o)) return 'model origin must be an object';
  const extra = extraField(o, ['from', 'id', 'size']);
  if (extra) return `model origin has unknown field "${extra}"`;
  if (o.from !== FROM) return `model origin.from must be "${FROM}"`;
  if (!isAssetId(o.id)) return 'model origin.id must be a Poly Haven name (letters, numbers, _ and -, at most 50)';
  if (typeof o.size !== 'string' || !SIZE.test(o.size)) return 'model origin.size must look like 1k';
  return null;
}
