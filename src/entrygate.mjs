// Entry gate (the black first screen with one ENTER ring): the pure decision, no DOM and no storage calls of its own
// (the page reads and writes the stored text and passes it in). Layout idea only; nothing is taken from any other site.
import { hasShare } from './share.mjs';

// Same "syok-open-world:" prefix as every other key this page writes, so the one-kind-of-key rule stays true.
export const GATE_KEY = 'syok-open-world:entered';
export const GATE_VALUE = '1';
export const GATE_OFF_FLAG = 'gate=off'; // address query flag: https-free documentation in docs/entry-gate.md

export const wasEntered = (stored) => stored === GATE_VALUE;

/* True when the address carries gate=off (as a whole query parameter, so "gate=offer" does not count). */
export function gateFlaggedOff(search) {
  if (typeof search !== 'string') return false;
  const q = search.startsWith('?') ? search.slice(1) : search;
  return q.split('&').some((p) => p === GATE_OFF_FLAG);
}

/* Show the gate only to a first-time visitor: not after Enter was pressed once, not with ?gate=off, and not for someone who
   arrives by a share link (they asked for one particular world). With no readable storage `stored` is null, so it shows each visit. */
export function shouldShowGate({ stored = null, search = '', hash = '' } = {}) {
  if (wasEntered(stored)) return false;
  if (gateFlaggedOff(search)) return false;
  if (hasShare(hash)) return false;
  return true;
}
