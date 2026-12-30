// "Check my world": one list of what is ready and what is not. Pure: no DOM, no network, nothing spent.
// Each row is { id, title, verdict, why, fix }, where verdict is exactly 'Passed', 'Problem' or 'Not checked' and fix is { panel } or { route } (or null).
// 'Not checked' is the answer whenever finding out would need the network, money, or something this page does not have. It is never counted as passed.
// Checks that already exist are used as they are: ./shotchecks.mjs ("Check this shot"), ./shotcheck.mjs ("Check shots") and ./lookcheck.mjs.
//
// facts (all optional, what the page knows):
//   shots        the Film panel's shots, with their takes and engines      pictures     { shot id: true when its start picture is attached }
//   checkOptions { shot id: extra options for Check this shot }            versions     the saved versions (the versions store's list)
//   modelFiles   hashes of the model files kept in this browser            level        how the view is drawn (for the Look check)
import { runShotChecks } from './shotchecks.mjs';
import { checkShots } from './shotcheck.mjs';
import { checkLook } from './lookcheck.mjs';
import { shotsFromWorld, engineInfo } from './film.mjs';
import { h3Engine } from './filmsend-h3.mjs';
import { MODAL_ID, wanEngine } from './filmsend-modal.mjs';
import { depthEngine } from './filmsend-depth.mjs';
import { usedModels } from './glbimport.mjs';
import { saveVersion, createVersions } from './versions.mjs';
import { textureId } from './polyhaven-refs.mjs';
import { PROVIDED_LINE } from './sketchfab-refs.mjs';
import { creditsBySource } from './model-credits.mjs';
import { fabModels } from './leaving.mjs';
import { FAB_SENTENCE } from './fab-refs.mjs';
import { findPlaces } from './director.mjs';
import { namedThings, keepTargets, keepLines } from './brief.mjs';
import { kindDef, ALIASES } from './kinds.mjs';

export const PASSED = 'Passed', PROBLEM = 'Problem', NOT_CHECKED = 'Not checked';
export const WATCH_LINE = 'Not yet watched by a person.';

export const needsStartPicture = (engine) => engine === MODAL_ID || !!h3Engine(engine) || !!wanEngine(engine) || !!depthEngine(engine);
const row = (id, title, verdict, why, fix = null) => ({ id, title, verdict, why, fix });
const panel = (id, shot) => ({ panel: id, ...(shot ? { shot } : {}) });
const names = (list) => (list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', '));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function summaryLine(rows) {
  const n = (v) => rows.filter((r) => r.verdict === v).length;
  return `${n(PASSED)} passed, ${plural(n(PROBLEM), 'problem')}, ${n(NOT_CHECKED)} not checked.`;
}

const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v));

function versionRow(world, versions) {
  const id = 'version', title = 'Saved as a version', fix = { route: 'activity' };
  if (!Array.isArray(versions)) return row(id, title, NOT_CHECKED, 'This page could not read your saved versions.', fix);
  if (!versions.length) return row(id, title, PROBLEM, 'No version is saved yet, so there is nothing to go back to.', fix);
  let now;
  try { now = stable(saveVersion(createVersions(), world, 'check').store.versions[0].world); } catch (e) { return row(id, title, NOT_CHECKED, `This world cannot be compared with your versions: ${e.message}`, fix); }
  const hit = versions.find((v) => stable(v.world) === now);
  return hit ? row(id, title, PASSED, `The world is the same as your version "${hit.name}".`, fix) : row(id, title, PROBLEM, 'The world has changed since the last version you saved.', fix);
}

// A Keep line passes when something in the world answers to it. When nothing does, it is a problem only if the line clearly names a thing
// (a kind of object, or somebody in the Story bible); a line about mood or light cannot be checked by a program.
function keepRows(world) {
  const lines = keepLines(world);
  if (!lines.length) return [row('keep', 'Things your brief keeps', NOT_CHECKED, 'Your brief has nothing under Keep.', panel('bible-brief'))];
  const things = namedThings(world);
  const known = [...(world.bible?.characters ?? []), ...(world.bible?.locations ?? [])].map((x) => x.name.toLowerCase());
  return lines.map((line, i) => {
    const id = `keep:${i}`, title = `Keep: ${line}`;
    if (keepTargets(world, line, things).size || findPlaces(world, line.replace(/^(?:keep )?/i, '')).hits.length) return row(id, title, PASSED, 'It is still in the world.', panel('bible-brief'));
    const words = line.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
    const isThing = words.some((w) => [w, w.replace(/s$/, '')].some((x) => kindDef(x) || Object.hasOwn(ALIASES, x))) || known.some((n) => line.toLowerCase().includes(n));
    return isThing ? row(id, title, PROBLEM, 'Nothing in the world has that name now. Press Undo, or change the line.', panel('bible-brief'))
      : row(id, title, NOT_CHECKED, 'No thing in the world has that name, so only you can judge this line.', panel('bible-brief'));
  });
}

