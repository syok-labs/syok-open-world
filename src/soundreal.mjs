// Real sounds: which recording stands for each kind of sound, the extra kinds that only exist as recordings, and the made stand-in used
// when a recording cannot be read. Pure: no DOM, no Web Audio, no network. The files are site/editor/sounds/*.mp3, listed with their
// credits in sounds.json there; site/editor/soundmake-render.js plays them.
import { soundRecipe, SOUNDS, SHORT_SECONDS, SURFACES } from './soundmake.mjs';

export const GROUND_WORDS = Object.freeze({
  pavement: 'pavement', wood: 'wooden boards', grass: 'grass', gravel: 'gravel', sand: 'sand or mud', snow: 'snow',
  tile: 'tiles', heels: 'a hard floor in high heels', leaves: 'dry leaves', puddle: 'puddles',
});
const STEPS = Object.freeze({
  pavement: 'step-concrete', wood: 'step-floorboard', grass: 'step-lawn', gravel: 'step-gravel', sand: 'step-sand', snow: 'step-snow',
  tile: 'step-tile', heels: 'step-heels', leaves: 'step-leaves', puddle: 'step-puddle',
});

// kind: [plain name, group, recordings (the variation number picks one), recordings for one setting, made stand-in, peak]
const bed = 0.25, one = 0.5;
const KINDS = {
  rain: ['Rain', 'Weather', ['rain-leaves', 'rain-street'], { leaves: 'rain-leaves', street: 'rain-street', window: 'rain-window', umbrella: 'rain-umbrella' }],
  wind: ['Wind', 'Weather', ['wind-open'], { trees: 'wind-trees', gale: 'wind-gale' }],
  thunder: ['Thunder', 'Weather', ['thunder'], {}, 'blast', one],
  waves: ['Sea waves', 'Nature', ['waves-sand', 'waves-pebbles', 'waves-rocks']],
  water: ['Water lapping', 'Nature', ['stream']],
  brook: ['Brook', 'Nature', ['stream'], {}, 'water', bed],
  river: ['River', 'Nature', ['river'], {}, 'water', bed],
  fire: ['Crackling fire', 'Nature', ['fire', 'fire-large'], { large: 'fire-large' }],
  night: ['Night insects', 'Nature', ['night'], {}, 'wind', bed],
  forest: ['Forest in the morning', 'Nature', ['forest'], {}, 'wind', bed],
  jungle: ['Jungle at night', 'Nature', ['jungle'], {}, 'wind', bed],
  splash: ['Splash', 'Nature', ['splash']],
  dog: ['Dog barking', 'Nature', ['dog'], {}, null, one],
  cat: ['Cat', 'Nature', ['cat'], {}, null, one],
  bird: ['Bird', 'Nature', ['bird'], {}, null, one],
  crow: ['Crow', 'Nature', ['crow'], {}, null, one],
  cow: ['Cow', 'Nature', ['cow'], {}, null, one],
  rooster: ['Rooster', 'Nature', ['rooster'], {}, null, one],
  room: ['Quiet room', 'Places', ['room']],
  cafe: ['Cafe', 'Places', ['cafe'], {}, 'crowd', bed],
  street: ['Street', 'Places', ['street'], {}, 'city', bed],
  city: ['City hum, far away', 'Places', ['city-far']],
  workshop: ['Workshop', 'Places', ['workshop'], {}, 'room', bed],
  crowd: ['Crowd murmur', 'People', ['cafe']],
  applause: ['Applause', 'People', ['applause'], {}, null, one],
  cheer: ['Cheering', 'People', ['cheer'], {}, null, one],
  car_pass: ['Car passing', 'Vehicles', ['car-pass'], {}, null, one],
  car_door: ['Car door', 'Vehicles', ['car-door'], {}, 'door', one],
  car_start: ['Car starting', 'Vehicles', ['car-start'], {}, null, one],
  car_horn: ['Car horn', 'Vehicles', ['car-horn'], {}, null, one],
  motorcycle: ['Motorcycle', 'Vehicles', ['motorcycle'], {}, null, one],
  bicycle_bell: ['Bicycle bell', 'Vehicles', ['bicycle-bell'], {}, null, one],
  train: ['Train', 'Vehicles', ['train'], {}, null, one],
  siren: ['Siren', 'Vehicles', ['siren'], {}, null, one],
  jet: ['Jet plane', 'Vehicles', ['jet'], {}, null, one],
  door: ['Door', 'Things', ['door-shut', 'door-open', 'door-slam']],
  creak: ['Creaking door', 'Things', ['door-creak'], {}, 'door', one],
  knock: ['Knock on a door', 'Things', ['door-knock'], {}, 'door', one],
  doorbell: ['Doorbell', 'Things', ['doorbell'], {}, null, one],
  window: ['Window', 'Things', ['window-open'], {}, 'door', one],
  glass: ['Glasses clinking', 'Things', ['glass-cheers'], {}, null, one],
  glass_break: ['Breaking glass', 'Things', ['glass-break'], {}, null, one],
  plates: ['Plates', 'Things', ['plate'], {}, null, one],
  cutlery: ['Cutlery', 'Things', ['cutlery'], {}, null, one],
  coffee_machine: ['Coffee machine', 'Things', ['coffee-machine'], {}, null, one],
  pour: ['Pouring a drink', 'Things', ['drink-pour'], {}, null, one],
  phone: ['Phone ringing', 'Things', ['phone-ring'], {}, null, one],
  blast: ['Explosion', 'Things', ['explosion']],
  whoosh: ['Whoosh', 'Things', ['whoosh', 'whoosh-fast']],
  footsteps: ['Footsteps', 'Steps', Object.values(STEPS)],
};
export const GROUPS = Object.freeze(['Weather', 'Nature', 'Places', 'People', 'Vehicles', 'Things', 'Steps']);
export const ALL_SOUNDS = Object.freeze(Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v[0]])));
export const groupOf = (kind) => KINDS[kind]?.[1];
// Sounds that carry on for as long as they are wanted; every other kind happens once.
const LASTING = new Set(['rain', 'wind', 'waves', 'water', 'brook', 'river', 'fire', 'night', 'forest', 'jungle', 'room', 'cafe', 'street', 'city', 'workshop', 'crowd']);
export const lasts = (kind) => LASTING.has(kind);

