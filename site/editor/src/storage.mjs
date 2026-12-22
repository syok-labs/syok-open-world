// Save and load a world to the user's own storage through an injected adapter.
// Adapter: { get(name) -> string|null|undefined, put(name, text), remove?(name) }, sync or async.
// Envelope (JSON text): { format:'syok-open-world-save', envelopeVersion:1, savedAt, checksum:'sha256:<hex>', world:<text of saveWorld()> }
// The checksum covers the exact world text. Write order: new copy to "<name>.new", read it back and verify,
// previous copy to "<name>.bak", then "<name>"; if that last write fails the previous copy is put back.
import { saveWorld, loadWorld } from './world.mjs';

export const ENVELOPE_FORMAT = 'syok-open-world-save';
export const ENVELOPE_VERSION = 1;

export class StorageError extends Error {
  constructor(code, message) { super(message); this.name = 'StorageError'; this.code = code; }
}

// Small pure SHA-256 (works in browsers and Node without crypto APIs).
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const len = data.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(data); padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000)); dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w = new Uint32Array(64), rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
}

// ---- adapters ----
export function memoryAdapter(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { get: (k) => (m.has(k) ? m.get(k) : null), put: (k, v) => { m.set(k, String(v)); }, remove: (k) => { m.delete(k); }, _map: m };
}
// Takes anything shaped like window.localStorage (getItem/setItem/removeItem).
export function localStorageAdapter(store, prefix = 'syok-open-world:') {
  return { get: (k) => store.getItem(prefix + k), put: (k, v) => store.setItem(prefix + k, v), remove: (k) => store.removeItem(prefix + k) };
}

function checkName(name) {
  if (typeof name !== 'string' || !name || /\.(new|bak)$/.test(name)) throw new StorageError('bad_name', 'save name must be a non-empty string not ending in .new or .bak');
}
function checkAdapter(a) {
  if (!a || typeof a.get !== 'function' || typeof a.put !== 'function') throw new StorageError('bad_adapter', 'adapter needs get(name) and put(name, text)');
}

export function makeEnvelope(world, now = new Date()) {
  const text = saveWorld(world); // validates
  return JSON.stringify({ format: ENVELOPE_FORMAT, envelopeVersion: ENVELOPE_VERSION, savedAt: now.toISOString(), checksum: 'sha256:' + sha256Hex(text), world: text }) + '\n';
}

export function openEnvelope(raw) {
  let env;
  try { env = JSON.parse(raw); } catch { throw new StorageError('corrupt', 'save file is not valid JSON (damaged or truncated)'); }
  if (!env || env.format !== ENVELOPE_FORMAT) throw new StorageError('not_a_save', `not a ${ENVELOPE_FORMAT} file`);
  if (!Number.isInteger(env.envelopeVersion)) throw new StorageError('corrupt', 'save file has no valid version');
  if (env.envelopeVersion > ENVELOPE_VERSION) throw new StorageError('newer_version', `save file is version ${env.envelopeVersion}; this app reads up to ${ENVELOPE_VERSION}. Update the app, nothing was changed.`);
  if (env.envelopeVersion < 1) throw new StorageError('corrupt', 'save file version is invalid');
  if (typeof env.world !== 'string' || typeof env.checksum !== 'string') throw new StorageError('corrupt', 'save file is missing data');
  if (env.checksum !== 'sha256:' + sha256Hex(env.world)) throw new StorageError('checksum', 'checksum mismatch: the save file is damaged');
  try { return loadWorld(env.world); } catch (e) { throw new StorageError('invalid_world', e.message); }
}

export async function saveToStorage(adapter, name, world, now = new Date()) {
  checkAdapter(adapter); checkName(name);
  const env = makeEnvelope(world, now);
  const old = await adapter.get(name);
  const tmp = name + '.new', bak = name + '.bak';
  try {
    await adapter.put(tmp, env);
    if ((await adapter.get(tmp)) !== env) throw new StorageError('write_failed', 'read-back of the new copy did not match; old copy kept');
    if (old != null) await adapter.put(bak, old);
    await adapter.put(name, env);
  } catch (e) {
    if (old != null) { try { await adapter.put(name, old); } catch { /* old copy may still be intact; load can use .bak */ } }
    try { await adapter.remove?.(tmp); } catch { /* ignore */ }
    throw e instanceof StorageError ? e : new StorageError('write_failed', `could not save, previous copy kept: ${e.message}`);
  }
  try { await adapter.remove?.(tmp); } catch { /* leftover temp is harmless */ }
  return { name, bytes: env.length };
}

// recover:true falls back to the "<name>.bak" copy when the main copy is damaged (never silently: result says so).
export async function loadFromStorage(adapter, name, { recover = false } = {}) {
  checkAdapter(adapter); checkName(name);
  const raw = await adapter.get(name);
  if (raw == null) throw new StorageError('not_found', `no save named "${name}"`);
  try { return { world: openEnvelope(raw), recoveredFromBackup: false }; }
  catch (e) {
    if (!recover || e.code === 'newer_version') throw e;
    const b = await adapter.get(name + '.bak');
    if (b == null) throw e;
    return { world: openEnvelope(b), recoveredFromBackup: true };
  }
}
