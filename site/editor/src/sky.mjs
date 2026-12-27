import { checkSkyPicture } from './polyhaven-refs.mjs';
// Sky: time of day and weather to light values. Pure functions, no DOM.
// Axes: +x east, +y up, +z south (north is -z). All colours are [r,g,b] with each channel in 0..1.
export const WEATHER = ['clear', 'overcast', 'rain', 'snow', 'fog'];
export const MAX_SUN_ELEVATION_DEG = 70; // sun height at noon

// Per weather, at full amount. fogDensity: exponential-fog density per metre (0.0005 clear .. 0.03 fog).
// lightMultiplier: scales sun and ambient (1 clear .. 0.35 fog).
// Order is monotonic: fogDensity rises and lightMultiplier falls along WEATHER.
export const WEATHER_TABLE = {
  clear: { fogDensity: 0.0005, lightMultiplier: 1.0 },
  overcast: { fogDensity: 0.002, lightMultiplier: 0.7 },
  rain: { fogDensity: 0.006, lightMultiplier: 0.5 },
  snow: { fogDensity: 0.01, lightMultiplier: 0.45 },
  fog: { fogDensity: 0.03, lightMultiplier: 0.35 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const norm = (h) => ((h % 24) + 24) % 24; // any hour wraps into 0..24

// hour 0..24 (wraps). Returns { direction: unit vector toward the sun, elevationDeg: -70..70, isDay }.
// Sunrise 6h (east), noon 12h (highest, due south), sunset 18h (west), below the horizon otherwise.
export function sunPosition(hour) {
  if (!Number.isFinite(hour)) throw new Error('hour must be a number');
  const a = ((norm(hour) - 6) / 12) * Math.PI;
  const M = (MAX_SUN_ELEVATION_DEG * Math.PI) / 180;
  const direction = [Math.cos(a), Math.sin(a) * Math.sin(M), Math.sin(a) * Math.cos(M)];
  return { direction, elevationDeg: (Math.asin(direction[1]) * 180) / Math.PI, isDay: direction[1] > 0 };
}

const HORIZON = [1.0, 0.45, 0.2];
const HIGH = [1.0, 0.97, 0.9];
const AMB_NIGHT = [0.03, 0.04, 0.09];
const AMB_TWILIGHT = [0.35, 0.3, 0.4];
const AMB_DAY = [0.45, 0.55, 0.7];

// Sun colour (warm near the horizon, white overhead), sun intensity 0..1 (0 when below horizon), ambient colour.
export function sunLight(hour) {
  const { direction, elevationDeg } = sunPosition(hour);
  const up = clamp(direction[1], 0, 1);
  const intensity = clamp(Math.sin((clamp(elevationDeg, 0, 90) * Math.PI) / 180) * 1.6, 0, 1);
  const color = mix(HORIZON, HIGH, clamp(up * 3, 0, 1));
  // ambient: night below -6 deg, twilight around the horizon, day above 25 deg
  const ambient = elevationDeg <= 0
    ? mix(AMB_NIGHT, AMB_TWILIGHT, clamp((elevationDeg + 12) / 12, 0, 1) ** 2)
    : mix(AMB_TWILIGHT, AMB_DAY, clamp(elevationDeg / 25, 0, 1));
  return { direction, elevationDeg, intensity, color, ambient };
}

// amount 0..1 blends from clear (0) to the full weather (1). Both outputs are monotonic in amount.
export function weatherEffect(weather, amount = 1) {
  if (!Object.hasOwn(WEATHER_TABLE, weather)) throw new Error(`unknown weather "${weather}"`);
  const t = clamp(Number.isFinite(amount) ? amount : 1, 0, 1);
  const w = WEATHER_TABLE[weather], c = WEATHER_TABLE.clear;
  return { fogDensity: lerp(c.fogDensity, w.fogDensity, t), lightMultiplier: lerp(c.lightMultiplier, w.lightMultiplier, t) };
}

// Everything a renderer needs: sun and ambient already scaled by the weather's light multiplier.
export function skyState(hour, weather = 'clear', amount = 1) {
  const s = sunLight(hour), w = weatherEffect(weather, amount);
  const scale = (c) => c.map((v) => v * w.lightMultiplier);
  return {
    direction: s.direction, elevationDeg: s.elevationDeg,
    sunIntensity: s.intensity * w.lightMultiplier, sunColor: s.color,
    ambient: scale(s.ambient), fogDensity: w.fogDensity, lightMultiplier: w.lightMultiplier,
  };
}

export const DEFAULT_SKY = { hour: 12, weather: 'clear', amount: 1 };

// Returns an error string, or null when `sky` is a valid world.sky: { hour 0..24, weather in WEATHER, amount 0..1 }.
// Optional: wind -1..1, and picture = a sky photo from Poly Haven (src/polyhaven-refs.mjs; site/editor/sky-photo.js draws it).
export function checkSky(sky) {
  if (!sky || typeof sky !== 'object' || Array.isArray(sky)) return 'sky must be an object';
  for (const k of Object.keys(sky)) if (!['hour', 'weather', 'amount', 'wind', 'picture'].includes(k)) return `sky has unknown field "${k}"`;
  if (!Number.isFinite(sky.hour) || sky.hour < 0 || sky.hour > 24) return 'sky.hour must be a number from 0 to 24';
  if (!WEATHER.includes(sky.weather)) return `sky.weather must be one of ${WEATHER.join(', ')}`;
  if (!Number.isFinite(sky.amount) || sky.amount < 0 || sky.amount > 1) return 'sky.amount must be a number from 0 to 1';
  if (sky.wind !== undefined && !(Number.isFinite(sky.wind) && sky.wind >= -1 && sky.wind <= 1)) return 'sky.wind must be a number from -1 to 1';
  if (sky.picture !== undefined) return checkSkyPicture(sky.picture);
  return null;
}

const SKY_DAY = [0.42, 0.62, 0.92], SKY_TWILIGHT = [0.95, 0.55, 0.35], SKY_NIGHT = [0.02, 0.03, 0.08], SKY_GREY = [0.62, 0.64, 0.68];
// How far each weather pulls the sky toward grey at full amount (clear 0 .. fog 0.9).
const GREY_PULL = { clear: 0, overcast: 0.6, rain: 0.75, snow: 0.8, fog: 0.9 };
const hex = (c) => '#' + c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');

// Sky colour for a time and weather. Dark at night, orange near sunrise and sunset, blue by day, greyer in bad weather
// (grey is dimmed with the light so night stays dark). Fog uses the same colour so distant objects fade into the sky.
export function skyBackground(hour, weather = 'clear', amount = 1) {
  const { elevationDeg } = sunPosition(hour);
  const base = elevationDeg <= 0
    ? mix(SKY_NIGHT, SKY_TWILIGHT, clamp((elevationDeg + 12) / 12, 0, 1) ** 2)
    : mix(SKY_TWILIGHT, SKY_DAY, clamp(elevationDeg / 25, 0, 1));
  const bright = clamp((base[0] + base[1] + base[2]) / (SKY_DAY[0] + SKY_DAY[1] + SKY_DAY[2]), 0.04, 1);
  const pull = (GREY_PULL[weather] ?? 0) * clamp(Number.isFinite(amount) ? amount : 1, 0, 1);
  const rgb = mix(base, SKY_GREY.map((v) => v * bright), pull);
  return { rgb, hex: hex(rgb) };
}

// Everything the page needs for a world.sky (or the default): light values plus the background colour.
// `air` (from longViewAir, 1 when left out) thins the haze of clear air for a world with a long view; what the weather adds stays per metre.
export function skyView(sky = DEFAULT_SKY, air = 1) {
  const s = sky ?? DEFAULT_SKY;
  const st = skyState(s.hour, s.weather, s.amount), bg = skyBackground(s.hour, s.weather, s.amount);
  const view = { hour: s.hour, weather: s.weather, amount: s.amount, wind: s.wind ?? 0, ...st, background: bg.rgb, backgroundHex: bg.hex };
  if (!(air < 1)) return view;
  const clear = WEATHER_TABLE.clear.fogDensity;
  return { ...view, air, fogDensity: Math.max(0, st.fogDensity - clear) + clear * air };
}

// How thin the clear-air haze must be for the ground of a world: 1 (unchanged) for a ground up to WIDE_METRES across. A wider one is looked at
// whole from about one and a quarter times its own width away, where the haze of a small scene would hide most of it, so its haze thins in
// proportion to its width: about 85 parts of 100 of a thing's own colour are left at that distance.
//  - `real` (a place loaded from map data): in proportion at every width.
//  - other grounds: not below WIDE_FLOOR up to LONG_VIEW_METRES across; wider, or with more than LONG_VIEW_RELIEF metres between the lowest and
//    the highest point (a mountain), 300 over the width.
export const WIDE_METRES = 200, WIDE_AIR_METRES = 120, WIDE_FLOOR = 0.15;
export const LONG_VIEW_METRES = 2000, LONG_VIEW_RELIEF = 100, MIN_AIR = 0.02;
export function longViewAir(extentMetres, reliefMetres = 0, real = false) {
  if (!(extentMetres > WIDE_METRES) || !Number.isFinite(extentMetres)) return 1;
  const wide = clamp(WIDE_AIR_METRES / extentMetres, MIN_AIR, 1);
  if (real) return wide;
  const long = extentMetres > LONG_VIEW_METRES || reliefMetres > LONG_VIEW_RELIEF ? clamp(300 / extentMetres, MIN_AIR, 1) : 1;
  return Math.min(long, Math.max(wide, WIDE_FLOOR));
}
