import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = new URL('../site/', import.meta.url);
for (const f of readdirSync(dir).sort()) {
  console.log(createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex') + '  site/' + f);
}
