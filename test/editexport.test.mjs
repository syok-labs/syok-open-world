import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { threeCameraShoot, createShoot, createCamera } from '../src/shoot.mjs';
import { editClips, timecode, toEDL, toOTIO, toOTIOString, toFCPXML } from '../src/editexport.mjs';

const shoot = threeCameraShoot();
const TC = /^(\d\d):([0-5]\d):([0-5]\d):(\d\d)$/;
const tcFrames = (s, fps) => { const m = TC.exec(s); assert.ok(m, 'bad timecode ' + s); assert.ok(+m[4] < fps); return ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * fps + +m[4]; };

// Strict EDL parser: every line must be one of the known forms.
function parseEDL(text, fps) {
  const lines = text.split('\n');
  assert.match(lines[0], /^TITLE: .+$/); assert.equal(lines[1], 'FCM: NON-DROP FRAME'); assert.equal(lines[2], '');
  const events = []; let cur = null;
  for (const l of lines.slice(3)) {
    if (l === '') { cur = null; continue; }
    let m;
    if ((m = /^(\d{3})  AX       V     C        (\S+) (\S+) (\S+) (\S+)$/.exec(l))) {
      cur = { n: +m[1], srcIn: tcFrames(m[2], fps), srcOut: tcFrames(m[3], fps), recIn: tcFrames(m[4], fps), recOut: tcFrames(m[5], fps) }; events.push(cur);
    } else if (cur && (m = /^\* (FROM CLIP NAME|SOURCE FILE|CAMERA): (.+)$/.exec(l))) cur[m[1]] = m[2];
    else assert.fail('unparseable EDL line: ' + l);
  }
  return events;
}

// Strict OTIO validator against the schema as OpenTimelineIO 0.18 writes it.
const keys = (o, k) => assert.deepEqual(Object.keys(o).sort(), [...k].sort());
function rtime(o, rate) { keys(o, ['OTIO_SCHEMA', 'rate', 'value']); assert.equal(o.OTIO_SCHEMA, 'RationalTime.1'); assert.equal(o.rate, rate); assert.ok(Number.isInteger(o.value) && o.value >= 0); return o.value; }
function trange(o, rate) { keys(o, ['OTIO_SCHEMA', 'duration', 'start_time']); assert.equal(o.OTIO_SCHEMA, 'TimeRange.1'); return [rtime(o.start_time, rate), rtime(o.duration, rate)]; }
function validateOTIO(d) {
  keys(d, ['OTIO_SCHEMA', 'metadata', 'name', 'global_start_time', 'tracks']); assert.equal(d.OTIO_SCHEMA, 'Timeline.1');
  const rate = d.global_start_time.rate; rtime(d.global_start_time, rate);
  const st = d.tracks; keys(st, ['OTIO_SCHEMA', 'metadata', 'name', 'source_range', 'effects', 'markers', 'enabled', 'color', 'children']); assert.equal(st.OTIO_SCHEMA, 'Stack.1');
  assert.equal(st.children.length, 1);
  const t = st.children[0]; keys(t, ['OTIO_SCHEMA', 'metadata', 'name', 'source_range', 'effects', 'markers', 'enabled', 'color', 'children', 'kind']);
  assert.equal(t.OTIO_SCHEMA, 'Track.1'); assert.equal(t.kind, 'Video');
  return { rate, start: d.global_start_time.value, clips: t.children.map((c) => {
    keys(c, ['OTIO_SCHEMA', 'metadata', 'name', 'source_range', 'effects', 'markers', 'enabled', 'color', 'media_references', 'active_media_reference_key']);
    assert.equal(c.OTIO_SCHEMA, 'Clip.2'); assert.equal(c.active_media_reference_key, 'DEFAULT_MEDIA');
    const ref = c.media_references.DEFAULT_MEDIA; keys(ref, ['OTIO_SCHEMA', 'metadata', 'name', 'available_range', 'available_image_bounds', 'target_url']); assert.equal(ref.OTIO_SCHEMA, 'ExternalReference.1');
    const [s, dur] = trange(c.source_range, rate); trange(ref.available_range, rate);
    return { name: c.name, s, dur, cam: c.metadata.syok.camera };
  }) };
}

