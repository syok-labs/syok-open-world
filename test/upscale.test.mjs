import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { threeCameraShoot } from '../src/shoot.mjs';
import * as U from '../src/upscale.mjs';
import { DRAFT_SIZE, ENLARGED_SIZE } from '../src/film.mjs';
import { buildEditFile, toEDL, toOTIO, toOTIOString, toFCPXML, upscaleFromData } from '../src/editexport.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const plan = (o = {}) => U.planUpscale({ source: { width: 960, height: 544 }, fps: 24, seconds: 5, ...o });
const shoot = threeCameraShoot();

test('targets are multiples of 16, the default is the plan\'s enlarged size, and 1080 is not offered', () => {
  for (const t of Object.values(U.UPSCALE_TARGETS)) { assert.equal(t.width % 16, 0, t.id); assert.equal(t.height % 16, 0, t.id); assert.equal(t.multipleOf16, true); }
  assert.deepEqual([U.UPSCALE_TARGETS['hd-1088'].width, U.UPSCALE_TARGETS['hd-1088'].height], [ENLARGED_SIZE.width, ENLARGED_SIZE.height]);
  assert.equal(U.DEFAULT_UPSCALE_TARGET, 'hd-1088');
  assert.equal(U.UPSCALE_TARGETS['hd-1088'].multipleOf64, true); assert.equal(U.UPSCALE_TARGETS['qhd-1440'].multipleOf64, false);
  assert.ok(!Object.values(U.UPSCALE_TARGETS).some((t) => t.height === 1080));
  assert.equal(DRAFT_SIZE.width * 2, ENLARGED_SIZE.width); assert.equal(DRAFT_SIZE.height * 2, ENLARGED_SIZE.height);
});
test('only Apache, MIT and BSD methods are offered, and each states its licence', () => {
  assert.deepEqual(U.APPROVED_UPSCALE_LICENCES, ['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause']);
  for (const m of Object.values(U.UPSCALE_METHODS)) assert.ok(U.APPROVED_UPSCALE_LICENCES.includes(m.licence), m.id);
  assert.equal(U.UPSCALE_METHODS['realesrgan-ncnn'].licence, 'MIT'); assert.equal(U.UPSCALE_METHODS['realesrgan-python'].licence, 'BSD-3-Clause');
  assert.ok(Object.isFrozen(U.UPSCALE_METHODS));
  assert.ok(!/video2x|waifu|supir|topaz/i.test(Object.keys(U.UPSCALE_METHODS).join()));
  const p = plan(); assert.equal(p.licence.offered, true); assert.match(p.licence.text, /MIT/); assert.match(p.licence.ffmpeg, /not bundle|does not bundle/); assert.match(p.licence.ffmpeg, /LGPL/);
});
test('the plan for the draft size: exactly twice, one scale step, no final fit, a recipe with real flags, and the plan label says nothing was run', () => {
  const p = plan();
  assert.equal(p.ok, true); assert.match(p.label, /nothing was run/);
  assert.deepEqual(p.target, { id: 'hd-1088', width: 1920, height: 1088 }); assert.equal(p.scale, 2); assert.equal(p.finalScale, false); assert.equal(p.pixelRatio, 4); assert.equal(p.frames, 120);
  assert.deepEqual(p.steps.map((s) => s.id), ['folders', 'extract', 'upscale', 'merge']);
  assert.equal(p.steps[2].text, 'realesrgan-ncnn-vulkan -i frames -o out_frames -n realesr-animevideov3 -s 2 -f png');
  assert.match(p.steps[1].text, /^ffmpeg -i input\.mp4 -qscale:v 1 -qmin 1 -qmax 1 -vsync 0 frames\/frame%08d\.png$/);
  assert.match(p.steps[3].text, /-framerate 24 .* output-1920x1088\.mp4$/); assert.ok(!/scale=/.test(p.steps[3].text));
  assert.equal(p.recipe, p.steps.map((s) => s.text).join('\n'));
  assert.ok(p.notes.some((n) => /4 times as many pixels/.test(n)) && p.notes.some((n) => /not measured/.test(n)) && p.notes.some((n) => /Cost in money: none from this page/.test(n)));
});
test('arithmetic of the notes: frames and the uncompressed size bound', () => {
  const p = plan({ seconds: 10, fps: 30 });
  assert.equal(p.frames, 300);
  assert.match(p.notes.find((n) => n.startsWith('Frames')), new RegExp(`about ${Math.round(1920 * 1088 * 3 * 300 / 1048576)} MB`));
  assert.equal(plan({ seconds: undefined }).frames, null); assert.ok(!plan({ seconds: undefined }).notes.some((n) => n.startsWith('Frames')));
});
test('a 1280 by 720 clip needs a 2 times step then a fit to 1920 by 1088, and the stretch is stated', () => {
  const p = plan({ source: { width: 1280, height: 720 }, fps: 30 });
  assert.equal(p.ok, true); assert.equal(p.scale, 2); assert.equal(p.finalScale, true);
  assert.match(p.steps[3].text, /-vf scale=1920:1088:flags=lanczos/); assert.ok(p.notes.some((n) => /stretched by 0\.74 percent/.test(n)));
});
test('the fixed 4 times model always uses scale 4 and then fits down; the python route uses an exact outscale and fits when it is not exact', () => {
  const x4 = plan({ model: 'realesrgan-x4plus' }); assert.equal(x4.scale, 4); assert.equal(x4.finalScale, true); assert.match(x4.steps[2].text, /-n realesrgan-x4plus -s 4 /);
  const py = plan({ method: 'realesrgan-python' }); assert.equal(py.outscale, 2); assert.equal(py.finalScale, false); assert.match(py.steps[0].text, /^python inference_realesrgan_video\.py -i input\.mp4 -n realesr-animevideov3 -s 2 --suffix out -o results$/); assert.match(py.steps[1].text, /results\/input_out\.mp4 -c copy output-1920x1088\.mp4/);
  const py2 = plan({ method: 'realesrgan-python', source: { width: 1280, height: 720 } }); assert.equal(py2.outscale, 1.512); assert.equal(py2.finalScale, true); assert.match(py2.steps[1].text, /scale=1920:1088:flags=lanczos/);
});
test('refusals: wrong shape, already big enough, too far, unknown target/method/model, bad numbers; never a throw', () => {
  const bad = (o, re) => { const p = plan(o); assert.equal(p.ok, false, JSON.stringify(o)); assert.match(p.problems[0], re, JSON.stringify(o)); assert.ok(!('recipe' in p)); };
  bad({ source: { width: 960, height: 512 } }, /6\.3 percent/);
  bad({ source: { width: 1920, height: 1088 } }, /already as big/);
  bad({ source: { width: 3840, height: 2176 } }, /already as big/);
  bad({ source: { width: 320, height: 181 } }, /times bigger; the program's scales are 2, 3 and 4/);
  bad({ source: { width: 320, height: 181 }, method: 'realesrgan-python' }, /trained for 4 times/);
  assert.equal(plan({ source: { width: 480, height: 272 } }).scale, 4, 'exactly 4 times is allowed');
  bad({ target: 'hd-1080' }, /Unknown target size/); bad({ target: 'constructor' }, /Unknown target size/); bad({ method: 'video2x' }, /Only Apache-2\.0, MIT and BSD/); bad({ method: '__proto__' }, /Unknown method/);
  bad({ model: 'RealESRGAN_x4plus' }, /not one of realesr-animevideov3, realesrgan-x4plus/);
  bad({ fps: 0 }, /frame rate/); bad({ fps: '24' }, /frame rate/); bad({ fps: 1000 }, /frame rate/); bad({ seconds: -1 }, /length/); bad({ seconds: 99999 }, /length/);
  bad({ source: { width: 960.5, height: 544 } }, /whole numbers/); bad({ source: { width: 10, height: 10 } }, /whole numbers/); bad({ source: null }, /whole numbers/);
  assert.equal(U.planUpscale().ok, false); assert.equal(U.planUpscale(undefined).ok, false);
});
test('a plan holds no key, link, address or user text: every recipe word comes from a fixed list', () => {
  for (const p of [plan(), plan({ method: 'realesrgan-python' }), plan({ source: { width: 1280, height: 720 } })]) {
    const all = JSON.stringify(p);
    assert.ok(!/https?:|\/\/|key|token|password|secret/i.test(all.replace(/Real-ESRGAN-ncnn-vulkan|xinntao\/Real-ESRGAN[\w-]*/g, '')), 'no address or secret word');
    assert.ok(p.steps.every((s) => !/[;&|`$<>]/.test(s.text)), 'no shell chaining characters');
  }
});
test('the default frame rate by engine: documented engines have a rate, others say it is unknown', () => {
  assert.deepEqual(U.defaultFpsFor('alibaba-wan21-vace-plus'), { fps: 30, known: true });
  assert.deepEqual(U.defaultFpsFor('ltx'), { fps: 24, known: true });
  assert.deepEqual(U.defaultFpsFor('hosted-own-key'), { fps: 24, known: false }); assert.deepEqual(U.defaultFpsFor('toString'), { fps: 24, known: false });
});
test('notes for the edit files: one line each, start with the plan line, name the licence, hold no line break', () => {
  assert.deepEqual(U.upscaleNotes(null), []); assert.deepEqual(U.upscaleNotes({ ok: false }), []);
  const lines = U.upscaleNotes(plan());
  assert.match(lines[0], /^UPSCALE PLAN \(plan only: nothing was run.*\): 960x544 to 1920x1088 with Real-ESRGAN, portable program/);
  assert.equal(lines.filter((l) => l.startsWith('UPSCALE STEP ')).length, 4);
  assert.ok(lines.some((l) => l.startsWith('UPSCALE LICENCE: ') && /MIT/.test(l))); assert.ok(lines.some((l) => l.startsWith('UPSCALE FFMPEG: ')));
  assert.ok(lines.every((l) => !/[\r\n]/.test(l)));
});
test('the data text from the panel round-trips into the same plan and bad text gives a plain sentence, not a plan', () => {
  const o = { target: 'hd-1088', method: 'realesrgan-ncnn', model: 'realesr-animevideov3', fps: 24, width: 960, height: 544, seconds: 5 };
  const r = upscaleFromData(U.upscaleDataText(o)); assert.equal(r.problem, ''); assert.deepEqual(r.plan, plan());
  assert.deepEqual(upscaleFromData(''), { plan: null, problem: '' }); assert.deepEqual(upscaleFromData(undefined), { plan: null, problem: '' });
  for (const t of ['{', '[]', 'null', '"x"']) assert.match(upscaleFromData(t).problem, /could not be read/, t);
  assert.match(upscaleFromData(U.upscaleDataText({ ...o, width: 960, height: 512 })).problem, /^Upscale notes were not written: /);
  assert.equal(upscaleFromData('x'.repeat(2001)).plan, null);
});

// ---------- the edit files: notes only, and byte for byte the same without a plan ----------
test('without a plan the three edit files are byte for byte what they were (no upscale text anywhere)', () => {
  for (const id of ['edl', 'otio', 'fcpxml']) {
    const a = buildEditFile(shoot, id), b = buildEditFile(shoot, id, { upscale: undefined });
    assert.equal(a.text, b.text); assert.ok(!/UPSCALE|upscale/.test(a.text), id);
  }
  assert.deepEqual(toOTIO(shoot).metadata, {});
});
test('with a plan: EDL gets comment lines before the first event, OTIO gets one metadata list, Final Cut XML gets one comment; clips and times do not change', () => {
  const up = plan();
  const e0 = toEDL(shoot), e1 = toEDL(shoot, { upscale: up });
  const block = U.upscaleNotes(up).map((l) => `* ${l}`).join('\n') + '\n\n';
  assert.equal(e1.replace(block, ''), e0, 'removing the notes gives the old file exactly');
  assert.equal(e1.split('\n')[3], `* ${U.upscaleNotes(up)[0]}`);
  assert.ok(e1.indexOf('* UPSCALE PLAN') < e1.indexOf('001  AX'));
  const o0 = toOTIO(shoot), o1 = toOTIO(shoot, { upscale: up });
  assert.deepEqual(o1.metadata, { syok_upscale_plan: U.upscaleNotes(up) }); assert.deepEqual({ ...o1, metadata: {} }, o0);
  const x0 = toFCPXML(shoot), x1 = toFCPXML(shoot, { upscale: up });
  const comment = /\n  <!--\n[\s\S]*?\n  -->/.exec(x1); assert.ok(comment);
  assert.equal(x1.replace(comment[0], ''), x0);
  const py = toFCPXML(shoot, { upscale: plan({ method: 'realesrgan-python' }) });
  const c2 = /\n  <!--\n([\s\S]*?)\n  -->/.exec(py); assert.ok(c2);
  assert.ok(!/--/.test(c2[1]), 'no two hyphens inside an XML comment'); assert.match(c2[1], /- -suffix out/); assert.match(c2[1], /type two hyphens together/);
});
test('a plan that did not work is refused by the edit export (never silently dropped)', () => {
  assert.throws(() => toEDL(shoot, { upscale: { ok: false } }), /plan that worked/);
  assert.throws(() => toOTIO(shoot, { upscale: null }), /plan that worked/);
  assert.throws(() => toFCPXML(shoot, { upscale: {} }), /plan that worked/);
});
test('the module is pure: no network, DOM, storage, process or timer in src/upscale.mjs and src/successor.mjs', () => {
  for (const f of ['src/upscale.mjs', 'src/successor.mjs']) {
    const code = read(f).replace(/\/\/.*$/gm, '');
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|document|window|localStorage|sessionStorage|process|child_process|setTimeout|import\s*\()\b/.test(code), f);
    assert.ok(!/https?:\/\//.test(code), f);
  }
});
