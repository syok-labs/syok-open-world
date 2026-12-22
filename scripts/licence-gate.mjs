import { readFileSync } from 'node:fs';
import { checkComponents } from '../src/gate.mjs';
const policy = JSON.parse(readFileSync(new URL('../policy/approved.json', import.meta.url)));
const { components } = JSON.parse(readFileSync(new URL('../policy/components.json', import.meta.url)));
const bad = checkComponents(components, policy);
if (bad.length) { console.error('LICENCE GATE FAILED\n' + bad.join('\n')); process.exit(1); }
console.log(`licence gate passed: ${components.length} components`);
