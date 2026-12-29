// Works out an imported person's skeleton and skin weights away from the page, so the page keeps answering (./person-model.js).
import { rigPerson } from './src/personrig.mjs';

self.onmessage = (e) => {
  const { id, meshes, options } = e.data;
  const made = rigPerson(meshes, options);
  self.postMessage({ id, made }, (made.skins ?? []).flatMap((s) => [s.joints.buffer, s.weights.buffer]));
};
