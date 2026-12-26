// Where the picture passes of the Look are listed: one import line per module, which calls registerPass (from ./finish.js) when it loads.
// finish.js imports this once. When two changes add a line here, keep both.
// Order numbers: ambient occlusion 20, sun rays 30, depth of field 40, glow 50, film colours 60, output 100.
import './finish-film.js';
import './finish-light.js';
