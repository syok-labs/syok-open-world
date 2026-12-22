import test from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, sunLight, weatherEffect, skyState, WEATHER, MAX_SUN_ELEVATION_DEG } from '../src/sky.mjs';

const len = (v) => Math.hypot(...v);
test('sun direction is a unit vector at every hour', () => {
  for (let h = 0; h <= 24; h += 0.25) assert.ok(Math.abs(len(sunPosition(h).direction) - 1) < 1e-9);
});
test('noon is the highest point of the day', () => {
  const noon = sunPosition(12).elevationDeg;
  assert.ok(Math.abs(noon - MAX_SUN_ELEVATION_DEG) < 1e-6);
  for (let h = 0; h < 24; h += 0.25) if (h !== 12) assert.ok(sunPosition(h).elevationDeg < noon, `hour ${h}`);
});
test('midnight is below the horizon and noon above', () => {
  assert.ok(sunPosition(0).elevationDeg < 0 && !sunPosition(0).isDay);
  assert.ok(sunPosition(24).elevationDeg < 0);
  assert.ok(sunPosition(12).isDay);
  assert.ok(Math.abs(sunPosition(6).elevationDeg) < 1e-6 && Math.abs(sunPosition(18).elevationDeg) < 1e-6);
});
test('sun rises in the east and sets in the west; wraps past 24', () => {
  assert.ok(sunPosition(6).direction[0] > 0.99);
  assert.ok(sunPosition(18).direction[0] < -0.99);
  assert.deepEqual(sunPosition(36).direction.map((v) => +v.toFixed(9)), sunPosition(12).direction.map((v) => +v.toFixed(9)));
  assert.throws(() => sunPosition(NaN));
});
test('elevation rises from 6h to 12h and falls from 12h to 18h', () => {
  for (let h = 6; h < 12; h += 0.5) assert.ok(sunPosition(h + 0.5).elevationDeg > sunPosition(h).elevationDeg);
  for (let h = 12; h < 18; h += 0.5) assert.ok(sunPosition(h + 0.5).elevationDeg < sunPosition(h).elevationDeg);
});
test('mirror symmetry around noon', () => {
  for (const d of [1, 3, 5.5]) assert.ok(Math.abs(sunPosition(12 - d).elevationDeg - sunPosition(12 + d).elevationDeg) < 1e-9);
});
test('light: dark at night, bright at noon, warmer at the horizon, all channels in 0..1', () => {
  assert.equal(sunLight(0).intensity, 0);
  assert.equal(sunLight(12).intensity, 1);
  const lowSun = sunLight(7).color, noon = sunLight(12).color;
  assert.ok(lowSun[2] < noon[2] && lowSun[0] >= lowSun[2]);
  for (let h = 0; h <= 24; h += 0.5) {
    const s = sunLight(h);
    for (const c of [...s.color, ...s.ambient]) assert.ok(c >= 0 && c <= 1);
    assert.ok(s.intensity >= 0 && s.intensity <= 1);
  }
  const amb = (h) => sunLight(h).ambient.reduce((a, b) => a + b);
  assert.ok(amb(0) < amb(12));
});
test('weather: fog density rises and light falls along the documented order', () => {
  assert.deepEqual(WEATHER, ['clear', 'overcast', 'rain', 'snow', 'fog']);
  for (let i = 1; i < WEATHER.length; i++) {
    const a = weatherEffect(WEATHER[i - 1]), b = weatherEffect(WEATHER[i]);
    assert.ok(b.fogDensity > a.fogDensity, WEATHER[i]);
    assert.ok(b.lightMultiplier < a.lightMultiplier, WEATHER[i]);
  }
  assert.deepEqual(weatherEffect('clear'), { fogDensity: 0.0005, lightMultiplier: 1 });
});
test('weather amount is monotonic and clamped; unknown weather refused', () => {
  for (const w of WEATHER.slice(1)) {
    let prev = weatherEffect(w, 0);
    for (let t = 0.1; t <= 1.0001; t += 0.1) {
      const cur = weatherEffect(w, t);
      assert.ok(cur.fogDensity > prev.fogDensity && cur.lightMultiplier < prev.lightMultiplier);
      prev = cur;
    }
  }
  assert.deepEqual(weatherEffect('fog', 5), weatherEffect('fog', 1));
  assert.deepEqual(weatherEffect('fog', -3), weatherEffect('clear'));
  assert.throws(() => weatherEffect('hail'));
});
test('skyState: deterministic, weather dims light, never above clear', () => {
  assert.deepEqual(skyState(15, 'rain'), skyState(15, 'rain'));
  const c = skyState(12, 'clear'), f = skyState(12, 'fog');
  assert.ok(f.sunIntensity < c.sunIntensity && f.fogDensity > c.fogDensity);
  assert.ok(f.ambient.every((v, i) => v < c.ambient[i]));
  assert.equal(skyState(0, 'clear').sunIntensity, 0);
});
