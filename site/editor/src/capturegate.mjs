// Capture gate (Phase 6, first browser-side step): looks at a list of photo/frame facts BEFORE any paid GPU run and says, in plain
// words, whether the capture is worth sending. Pure: no DOM, no network, no dependencies. It never throws and never reads pixels:
// something else (a later browser step) measures blur, people and overlap and hands the numbers in.
// Input:  { frames: [ { name?, width, height, blur?, overlap?, people? } ], source?: 'photos' | 'video' }
//   width, height  pixels (positive integers)
//   blur           sharpness score, HIGHER = sharper (variance of the Laplacian is the usual one); omit if not measured
//   overlap        0..1, how much this frame shares with its nearest neighbour in the sequence; omit if not measured
//   people         true when a person (face or body) was found in the frame
// Output: { ok, problems: [{ code, severity: 'stop' | 'warn', message }], advice: [string], stats }
//   ok is true only when there is no 'stop' problem. 'warn' items are shown but do not block.
// All limits below are STARTING VALUES taken from common capture advice, not measured on this project's own trials.
export const MIN_FRAMES = 30;            // fewer than this rarely rebuilds a whole place
export const GOOD_FRAMES = 80;           // from here on the count is comfortable
export const MAX_FRAMES = 2000;          // beyond this only the first MAX_FRAMES are looked at (and a warning is given)
export const MIN_SHORT_SIDE = 720;       // pixels on the shorter side
export const BLUR_MIN = 100;             // below this a frame counts as blurry (variance-of-Laplacian scale)
export const MAX_BLURRY_SHARE = 0.25;    // more than 25% blurry frames stops the run
export const OVERLAP_MIN = 0.5;          // a frame sharing under half with its neighbour is a gap
export const OVERLAP_GOOD = 0.6;         // average overlap below this earns a warning
export const MAX_GAP_SHARE = 0.2;        // more than 20% of measured frames being gaps stops the run
export const MAX_PEOPLE_SHARE = 0.3;     // more than 30% of frames with people stops the run (passers-by blur the result)
export const MAX_MIXED_SIZE_SHARE = 0.2; // more than 20% of frames of a different size than the most common size warns
const MAX_LIST = 5;                      // how many example names a message lists

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (x) => `${Math.round(x * 100)}%`;
const label = (f, i) => (f && typeof f.name === 'string' && f.name ? f.name.slice(0, 60) : `frame ${i + 1}`);
const list = (names) => names.slice(0, MAX_LIST).join(', ') + (names.length > MAX_LIST ? `, and ${names.length - MAX_LIST} more` : '');

