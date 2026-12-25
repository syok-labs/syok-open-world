// Scene Builder package P2 (director): a second stage for the words box, chosen by intent before any model call, with its own prompt.
// words.mjs is not part of it. Pure: no DOM, no three.js, no network.
// Seam stub: wants() is always false, so every sentence still goes the usual way.
export const DIRECTOR_PROMPT_MAX = 2000;

// True when the sentence asks for movement or shots that the director handles.
export function wants() { return false; }
// The director's own system prompt for this world; must stay within DIRECTOR_PROMPT_MAX characters.
export function directorPrompt() { return ''; }
// Turns the model's intents into checked operations: { ok, ops, message }.
export function compileIntents() { return { ok: false, ops: [], message: 'not built yet' }; }
