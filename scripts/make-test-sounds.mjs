// Writes short TEST TONES under the final names of the recordings into site/editor/sounds/, with their sounds.json. They are placeholders
// until the real recordings are put there. Needs ffmpeg. Run: node scripts/make-test-sounds.mjs <list file: name, source, L or takes>
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const list = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/));
const dir = new URL('../site/editor/sounds/', import.meta.url);
mkdirSync(dir, { recursive: true });
const made = new Map(), sounds = {};
for (const [name, , third] of list) {
  const loop = third === 'L', takes = loop ? 0 : Number(third), key = loop ? 'loop' : `t${takes}`;
  const out = new URL(`${name}.mp3`, dir).pathname;
  if (made.has(key)) copyFileSync(made.get(key), out);
  else {
    // a lasting sound: 2.5 s of a steady tone; once-only sounds: one 0.3 s beep every half second
    const expr = loop ? '0.4*sin(2*PI*330*t)' : '0.5*sin(2*PI*660*t)*lt(mod(t\\,0.5)\\,0.3)';
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=${loop ? 2.5 : takes * 0.5}`, '-ac', '1', '-b:a', '32k', '-map_metadata', '-1', '-id3v2_version', '0', out]);
    made.set(key, out);
  }
  sounds[name] = { file: `${name}.mp3`, ...(loop ? { loop: [0.25, 2.25] } : { takes: Array.from({ length: takes }, (_, i) => [i * 0.5, 0.3]) }), from: ['Test tone, not a recording yet'] };
}
writeFileSync(new URL('sounds.json', dir), JSON.stringify({ v: 1, sounds }, null, 1) + '\n');
console.log(`${list.length} test sounds written`);
