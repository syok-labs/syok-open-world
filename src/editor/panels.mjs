// Logic behind the Terrain and Sky panels. Pure: no DOM, no three.js. site/editor/panels.js draws it.
import { TOOLS, MATERIALS, STRENGTH_MAX, sampleHeight } from '../terrain.mjs';
import { WEATHER } from '../sky.mjs';

export { TOOLS, MATERIALS, WEATHER };
export const TERRAIN_SIZES = [17, 33, 65, 129]; // vertices per side offered by the panel
export const TERRAIN_CELL = 2;                   // metres between vertices
export const RADIUS_RANGE = [1, 20];             // metres
export const STRENGTH_RANGE = [0.1, 1];          // panel slider; raise/lower multiply it by RAISE_PER_STRENGTH metres per dab
export const RAISE_PER_STRENGTH = 0.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The terrain_brush fields for one dab of the chosen tool. Strength is the panel value (0.1..1).
export function dabFor({ tool, radius, strength, material }, x, z, extra = {}) {
  if (!TOOLS.includes(tool)) throw new Error(`unknown tool "${tool}"`);
  const r = clamp(radius, ...RADIUS_RANGE), s = clamp(strength, ...STRENGTH_RANGE);
  const d = { tool, x, z, radius: r, strength: tool === 'raise' || tool === 'lower' ? Math.min(STRENGTH_MAX, s * RAISE_PER_STRENGTH) : s, ...extra };
  if (tool === 'paint') d.material = material;
  return d;
}

// Distance the pointer must travel before the next dab, so a stroke does not depend on how many mouse events arrive.
export const strokeSpacing = (radius) => clamp(radius, ...RADIUS_RANGE) * 0.25;

// One brush stroke on an editor app: start(x,z) at pointer down, move(x,z) while dragging, end() at pointer up.
// All dabs join one undo step. Flatten uses the height under the first dab as its target for the whole stroke.
export function createStroke(app, opts) {
  let last = null, active = false, dabs = 0;
  const dab = (x, z) => {
    const extra = {};
    if (opts.tool === 'flatten') extra.height = flattenTarget;
    const r = app.brush(dabFor(opts, x, z, extra));
    if (r.ok) { last = [x, z]; dabs++; }
    return r;
  };
  let flattenTarget = 0;
  return {
    start(x, z) {
      if (active) return { ok: false, message: 'A stroke is already running.' };
      let t = app.terrain();
      if (!t && !opts.make) return { ok: false, message: 'Make terrain first.' };
      app.beginGroup();
      if (!t) { opts.make(); t = app.terrain(); }   // a world with no ground gets one inside the same Undo step
      if (!t) { app.endGroup(); return { ok: false, message: 'The ground could not be made.' }; }
      flattenTarget = Math.round(sampleHeight(t, x, z) * 1e6) / 1e6;
      active = true;
      const r = dab(x, z);
      if (!r.ok) { active = false; app.endGroup(); }
      return r;
    },
    move(x, z) {
      if (!active) return { ok: false, message: 'No stroke.' };
      if (Math.hypot(x - last[0], z - last[1]) < strokeSpacing(opts.radius)) return { ok: true, message: 'Skipped.' };
      return dab(x, z);
    },
    end() { if (active) { active = false; app.endGroup(); } return dabs; },
    dabs: () => dabs,
  };
}

// "6:30" style label for an hour 0..24.
export function hourLabel(hour) {
  const total = Math.round(clamp(hour, 0, 24) * 60), h = Math.floor(total / 60) % 24, m = total % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

export function terrainSummary(info) {
  if (!info) return 'No terrain yet. Pick a size and press Make flat terrain.';
  const f = (v) => (Math.round(v * 100) / 100).toFixed(2);
  return `Terrain ${info.size} x ${info.size} points, ${info.extent} m across. Highest ${f(info.max)} m, lowest ${f(info.min)} m.`;
}
