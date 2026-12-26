// The one Poly Haven service of the page (docs/polyhaven.md). Made on first use; nothing is fetched before a person or the AI asks.
import { createPolyhaven } from './src/polyhaven.mjs';
import { getAsset, putAsset } from './clipstore.js';
let service = null;
export function assetsService() {
  service ??= createPolyhaven({ fetch: (url, init) => window.fetch(url, init), keepGet: getAsset, keepPut: putAsset });
  return service;
}
