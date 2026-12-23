// Real test clips for the threshold measurements (docs/threshold-measurements.md): made with the ffmpeg on this machine into a temp folder, never committed, and read back the way
// site/editor/clip-reader.js reads a clip: the frames at sampleTimes(), drawn at sampleSize(), as RGBA, plus the sound-track check on the MP4 boxes.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as C from '../../src/clipcheck.mjs';

export const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'syok-clips-'));
const ffmpeg = (args, input) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 30 }); if (r.status) throw new Error(r.stderr.toString()); return r; };

// spec: { src: an ffmpeg lavfi source, vf?, seconds?, fps?, audio?: 'silent' | 'tone' | any other ffmpeg lavfi audio source (e.g. an aevalsrc expression), size? }  -> path of an H.264 MP4 (with AAC when audio is set)
export function makeClip(dir, name, { src, vf, seconds = 4, fps = 24, audio = null, size = '960x544', crf = 23 }) {
  const out = path.join(dir, name + '.mp4');
  const a = audio === 'silent' ? ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'] : audio === 'tone' ? ['-f', 'lavfi', '-i', 'sine=f=440:r=44100'] : audio ? ['-f', 'lavfi', '-i', audio] : [];
  const input = `${src}${src.includes('=') ? ':' : '='}s=${size}:r=${fps}`;
  ffmpeg(['-f', 'lavfi', '-i', input, ...a, '-t', String(seconds), ...(vf ? ['-vf', vf] : []), '-c:v', 'libx264', '-crf', String(crf), '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac', '-shortest'] : ['-an']), out]);
  return out;
}
// Raw frames (RGB, from node) encoded to H.264 as a real compressed clip: frame(i) -> Buffer of w*h*3.
export function encodeFrames(dir, name, { width, height, fps, count, frame, crf = 23 }) {
  const out = path.join(dir, name + '.mp4');
  ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-an', out], Buffer.concat(Array.from({ length: count }, (_, i) => frame(i))));
  return out;
}
// What checkClip's `clip` needs, read from a file. Frame i of the video covers [i/fps, (i+1)/fps), the frame a browser shows after seeking to t.
export function readClipFile(file) {
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString());
  const v = info.streams.find((s) => s.codec_type === 'video'), [n, d] = v.r_frame_rate.split('/').map(Number), fps = n / d;
  const duration = Number(v.duration) || Number(info.format.duration), size = C.sampleSize(v.width, v.height);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${size.width}:${size.height}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 30 });
  const sz = size.width * size.height * 4, count = Math.floor(raw.length / sz);
  const at = (i) => ({ width: size.width, height: size.height, data: new Uint8ClampedArray(raw.subarray(i * sz, (i + 1) * sz)) });
  const bytes = fs.readFileSync(file);
  return { type: 'video/mp4', bytes: bytes.length, duration, width: v.width, height: v.height, fps, hasAudio: C.audioInMp4(new Uint8Array(bytes)), frames: C.sampleTimes(duration).map((t) => at(Math.min(count - 1, Math.floor(t * fps + 1e-9)))) };
}
// Speech-like sound for the silent-track measurements: 220 Hz and 440 Hz with a 3.5 Hz "syllable" swell, loudest point = peakDb dBFS (before the AAC encoder).
export const speechLike = (peakDb) => `aevalsrc=${(10 ** (peakDb / 20)).toFixed(6)}*(0.7*sin(2*PI*220*t)+0.3*sin(2*PI*440*t))*(0.55+0.45*sin(2*PI*3.5*t)):s=44100:c=stereo`;
// Steady room tone: white noise at amplitude 10^(db/20).
export const roomTone = (db) => `anoisesrc=c=white:r=44100:a=${(10 ** (db / 20)).toFixed(6)}`;
// The decoded sound of a clip file, the way the browser's decoder gives it: one Float32Array per channel, with the channel count the file has (ffmpeg decodes it to 32-bit float; no up or down mix,
// which would change the level: a mono file spread over two channels reads 3 dB quieter).
export function readAudioFile(file) {
  const ch = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file]).toString().trim()) || 1;
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', String(ch), '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 4))), n = Math.floor(all.length / ch);
  return Array.from({ length: ch }, (_, c) => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = all[i * ch + c]; return x; });
}
export const stats = (clip) => {
  const lumas = clip.frames.map(C.lumaOf), diffs = clip.frames.slice(1).map((f, i) => C.frameDiff(clip.frames[i], f));
  return { lumaMin: Math.min(...lumas), lumaMax: Math.max(...lumas), diffMin: Math.min(...diffs), diffMax: Math.max(...diffs), diffMean: diffs.reduce((a, b) => a + b, 0) / diffs.length };
};
