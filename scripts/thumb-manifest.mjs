// Rewrites src/templatethumbs.mjs from the pictures that are really in site/editor/template-thumbs. Run after making or removing pictures:
//   node scripts/thumb-manifest.mjs && npm run build:site
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
let names = [];
try { names = readdirSync(new URL('site/editor/template-thumbs/', root)); } catch { names = []; }
const ids = names.map((n) => /^([a-z0-9_]+)\.webp$/.exec(n)?.[1]).filter(Boolean).sort();
const file = new URL('src/templatethumbs.mjs', root);
const head = readFileSync(file, 'utf8').split('export const')[0];
writeFileSync(file, `${head}export const THUMB_IDS = Object.freeze([${ids.map((i) => `'${i}'`).join(', ')}]);\n`);
console.log(`src/templatethumbs.mjs lists ${ids.length} pictures`);
