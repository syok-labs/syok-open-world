// Real neighbourhood loader. This is the ONLY file of the page that calls fetch, and it runs only when loadArea() is called,
// which the Area panel does from a button click. Opening the page makes no request for map data. Rules from docs/phase3-map-loading.md:
//   - every request comes from a plan made by src/mapplan.mjs (host key + path + size limit); this file accepts no address from anywhere else
//   - GET only, no redirects, no cookies or credentials, no referrer, a 15 second timeout, at most 4 requests at a time
//   - the size is checked on the headers and again while the body is read, so a response cannot grow past its limit
//   - the page also carries a connect-src policy in index.html that names exactly the hosts of HOSTS
// Decoding and building happen in the pure modules (src/mvt.mjs, src/elevation.mjs, src/mapbuild.mjs); this file only downloads and
// turns the elevation image into numbers (createImageBitmap with no colour conversion, then the canvas pixels).
// While a load is unfinished (some building tiles failed) the good tiles stay in memory, at most 32 MB, so a second try asks only for the rest.
import { planTerrain, planTileJson, planVectorTiles, versionFromTileJson, checkRequest, checkPlan, checkResponse, makeByteLimiter, hostFor, creditFor, FETCH_TIMEOUT_MS, MAX_TOTAL_BYTES, TERRAIN_PROVIDERS } from './src/mapplan.mjs';
import { decodeTerrarium, tileToLatLon } from './src/elevation.mjs';
import { buildMap, areaBox } from './src/mapbuild.mjs';
import { mapDownloadBlocked } from './src/advsettings.mjs';
import { makePlace, makeKeep } from './src/place.mjs';

const SCHEME = 'https://';
export const MAX_IN_FLIGHT = 4;
const decoder = new TextDecoder('utf-8', { fatal: true });

// One shared gate for the whole page: at most MAX_IN_FLIGHT requests are open at once, whichever part of a load asks.
let open = 0; const waiting = [];
async function withSlot(job) {
  if (open >= MAX_IN_FLIGHT) await new Promise((go) => waiting.push(go)); // a finishing request hands its slot straight to the next waiter
  else open++;
  try { return await job(); } finally { const next = waiting.shift(); if (next) next(); else open--; }
}

// Settings > Advanced "Turn off the connection" also stops every map download: checked before any request and again for each tile request.
const savedStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const refuseIfOff = () => { const why = mapDownloadBlocked(savedStorage()); if (why) throw Object.assign(new Error(why), { code: 'connections_off', status: 0 }); };

// One request. Returns { bytes, status }. Throws an Error whose message is plain text; err.status holds the HTTP status when there was one.
export async function getBytes(req, budget) {
  refuseIfOff();
  const bad = checkRequest(req);
  if (bad) throw new Error(bad);
  return withSlot(() => getOne(req, budget));
}
async function getOne(req, budget) {
  const url = SCHEME + hostFor(req.hostKey) + req.path;
  budget.requests++;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);   // covers the headers and the whole body
  try {
    let r;
    try { r = await fetch(url, { method: 'GET', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal }); }
    catch (e) { throw Object.assign(new Error(ctl.signal.aborted ? `${hostFor(req.hostKey)} did not answer within ${FETCH_TIMEOUT_MS / 1000} seconds` : `could not reach ${hostFor(req.hostKey)}`), { status: 0 }); }
    // Content-Length counts the compressed bytes when the server compresses, and Content-Encoding is hidden from other-origin pages, so the length is only used to refuse a header above the limit; the streamed, decoded size is capped separately.
    const encoded = (r.headers.get('content-encoding') ?? 'identity').toLowerCase() !== 'identity';
    const declared = r.headers.get('content-length');
    const head = { status: r.status, contentType: r.headers.get('content-type'), contentLength: encoded || declared === null || !/^\d+$/.test(declared) ? null : Number(declared) };
    const e1 = checkResponse(req, head);
    if (e1) { ctl.abort(); throw Object.assign(new Error(e1), { status: r.status }); }
    if (!r.body) throw Object.assign(new Error('the response has no body'), { status: r.status });
    const limiter = makeByteLimiter(req.maxBytes), chunks = [], reader = r.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        limiter.add(value.length);                                  // throws the moment the limit is passed
        budget.add(value.length);                                   // and the whole import has a limit too
        chunks.push(value);
      }
    } catch (e) { ctl.abort(); reader.cancel().catch(() => {}); throw Object.assign(new Error(ctl.signal.aborted && !/limit/.test(e.message) ? `${hostFor(req.hostKey)} stopped sending data` : e.message), { status: r.status }); }
    const bytes = new Uint8Array(limiter.total);
    let o = 0; for (const c of chunks) { bytes.set(c, o); o += c.length; }
    const e2 = checkResponse(req, { ...head, contentLength: null, receivedBytes: bytes.length });   // not compared with the declared length: a browser hides Content-Encoding from other-origin pages, so a compressed tile cannot be told apart
    if (e2) throw Object.assign(new Error(e2), { status: r.status });
    return { bytes, status: r.status };
  } finally { clearTimeout(timer); }
}

