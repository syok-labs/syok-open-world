// Where the detailed shapes and special surfaces are listed: one import line per module, which registers itself with registerRich (richdraw.mjs)
// or registerSurface (surfaces.mjs). worlddraw.mjs imports this once. When two changes add a line here, keep both.
// Picture passes are browser code and are listed in site/editor/finish-passes.js instead.
import './groundrich.mjs';   // ground, paving, raised ground, hill marker and rock
import './richbuildings.mjs';   // buildings and street things, piece by piece
import './surfacekinds.mjs';   // glass, windows and things that glow
import './treerich.mjs';   // real trees, bushes and plants
import './water-surface.mjs';   // ponds, the sea and fountains
export {};
