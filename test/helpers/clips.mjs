// Real test clips for the threshold measurements (docs/threshold-measurements.md): made with the ffmpeg on this machine into a temp folder, never committed, and read back the way
// site/editor/clip-reader.js reads a clip: the frames at sampleTimes(), drawn at sampleSize(), as RGBA, plus the sound-track check on the MP4 boxes.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as C from '../../src/clipcheck.mjs';

export const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'syok-clips-'));
const ffmpeg = (args, input) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 30 }); if (r.status) throw new Error(r.stderr.toString()); return r; };

// spec: { src: an ffmpeg lavfi source, vf?, seconds?, fps?, audio?: 'silent' | 'tone', size? }  -> path of an H.264 MP4 (with AAC when audio is set)
export function makeClip(dir, name, { src, vf, seconds = 4, fps = 24, audio = null, size = '960x544', crf = 23 }) {
  const out = path.join(dir, name + '.mp4');
  const a = audio === 'silent' ? ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'] : audio === 'tone' ? ['-f', 'lavfi', '-i', 'sine=f=440:r=44100'] : [];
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
export const stats = (clip) => {
  const lumas = clip.frames.map(C.lumaOf), diffs = clip.frames.slice(1).map((f, i) => C.frameDiff(clip.frames[i], f));
  return { lumaMin: Math.min(...lumas), lumaMax: Math.max(...lumas), diffMin: Math.min(...diffs), diffMax: Math.max(...diffs), diffMean: diffs.reduce((a, b) => a + b, 0) / diffs.length };
};