test('timecode: non-drop HH:MM:SS:FF, rejects bad frames', () => {
  assert.equal(timecode(0, 24), '00:00:00:00'); assert.equal(timecode(86400, 24), '01:00:00:00'); assert.equal(timecode(86400 + 24 * 61 + 5, 24), '01:01:01:05');
  assert.throws(() => timecode(-1, 24)); assert.throws(() => timecode(1.5, 24));
});
test('clips match the cuts in shoot.mjs: source = cut frames, record packed from 01:00:00:00', () => {
  const c = editClips(shoot);
  assert.deepEqual(c.map((x) => [x.camera, x.srcIn, x.srcOut, x.recIn, x.recOut]), [['cam-wide', 0, 96, 86400, 86496], ['cam-mid', 96, 168, 86496, 86568], ['cam-close', 168, 240, 86568, 86640]]);
});
test('EDL: exact text and strict parse agree with the cuts', () => {
  const edl = toEDL(shoot);
  assert.equal(edl.split('\n').slice(0, 6).join('\n'), 'TITLE: Syok Open World cut\nFCM: NON-DROP FRAME\n\n001  AX       V     C        00:00:00:00 00:00:04:00 01:00:00:00 01:00:04:00\n* FROM CLIP NAME: cam-wide\n* SOURCE FILE: Whitebox clip.mp4');
  const ev = parseEDL(edl, 24);
  assert.equal(ev.length, 3);
  ev.forEach((e, i) => { const c = shoot.cuts[i]; assert.equal(e.n, i + 1); assert.equal(e.srcIn, c.start * 24); assert.equal(e.srcOut, c.end * 24); assert.equal(e['FROM CLIP NAME'], c.camera); assert.equal(e.recOut - e.recIn, e.srcOut - e.srcIn); if (i) assert.equal(e.recIn, ev[i - 1].recOut); });
});
test('OTIO: strict schema check, ranges equal the cuts, output is deterministic', () => {
  const v = validateOTIO(JSON.parse(toOTIOString(shoot)));
  assert.equal(v.rate, 24); assert.equal(v.start, 86400);
  assert.deepEqual(v.clips.map((c) => [c.name, c.s, c.dur]), [['cam-wide', 0, 96], ['cam-mid', 96, 72], ['cam-close', 168, 72]]);
  assert.equal(toOTIOString(shoot), toOTIOString(shoot));
});
test('kept takes: unkept cuts are dropped, later ones move up, names come from takes', () => {
  const takes = [{ cut: 1, kept: false }, { cut: 2, name: 'Close take 3' }];
  const ev = parseEDL(toEDL(shoot, { takes }), 24);
  assert.deepEqual(ev.map((e) => [e['FROM CLIP NAME'], e.srcIn, e.recIn, e.recOut]), [['cam-wide', 0, 86400, 86496], ['Close take 3', 168, 86496, 86568]]);
  assert.deepEqual(validateOTIO(toOTIO(shoot, { takes })).clips.map((c) => c.name), ['cam-wide', 'Close take 3']);
});
test('other frame rates: 30 fps timecode and ranges', () => {
  const s30 = threeCameraShoot({ fps: 30 });
  const ev = parseEDL(toEDL(s30), 30);
  assert.equal(ev[1].srcIn, 120); assert.equal(ev[1].recIn, 108000 + 120);
  assert.equal(validateOTIO(toOTIO(s30)).rate, 30);
});
test('bad input gets plain errors', () => {
  assert.throws(() => toEDL(null), /createShoot/);
  assert.throws(() => toEDL(shoot, { takes: [{ cut: 9 }] }), /index of a cut/);
  assert.throws(() => toEDL(shoot, { takes: [{ cut: 0 }, { cut: 0 }] }), /two takes/);
  assert.throws(() => toEDL(shoot, { takes: [{ cut: 0, kept: 'no' }] }), /true or false/);
  assert.throws(() => toEDL(shoot, { takes: [0, 1, 2].map((cut) => ({ cut, kept: false })) }), /nothing to export/);
  assert.throws(() => toEDL(shoot, { title: 'a\nb' }), /one line/);
  assert.throws(() => toEDL(shoot, { media: '' }), /one line/);
  const off = { ...shoot, cuts: [{ camera: 'cam-wide', start: 0.01, end: 4 }] };
  assert.throws(() => toEDL(off), /whole frames/);
});

