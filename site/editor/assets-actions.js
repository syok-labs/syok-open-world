// What happens when a person or the AI picks a free asset. Each kind is registered by the part that knows how to use it.
const actions = new Map();
export const registerAssetAction = (kind, fn) => { actions.set(kind, fn); };          // kind: 'sky' | 'material' | 'thing'
export const assetAction = (kind) => actions.get(kind) ?? null;                         // fn(entry, { say }) -> Promise<{ ok, message }>
