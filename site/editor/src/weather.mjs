// Weather you can see: particle numbers, the words for the Film prompt, and a small reader for weather sentences. Pure functions, no DOM.
// World axes: +x east, +y up, +z south. sky.wind is -1..1: how hard the wind blows toward the east (+x) or west.

export const RAIN_MAX = 6000, SNOW_MAX = 4000;
export const BOX = [60, 30, 60];          // metres of air around the camera that holds the particles
export const RAIN_SPEED = 14, SNOW_SPEED = 1.1, WIND_SPEED = 6;   // metres per second

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const windOf = (sky) => clamp(Number.isFinite(sky?.wind) ? sky.wind : 0, -1, 1);
export const amountOf = (sky) => clamp(Number.isFinite(sky?.amount) ? sky.amount : 1, 0, 1);
export const fallsFrom = (sky) => ((sky?.weather === 'rain' || sky?.weather === 'snow') && amountOf(sky) > 0 ? sky.weather : null);

// How many drops or flakes to draw. 0 when nothing falls.
export function particleCount(sky) {
  const w = fallsFrom(sky);
  if (!w) return 0;
  return Math.max(1, Math.round((w === 'rain' ? RAIN_MAX : SNOW_MAX) * amountOf(sky)));
}

// Fixed pseudo-random numbers (mulberry32): the same seed always gives the same list.
export function seeds(count, seed = 1, per = 4) {
  const out = new Float32Array(count * per);
  let a = seed >>> 0;
  for (let i = 0; i < out.length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return out;
}

// How far one can roughly see in fog (metres): where the haze hides 95% of an object.
export const seeingDistance = (fogDensity) => Math.round(Math.sqrt(3) / fogDensity);

// The sentence added to the Film prompt so the video model draws the same weather. '' on a clear day.
export function weatherWords(sky) {
  const a = amountOf(sky), w = sky?.weather;
  if (!w || w === 'clear' || a === 0) return '';
  const level = a < 0.45 ? 0 : a < 0.85 ? 1 : 2;
  const text = {
    rain: ['Light rain is falling and the ground is damp.', 'Rain is falling and the ground is wet.', 'Heavy rain is pouring down and the ground is soaked.'][level],
    snow: ['Light snow is falling.', 'Snow is falling and dusting the ground.', 'Heavy snow is falling and the ground is white.'][level],
    fog: ['A light mist hangs in the air.', 'Fog softens everything in the distance.', 'Thick fog hides the distance.'][level],
    overcast: 'The sky is overcast.',
  }[w];
  if (!text) return '';
  const wind = windOf(sky);
  return (w === 'rain' || w === 'snow') && Math.abs(wind) >= 0.25 ? `${text} A ${Math.abs(wind) >= 0.75 ? 'strong ' : ''}wind drives it sideways.` : text;
}

// ---- words ----
const LIGHT = 'light|gentle|soft|a little|a bit of|slight';
const HEAVY = 'heavy|hard|harder|heavily|thick|lots of|a lot of|strong';
const LEAD = /^(?:(?:please|can you|could you|now)\s+)*(?:(?:make|let|set|add|start|turn on|put|have|i want|give me)\s+(?:(?:it|the weather|the sky)\s+(?:to\s+)?)?)?/;
const STOP = /^(?:(?:please\s+)?(?:stop|end|remove|turn off|no more|clear)\s+(?:the\s+)?(?:rain|raining|snow|snowing|fog|mist|weather|sky)|(?:make it |make the sky |make the weather )?(?:clear|sunny)(?: (?:sky|weather|day))?|clear (?:up )?the (?:sky|weather))$/;

// Reads a whole sentence that is only about weather: "make it rain hard", "light snow", "stop the rain".
// Returns { weather, amount?, wind? } or null (the sentence is about something else, or about more than weather).
export function weatherIntent(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 120) return null;
  let s = sentence.toLowerCase().replace(/[.!]+$/g, '').replace(/\s+/g, ' ').trim();
  if (STOP.test(s)) return { weather: 'clear', amount: 1, wind: 0 };
  let wind;
  const side = /\s*(?:,\s*)?(?:with |in )?(?:a |the )?(strong |light )?(?:wind(?:y)?)(?: (?:from|to|towards) the (left|right|east|west))?$/.exec(s);
  if (side) {
    const size = side[1] === 'strong ' ? 0.9 : side[1] === 'light ' ? 0.25 : 0.5;
    // "from the left" and "to the east" both blow toward +x
    const toward = /(?:to|towards) the (?:left|west)|from the (?:right|east)/.test(side[0]) ? -1 : 1;
    wind = size * toward;
    s = s.slice(0, side.index).replace(/\s+and$/, '').trim();
  }
  s = s.replace(LEAD, '').replace(/\s+(?:please|now|outside|in the scene|falling)$/g, '').replace(/^(?:a|an|some|the)\s+(?!bit|little|lot)/, '');
  const m = new RegExp(`^(?:(${LIGHT}|${HEAVY})\\s+)?(rain|raining|rainy|drizzle|drizzling|downpour|pouring|snow|snowing|snowy|blizzard|snowstorm|rainstorm|fog|foggy|mist|misty|overcast|cloudy)(?:\\s+(?:(very )?(${LIGHT}|${HEAVY}|lightly|gently|softly)))?(?:\\s+(?:weather|day|sky))?$`).exec(s);
  if (!m) return null;
  const word = m[2], mod = m[1] ?? m[4];
  const weather = /rain|drizzl|downpour|pouring/.test(word) ? 'rain' : /snow|blizzard/.test(word) ? 'snow' : /fog|mist/.test(word) ? 'fog' : 'overcast';
  let amount = /^drizzl/.test(word) ? 0.2 : /downpour|pouring|blizzard|snowstorm|rainstorm/.test(word) ? 1 : /mist/.test(word) ? 0.35 : 0.6;
  if (mod) amount = new RegExp(`^(?:${LIGHT}|lightly|gently|softly)$`).test(mod) ? 0.3 : 1;
  if (/blizzard|storm/.test(word) && wind === undefined) wind = 0.8;
  return { weather, amount, ...(wind === undefined ? {} : { wind }) };
}
