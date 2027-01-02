// A private copy of plain data (what JSON can hold: a world, an item). The same result as structuredClone for such data, about ten times quicker. After
// every change some thirty panels each ask for a copy of the world; with a loaded town of 700 buildings structuredClone took most of each edit's time.
export function copyPlain(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    const n = v.length;
    let i = 0;
    while (i < n && (typeof v[i] !== 'object' || v[i] === null)) i++;
    if (i === n) return v.slice();   // a list of numbers or words
    const out = new Array(n);
    for (i = 0; i < n; i++) out[i] = copyPlain(v[i]);
    return out;
  }
  const out = {};
  for (const k of Object.keys(v)) {
    if (k === '__proto__') Object.defineProperty(out, k, { value: copyPlain(v[k]), enumerable: true, configurable: true, writable: true });
    else out[k] = copyPlain(v[k]);
  }
  return out;
}
