// What a scene should sound like: its spoken lines and each person's voice, ambience proposed from the world, and footsteps from the way
// each person walks. Pure: no DOM, no Web Audio, no network. Times are seconds from the start of the scene.
import { spokenLines } from './actions.mjs';
import { buildCastPlan } from './editor/shoot-panel.mjs';
import { routeLength } from './routes.mjs';
import { STRIDE, MIN_RATE, MAX_RATE, phaseOf } from './animate.mjs';
import { effectItems } from './effects.mjs';
import { SHORT_SECONDS } from './soundmake.mjs';

const r2 = (v) => Math.round(v * 100) / 100;
export const sceneLength = (world) => { const d = world?.layers?.shoot?.duration; return Number.isFinite(d) && d > 0 ? d : 10; };

// ---- voices: only the free routes of soundgen.mjs; each has ONE voice per language ----
export const VOICES = Object.freeze([
  { id: 'melo-en', route: 'melo', lang: 'en', label: 'English voice (Cloudflare MeloTTS)' },
  { id: 'melo-es', route: 'melo', lang: 'es', label: 'Spanish voice (Cloudflare MeloTTS)' },
  { id: 'melo-fr', route: 'melo', lang: 'fr', label: 'French voice (Cloudflare MeloTTS)' },
  { id: 'fish-free', route: 'fish', lang: 'en', label: 'Fish Audio free voice (your own key)' },
]);
export const voiceById = (id) => VOICES.find((v) => v.id === id) ?? null;
// The voice of one person: the one kept on any of their lines, else the English one.
export function voiceOf(world, castId) {
  for (const l of spokenLines(world)) if (l.cast === castId && voiceById(l.voice)) return voiceById(l.voice);
  return VOICES[0];
}
// Every spoken line of the scene in time order, with who says it and in which voice.
export function sceneLines(world) {
  const people = new Map((world?.layers?.cast?.items ?? []).filter((m) => m.kind === 'person').map((m) => [m.id, m.name || m.id]));
  return spokenLines(world).filter((l) => people.has(l.cast)).map((l) => ({ id: l.id, cast: l.cast, who: people.get(l.cast), text: l.text.trim(), t: l.t, voice: voiceOf(world, l.cast) }));
}
// The set_sound operation that gives a person one voice (kept on each of their lines, so it is saved with the world). One Undo step.
const SOUND_FIELDS = ['id', 'kind', 'cast', 'text', 't', 'voice', 'mood', 'start', 'end', 'what'];
export function setVoiceOp(world, castId, voiceId) {
  if (!voiceById(voiceId)) throw new Error('Choose one of the listed voices.');
  const items = (world?.layers?.events?.items ?? []).filter((i) => typeof i.kind === 'string' && i.kind.startsWith('sound_'))
    .map((i) => Object.fromEntries(SOUND_FIELDS.filter((k) => i[k] !== undefined).map((k) => [k, i[k]])));
  return { op: 'set_sound', items: items.map((i) => (i.kind === 'sound_dialogue' && i.cast === castId ? { ...i, voice: voiceId } : i)) };
}

// ---- footsteps: a foot lands each time a leg is furthest forward or back, as the figure is animated (animate.mjs) ----
export function walkers(world) {
  const total = sceneLength(world);
  return buildCastPlan(world).filter((e) => e.kind === 'person' && e.route).map((e) => {
    const walk = Math.min(total, routeLength(e.route.points) / e.route.speed), rate = Math.min(MAX_RATE, Math.max(MIN_RATE, e.route.speed / STRIDE));
    const phase = phaseOf(e.id), times = [];
    for (let k = Math.ceil((phase - 0.25) * 2); ; k++) { const t = (0.25 + k / 2 - phase) / rate; if (t >= walk) break; if (t >= 0) times.push(r2(t)); }
    return { id: e.id, who: e.name, walk: r2(walk), times };
  }).filter((w) => w.times.length);
}

// ---- ambience ----
const WATER_WORDS = ['stream', 'pond', 'pier', 'boat', 'lighthouse', 'fountain'];
const INSIDE = ['bed', 'sofa', 'desk', 'counter', 'shelf'];
const ROADS = ['road', 'ribbon', 'bus_stop', 'traffic_light', 'tram_stop', 'zebra_crossing'];
const VEHICLES = ['car', 'bus_vehicle', 'lorry'];
const TREES = ['tree', 'blossom_tree', 'autumn_tree', 'jungle_tree', 'bamboo_clump'];
const WOOD_TREES = 8;                        // this many trees sound like a wood
const CAFE_WORDS = /\b(caf[eé]|coffee|restaurant|bakery|bar|barista|bartender|waiter|waitress|diner|canteen|kopitiam)\b/i;
// rooms with a counter and tables that are not cafes
const NOT_CAFE = /\b(library|librarian|court|courtroom|class|classroom|office|clinic|hospital|shop|meeting|lecture|working|reading|kitchen|waiting)\b/i;
const FOREST_WORDS = /\b(forest|woods|woodland)\b/i, JUNGLE_WORDS = /\bjungle\b/i;
const CUE_SOUND = { 'crowd murmur': 'crowd', traffic: 'city', street: 'street', wind: 'wind', rain: 'rain', 'room tone': 'room' };

