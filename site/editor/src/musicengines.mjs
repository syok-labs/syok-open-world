// The music engine slot, in the same adapter style as engines.mjs, so a real engine can be added without touching the panel.
// NO engine here can send anything: none is wired that is free and cleared for commercial use. Pure: no DOM, no network, no keys.
const off = (id, label, provider, needs, why) => Object.freeze({
  id, label, provider, built: false, needs, disabledReason: why,
  canSend: () => ({ ok: false, reasons: [why] }),
  estimate: () => null,
  buildRequest: () => { throw new Error(why); },
});

export const MUSIC_ADAPTERS = Object.freeze([
  off('fal-stable-audio', 'Stable Audio on your own fal.ai key', 'fal.ai', { account: 'Syok AI sign-in', key: 'fal' },
    'Not wired: it would need your own fal.ai key saved in your Syok account and your router route for fal audio. It is paid, and its price and its licence for commercial films have not been read.'),
  off('ace-step', 'ACE-Step on your own graphics server', 'your own GPU', { account: 'Syok AI sign-in', key: 'a GPU server such as Modal' },
    'Not wired: it would need a music server on your own GPU account and a new router route. Its licence says commercial use is allowed, which nobody here has checked independently.'),
]);
export const musicAdapterById = (id) => MUSIC_ADAPTERS.find((a) => a.id === id) ?? null;
export const sendableMusicEngines = () => MUSIC_ADAPTERS.filter((a) => a.built);
