// Building with friends, the screen: "Invite to build" in the Share menu, the card a friend sees, the list of people, and name tags in the
// 3D view. The rules (who may change what, the order of changes, per-person Undo) are in ./src/livelink.mjs. The connection is opened only
// by window.SyokOpenWorldBridge, and only after a button is pressed here.
import * as THREE from 'three';
import { createOwnerLink, createGuestLink, VIEW_ONLY } from './src/livelink.mjs';
import { checkRoom } from './src/livemsg.mjs';
import { createChatBox } from './live-chat.js';
import { createFileSharing } from './live-files.js';
import { FILE_LIMIT, TOTAL_LIMIT, BIG_LIMIT } from './src/livefiles.mjs';
import { sizeWords } from './src/worldbundle.mjs';
import { fabModels } from './src/leaving.mjs';
import { FAB_SENTENCE, TEAM_LABEL } from './src/fab-refs.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const CODE_RE = /^#live=([A-Z0-9]{6,16})&at=([a-z0-9-]+\.[a-z0-9-]+)$/;
const OWNER_ONLY_PANELS = ['film-panel', 'sound-panel', 'nl-form', 'settings-wrap'];   // these can spend money or use the account
const CLOSED = { not_found: 'That invite has ended. Ask for a new one.', removed: 'The owner removed you.', locked: 'The owner is not letting new people in right now.',
  full: 'That world already has as many friends as it can take.', owner: 'The owner stopped sharing.', idle: 'The room closed because nothing happened for a while.',
  expired: 'The room reached its time limit.', too_fast: 'The room closed the connection: too many messages at once.', replaced: 'This was opened in another tab.', sign_in: 'Sign in to the same account first.' };

