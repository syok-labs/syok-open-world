import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { checkComponents, checkVendored } from '../src/gate.mjs';
const root = new URL('../', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, root)));
const policy = json('policy/approved.json');
const { components } = json('policy/components.json');
const { entries } = json('policy/vendor.json');
const actual = {};
for (const e of entries) if (existsSync(new URL(e.path, root))) actual[e.path] = createHash('sha256').update(readFileSync(new URL(e.path, root))).digest('hex');
const bad = [...checkComponents(components, policy), ...checkVendored(entries, policy, actual)];
for (const e of entries) if (!components.some((c) => c.name === e.component && c.licence === e.licence)) bad.push(`${e.path}: component ${e.component} (${e.licence}) is not in policy/components.json`);
if (bad.length) { console.error('LICENCE GATE FAILED\n' + bad.join('\n')); process.exit(1); }
console.log(`licence gate passed: ${components.length} components, ${entries.length} vendored files`);
