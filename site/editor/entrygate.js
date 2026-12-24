/* Entry gate (browser layer): the black first screen with one ENTER ring. DOM only; the decision is in ./src/entrygate.mjs.
   Shown once: Enter is remembered in localStorage inside try/catch (storage may be missing or throw, then it shows each visit).
   While it is up the page behind it is inert, so Tab and screen readers stay on the gate. */
import { GATE_KEY, GATE_VALUE, shouldShowGate } from './src/entrygate.mjs';

const root = document.documentElement;
const gate = document.getElementById('gate');
const behind = ['.sidebar', '.top', 'main.door', '#menus', '#about', '.foot'].map((s) => document.querySelector(s)).filter(Boolean);

function stored() { try { return window.localStorage.getItem(GATE_KEY); } catch (e) { return null; } }
function remember() { try { window.localStorage.setItem(GATE_KEY, GATE_VALUE); } catch (e) { /* no storage: the gate shows again next visit */ } }
const setInert = (on) => behind.forEach((n) => { n.inert = on; });

function finish() {
  if (gate) gate.remove();
  setInert(false);
  delete root.dataset.gate;
  const target = document.getElementById('door-skip');
  const h1 = document.querySelector('main.door h1');
  if (target && target.offsetParent !== null) target.focus();
  else if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
}

function enter() {
  remember();
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still) { finish(); return; }
  let done = false;
  const end = () => { if (!done) { done = true; finish(); } };
  gate.classList.add('gate-leaving');
  gate.addEventListener('transitionend', end, { once: true });
  setTimeout(end, 700); // fallback if no transition event arrives (hidden tab)
}

if (gate) {
  let show = true;
  try { show = shouldShowGate({ stored: stored(), search: window.location.search, hash: window.location.hash }); } catch (e) { show = true; }
  if (show) {
    root.dataset.gate = 'open';
    setInert(true);
    const btn = document.getElementById('gate-enter');
    btn.addEventListener('click', enter); // a native button: Enter and Space both click it
    root.dataset.gateReady = 'true'; // un-hides the page (see site.css); focus works only on visible elements
    btn.focus({ preventScroll: true });
  } else {
    gate.remove();
  }
}
root.dataset.gateReady = 'true';
