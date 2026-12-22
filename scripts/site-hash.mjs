import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = new URL('../site/', import.meta.url);
// Hashes every file under site/, recursing into folders; paths sorted so output is stable.
const walk = (rel) => readdirSync(new URL(rel, dir), { withFileTypes: true })
  .sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap((e) => (e.isDirectory() ? walk(rel + e.name + '/') : [rel + e.name]));
for (const f of walk('')) {
  console.log(createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex') + '  site/' + f);
}