// Runs all the jobs together (the shared gate above keeps the open requests to MAX_IN_FLIGHT). Resolves to one { ok, value | error } per job, in order; never rejects.
const runAll = (jobs) => Promise.all(jobs.map(async (job) => { try { return { ok: true, value: await job() }; } catch (error) { return { ok: false, error }; } }));

// Elevation image -> { size, heights }. No colour management may touch the three channels, or the metres come out wrong.
async function decodeElevationImage(bytes, contentType, tileSize) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: contentType }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    if (bmp.width !== tileSize || bmp.height !== tileSize) throw new Error(`terrain tile is ${bmp.width} x ${bmp.height} pixels, expected ${tileSize} x ${tileSize}`);
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(tileSize, tileSize) : Object.assign(document.createElement('canvas'), { width: tileSize, height: tileSize });
    const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    ctx.drawImage(bmp, 0, 0);
    return decodeTerrarium(ctx.getImageData(0, 0, tileSize, tileSize).data, { size: tileSize, channels: 4 });
  } finally { bmp.close(); }
}

async function loadTerrain(box, provider, budget, keep) {
  const plan = planTerrain(box, { provider });
  const errs = checkPlan(plan);
  if (errs.length) throw new Error(errs[0]);
  const p = TERRAIN_PROVIDERS[provider];
  const res = await runAll(plan.requests.map((req) => async () => {
    const had = keep.get(req.path);
    if (had) return had;
    const { bytes } = await getBytes(req, budget);
    const dec = await decodeElevationImage(bytes, req.path.endsWith('.webp') ? 'image/webp' : 'image/png', p.tileSize);
    keep.put(req.path, dec, dec.heights.byteLength ?? dec.heights.length * 8);
    return dec;
  }));
  const failed = res.find((x) => !x.ok);
  if (failed) throw failed.error;
  return plan.tiles.map((t, i) => ({ ...t, ...res[i].value }));
}

// "the south part", for the piece of the box that a tile covers, and about how much of the box that is.
function partOf(box, t) {
  const nw = tileToLatLon(t.x, t.y, t.z), se = tileToLatLon(t.x + 1, t.y + 1, t.z);
  const s = Math.max(box.south, se.lat), n = Math.min(box.north, nw.lat), w = Math.max(box.west, nw.lon), e = Math.min(box.east, se.lon);
  const dy = ((s + n) / 2 - (box.south + box.north) / 2) / (box.north - box.south), dx = ((w + e) / 2 - (box.west + box.east) / 2) / (box.east - box.west);
  const way = [dy > 0.03 ? 'north' : dy < -0.03 ? 'south' : '', dx > 0.03 ? 'east' : dx < -0.03 ? 'west' : ''].filter(Boolean).join('-');
  const share = Math.max(1, Math.round((100 * Math.max(0, n - s) * Math.max(0, e - w)) / ((box.north - box.south) * (box.east - box.west))));
  return { way: way || 'middle', share };
}

// The load that is not finished: { key, version, terrain, keep }. A fresh press of Load starts a new one; only a resume uses it again.
let current = null;

