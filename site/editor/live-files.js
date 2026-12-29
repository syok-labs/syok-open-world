// Building with friends: the owner's imported models and captured scan, sent to each friend over the live room and kept in the friend's
// browser. The limits and the pieces are in ./src/livefiles.mjs. The owner says what there is, the friend asks for what it lacks, and a file
// is kept only when it matches the hash the owner named. Nothing here opens a connection: the live panel hands in send().
// A file too big for the room goes another way, and only after a press on each side: the owner puts it in their own Syok storage (block by
// block, ./src/cloudworlds.mjs), the friend fetches it from there, and it is deleted when the owner stops sharing.
import { planFiles, piecesOf, createReceiver, withinBig, PIECE_EVERY_MS } from './src/livefiles.mjs';
import { sha256Bytes, wantedFiles, sizeWords } from './src/worldbundle.mjs';
import { readModel, modelClipId } from './src/glbimport.mjs';
import { mayLeave, leavingNote, fabModels } from './src/leaving.mjs';
import * as cloud from './src/cloudworlds.mjs';
import { downloadKept } from './kept-download.js';
import { getModelFile } from './clipstore.js';
import { keepModelFile, scanFile, showScan } from './bundle-actions.js';

// bridge(): the person's own storage. from(): the owner's Worker name, on a friend's page. big(state): what the button for big files shows:
// null, or { text, busy }.
export function createFileSharing({ app, send, ask, note, owner, team = () => false, bridge = () => null, from = () => null, big = () => {} }) {
  const scanHashes = new WeakMap();           // the scan's File -> its hash, worked out once
  const queue = [];                            // { to, piece }
  let timer = null, offered = '', scan = null; // scan: the scan a friend already holds from this session

  // ---- the owner ----
  const kept = new Map();   // hash -> { id, name, fab } in the owner's storage, for this session
  let round = 0, sending = false;
  const words = (files) => sizeWords(files.reduce((n, f) => n + f.size, 0));
  const drop = (hash) => { const k = kept.get(hash); kept.delete(hash); return k ? cloud.remove(bridge(), k.id).catch(() => {}) : null; };
  const tellBig = (files, to) => { const ready = files.filter((f) => kept.has(f.hash)).map(({ blob: _b, fab: _f, ...f }) => ({ ...f, id: kept.get(f.hash).id })); if (ready.length) send({ k: 'big', files: ready.slice(0, 64) }, to); };
  const showBig = (files) => { if (sending) return; const todo = files.filter((f) => !kept.has(f.hash)); big(todo.length ? { text: `Send the big files too (${words(todo)})`, busy: false } : null); };
  async function sendBig() {
    if (sending) return;
    sending = true;
    const mine = round;
    let now = [];
    try {
      const { big: files } = planFiles(await have());
      now = files;
      const todo = files.filter((f) => !kept.has(f.hash)), a = await cloud.available(bridge());
      if (!a.ok) throw new Error(a.message);
      big({ text: 'Sending the big files...', busy: true });
      for (const f of todo) {
        const u = await cloud.usage(bridge()), why = cloud.tooBig(f.size, u, sizeWords);
        if (why) throw new Error(why.replace(/ (Download|Delete old files, or download) a world file instead\.$/, ''));
        const file = await cloud.upload(bridge(), { folder: cloud.FRIENDS, name: `${f.hash.slice(0, 16)}.zip`, bytes: new Uint8Array(await f.blob.arrayBuffer()), blocks: u.blocks, halted: () => mine !== round,
          progress: (sent, all) => sent && mine === round && note(true, `Sending ${f.name}: ${sizeWords(sent)} of ${sizeWords(all)}. Keep this page open.`) });
        kept.set(f.hash, { id: file.id, fab: f.fab });
        if (mine !== round || (f.fab && !team())) { await drop(f.hash); if (mine !== round) return; }   // stopped, or the tick was taken back, while it was on its way
      }
      note(true, 'The big files are ready for your friends. They are deleted from your storage when you press Stop sharing.');
    } catch (e) { if (mine === round) note(false, `The big files were not all sent: ${e.message}`); }
    // after a stop this belongs to an old session, and the flag and the button to the new one
    if (mine !== round) return;
    sending = false; tellBig(now); showBig(planFiles(await have()).big);
  }
  async function have(kept = [], left = []) {
    const world = app.nlStore().getWorld(), want = wantedFiles(world), out = [];
    for (const m of want.models) {
      const blob = await getModelFile(modelClipId(m.hash)).catch(() => undefined);
      if (!blob) continue;
      const may = mayLeave('room', { world, hash: m.hash, bytes: new Uint8Array(await blob.arrayBuffer()), team: team() });
      if (!may.send) { left.push(m.name); continue; }
      if (may.fab) kept.push(m.name);
      out.push({ hash: m.hash, kind: 'model', name: m.name.slice(0, 200), size: blob.size, blob, fab: may.fab });
    }
    const f = want.scan && scanFile(world);
    if (f) {
      if (!scanHashes.has(f)) scanHashes.set(f, await sha256Bytes(new Uint8Array(await f.arrayBuffer())));
      out.push({ hash: scanHashes.get(f), kind: 'scan', name: f.name.slice(0, 200), size: f.size, blob: f });
    }
    return out;
  }
  const signature = () => { const world = app.nlStore().getWorld(), w = wantedFiles(world); return JSON.stringify([w.models.map((m) => m.hash), w.scan && scanFile(world)?.name, team(), [...fabModels(world).keys()]]); };
  async function offer(to) {
    const fabs = [], held = [], files = await have(fabs, held), { send: list, left, big: bigger } = planFiles(files);
    offered = signature();
    if (fabs.length || held.length) note(true, leavingNote('room', { kept: fabs, left: held }).trim());
    showBig(bigger);
    if (!list.length && !left.length) return;
    const boxes = bigger.filter((f) => !kept.has(f.hash)).map((f) => f.name);
    send({ k: 'files', files: list.map(({ blob: _b, fab: _f, ...f }) => f), left: boxes.slice(0, 64) }, to);
    tellBig(bigger, to);
    if (boxes.length) note(false, `Too big for the live room, so friends see a box: ${boxes.join(', ')}. Press "Send the big files too" to send ${boxes.length === 1 ? 'it' : 'them'} through your own storage.`);
  }
  async function give(to, hashes) {
    const { send: list } = planFiles(await have());
    for (const f of list.filter((x) => hashes.includes(x.hash))) {
      if (queue.some((q) => q.to === to && q.piece.hash === f.hash)) continue;   // already on its way: asking again adds nothing
      const bytes = new Uint8Array(await f.blob.arrayBuffer());
      for (const piece of piecesOf(f.hash, bytes)) queue.push({ to, piece });
    }
    pump();
  }
  // one piece at a time, so the changes people make are not held up behind a long queue
  function pump() {
    if (timer || !queue.length) return;
    timer = setTimeout(() => { timer = null; const next = queue.shift(); if (next) send(next.piece, next.to); pump(); }, PIECE_EVERY_MS);
  }

  // ---- the friend ----
  let receiver = createReceiver(sha256Bytes), chain = Promise.resolve(), expected = 0, waiting = [];
  const lacks = async (f) => (f.kind === 'model' ? !(await getModelFile(modelClipId(f.hash)).catch(() => undefined)) : scan !== f.hash);
  async function getBig() {
    if (sending) return;
    sending = true;
    const mine = round;
    big({ text: 'Getting the big files...', busy: true });
    try {
      for (const f of [...waiting]) {   // what was offered when the button was pressed; anything named later needs its own press
        const url = cloud.linkTarget(`${cloud.FRAGMENT}${from()}/${f.id}`);
        if (!url) throw new Error('The address of the file is not right.');
        const bytes = await downloadKept(url, f.size, (got, all) => { if (mine !== round) return false; note(true, `Getting ${f.name}: ${sizeWords(got)} of ${sizeWords(all)}.`); return true; });
        if (mine !== round) return;
        if (bytes.length !== f.size || await sha256Bytes(bytes) !== f.hash) throw new Error(`${f.name} did not arrive whole.`);
        waiting = waiting.filter((x) => x.hash !== f.hash);
        expected++;
        await accept(f, bytes);
      }
    } catch (e) { if (mine === round) note(false, `The big files could not all be fetched: ${e.message}`); }
    if (mine === round) { sending = false; askBig(); }
  }
  const askBig = () => { if (!sending) big(waiting.length ? { text: `Get the big files (${words(waiting)})`, busy: false } : null); };
  async function take(m) {
    if (m.k === 'files') {
      const lack = [];
      for (const f of m.files) if (await lacks(f)) lack.push(f);
      receiver.expect(lack); expected = lack.length;
      if (lack.length) { note(true, `Receiving ${lack.length} file${lack.length === 1 ? '' : 's'} from the owner...`); ask(lack.map((f) => f.hash)); }
      if (m.left.length) note(false, `Too big for the owner to send, so you see a box: ${m.left.join(', ')}.`);
      return;
    }
    if (m.k === 'big') {
      const lack = [];
      for (const f of withinBig(m.files)) if (await lacks(f)) lack.push(f);
      waiting = lack; askBig();
      if (lack.length) note(true, `The owner can send you big files too: ${words(lack)}. Press "Get the big files" if you want them.`);
      return;
    }
    const got = await receiver.take(m);
    if (got) await accept(got.file, got.bytes);
  }
  async function accept(file, bytes) {
    if (file.kind === 'model') {
      if (!readModel(bytes, 'model.glb').ok) { note(false, `${file.name} could not be read, so it was not kept.`); return; }
      await keepModelFile(app, file.hash, file.name, bytes);
      document.dispatchEvent(new CustomEvent('syok:library'));
    } else {
      const item = app.captured?.();
      if (!item || item.fileName !== file.name) return;
      scan = file.hash;
      await showScan(app, { name: file.name, bytes });
    }
    document.documentElement.dataset.liveFiles = String(Number(document.documentElement.dataset.liveFiles || 0) + 1);
    if (--expected <= 0) note(true, 'The models and scan of this world have arrived.');
  }

  return {
    offer: (to) => { offer(to).catch((e) => note(false, `The files could not be sent: ${e.message}`)); },
    /** The press on the button for big files: the owner sends them, a friend fetches them. */
    pressBig: () => (owner() ? sendBig() : getBig()),
    give: (to, hashes) => { give(to, hashes).catch((e) => note(false, `The files could not be sent: ${e.message}`)); },
    // messages are handled one after another, so pieces stay in order
    receive: (m) => { chain = chain.then(() => take(m)).catch((e) => note(false, `A file from the owner could not be kept: ${e.message}`)); },
    /** The world changed: if it now needs other files, say so to everyone. */
    changed() { if (owner() && signature() !== offered) this.offer(undefined); },
    /** The tick was taken back: Fab models still waiting to be sent are not sent. */
    holdBack() {
      const world = app.nlStore().getWorld(), fabs = fabModels(world);
      if (!team()) for (let i = queue.length - 1; i >= 0; i--) if (fabs.has(queue[i].piece.hash)) queue.splice(i, 1);
      if (!team()) for (const [hash, k] of kept) if (k.fab) drop(hash);
    },
    stop() { round++; sending = false; for (const hash of [...kept.keys()]) drop(hash); waiting = []; big(null); clearTimeout(timer); timer = null; queue.length = 0; offered = ''; scan = null; receiver = createReceiver(sha256Bytes); expected = 0; delete document.documentElement.dataset.liveFiles; },
  };
}
