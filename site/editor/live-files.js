// Building with friends: the owner's imported models and captured scan, sent to each friend over the live room and kept in the friend's
// browser. The limits and the pieces are in ./src/livefiles.mjs. The owner says what there is, the friend asks for what it lacks, and a file
// is kept only when it matches the hash the owner named. Nothing here opens a connection: the live panel hands in send().
import { planFiles, piecesOf, createReceiver, PIECE_EVERY_MS } from './src/livefiles.mjs';
import { sha256Bytes, wantedFiles } from './src/worldbundle.mjs';
import { readModel, modelClipId } from './src/glbimport.mjs';
import { mayLeave, leavingNote, fabModels } from './src/leaving.mjs';
import { getModelFile } from './clipstore.js';
import { keepModelFile, scanFile, showScan } from './bundle-actions.js';

export function createFileSharing({ app, send, ask, note, owner, team = () => false }) {
  const scanHashes = new WeakMap();           // the scan's File -> its hash, worked out once
  const queue = [];                            // { to, piece }
  let timer = null, offered = '', scan = null; // scan: the scan a friend already holds from this session

  // ---- the owner ----
  async function have(kept = [], left = []) {
    const world = app.nlStore().getWorld(), want = wantedFiles(world), out = [];
    for (const m of want.models) {
      const blob = await getModelFile(modelClipId(m.hash)).catch(() => undefined);
      if (!blob) continue;
      const may = mayLeave('room', { world, hash: m.hash, bytes: new Uint8Array(await blob.arrayBuffer()), team: team() });
      if (!may.send) { left.push(m.name); continue; }
      if (may.fab) kept.push(m.name);
      out.push({ hash: m.hash, kind: 'model', name: m.name.slice(0, 200), size: blob.size, blob });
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
    const kept = [], held = [], files = await have(kept, held), { send: list, left } = planFiles(files);
    offered = signature();
    if (kept.length || held.length) note(true, leavingNote('room', { kept, left: held }).trim());
    if (!list.length && !left.length) return;
    send({ k: 'files', files: list.map(({ blob: _b, ...f }) => f), left: left.slice(0, 64) }, to);
    if (left.length) note(false, `Too big to send to friends, so they see a box: ${left.join(', ')}.`);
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
  let receiver = createReceiver(sha256Bytes), chain = Promise.resolve(), expected = 0;
  async function take(m) {
    if (m.k === 'files') {
      const lack = [];
      for (const f of m.files) {
        if (f.kind === 'model' && await getModelFile(modelClipId(f.hash)).catch(() => undefined)) continue;
        if (f.kind === 'scan' && scan === f.hash) continue;
        lack.push(f);
      }
      receiver.expect(lack); expected = lack.length;
      if (lack.length) { note(true, `Receiving ${lack.length} file${lack.length === 1 ? '' : 's'} from the owner...`); ask(lack.map((f) => f.hash)); }
      if (m.left.length) note(false, `Too big for the owner to send, so you see a box: ${m.left.join(', ')}.`);
      return;
    }
    const got = await receiver.take(m);
    if (!got) return;
    const { file, bytes } = got;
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
    give: (to, hashes) => { give(to, hashes).catch((e) => note(false, `The files could not be sent: ${e.message}`)); },
    // messages are handled one after another, so pieces stay in order
    receive: (m) => { chain = chain.then(() => take(m)).catch((e) => note(false, `A file from the owner could not be kept: ${e.message}`)); },
    /** The world changed: if it now needs other files, say so to everyone. */
    changed() { if (owner() && signature() !== offered) this.offer(undefined); },
    /** The tick was taken back: Fab models still waiting to be sent are not sent. */
    holdBack() {
      const world = app.nlStore().getWorld(), fabs = fabModels(world);
      if (!team()) for (let i = queue.length - 1; i >= 0; i--) if (fabs.has(queue[i].piece.hash)) queue.splice(i, 1);
    },
    stop() { clearTimeout(timer); timer = null; queue.length = 0; offered = ''; scan = null; receiver = createReceiver(sha256Bytes); expected = 0; delete document.documentElement.dataset.liveFiles; },
  };
}
