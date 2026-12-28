// Builds the path tracer bundle the "Photo picture" button loads: site/vendor/pathtracer/pathtracer.min.mjs and its LICENSE.
// Run by hand when a version changes:  (cd tools/pathtracer && npm install) && node scripts/build-pathtracer.mjs
// Then put the printed sha256 values into policy/vendor.json. PATHTRACER_MODULES points at another node_modules folder.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const modules = resolve(process.env.PATHTRACER_MODULES ?? join(root, 'tools/pathtracer/node_modules'));
const WANT = { three: '0.188.0', 'three-gpu-pathtracer': '0.0.31', 'three-mesh-bvh': '0.10.1', esbuild: '0.28.2' };
for (const [name, version] of Object.entries(WANT)) {
  const got = JSON.parse(readFileSync(join(modules, name, 'package.json'), 'utf8')).version;
  if (got !== version) throw new Error(`${name} is ${got}, the bundle is pinned to ${version}`);
}
const esbuild = createRequire(join(modules, 'x.js'))('esbuild');
const out = join(root, 'site/vendor/pathtracer');
mkdirSync(out, { recursive: true });
const bundle = join(out, 'pathtracer.min.mjs');
await esbuild.build({ entryPoints: [join(root, 'tools/pathtracer/entry.mjs')], bundle: true, format: 'esm', minify: true, legalComments: 'none', nodePaths: [modules], outfile: bundle, logLevel: 'warning' });

const text = readFileSync(bundle, 'utf8');
if (/\beval\s*\(|\bnew Function\b/.test(text)) throw new Error('the bundle would need eval; the page does not allow it');

const licences = [['three', '0.188.0'], ['three-gpu-pathtracer', '0.0.31'], ['three-mesh-bvh', '0.10.1']]
  .map(([name, version]) => `${name} ${version} (inside pathtracer.min.mjs)\n\n${readFileSync(join(modules, name, 'LICENSE'), 'utf8').trim()}\n`);
writeFileSync(join(out, 'LICENSE'), licences.join('\n----------------------------------------\n\n'));
for (const f of ['pathtracer.min.mjs', 'LICENSE']) console.log(f, createHash('sha256').update(readFileSync(join(out, f))).digest('hex'), readFileSync(join(out, f)).length);