// Round trip with the real OpenTimelineIO library when python3 has it; skips cleanly otherwise.
const py = spawnSync('python3', ['-I', '-c', 'import opentimelineio']);
const hasOtio = py.status === 0;
test('real OpenTimelineIO library reads our .otio and its ranges match' + (hasOtio ? '' : ' (SKIPPED: opentimelineio not installed)'), { skip: !hasOtio && 'opentimelineio not installed for python3' }, () => {
  const script = `
import sys, json, opentimelineio as o
t = o.adapters.read_from_string(sys.stdin.read(), 'otio_json')
tr = t.tracks[0]
out = {'start': t.global_start_time.value, 'clips': [[c.name, c.source_range.start_time.value, c.source_range.duration.value, tr.range_of_child(c).start_time.value, c.media_reference.target_url] for c in tr]}
# and the real library writes it back; compare to ours
back = json.loads(o.adapters.write_to_string(t, 'otio_json'))
out['same'] = back == json.loads(sys.argv[1])
print(json.dumps(out))`;
  const doc = toOTIOString(shoot);
  const r = spawnSync('python3', ['-I', '-c', script, doc], { input: doc, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.start, 86400);
  assert.deepEqual(out.clips, [['cam-wide', 0, 96, 0, 'Whitebox clip.mp4'], ['cam-mid', 96, 72, 96, 'Whitebox clip.mp4'], ['cam-close', 168, 72, 168, 'Whitebox clip.mp4']]);
  assert.equal(out.same, true, 'real library re-writes our file identically');
});

// FCPXML: strict line check (fixed layout) plus a real XML parse when python3 is available.
const frac = (v, fps) => { const m = /^(\d+)\/(\d+)s$/.exec(v); assert.ok(m, 'bad time ' + v); assert.equal(+m[2], fps); return +m[1]; };
test('FCPXML: exact structure, times equal the cuts, deterministic', () => {
  const x = toFCPXML(shoot);
  assert.equal(toFCPXML(shoot), x);
  assert.match(x, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10">\n/);
  assert.ok(!/https?:|file:/.test(x), 'no address or path in the file');
  const clips = [...x.matchAll(/<asset-clip ref="r2" name="([^"]*)" offset="(\S+)" start="(\S+)" duration="(\S+)" format="r1" tcFormat="NDF"\/>/g)];
  assert.equal(clips.length, 3);
  assert.deepEqual(clips.map((m) => [m[1], frac(m[2], 24), frac(m[3], 24), frac(m[4], 24)]), [['cam-wide', 86400, 0, 96], ['cam-mid', 86496, 96, 72], ['cam-close', 86568, 168, 72]]);
  assert.match(x, /<sequence format="r1" duration="240\/24s" tcStart="86400\/24s" tcFormat="NDF">/);
  assert.match(x, /<asset id="r2" name="Whitebox clip.mp4" start="0s" duration="240\/24s" hasVideo="1" format="r1">/);
  const py = spawnSync('python3', ['-I', '-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.buffer.read())'], { input: x });
  if (!py.error) assert.equal(py.status, 0, String(py.stderr));
});
test('FCPXML: kept takes, names with special characters are escaped, 30 fps, bad size refused', () => {
  const takes = [{ cut: 1, kept: false }, { cut: 2, name: 'Close "take" <3> & more' }];
  const x = toFCPXML(shoot, { takes });
  assert.ok(x.includes('name="Close &quot;take&quot; &lt;3&gt; &amp; more"'));
  assert.equal([...x.matchAll(/<asset-clip /g)].length, 2);
  assert.ok(toFCPXML(threeCameraShoot({ fps: 30 })).includes('frameDuration="1/30s"'));
  assert.throws(() => toFCPXML(shoot, { width: 0 }), /width/);
  assert.throws(() => toFCPXML(shoot, { takes: [{ cut: 0, kept: false }, { cut: 1, kept: false }, { cut: 2, kept: false }] }), /nothing to export/);
});

test('download files: names are safe, dropped cameras are left out, each format is non-empty and matches the direct writers', async () => {
  const { EDIT_FORMATS, editFileName, keptTakes, keptCutCount, buildEditFile } = await import('../src/editexport.mjs');
  assert.deepEqual(EDIT_FORMATS.map((f) => f.ext), ['edl', 'otio', 'fcpxml']);
  assert.equal(editFileName('Syok Open World cut', 'edl'), 'Syok Open World cut.edl');
  assert.equal(editFileName('a/b\\c:d*e?"<>|f', 'otio'), 'a b c d e f.otio');
  assert.equal(editFileName('   ', 'fcpxml'), 'Syok Open World cut.fcpxml');
  assert.equal(editFileName('../../x', 'edl'), 'x.edl');
  assert.match(editFileName('é'.repeat(200) + 'ok', 'edl'), /^[A-Za-z0-9 ._-]+$/);
  assert.throws(() => editFileName('x', 'exe'), /unknown/);
  assert.equal(keptCutCount(shoot), 3);
  assert.equal(keptCutCount(shoot, ['cam-mid']), 2);
  assert.equal(keptCutCount(shoot, ['cam-wide', 'cam-mid', 'cam-close']), 0);
  assert.deepEqual(keptTakes(shoot, ['cam-mid']).map((t) => t.kept), [true, false, true]);
  const opts = { takes: keptTakes(shoot, ['cam-mid']), title: 'Syok Open World cut' };
  const edl = buildEditFile(shoot, 'edl', { droppedCameras: ['cam-mid'] });
  assert.equal(edl.text, toEDL(shoot, opts)); assert.equal(edl.filename, 'Syok Open World cut.edl');
  assert.equal(buildEditFile(shoot, 'otio', { droppedCameras: ['cam-mid'] }).text, toOTIOString(shoot, opts));
  assert.equal(buildEditFile(shoot, 'fcpxml', { droppedCameras: ['cam-mid'] }).text, toFCPXML(shoot, opts));
  assert.equal(parseEDL(edl.text, shoot.fps).length, 2);
  for (const f of EDIT_FORMATS) assert.ok(buildEditFile(shoot, f.id).text.length > 50);
  assert.throws(() => buildEditFile(shoot, 'edl', { droppedCameras: ['cam-wide', 'cam-mid', 'cam-close'] }), /nothing to export/);
  assert.throws(() => buildEditFile(shoot, 'mov'), /unknown/);
});

// ---------- sound cues in the edit files ----------
// Shoot cuts: cam-wide 0..4 s, cam-mid 4..7 s, cam-close 7..10 s. Cue times are local to the shot (shot start + local = clip time).
const SND = [
  { camera: 'cam-wide', start: 0, cues: [{ kind: 'spoken', text: 'Ana: Hello & <welcome> "all"', start: 0.5, end: 2.1 }, { kind: 'music', text: 'calm', start: 0, end: 4 }] },
  { camera: 'cam-close', start: 7, cues: [{ kind: 'ambience', text: 'rain\nand wind', start: 0, end: 3 }] }
];
test('sound cues: no cues (undefined, empty, or cues of an unknown camera) leave all three files byte-identical to before', () => {
  for (const sound of [undefined, [], [{ camera: 'cam-none', start: 0, cues: [{ kind: 'music', text: 'calm', start: 0, end: 1 }] }], [{ camera: 'cam-wide', start: 0, cues: [] }]]) {
    assert.equal(toEDL(shoot, { sound }), toEDL(shoot)); assert.equal(toOTIOString(shoot, { sound }), toOTIOString(shoot)); assert.equal(toFCPXML(shoot, { sound }), toFCPXML(shoot));
  }
  assert.ok(!/SOUND|syok_sound|<note>/.test(toEDL(shoot) + toOTIOString(shoot) + toFCPXML(shoot)));
  // a cue on a dropped cut is left out too, so a file whose only cues are on dropped shots equals the plain file
  const takes = [{ cut: 0, kept: false }];
  const only = [SND[0]];
  assert.equal(toEDL(shoot, { takes, sound: only }), toEDL(shoot, { takes }));
  assert.equal(toOTIOString(shoot, { takes, sound: only }), toOTIOString(shoot, { takes }));
  assert.equal(toFCPXML(shoot, { takes, sound: only }), toFCPXML(shoot, { takes }));
});
test('sound cues: EDL has * SOUND: comment lines directly under the matching event, other events untouched, still one line each', () => {
  const edl = toEDL(shoot, { sound: SND }), plain = toEDL(shoot);
  const L = edl.split('\n');
  const i1 = L.findIndex((l) => l.startsWith('001  ')), i2 = L.findIndex((l) => l.startsWith('002  ')), i3 = L.findIndex((l) => l.startsWith('003  '));
  assert.deepEqual(L.slice(i1 + 1, i2), ['* FROM CLIP NAME: cam-wide', '* SOURCE FILE: Whitebox clip.mp4', '* CAMERA: cam-wide', '* SOUND: spoken 0.5-2.1 s: Ana: Hello & <welcome> "all"', '* SOUND: music 0-4 s: calm', '']);
  assert.deepEqual(L.slice(i2 + 1, i3), ['* FROM CLIP NAME: cam-mid', '* SOURCE FILE: Whitebox clip.mp4', '* CAMERA: cam-mid', '']);
  assert.deepEqual(L.slice(i3 + 1, i3 + 5), ['* FROM CLIP NAME: cam-close', '* SOURCE FILE: Whitebox clip.mp4', '* CAMERA: cam-close', '* SOUND: ambience 0-3 s: rain and wind']);
  assert.equal(L.filter((l) => l.startsWith('* SOUND:')).length, 3);
  assert.equal(L.filter((l) => !l.startsWith('* SOUND:')).join('\n'), plain);
  // the strict parser still reads every event and ignores nothing else
  const stripped = L.filter((l) => !l.startsWith('* SOUND:')).join('\n');
  assert.equal(parseEDL(stripped, 24).length, 3);
});
test('sound cues: OTIO clip gets metadata.syok_sound with spoken, music, ambience (text, start, end); valid JSON; other clips and keys unchanged', () => {
  const d = JSON.parse(toOTIOString(shoot, { sound: SND })), plain = JSON.parse(toOTIOString(shoot));
  const [a, b, c] = d.tracks.children[0].children;
  assert.deepEqual(Object.keys(a.metadata).sort(), ['syok', 'syok_sound']);
  assert.deepEqual(a.metadata.syok_sound, { spoken: [{ text: 'Ana: Hello & <welcome> "all"', start: 0.5, end: 2.1 }], music: [{ text: 'calm', start: 0, end: 4 }], ambience: [] });
  assert.deepEqual(c.metadata.syok_sound, { spoken: [], music: [], ambience: [{ text: 'rain and wind', start: 0, end: 3 }] });
  assert.deepEqual(Object.keys(b.metadata), ['syok']);
  for (const [i, x] of [a, b, c].entries()) { const { syok_sound, ...m } = x.metadata; assert.deepEqual({ ...x, metadata: m }, plain.tracks.children[0].children[i]); }
  assert.deepEqual({ ...d, tracks: { ...d.tracks, children: [] } }, { ...plain, tracks: { ...plain.tracks, children: [] } });
  assert.doesNotThrow(() => validateOTIO({ ...d, tracks: { ...d.tracks, children: [{ ...d.tracks.children[0], children: d.tracks.children[0].children.map((x) => ({ ...x, metadata: { syok: x.metadata.syok } })) }] } }));
});
test('sound cues: FCPXML asset-clip holds a <note> with the cues, XML-escaped; python3 parses it and finds the notes on the right clips', () => {
  const x = toFCPXML(shoot, { sound: SND });
  assert.ok(x.includes('<note>SOUND spoken 0.5-2.1 s: Ana: Hello &amp; &lt;welcome&gt; &quot;all&quot;\nSOUND music 0-4 s: calm</note>'));
  assert.ok(!x.includes('Hello & <welcome>'));
  assert.equal([...x.matchAll(/<asset-clip /g)].length, 3); assert.equal([...x.matchAll(/<note>/g)].length, 2);
  assert.equal(toFCPXML(shoot, { sound: SND }), x);
  const script = `
import sys, json, xml.dom.minidom as m
d = m.parseString(sys.stdin.buffer.read())
out = []
for c in d.getElementsByTagName('asset-clip'):
    n = c.getElementsByTagName('note')
    out.append([c.getAttribute('name'), n[0].firstChild.data if n else None, n[0].parentNode is c if n else None])
print(json.dumps(out))`;
  const r = spawnSync('python3', ['-I', '-c', script], { input: x, encoding: 'utf8' });
  if (!r.error) {
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [['cam-wide', 'SOUND spoken 0.5-2.1 s: Ana: Hello & <welcome> "all"\nSOUND music 0-4 s: calm', true], ['cam-mid', null, null], ['cam-close', 'SOUND ambience 0-3 s: rain and wind', true]]);
  }
});
test('sound cues: control characters are removed, a gap cue goes to the next cut of its camera, bad cue lists get plain errors', () => {
  const evil = [{ camera: 'cam-mid', start: 4, cues: [{ kind: 'music', text: 'a\u0000b\u0007c]]>\r\n<x/>', start: 0, end: 1 }] }];
  const x = toFCPXML(shoot, { sound: evil });
  assert.ok(!/[\u0000-\u0008\u000b-\u001f]/.test(x));
  assert.ok(x.includes('<note>SOUND music 0-1 s: a b c]]&gt; &lt;x/&gt;</note>'));
  const py = spawnSync('python3', ['-I', '-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.buffer.read())'], { input: x });
  if (!py.error) assert.equal(py.status, 0, String(py.stderr));
  assert.equal(toEDL(shoot, { sound: evil }).split('\n').filter((l) => l.startsWith('* SOUND:')).length, 1);
  const gap = { ...shoot, cuts: [{ camera: 'cam-wide', start: 0, end: 2 }, { camera: 'cam-wide', start: 3, end: 4 }, { camera: 'cam-mid', start: 4, end: 7 }, { camera: 'cam-close', start: 7, end: 10 }] };
  const g = JSON.parse(toOTIOString(gap, { sound: [{ camera: 'cam-wide', start: 0, cues: [{ kind: 'music', text: 'calm', start: 2.5, end: 3 }] }] })).tracks.children[0].children;
  assert.deepEqual(g.map((c) => !!c.metadata.syok_sound), [false, true, false, false]);
  assert.throws(() => toEDL(shoot, { sound: 'x' }), /sound must be a list/);
  assert.throws(() => toOTIO(shoot, { sound: [{ camera: 'cam-wide' }] }), /camera, start and cues/);
  assert.throws(() => toFCPXML(shoot, { sound: [{ camera: 'cam-wide', start: 0, cues: [{ kind: 'beep', text: 'x', start: 0, end: 1 }] }] }), /kind/);
});
test('sound cues: buildEditFile passes them to every format and equals the direct writers', async () => {
  const { buildEditFile, keptTakes } = await import('../src/editexport.mjs');
  const opts = { takes: keptTakes(shoot, []), title: 'Syok Open World cut', sound: SND };
  assert.equal(buildEditFile(shoot, 'edl', { sound: SND }).text, toEDL(shoot, opts));
  assert.equal(buildEditFile(shoot, 'otio', { sound: SND }).text, toOTIOString(shoot, opts));
  assert.equal(buildEditFile(shoot, 'fcpxml', { sound: SND }).text, toFCPXML(shoot, opts));
  for (const f of ['edl', 'otio', 'fcpxml']) assert.equal(buildEditFile(shoot, f, { sound: [] }).text, buildEditFile(shoot, f).text);
});

// ---- later fixes 1: real names ----
import { buildEditFile } from '../src/editexport.mjs';
test('a clip is called by the shot\'s own camera name when it has one, by the camera id otherwise, and a take name still wins', () => {
  const cams = [createCamera({ id: 'cam-a', name: 'Harbour wide', keyframes: [{ t: 0, position: [0, 2, 8], target: [0, 1, 0], focalLength: 35 }] }), createCamera({ id: 'cam-b', keyframes: [{ t: 0, position: [0, 2, 8], target: [0, 1, 0], focalLength: 35 }] })];
  const s = createShoot({ duration: 4, fps: 24, cameras: cams, cuts: [{ camera: 'cam-a', start: 0, end: 2 }, { camera: 'cam-b', start: 2, end: 4 }] });
  assert.deepEqual(editClips(s).map((c) => c.name), ['Harbour wide', 'cam-b']);
  assert.deepEqual(editClips(s, { takes: [{ cut: 0, name: 'Take 3' }] }).map((c) => c.name), ['Take 3', 'cam-b']);
  const edl = toEDL(s);
  assert.match(edl, /\* FROM CLIP NAME: Harbour wide\n\* SOURCE FILE: Whitebox clip\.mp4\n\* CAMERA: cam-a/);
  assert.equal(toOTIO(s).tracks.children[0].children[0].name, 'Harbour wide');
  assert.match(toFCPXML(s), /<asset-clip ref="r2" name="Harbour wide"/);
});
test('buildEditFile uses the real clip file name when given and the usual name otherwise; a bad name is refused', () => {
  const withName = buildEditFile(shoot, 'edl', { media: 'Harbour take 2.mp4' });
  assert.match(withName.text, /\* SOURCE FILE: Harbour take 2\.mp4/); assert.ok(!/Whitebox clip\.mp4/.test(withName.text));
  assert.match(buildEditFile(shoot, 'edl').text, /\* SOURCE FILE: Whitebox clip\.mp4/);
  assert.throws(() => buildEditFile(shoot, 'edl', { media: 'a\nb.mp4' }), /one line/);
});

// ---- edit export names the real clip file (editMediaName + buildEditFile media) ----
import { editMediaName, DEFAULT_EDIT_MEDIA, MAX_EDIT_NAME } from '../src/editexport.mjs';
test('editMediaName: unknown stays unknown, a good name is trimmed, a bad one is refused with a plain sentence', () => {
  assert.equal(DEFAULT_EDIT_MEDIA, 'Whitebox clip.mp4');
  for (const v of [undefined, null, '', '   ']) assert.deepEqual(editMediaName(v), { media: '', problem: '' });
  assert.deepEqual(editMediaName('  My take 1.mp4 '), { media: 'My take 1.mp4', problem: '' });
  assert.deepEqual(editMediaName('x'.repeat(MAX_EDIT_NAME)), { media: 'x'.repeat(MAX_EDIT_NAME), problem: '' });
  const long = editMediaName('x'.repeat(MAX_EDIT_NAME + 1)); assert.equal(long.media, ''); assert.match(long.problem, /81 characters; the edit file takes up to 80/);
  for (const bad of ['a\nb.mp4', 'a\rb.mp4', 'a\u0000b.mp4', 'a\u2028b.mp4']) { const r = editMediaName(bad); assert.equal(r.media, ''); assert.match(r.problem, /line break or hidden character/); }
  assert.match(editMediaName(42).problem, /must be text/);
});
test('the real clip name reaches the EDL, OTIO and Final Cut XML; unknown keeps the usual name; an accepted name never trips the lib check', () => {
  const name = 'Harbour take 2 & more.mp4', { media } = editMediaName(` ${name} `);
  const edl = buildEditFile(shoot, 'edl', { media }).text, otio = JSON.parse(buildEditFile(shoot, 'otio', { media }).text), fcp = buildEditFile(shoot, 'fcpxml', { media }).text;
  assert.match(edl, /\* SOURCE FILE: Harbour take 2 & more\.mp4\n/);
  assert.equal(otio.tracks.children[0].children[0].media_references.DEFAULT_MEDIA.target_url, name);
  assert.match(fcp, /<asset id="r2" name="Harbour take 2 &amp; more\.mp4"/); assert.match(fcp, /src="Harbour%20take%202%20%26%20more\.mp4"/);
  for (const f of ['edl', 'otio', 'fcpxml']) assert.equal(buildEditFile(shoot, f, editMediaName('').media ? { media: 'x' } : {}).text, buildEditFile(shoot, f).text);
  assert.match(buildEditFile(shoot, 'edl').text, /\* SOURCE FILE: Whitebox clip\.mp4\n/);
});