export function checkCapture(input) {
  const problems = [];
  const advice = [];
  const add = (code, severity, message, tip) => { problems.push({ code, severity, message }); if (tip && !advice.includes(tip)) advice.push(tip); };
  const stats = { frames: 0, used: 0, blurry: 0, gaps: 0, withPeople: 0, meanOverlap: null };
  try {
    if (!input || typeof input !== 'object' || !Array.isArray(input.frames)) {
      add('no_input', 'stop', 'No list of photos or frames was given.', 'Pick the photos or the video first, then run the check.');
      return { ok: false, problems, advice, stats };
    }
    const all = input.frames;
    stats.frames = all.length;
    if (all.length > MAX_FRAMES) add('too_many', 'warn', `${all.length} frames were given; only the first ${MAX_FRAMES} were checked.`, 'Let the frame picker keep the sharpest, best-spread frames before sending.');
    const frames = all.slice(0, MAX_FRAMES);
    stats.used = frames.length;
    const names = frames.map(label);

    // 1. Usable entries: size must be real numbers.
    const bad = [];
    frames.forEach((f, i) => { if (!f || typeof f !== 'object' || !Number.isInteger(f.width) || !Number.isInteger(f.height) || f.width <= 0 || f.height <= 0) bad.push(names[i]); });
    if (bad.length) add('bad_entries', 'stop', `${bad.length} entries have no readable width and height (${list(bad)}).`, 'Remove files that are not pictures, then check again.');
    const ok = frames.map((f, i) => ({ f, n: names[i] })).filter(({ f }) => f && typeof f === 'object' && Number.isInteger(f.width) && Number.isInteger(f.height) && f.width > 0 && f.height > 0);

    // 2. Count.
    const count = ok.length;
    if (count < MIN_FRAMES) add('too_few', 'stop', `Only ${count} usable pictures; at least ${MIN_FRAMES} are needed to rebuild a place.`, `Walk slowly around the place and take at least ${GOOD_FRAMES} pictures (or film a slow video and let the frame picker choose).`);
    else if (count < GOOD_FRAMES) add('few', 'warn', `${count} pictures will work for a small place, but ${GOOD_FRAMES} or more is safer.`, 'Add pictures from the sides and from different heights.');

    // 3. Resolution.
    const small = ok.filter(({ f }) => Math.min(f.width, f.height) < MIN_SHORT_SIDE).map(({ n }) => n);
    if (small.length) {
      const share = count ? small.length / count : 1;
      add('low_resolution', share > 0.5 ? 'stop' : 'warn', `${small.length} pictures are smaller than ${MIN_SHORT_SIDE} pixels on the short side (${list(small)}).`, 'Shoot at the phone\'s normal camera setting, not a reduced size, and do not use pictures saved from chat apps.');
    }
    const sizes = new Map();
    for (const { f } of ok) { const k = `${f.width}x${f.height}`; sizes.set(k, (sizes.get(k) || 0) + 1); }
    if (sizes.size > 1) {
      const top = Math.max(...sizes.values());
      const odd = (count - top) / count;
      if (odd > MAX_MIXED_SIZE_SHARE) add('mixed_sizes', 'warn', `${pct(odd)} of the pictures have a different size from the most common one.`, 'Use one camera and one setting for the whole capture.');
    }

    // 4. Blur (only frames that carry a score).
    const withBlur = ok.filter(({ f }) => isNum(f.blur));
    if (withBlur.length === 0) add('blur_unmeasured', 'warn', 'Sharpness was not measured, so blurry pictures could not be found.', 'Run the blur check before sending.');
    else {
      const blurry = withBlur.filter(({ f }) => f.blur < BLUR_MIN);
      stats.blurry = blurry.length;
      const share = blurry.length / withBlur.length;
      if (share > MAX_BLURRY_SHARE) add('blurry', 'stop', `${blurry.length} of ${withBlur.length} pictures (${pct(share)}) are blurry (${list(blurry.map(({ n }) => n))}).`, 'Move slower, keep the phone steady, and shoot in good light. Delete the blurry pictures or let the frame picker drop them.');
      else if (blurry.length) add('some_blurry', 'warn', `${blurry.length} blurry pictures found (${list(blurry.map(({ n }) => n))}).`, 'Delete the blurry pictures before sending.');
    }

    // 5. People.
    const withPeople = ok.filter(({ f }) => f.people === true);
    stats.withPeople = withPeople.length;
    if (count && withPeople.length / count > MAX_PEOPLE_SHARE) add('people', 'stop', `People appear in ${withPeople.length} of ${count} pictures (${pct(withPeople.length / count)}).`, 'Shoot when the place is quiet. Passers-by smear into ghosts in the finished place and may raise privacy questions.');
    else if (withPeople.length) add('some_people', 'warn', `People appear in ${withPeople.length} pictures (${list(withPeople.map(({ n }) => n))}).`, 'Cover or delete the pictures with people; do not publish a captured place that shows identifiable faces.');

    // 6. Overlap (only frames that carry an estimate).
    const withOv = ok.filter(({ f }) => isNum(f.overlap) && f.overlap >= 0 && f.overlap <= 1);
    const badOv = ok.filter(({ f }) => f.overlap !== undefined && !(isNum(f.overlap) && f.overlap >= 0 && f.overlap <= 1));
    if (badOv.length) add('bad_overlap', 'warn', `${badOv.length} overlap values are not numbers between 0 and 1 and were ignored.`);
    if (withOv.length === 0) add('overlap_unmeasured', 'warn', 'Overlap between pictures was not measured, so gaps could not be found.', 'Run the overlap check (it runs as the first short step of the rented job).');
    else {
      const gaps = withOv.filter(({ f }) => f.overlap < OVERLAP_MIN);
      stats.gaps = gaps.length;
      const mean = withOv.reduce((s, { f }) => s + f.overlap, 0) / withOv.length;
      stats.meanOverlap = Math.round(mean * 1000) / 1000;
      if (gaps.length / withOv.length > MAX_GAP_SHARE) add('gaps', 'stop', `${gaps.length} of ${withOv.length} pictures (${pct(gaps.length / withOv.length)}) share less than half their view with a neighbour (${list(gaps.map(({ n }) => n))}).`, 'Take a step, not a leap, between pictures: each new picture should still show more than half of the previous one.');
      else if (mean < OVERLAP_GOOD) add('low_overlap', 'warn', `Average overlap is ${pct(mean)}; ${pct(OVERLAP_GOOD)} or more is safer.`, 'Take pictures closer together.');
    }
  } catch (e) {
    add('internal', 'stop', 'The check could not read this list. No money was spent.', 'Try again with a fresh list of pictures.');
  }
  return { ok: !problems.some((p) => p.severity === 'stop'), problems, advice, stats };
}

// One plain sentence for a button or banner.
export function summarise(result) {
  if (!result || !Array.isArray(result.problems)) return 'No result.';
  const stops = result.problems.filter((p) => p.severity === 'stop').length;
  const warns = result.problems.length - stops;
  if (result.ok && !warns) return 'Looks good: ready to send.';
  if (result.ok) return `Can go ahead, with ${warns} thing${warns === 1 ? '' : 's'} to look at.`;
  return `Not ready: ${stops} problem${stops === 1 ? '' : 's'} to fix first.`;
}