function freeAssetRow(world) {
  const found = [];
  if (world.sky?.picture?.from === 'polyhaven') found.push(`sky photo ${world.sky.picture.id}`);
  for (const l of Object.values(world.layers)) for (const it of l.items) {
    if (it.origin?.from === 'polyhaven') found.push(`model ${it.origin.id}`);
    for (const t of [it.texture, it.roofTexture]) if (textureId(t)) found.push(`material ${textureId(t)}`);
  }
  const list = [...new Set(found)];
  if (!list.length) return row('free-assets', 'Free assets', PASSED, 'This world uses no free assets.', panel('assets-box'));
  return row('free-assets', 'Free assets', NOT_CHECKED, `Source: Poly Haven (${list.join(', ')}). The world file records no licence line.`, panel('assets-box'));
}

export function checkWorld(world, facts = {}) {
  const rows = [];
  const things = [...world.layers.ground.items.filter((i) => i.kind !== 'heightgrid'), ...world.layers.build.items, ...world.layers.cast.items];
  rows.push(things.length ? row('things', 'Things in the world', PASSED, `There ${things.length === 1 ? 'is 1 thing' : `are ${things.length} things`} in it.`, { route: 'templates' })
    : row('things', 'Things in the world', PROBLEM, 'The world is empty. Start from a template or add something.', { route: 'templates' }));
  const cameras = world.layers.shoot.items.filter((i) => i.kind === 'camera');
  rows.push(cameras.length ? row('camera', 'At least one camera', PASSED, `There ${cameras.length === 1 ? 'is 1 camera' : `are ${cameras.length} cameras`}.`, panel('shoot-panel'))
    : row('camera', 'At least one camera', PROBLEM, 'There is no camera yet, so nothing can be filmed.', panel('shoot-panel')));

  const fromPage = Array.isArray(facts.shots) && (facts.shots.length > 0 || cameras.length === 0);
  let shots = [];
  try { shots = (fromPage ? facts.shots : shotsFromWorld(world)).filter((s) => s.status !== 'dropped'); } catch { shots = []; }

  if (!shots.length) rows.push(row('shots', 'Check this shot', NOT_CHECKED, 'There are no shots to check yet.', panel('shoot-panel')));
  for (const s of shots) {
    const title = `Check this shot: ${s.cameraName}`;
    let bad;
    try { bad = runShotChecks({ world, shot: s, engine: s.engine, ...(facts.checkOptions?.[s.id] ?? {}) }).filter((r) => !r.ok); }
    catch (e) { rows.push(row(`shot:${s.id}`, title, NOT_CHECKED, `The checker could not run: ${e.message}`, panel('film-panel', s.id))); continue; }
    bad.sort((a, b) => Number(b.severity === 'block') - Number(a.severity === 'block'));
    rows.push(bad.length ? row(`shot:${s.id}`, title, PROBLEM, `${bad[0].message}${bad.length > 1 ? ` (${bad.length - 1} more in the Film panel.)` : ''}`, panel('film-panel', s.id))
      : row(`shot:${s.id}`, title, PASSED, 'Every rule passed.', panel('film-panel', s.id)));
  }

  if (!cameras.length || !world.layers.shoot.cuts?.length) rows.push(row('cuts', 'Check shots (the cut list)', NOT_CHECKED, 'There is no cut list yet.', panel('shoot-panel')));
  else {
    const found = checkShots(world);
    rows.push(found.length ? row('cuts', 'Check shots (the cut list)', PROBLEM, `${found[0].message}${found.length > 1 ? ` (${found.length - 1} more.)` : ''}`, panel('shoot-panel'))
      : row('cuts', 'Check shots (the cut list)', PASSED, 'Nothing to warn about.', panel('shoot-panel')));
  }

  const startTitle = 'Start pictures';
  if (!shots.length || !fromPage) rows.push(row('start-pictures', startTitle, NOT_CHECKED, shots.length ? 'This page does not know which video engine each shot uses.' : 'There are no shots yet.', panel('film-panel')));
  else {
    const need = shots.filter((s) => needsStartPicture(s.engine)), lack = facts.pictures ? need.filter((s) => !facts.pictures[s.id]) : [];
    if (!need.length) rows.push(row('start-pictures', startTitle, PASSED, 'No shot uses an engine that asks for a start picture.', panel('film-panel')));
    else if (!facts.pictures) rows.push(row('start-pictures', startTitle, NOT_CHECKED, 'This page cannot see which pictures are attached.', panel('film-panel', need[0].id)));
    else rows.push(lack.length ? row('start-pictures', startTitle, PROBLEM, `No start picture is attached for ${names(lack.map((s) => s.cameraName))}. Pictures are forgotten when the page closes.`, panel('film-panel', lack[0].id))
      : row('start-pictures', startTitle, PASSED, 'Every shot that needs a start picture has one.', panel('film-panel', need[0].id)));
  }

  if (!shots.length || !fromPage) rows.push(row('drafts', 'A draft for each shot', NOT_CHECKED, shots.length ? 'This page does not know which drafts were made.' : 'There are no shots yet.', panel('film-panel')));
  else {
    const none = shots.filter((s) => !s.takes?.length);
    rows.push(none.length ? row('drafts', 'A draft for each shot', PROBLEM, `No draft yet for ${names(none.map((s) => s.cameraName))}.`, panel('film-panel', none[0].id))
      : row('drafts', 'A draft for each shot', PASSED, 'Every shot has a draft.', panel('film-panel')));
  }

  rows.push(...keepRows(world), versionRow(world, facts.versions));

  const models = usedModels(world);
  if (!models.length) rows.push(row('models', 'Model files', PASSED, 'No imported models are placed in this world.', panel('glbimport-panel')));
  else if (!facts.modelFiles) rows.push(row('models', 'Model files', NOT_CHECKED, 'This page cannot look in this browser\'s storage.', panel('glbimport-panel')));
  else {
    const have = new Set(facts.modelFiles), lost = models.filter((m) => !have.has(m.model.hash));
    rows.push(lost.length ? row('models', 'Model files', PROBLEM, `The file is not in this browser for ${names([...new Set(lost.map((m) => m.model.name))])}.`, panel('glbimport-panel'))
      : row('models', 'Model files', PASSED, 'Every placed model has its file in this browser.', panel('glbimport-panel')));
  }

  const { sketchfab: credits, syok } = creditsBySource(world), free = freeAssetRow(world);
  const fabs = [...new Set(fabModels(world).values())];
  if (!(credits.length || syok.length || fabs.length) || free.verdict !== PASSED) rows.push(free);   // "uses no free assets" would be wrong beside Sketchfab, Community or Fab models
  if (fabs.length) rows.push(row('fab', 'Fab models', PASSED, `From Fab: ${fabs.join(', ')}. ${FAB_SENTENCE}`, panel('glbimport-panel')));
  if (credits.length) rows.push(row('sketchfab', 'Sketchfab credits', PASSED, `${PROVIDED_LINE}. Keep the credit with anything you share: ${credits.join('; ')}`, panel('glbimport-panel')));
  if (syok.length) rows.push(row('community', 'Syok Community credits', PASSED, `Keep the credit with anything you share: ${syok.join('; ')}`, panel('glbimport-panel')));

  try {
    const fake = checkLook(world, { level: facts.level ?? null });
    rows.push(fake.length ? row('look', 'Look check (free)', PROBLEM, `${fake[0].what} ${fake.length > 1 ? `(${fake.length - 1} more.)` : ''}`.trim(), panel('look-check-box'))
      : row('look', 'Look check (free)', PASSED, 'Nothing looks fake to the free check.', panel('look-check-box')));
  } catch (e) { rows.push(row('look', 'Look check (free)', NOT_CHECKED, `The Look check could not run: ${e.message}`, panel('look-check-box'))); }
  rows.push(row('ai-look', 'AI look at the pictures', NOT_CHECKED, 'This page has no AI look at your pictures, and one would cost money, so nothing was sent. The Look check above is free.', panel('look-check-box')));
  const engines = [...new Set(fromPage ? shots.map((s) => engineInfo(s.engine)?.name ?? s.engine) : [])];
  rows.push(row('service', 'Video service connected', NOT_CHECKED, `Finding out whether your key is connected needs the network${engines.length ? ` (${names(engines)})` : ''}.`, panel('film-panel')));

  return { rows, summary: summaryLine(rows), last: WATCH_LINE };
}