export function mountLivePanel({ app, say, camera, renderer, host }) {
  const root = document.getElementById('live-panel');
  if (!root) return;
  const bridge = () => window.SyokOpenWorldBridge;
  let room = null, link = null, mode = 'idle', invite = '', removed = false, ownerAt = null;

  const status = el('p', { id: 'live-status', className: 'note', role: 'status' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const start = el('button', { tip: 'Makes a link so friends can build with you.', id: 'live-invite', type: 'button', textContent: 'Invite to build' });
  const out = el('input', { tip: 'The link to send to your friend.', id: 'live-link', type: 'text', readOnly: true, size: 40 }); out.setAttribute('aria-label', 'Invite link');
  const copy = el('button', { tip: 'Copies the invite link so you can send it.', id: 'live-copy', type: 'button', textContent: 'Copy link' });
  const bigSend = el('button', { tip: 'Sends the files too big for the live room.', id: 'live-big-send', type: 'button', hidden: true });
  const bigGet = el('button', { tip: 'Downloads the large models and scan of this world.', id: 'live-big-get', type: 'button', hidden: true });
  const stop = el('button', { tip: 'Ends the shared session for everyone.', id: 'live-stop', type: 'button', textContent: 'Stop sharing' });
  const reopen = el('button', { tip: 'Lets more people use the link again.', id: 'live-open', type: 'button', textContent: 'Let new people in' });
  const people = el('ul', { id: 'live-people', className: 'live-people' });
  const signIn = el('a', { tip: 'Sign in first so friends can join you.', id: 'live-signin', textContent: 'Sign in to invite friends', hidden: true });
  const ownerBox = el('div', { id: 'live-owner-box' }, el('div', { className: 'bar' }, out, copy), el('div', { className: 'bar' }, bigSend, reopen, stop));
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Build with friends, live' }),
    el('p', { className: 'note', textContent: 'Friends open your link and build in this world with you. You stay in charge: you can make anyone view only or remove them. Sending film or sound, the words box and your account stay yours alone. Undo takes back only your own changes.' }),
    el('p', { className: 'note', textContent: `Friends also receive this world's imported models and captured scan, up to ${sizeWords(TOTAL_LIMIT)} together and ${sizeWords(FILE_LIMIT)} each. Bigger ones (up to ${sizeWords(BIG_LIMIT)}) go through your own storage after one more press. You can talk in the Chat box over the view.` }),
    start, signIn, ownerBox, people, status));
  // Fab models are not sent to friends unless the owner says these friends work on the project with them (./src/leaving.mjs).
  const team = el('input', { tip: 'Tick only if your friends here work with you.', id: 'live-team', type: 'checkbox' });
  const teamBox = el('div', { id: 'live-team-box', hidden: true }, el('label', { className: 'check' }, team, ` ${TEAM_LABEL}`),
    el('p', { className: 'note', textContent: `${FAB_SENTENCE} Without this tick your friends see a plain box for each Fab model.` }));
  start.before(teamBox);
  const teamShow = () => { teamBox.hidden = mode === 'guest' || mode === 'joining' || !fabModels(app.nlStore().getWorld()).size; };

  // a floating line over the view while someone is connected, and the name tags
  const chip = el('div', { id: 'live-chip', className: 'live-chip', hidden: true });
  const chipText = el('span', { id: 'live-chip-text' });
  const leaveButton = el('button', { tip: 'Leaves the shared world.', id: 'live-leave', type: 'button', textContent: 'Leave' });
  chip.append(chipText, bigGet, leaveButton);
  const tags = el('div', { id: 'live-tags', className: 'live-tags' });
  host.append(tags, chip);
  const chat = createChatBox({ host, chip, send: (t) => link?.say?.(t) });
  // the owner's imported models and captured scan go to each friend, up to the stated sizes (./live-files.js)
  const files = createFileSharing({ app, send: (m, to) => room?.send(to ? { m, to } : { m }), ask: (hashes) => link?.need?.(hashes), note: (ok, t) => tell(ok, t), owner: () => mode === 'owner', team: () => team.checked,
    bridge, from: () => ownerAt, big: (b) => { const n = mode === 'owner' ? bigSend : bigGet; for (const x of [bigSend, bigGet]) x.hidden = x !== n || !b; if (b) { n.textContent = b.text; n.disabled = b.busy; } } });
  for (const n of [bigSend, bigGet]) n.addEventListener('click', () => files.pressBig());
  team.addEventListener('change', () => { files.holdBack(); files.changed(); });

  function lock(on) {
    for (const id of OWNER_ONLY_PANELS) { const n = document.getElementById(id); if (n) n.inert = on; }
    document.documentElement.dataset.liveGuest = String(on);
    bridge()?.setGuest?.(on);
  }
  function render() {
    start.hidden = mode !== 'idle';
    ownerBox.hidden = mode !== 'owner';
    reopen.hidden = !removed;
    root.dataset.state = mode;
    teamShow();
    const rows = [];
    if (mode === 'owner') for (const p of link.people()) {
      const view = el('button', { type: 'button', className: 'live-view', tip: p.canEdit ? `Stops ${p.name} from changing the world.` : `Allows ${p.name} to change the world.`, textContent: p.canEdit ? 'Make view only' : 'Let them build' });
      view.addEventListener('click', () => { link.setEdit(p.id, !p.canEdit); });
      const remove = el('button', { type: 'button', className: 'live-remove', tip: `Takes ${p.name} out of this session.`, textContent: 'Remove' });
      remove.addEventListener('click', () => { room.send({ t: 'kick', id: p.id }); removed = true; link.leave(p.id); tell(true, `${p.name} was removed. Nobody new can join until you press "Let new people in".`); render(); });
      const li = el('li', {}, el('span', { textContent: p.canEdit ? p.name : `${p.name} (view only)` }), view, remove);
      li.dataset.peer = p.id; rows.push(li);
    }
    if (mode === 'guest') for (const p of link.list()) rows.push(el('li', {}, el('span', { textContent: p.id === link.me()?.id ? `${p.name} (you)` : p.canEdit ? p.name : `${p.name} (view only)` })));
    people.replaceChildren(...rows);
    const n = mode === 'owner' ? link.people().length : 0;
    chip.hidden = !(mode === 'guest' || n > 0);
    leaveButton.hidden = mode !== 'guest';
    chat.show(mode === 'guest' || n > 0);
    chipText.textContent = mode === 'guest' ? (link.canEdit() ? "You are building in a friend's world" : "You are looking at a friend's world (view only)")
      : mode === 'owner' ? `${n} friend${n === 1 ? '' : 's'} here` : '';
  }
  const changed = () => { render(); app.refresh(); };

  function finish(message, { copyOf = false } = {}) {
    const was = mode;
    room?.close(); room = null; mode = 'idle'; removed = false; out.value = ''; team.checked = false;
    tags.replaceChildren(); files.stop(); chat.clear();
    if (was === 'owner') link.end();   // stays installed, so your own Undo keeps working until you open another world
    if (was === 'guest') {
      const world = app.liveBase().getWorld();
      app.setLiveLink(null); link = null; lock(false);
      if (copyOf) app.openWorld(world);   // keep what you saw, as your own copy with a fresh Undo list
    }
    render();
    if (message) tell(false, message);
  }

  // ---- the owner ----
  start.addEventListener('click', async () => {
    const b = bridge();
    signIn.hidden = true;
    if (!b?.signedIn?.()) { signIn.href = b?.signInUrl?.() ?? '#'; signIn.hidden = false; tell(false, 'Sign in to your Syok account first. The live room runs on your own Worker.'); return; }
    start.disabled = true;
    try {
      const made = await b.api('/v1/owlive/rooms', { method: 'POST', body: JSON.stringify({ kind: 'build' }) });
      link?.end?.();
      link = createOwnerLink({ base: () => app.liveBase(), send: (m, to) => room?.send(to ? { m, to } : { m }), changed, note: (t) => tell(false, t),
        onChat: (m) => chat.add(m, m.id === 'o'), onReady: (id) => files.offer(id), onNeed: (id, hashes) => files.give(id, hashes) });
      room = b.openLive({ code: made.code, ticket: made.ticket, onMessage: ownerMessage, onClose: () => finish('The live room was disconnected. Press "Invite to build" to make a new one.') });
      if (!room) throw new Error('Your own Worker is not set up yet, so there is nowhere to make the room.');
      mode = 'owner';
      app.setLiveLink(link);
      invite = `${location.href.split('#')[0]}#live=${made.code}&at=${b.workerName()}`;
      out.value = invite;
      tell(true, 'Send this link to your friends. It works for up to 4 hours.');
      render();
    } catch (e) { finish(e.message); }
    start.disabled = false;
  });
  const why = (reason) => (Object.hasOwn(CLOSED, reason) ? CLOSED[reason] : 'The live room closed.');
  function ownerMessage(v) {
    if (checkRoom(v)) return;
    if (v.t === 'join' && v.id.startsWith('g')) link.join(v.id, v.name);
    else if (v.t === 'leave') link.leave(v.id);
    else if (v.t === 'msg') link.receive(v.from, v.m);
    else if (v.t === 'closed') finish(why(v.reason));
    else if (v.t === 'err') tell(false, 'One change was too big to send to your friends.');
  }
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(out.value); tell(true, 'Link copied.'); }
    catch { out.select(); tell(false, 'Your browser did not allow copying. The link is selected: press Ctrl+C (or Cmd+C).'); }
  });
  stop.addEventListener('click', () => { room?.send({ t: 'close' }); finish(''); tell(true, 'You stopped sharing. The world stays as it is.'); });
  reopen.addEventListener('click', () => { room?.send({ t: 'open' }); removed = false; render(); tell(true, 'New people can join again.'); });
  leaveButton.addEventListener('click', () => { finish('', { copyOf: true }); tell(true, 'You left. This is now your own copy of the world.'); });

  // ---- a friend ----
  const tabKey = () => {
    try { let k = sessionStorage.getItem('syok-open-world:live-key'); if (!k) { k = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem('syok-open-world:live-key', k); } return k; }
    catch { return ''; }
  };
  function join(code, at, name) {
    ownerAt = at;
    const glink = createGuestLink({ base: () => app.liveBase(), send: (m) => room?.send({ m }), changed, note: (t) => tell(t !== VIEW_ONLY, t),
      leave: () => { finish(''); tell(true, "You opened another world, so you left the friend's world."); },
      bail: (reason) => finish(reason, { copyOf: inside }),
      onChat: (m) => chat.add(m, m.id === glink.me()?.id), onFiles: (m) => files.receive(m) });
    let inside = false;
    room = bridge()?.openLive?.({ worker: at, code, name, key: tabKey(), onClose: () => finish('The connection to the world was lost. You keep a copy.', { copyOf: inside }),
      onMessage: (v) => {
        const bad = checkRoom(v);
        if (bad) { if (bad !== 'unknown') finish(`The owner's page sent something this page will not accept (${bad}), so you left.`, { copyOf: inside }); return; }
        if (v.t === 'hello') { if (v.owner) glink.hello(); else tell(true, 'Waiting for the owner to come back...'); }
        else if (v.t === 'owner') { if (v.online) glink.hello(); else tell(false, 'The owner is away. Changes wait until they are back.'); }
        else if (v.t === 'closed') finish(why(v.reason), { copyOf: inside });
        else if (v.t === 'msg') {
          if (!inside) {
            if (v.m?.k !== 'welcome' || !glink.receive(v.m)) return;   // taken in: the guest's copy is now the owner's world
            inside = true;
            app.openWorld(app.liveBase().getWorld()); // and the view points at it
            mode = 'guest'; link = glink; lock(true); app.setLiveLink(glink); changed();
            tell(true, "You are in. Your changes show for everyone.");
          } else glink.receive(v.m);
        }
      } });
    if (!room) { tell(false, 'That invite link is not right.'); return; }
    mode = 'joining'; link = glink; render(); tell(true, 'Joining...');
  }
  function offer() {
    const m = CODE_RE.exec(location.hash);
    if (!m || mode !== 'idle') return;
    history.replaceState(null, '', location.pathname + location.search);
    const name = el('input', { tip: 'Type the name others will see.', id: 'live-name', type: 'text', maxLength: 24, value: 'Friend' });
    const go = el('button', { tip: 'Joins the shared world you were invited to.', id: 'live-join', type: 'button', textContent: 'Join' });
    const no = el('button', { tip: 'Closes this invitation without joining.', id: 'live-decline', type: 'button', textContent: 'Not now' });
    const card = el('div', { id: 'live-card', className: 'live-card', role: 'dialog' },
      el('h2', { textContent: "Join a friend's world?" }),
      el('p', { textContent: 'Your changes show for them, and theirs for you. Opening it replaces what is on your screen now, so save your own world first if you want to keep it. Your account and keys are not shared.' }),
      el('p', { textContent: `Up to ${sizeWords(TOTAL_LIMIT)} of the world's 3D models and scan is copied into this browser. Bigger files only if you ask for them.` }),
      el('label', { htmlFor: 'live-name', textContent: 'Your name' }), name, el('div', { className: 'bar' }, go, no));
    card.setAttribute('aria-label', "Join a friend's world");
    go.addEventListener('click', () => { card.remove(); join(m[1], m[2], name.value.trim() || 'Friend'); });
    no.addEventListener('click', () => card.remove());
    document.body.append(card);
  }

  // ---- selections and pointers ----
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  let at = null, last = 0, sentKey = '';
  const shownTags = new Map();   // key -> node; a Map, so a friend's words are never part of a selector or an object key
  function share() {
    if (mode !== 'owner' && mode !== 'guest') return;
    const sel = app.selection.get(), key = JSON.stringify([sel, at]);
    if (key === sentKey || (mode === 'owner' && !link.people().length)) return;
    const now = performance.now();
    if (now - last < 150) { setTimeout(share, 160); return; }
    last = now; sentKey = key;
    link.select(sel, at);
  }
  renderer?.domElement.addEventListener('pointermove', (e) => {
    if (mode !== 'owner' && mode !== 'guest') return;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    at = ray.ray.intersectPlane(ground, hit) ? [hit.x, 0, hit.z].map((v) => Math.round(v * 10) / 10) : null;
    share();
  });
  app.subscribe(share);
  app.subscribe(() => { teamShow(); files.changed(); });
  const v = new THREE.Vector3();
  function place(node, p) {
    v.set(p[0], p[1], p[2]).project(camera);
    node.hidden = v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1;
    node.style.transform = `translate(${Math.round(((v.x + 1) / 2) * host.clientWidth)}px, ${Math.round(((1 - v.y) / 2) * host.clientHeight)}px)`;
  }
  (function draw() {
    requestAnimationFrame(draw);
    if (!camera || (mode !== 'owner' && mode !== 'guest')) return;
    const others = mode === 'owner' ? link.people() : [...link.people().values()];
    const world = others.some((p) => p.sel) ? app.liveBase().getWorld() : null;
    const want = [];
    for (const p of others) {
      const it = p.sel && world.layers[p.sel.layer]?.items?.find((i) => i.id === p.sel.id);
      if (it?.position) want.push([`${p.id}-sel`, `${p.name}: ${p.sel.id}`, 'live-tag selected', [it.position[0], it.position[1] + (it.size?.[1] ?? 2), it.position[2]]]);
      if (p.at) want.push([`${p.id}-at`, p.name, 'live-tag', p.at]);
    }
    for (const [key, n] of shownTags) if (!n.isConnected || !want.some((w) => w[0] === key)) { n.remove(); shownTags.delete(key); }
    for (const [key, text, cls, pos] of want) {
      let n = shownTags.get(key);
      if (!n) { n = el('span', {}); n.dataset.tag = key; shownTags.set(key, n); tags.append(n); }
      if (n.textContent !== text) n.textContent = text;
      n.className = cls;
      place(n, pos);
    }
  })();

  window.addEventListener('hashchange', offer);
  window.addEventListener('pagehide', () => room?.close());
  render();
  offer();
  root.dataset.mounted = 'true';
}
