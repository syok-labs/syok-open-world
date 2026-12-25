// The one description bubble of the page. A control says what it does in data-tip (an older title attribute is shown the same way). One set of
// listeners on the document serves every control, also ones made later. It opens on mouse hover after a short wait, on keyboard focus and on a long
// press on a touch screen; Escape, scrolling, leaving and losing focus close it. Screen readers get it through aria-describedby.
const HOVER_MS = 450, FOCUS_MS = 150, PRESS_MS = 500, AFTER_TOUCH_MS = 4000, GAP = 8, EDGE = 8, MOVE_PX = 10;
const SELECTOR = '[data-tip], [title]';

const bubble = document.createElement('div');
bubble.id = 'tip-bubble'; bubble.className = 'tip-bubble'; bubble.hidden = true;
bubble.setAttribute('role', 'tooltip'); bubble.setAttribute('aria-live', 'polite');

let owner = null, timer = 0, leaveTimer = 0, byKeyboard = false, press = null, swallowUntil = 0;
let heldTitle = null;   // a title taken off while the bubble is up, so the browser's own tooltip does not show as well

// The control the pointer or the focus is on, or the one a label stands for.
function ownerOf(node) {
  if (!(node instanceof Element) || bubble.contains(node)) return null;
  // words inside a control speak for the control, not for themselves
  const control = node.closest('button, a[href], summary, [role="button"]');
  if (control?.matches(SELECTOR)) return control;
  const hit = node.closest(SELECTOR);
  const label = node.closest('label');
  if (label?.control && (!hit || hit === label || hit.contains(label)) && label.control.matches(SELECTOR)) return label.control;
  return hit && hit !== document.documentElement ? hit : null;
}
const textOf = (n) => (n.dataset.tip || n.getAttribute('title') || '').trim();
// A drawing surface that fills much of the window: a bubble on hover would only get in the way, so it speaks on keyboard focus alone.
const isLarge = (n) => { const r = n.getBoundingClientRect(); return r.width > window.innerWidth / 2 && r.height > window.innerHeight / 2; };

function describe(n, on) {
  const ids = (n.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && id !== bubble.id);
  if (on) ids.push(bubble.id);
  if (ids.length) n.setAttribute('aria-describedby', ids.join(' ')); else n.removeAttribute('aria-describedby');
}

export function hideTip() {
  clearTimeout(timer); clearTimeout(leaveTimer);
  if (!owner) return;
  describe(owner, false);
  if (heldTitle !== null && !owner.hasAttribute('title')) owner.setAttribute('title', heldTitle);
  heldTitle = null; owner = null;
  bubble.hidden = true;
}

// Below the control when there is room, else above, else beside it: the control itself is never covered.
function place() {
  const r = owner.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
  bubble.style.maxWidth = `${Math.min(280, vw - 2 * EDGE)}px`;
  bubble.style.left = '0px'; bubble.style.top = '0px';
  const b = bubble.getBoundingClientRect();
  const clampX = (x) => Math.min(Math.max(EDGE, x), vw - b.width - EDGE), clampY = (y) => Math.min(Math.max(EDGE, y), vh - b.height - EDGE);
  let x = clampX(r.left + r.width / 2 - b.width / 2), y;
  if (r.bottom + GAP + b.height <= vh - EDGE) y = Math.max(EDGE, r.bottom + GAP);
  else if (r.top - GAP - b.height >= EDGE) y = r.top - GAP - b.height;
  else if (r.right + GAP + b.width <= vw - EDGE) { x = r.right + GAP; y = clampY(r.top); }
  else if (r.left - GAP - b.width >= EDGE) { x = r.left - GAP - b.width; y = clampY(r.top); }
  else y = vh - b.height - EDGE;   // the control fills the window: the bubble sits at its lower edge
  bubble.style.left = `${Math.round(x)}px`; bubble.style.top = `${Math.round(y)}px`;
}

// The bubble is described at once (a screen reader reads it with the focus) and drawn after `wait`.
function open(n, wait) {
  if (owner === n) { clearTimeout(leaveTimer); return; }
  hideTip();
  const text = textOf(n);
  if (!text) return;
  owner = n;
  heldTitle = n.getAttribute('title'); if (heldTitle !== null) n.removeAttribute('title');
  // inside an open dialog or a full screen view the bubble has to live there to be seen
  const full = document.fullscreenElement;
  const home = n.closest('dialog[open]') ?? (full?.contains(n) ? full : document.body);
  if (bubble.parentNode !== home) home.append(bubble);
  bubble.textContent = text; bubble.hidden = true;
  describe(n, true);
  timer = setTimeout(() => {
    if (owner !== n) return;
    if (!n.isConnected || !n.getClientRects().length) { hideTip(); return; }
    bubble.textContent = n.dataset.tip || text;
    bubble.hidden = false; place();
  }, wait);
}

const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };

export function mountTips() {
  if (bubble.isConnected) return;
  document.body.append(bubble);
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const n = ownerOf(e.target);
    if (n && !isLarge(n)) open(n, HOVER_MS);
  }, true);
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch' || !owner) return;
    const to = e.relatedTarget;
    if (to instanceof Node && (owner.contains(to) || ownerOf(to) === owner)) return;
    if (ownerOf(e.target) === owner) hideTip();
  }, true);
  document.addEventListener('pointerdown', (e) => {
    byKeyboard = false; hideTip(); cancelPress();
    if (e.pointerType !== 'touch') return;
    const n = ownerOf(e.target);
    if (!n || isLarge(n)) return;
    press = { n, x: e.clientX, y: e.clientY, shown: false };
    press.timer = setTimeout(() => { if (press) { press.shown = true; open(press.n, 0); } }, PRESS_MS);
  }, true);
  document.addEventListener('pointermove', (e) => { if (press && !press.shown && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) cancelPress(); }, true);
  const lift = () => {
    // a long press reads the description; it does not also press the control
    if (press?.shown) { swallowUntil = Date.now() + 700; leaveTimer = setTimeout(hideTip, AFTER_TOUCH_MS); }
    cancelPress();
  };
  document.addEventListener('pointerup', lift, true);
  document.addEventListener('pointercancel', () => { if (press && !press.shown) cancelPress(); else lift(); }, true);
  document.addEventListener('click', (e) => { if (Date.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('contextmenu', (e) => { if (press || Date.now() < swallowUntil) e.preventDefault(); }, true);
  // Escape also goes on to whatever else listens for it
  window.addEventListener('keydown', (e) => { byKeyboard = true; if (e.key === 'Escape') hideTip(); }, true);
  document.addEventListener('focusin', (e) => {
    if (!byKeyboard) return;
    const n = ownerOf(e.target);
    if (n === e.target) open(n, FOCUS_MS);
  });
  document.addEventListener('focusout', (e) => { if (owner === e.target && !press) hideTip(); });
  document.addEventListener('scroll', () => { cancelPress(); if (owner && !byKeyboard) hideTip(); else if (owner && !bubble.hidden) place(); }, true);
  window.addEventListener('resize', hideTip);
  window.addEventListener('blur', hideTip);
  window.addEventListener('hashchange', hideTip);
}

mountTips();
