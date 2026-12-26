// Judges src/scanview.mjs against a real scan whose photo positions are known. Neither file is in the repository.
// Run: node scripts/measure-scan-view.mjs <scan.ply> <poses.json>
// poses.json: { views: [{ C: camera position, R: world-to-camera rows (COLMAP: x right, y down, z forward) }], camDist }
import { readFileSync } from 'node:fs';
import { readCentres } from '../src/splatproxy.mjs';
import { findUp, levelCentres, standingView } from '../src/scanview.mjs';
import { rotationFromTo } from '../src/splatlevel.mjs';

const [scan, poses] = process.argv.slice(2);
if (!scan || !poses) { console.log('usage: node scripts/measure-scan-view.mjs <scan.ply> <poses.json>'); process.exit(2); }
const read = readCentres({ fileName: 'scan.ply', bytes: new Uint8Array(readFileSync(scan)), format: 'ply' });
if (!read.ok) { console.log(read.message); process.exit(1); }
const P = JSON.parse(readFileSync(poses, 'utf8'));
const unit = (v) => v.map((x) => x / Math.hypot(...v));
const trueUp = unit([0, 1, 2].map((k) => -P.views.reduce((s, v) => s + v.R[1][k], 0)));
const found = findUp(read.centres);
console.log(`points ${read.centres.length / 3}, spread ratio ${found.ratio.toFixed(2)}`);
if (!found.flat) { console.log('not wide and flat: the page keeps the whole-scan view'); process.exit(0); }
const angle = (Math.acos(Math.min(1, found.up.reduce((s, v, k) => s + v * trueUp[k], 0))) * 180) / Math.PI;
console.log(`(a) angle between found up and the photos' up: ${angle.toFixed(1)} degrees`);
const view = standingView(levelCentres(read.centres, found.up)), R = rotationFromTo(found.up, [0, 1, 0]);
const back = (p) => [0, 1, 2].map((k) => R[k] * p[0] + R[3 + k] * p[1] + R[6 + k] * p[2]);   // upright frame to file frame
const eye = back(view.position), near = Math.min(...P.views.map((v) => Math.hypot(...v.C.map((c, k) => c - eye[k]))));
console.log(`(b) standing point to nearest photo position: ${near.toFixed(2)} units = ${(near / P.camDist).toFixed(2)} camDist`);
const h = (p) => p.reduce((s, v, k) => s + v * trueUp[k], 0), heights = P.views.map((v) => h(v.C));
console.log(`heights along the photos' up: eye ${h(eye).toFixed(2)}, photos ${Math.min(...heights).toFixed(2)} to ${Math.max(...heights).toFixed(2)}, floor ${view.ground.toFixed(2)}`);
console.log(`eye ${eye.map((v) => v.toFixed(2))}, looking at ${back(view.target).map((v) => v.toFixed(2))}`);
