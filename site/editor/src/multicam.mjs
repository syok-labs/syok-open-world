// Scene Builder package P3 (multicam): side by side camera views, keys 1 to 9 and the automatic cut. Pure: no DOM, no three.js, no network.
// It adds no world field: cuts are written with the existing set_cut_list operation.
// Seam stub: no key is mapped and no cut is made.
export const MAX_VIEWS = 9;

// The camera position in the list (0 based) that a key selects, or -1.
export function keyIndex() { return -1; }
// Proposed cut list [{ camera, start, end }] for the world; empty means nothing to cut.
export function autoCut() { return []; }