// ---- effects that make a noise. Fires and fountains are beds while they last; blasts and splashes sound each time they happen. ----
export const EFFECT_SOUNDS = Object.freeze({ campfire: 'fire', torch: 'fire', explosion: 'blast', big_explosion: 'blast', splash: 'splash', fountain: 'water' });
const MAX_REPEATS = 6;
export function effectSounds(world) {
  const total = sceneLength(world), beds = new Map(), shots = [];
  for (const it of effectItems(world)) {
    const sound = EFFECT_SOUNDS[it.effect];
    if (!sound || it.start >= total) continue;
    if (sound === 'fire' || sound === 'water') {
      const was = beds.get(sound), end = it.loop ? null : r2(it.start + it.length);
      beds.set(sound, { key: `effect-${sound}`, sound, start: r2(Math.min(it.start, was?.start ?? it.start)), end: was && (was.end === null || end === null) ? null : end === null ? null : Math.max(end, was?.end ?? 0), volume: sound === 'fire' ? 0.7 : 0.5, why: `the scene has ${sound === 'fire' ? 'a fire' : 'a fountain spray'}` });
      continue;
    }
    for (let n = 0; n < MAX_REPEATS; n++) {
      const at = r2(it.start + n * it.length);
      if (at >= total || (n && !it.loop)) break;
      shots.push({ key: `effect-${it.id}-${n}`, sound, start: at, end: r2(at + SHORT_SECONDS[sound]), volume: it.effect === 'explosion' ? 0.75 : 0.9, why: sound === 'blast' ? 'something explodes then' : 'water splashes then' });
    }
  }
  return [...beds.values(), ...shots];
}

// Each proposal: { key, sound (a kind of soundreal.mjs), start, end (null = to the end), volume, why, place? (which recording suits) }.
export function ambienceFromScene(world) {
  const layers = world?.layers ?? {}, build = layers.build?.items ?? [], cast = layers.cast?.items ?? [];
  const all = [...build, ...(layers.ground?.items ?? [])], kinds = new Set(all.map((i) => i.kind));
  const has = (list) => list.find((k) => kinds.has(k));
  const count = (list) => all.filter((i) => list.includes(i.kind)).length;
  const inside = kinds.has('ceiling') || build.some((i) => typeof i.role === 'string' && i.role.startsWith('wall ')) || !!has(INSIDE);
  const words = [world?.name, ...cast.flatMap((m) => [m.name, m.role])].filter(Boolean).join(' ');
  const out = [], add = (sound, why, volume = 0.8, place) => { if (!out.some((p) => p.sound === sound)) out.push({ key: `scene-${sound}`, sound, start: 0, end: null, volume, why, ...(place ? { place } : {}) }); };
  // what the person wrote comes first, with its own times
  for (const c of (layers.events?.items ?? []).filter((i) => i.kind === 'sound_ambience')) {
    const sound = CUE_SOUND[c.what]; if (sound) out.push({ key: `cue-${c.id}`, sound, start: c.start, end: c.end, volume: 0.8, why: `your sound cue "${c.what}"` });
  }
  const sky = world?.sky, strength = Number.isFinite(sky?.amount) ? sky.amount : 1;
  const jungle = !inside && (kinds.has('jungle_tree') || JUNGLE_WORDS.test(words)), wood = !inside && (jungle || count(TREES) >= WOOD_TREES || FOREST_WORDS.test(words));
  const road = has(ROADS), vehicle = has(VEHICLES) ?? (cast.some((m) => m.kind === 'vehicle') ? 'vehicle' : null);
  const raining = sky?.weather === 'rain' && strength > 0;
  if (raining) add('rain', inside ? 'the weather is rain, heard from inside' : 'the weather is rain', inside ? 0.35 : Math.max(0.3, strength), inside ? 'window' : wood ? 'leaves' : road ? 'street' : undefined);
  const windPlace = Math.abs(sky?.wind ?? 0) >= 0.75 ? 'gale' : wood ? 'trees' : undefined;
  if (inside) {
    if (CAFE_WORDS.test(words) || (kinds.has('counter') && count(['table']) >= 2 && count(['chair']) >= 4 && !NOT_CAFE.test(words))) add('cafe', 'the scene looks like a cafe inside', 0.6);
    else add('room', 'the scene has an inside room', 0.8);
  } else {
    if (['snow', 'fog', 'overcast'].includes(sky?.weather)) add('wind', `the weather is ${sky.weather}`, 0.5, windPlace);
    const sea = kinds.has('sea_water') || all.some((i) => i.kind === 'pond' && (i.params?.radius ?? 5) >= 15) || !!has(['pier', 'lighthouse']);
    const water = has(WATER_WORDS);
    if (sea) add('waves', 'the scene has a large stretch of water');
    else if (water) add('brook', `the scene has a ${water}`, 0.6);
    if (road && vehicle) add('street', 'the scene has a road with vehicles', 0.6);
    else if (road || vehicle) add('city', `the scene has a ${road === 'ribbon' ? 'road' : (road ?? vehicle).replace(/_/g, ' ')}`, 0.6);
    // living things: not while rain or snow falls
    const quiet = raining || (sky?.weather === 'snow' && strength > 0), night = Number.isFinite(sky?.hour) && (sky.hour >= 19 || sky.hour < 6);
    if (!quiet && jungle && night) add('jungle', 'it is night in a jungle', 0.6);
    else if (!quiet && night) add('night', 'it is night, outdoors', 0.5);
    else if (!quiet && wood) add('forest', 'the scene has many trees', 0.6);
    if (!out.length) add('wind', 'the scene is in the open air', 0.35, windPlace);
  }
  if (cast.some((m) => m.kind === 'crowd')) add('crowd', 'the scene has a crowd', 0.7);
  return [...out, ...effectSounds(world)];
}