// Every recording a kind can use.
export function recordingsOf(kind) {
  const k = KINDS[kind];
  return k ? [...new Set([...k[2], ...Object.values(k[3] ?? {})])] : [];
}
// The one recording for these settings. surface is for footsteps, place for rain, wind and fire; the variation number picks otherwise.
export function recordingFor(kind, { seed = 1, surface = 'pavement', place } = {}) {
  const k = KINDS[kind];
  if (!k) throw new Error(`There is no sound called "${kind}".`);
  if (kind === 'footsteps') {
    if (!SURFACES.includes(surface)) throw new Error(`The ground must be one of ${SURFACES.join(', ')}.`);
    return STEPS[surface];
  }
  if (place && k[3] && Object.hasOwn(k[3], place)) return k[3][place];
  const list = k[2], n = list.length;
  return list[(((seed - 1) % n) + n) % n];
}

// The plan of one sound: its length, its loudest point, and what to make if the recording cannot be read (standIn is false when the
// computer has nothing like it). natural means no length was asked for, so a once-only sound lasts as long as its recording.
export function recipeFor(kind, opts = {}) {
  const k = KINDS[kind];
  if (!k) throw new Error(`There is no sound called "${kind}".`);
  const { seconds, seed = 1 } = opts, natural = seconds === undefined && !lasts(kind) && kind !== 'footsteps';
  const made = Object.hasOwn(SOUNDS, kind) ? kind : k[4];
  if (made) {
    const r = soundRecipe(made, { ...opts, seconds: seconds ?? SHORT_SECONDS[made] ?? (lasts(kind) ? 10 : 3), seed });
    return { ...r, kind, peak: k[5] ?? r.peak, natural, standIn: true };
  }
  return { kind, seconds: seconds ?? 3, seed, peak: k[5], beds: [], hits: [], tones: [], natural, standIn: false };
}
