// Placing a Sketchfab model, and downloading it again for a world opened where its file is not kept. The file goes the same way as a model file
// from the person's own device (./glbimport-panel.js), so the limits, the storage, Undo and the drawing are the same ones.
import { sketchfabService } from './sketchfab-service.js';
import { registerAssetAction } from './assets-actions.js';
import { originOf } from './src/sketchfab.mjs';

const BIG = 10 * 1024 * 1024;
const mb = (n) => `${Math.round(n / 1048576)} MB`;

// place({ glb, name, origin, done }) -> { ok, message }: keeps the file and puts it in front of the camera (one Undo step).
export function registerSketchfabThings({ place }) {
  registerAssetAction('sketchfab', async (entry, { say = () => {} } = {}) => {
    const origin = originOf(entry);
    say(`Getting ${origin.name} from Sketchfab…`);
    const got = await sketchfabService().model(origin, { onStart: (n) => { if (n > BIG) say(`Downloading ${origin.name} (${mb(n)}) from Sketchfab…`); } });
    if (!got.ok) return got;
    return place({ glb: got.glb, name: origin.name, origin, done: `Added ${origin.name} by ${origin.author} from Sketchfab. Its credit is under My own models. Undo takes it back.` });
  });
}

export async function fetchSketchfabAgain(item, say) {
  say(`Downloading ${item.model.name} again from Sketchfab…`);
  return sketchfabService().model(item.origin);
}
