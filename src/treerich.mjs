// Real trees join the Look: this registers the detailed shapes for the plant kinds (./treeshapes.mjs) and how bark, leaves and petals are
// drawn (./treesurfaces.mjs). Listed in ./richkinds.mjs. Nothing changes at level "plain", and exports keep the plain parts.
import { registerRich } from './richdraw.mjs';
import { registerSurface } from './surfaces.mjs';
import { richTree, RICH_TREE_KINDS, SURFACE_WOOD, SURFACE_LEAF, SURFACE_PETAL } from './treeshapes.mjs';
import { treeWood, treeLeaf, treePetal } from './treesurfaces.mjs';

registerRich(RICH_TREE_KINDS, { id: 'trees', build: richTree });
registerSurface(SURFACE_WOOD, treeWood);
registerSurface(SURFACE_LEAF, treeLeaf);
registerSurface(SURFACE_PETAL, treePetal);