// input: { lat, lon, sideMetres, clearOthers?, name?, polygon?, resume?, onProgress?(text) }. Returns { op, report, notes }.
// Throws a plain Error when the buildings and roads cannot be loaded; a failure of only the terrain gives flat ground and a note.
// When only some building tiles fail, the Error has code "tiles_missing", missing (sentences) and loadWhatArrived(), which makes no request.
export async function loadArea({ lat, lon, sideMetres, clearOthers = false, name = '', polygon = null, surroundings = false, resume = false, onProgress = () => {} }) {
  refuseIfOff();                                                    // the connection switch is OFF: nothing is requested
  const box = areaBox({ lat, lon, sideMetres });                    // refuses a bad box before any request
  let total = 0;
  const spend = { requests: 0, add(n) { total += n; if (total > MAX_TOTAL_BYTES) throw new Error(`the downloads passed the ${MAX_TOTAL_BYTES} byte limit for one load`); } };
  const key = `${lat},${lon},${sideMetres}`;
  if (!resume || current?.key !== key) current = { key, version: null, terrain: null, keep: makeKeep() };
  const load = current;
  if (!load.version) {
    onProgress('Asking the map server which tile version is current...');
    try { load.version = versionFromTileJson(JSON.parse(decoder.decode((await getBytes(planTileJson(), spend)).bytes))); }
    catch (e) { throw new Error(`could not read the current map version: ${e.message}`); }
  }
  const vplan = planVectorTiles(box, load.version);
  const verrs = checkPlan(vplan);
  if (verrs.length) throw new Error(verrs[0]);
  const wanted = vplan.requests.filter((req) => !load.keep.get(req.path)).length;
  onProgress(`Downloading ${wanted} building and road tile${wanted === 1 ? '' : 's'}${load.terrain ? '' : ' and the terrain'}...`);
  const notes = [];
  // buildings and roads are required; terrain is tried from Mapterhorn first, then AWS, and may fail without stopping the load
  const [vres, terrain] = await Promise.all([
    runAll(vplan.requests.map((req) => async () => {
      const had = load.keep.get(req.path);
      if (had) return had;
      const { bytes } = await getBytes(req, spend);
      load.keep.put(req.path, bytes, bytes.length);
      return bytes;
    })),
    (async () => {
      if (load.terrain) { notes.push(...load.terrain.notes); return load.terrain; }
      for (const provider of ['mapterhorn', 'aws']) {
        try { const tiles = await loadTerrain(box, provider, spend, load.keep); load.terrain = { provider, tiles, notes: [...notes] }; return load.terrain; }
        catch (e) { notes.push(`Terrain from ${provider === 'mapterhorn' ? 'Mapterhorn' : 'AWS Terrain Tiles'} could not be loaded (${e.message}).`); }
      }
      return null;
    })(),
  ]);
  const failed = vres.filter((x) => !x.ok);
  const off = failed.find((x) => x.error.code === 'connections_off');
  if (off || failed.length === vres.length) throw new Error(`could not load the building and road tiles: ${(off ?? failed[0]).error.message}`);
  if (!terrain) notes.push('The buildings and roads stand on flat ground.');
  else if (terrain.provider === 'aws') notes.push('Terrain came from the AWS fallback.');
  const missing = vplan.tiles.flatMap((t, i) => {
    if (vres[i].ok) return [];
    const { way, share } = partOf(box, t);
    return [`Buildings and roads did not load for the ${way} part of the area (about ${share}% of it).`];
  });
  if (!terrain) missing.push('The ground height did not load, so the ground is flat.');

  const build = () => {
    onProgress('Building the neighbourhood...');
    const built = buildMap({
      lat, lon, sideMetres, clearOthers, polygon, surroundings, detail: true,
      vectorTiles: vplan.tiles.flatMap((t, i) => (vres[i].ok ? [{ ...t, bytes: vres[i].value }] : [])),
      terrainTiles: terrain ? terrain.tiles : null, terrainProvider: terrain ? terrain.provider : 'mapterhorn',
    });
    if (built.report.truncated) missing.push('Some buildings or roads were left out: the area holds more than the limit.');
    built.op.place = makePlace({
      name, lat, lon, sideMetres, polygon, loadedAt: new Date().toISOString(), missing,
      sources: built.op.sources.map((id) => ({ id, credit: creditFor([id]), dataVersion: id === 'osm_ofm' ? load.version : null })),
      counts: { buildings: built.op.buildings.length, roads: built.op.roads.length },
    });
    if (current === load) current = null;                           // finished: the kept tiles are let go
    return { op: built.op, streets: built.streets, report: built.report, notes, requests: spend.requests };
  };
  if (failed.length) {
    const gone = missing.slice(0, failed.length);
    throw Object.assign(new Error(`Part of the area did not arrive: ${failed.length} of ${vres.length} building and road tiles (${failed[0].error.message}). ${gone.join(' ')}`),
      { code: 'tiles_missing', missing: [...missing], requests: spend.requests, loadWhatArrived: build });
  }
  return build();
}
