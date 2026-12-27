// The monthly spending limit as the page uses it (./src/spendcap.mjs). Kept in this browser's local storage, read fresh each time so two tabs
// add to the same figure, and synchronous, so a send is written down in the same breath as it goes.
import { CAP_KEY, monthOf, readCap, capText, addSpend, takeBack, blockedBy, capNote } from './src/spendcap.mjs';

const load = () => {
  let text = null;
  try { text = window.localStorage.getItem(CAP_KEY); } catch { /* no storage: no limit could have been saved */ }
  return readCap(text, monthOf(new Date()));
};
const save = (s) => window.localStorage.setItem(CAP_KEY, capText(s));

export const spendState = load;
export const spendNote = (usd) => capNote(load(), usd);
export const spendBlock = (usd) => blockedBy(load(), usd);
// Call right before a paid send. -> { ok: false, line } (do not send), or { ok: true, back } where back() removes the amount again for a
// send that surely started nothing.
export function spend(usd) {
  const s = load(), line = blockedBy(s, usd);
  if (line) return { ok: false, line, back: () => {} };
  try { save(addSpend(s, usd)); }
  catch { if (s.cap !== null) return { ok: false, line: 'Not sent: this browser could not write the amount down, so your monthly limit could not be kept.', back: () => {} }; }
  let done = false;
  return { ok: true, back: () => { if (done) return; done = true; try { const now = load(); if (now.month === s.month) save(takeBack(now, usd)); } catch { /* it stays counted */ } } };
}
export function setCap(cap) {
  const s = load();
  save({ cap, month: s.month, spent: s.damaged ? 0 : s.spent });
}
