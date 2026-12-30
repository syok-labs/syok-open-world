// Recorder (browser layer): renders the current world's shoot frame by frame with three.js and writes an MP4 with the
// vendored Mediabunny (site/vendor/mediabunny, loaded only when Record is pressed). No network use: everything stays in the page.
// The pure parts (shoot from world, starter shoot, frame states, camera-path file, depth range, zip) are in ./src/recorder-ui.mjs.
import * as THREE from 'three';
import { shootFromWorld, shotFrames, starterShootOps, frameStates, frameSize, cameraPathFile, depthRangeFor, codecMessage, frameFileName, zipStore, CLIP_NAME, DEPTH_NAME, PATH_NAME, CODEC_LADDER } from './src/recorder-ui.mjs';
import { creditsFileText, modelCredits } from './src/model-credits.mjs';
import { photoShown, AERIAL_CREDIT } from './src/groundphoto.mjs';

const $ = (id) => document.getElementById(id);
// A video or picture cannot hold a credit, so a world with Sketchfab or Syok Community models or the aerial photo gets a file beside it, and the line says so.
const CREDITS_NAME = 'Credits.txt';
const photoCredits = (world) => (photoShown(world) ? [AERIAL_CREDIT] : []);
const creditWords = (world) => { const lines = [...modelCredits(world), ...photoCredits(world)]; return lines.length ? ` Keep this credit with it: ${lines.join('; ')}` : ''; };
const creditsText = (world) => creditsFileText(world) + photoCredits(world).map((line) => `${line}\n`).join('');
const nextTurn = () => new Promise((r) => setTimeout(r, 0));
const MEDIABUNNY = '../vendor/mediabunny/mediabunny.min.mjs';
const loadWriter = async () => await import(MEDIABUNNY);

function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.dataset.tip = 'Saves the file to your computer.';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}

// Depth material: grey = 1 - clamp((z - near) / (far - near)), z = distance along the viewing axis, near is white (8-bit on the canvas).
export function depthMaterial(near, far) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false, uniforms: { uNear: { value: near }, uFar: { value: far } },
    // USE_INSTANCING is defined by three.js for instanced meshes (the crowd): without instanceMatrix every person would be drawn at the origin.
    // the morph and skinning parts move a posed person's own 3D model, as the colour pass does
    vertexShader: '#include <common>\n#include <morphtarget_pars_vertex>\n#include <skinning_pars_vertex>\nvarying float vZ; void main() {\n#include <begin_vertex>\n#include <morphtarget_vertex>\n#include <skinbase_vertex>\n#include <skinning_vertex>\nvec4 p = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\nvec4 mv = modelViewMatrix * p; vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uNear; uniform float uFar; varying float vZ; void main() { float d = clamp((vZ - uNear) / (uFar - uNear), 0.0, 1.0); gl_FragColor = vec4(vec3(1.0 - d), 1.0); }'
  });
}

export function mountRecorder({ app, scene }) {
  const btnStarter = $('starter-shoot'), btnRecord = $('record'), btnFrames = $('record-frames'), bar = $('record-progress'), note = $('record-status');
  if (!btnStarter || !btnRecord) return;
  let busy = false;
  const say = (msg, ok = true) => { note.textContent = msg; note.dataset.ok = String(ok); };
  const lock = (on) => { busy = on; btnStarter.disabled = on; btnRecord.disabled = on; btnFrames.disabled = on; bar.hidden = !on; if (!on) bar.value = 0; };
  const progress = (label, i, n) => { bar.max = n; bar.value = i; say(`${label}: frame ${i} of ${n}`); };

  btnStarter.addEventListener('click', () => {
    if (busy) return;
    try {
      const world = app.nlStore().getWorld();
      const { ops, added, kept } = starterShootOps(world);
      app.nlStore().apply(ops);
      say(`Starter shoot ready: ${added.length} camera${added.length === 1 ? '' : 's'} added${kept.length ? ` (${kept.join(', ')} already there, kept)` : ''}, 10 seconds, 24 frames a second, three cuts. Press Record.`);
    } catch (e) { say(`Could not set up the starter shoot: ${e.message}`, false); }
  });

  // Draws one frame of the shoot with a fresh renderer; helper lines are hidden while drawing and put back after.
  function makeDrawer(width, height, antialias, depth) {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);
    const cam = new THREE.PerspectiveCamera(50, width / height, 0.1, 1000);
    const pipe = scene.userData.finish?.pipeFor(renderer); // the Look, on the colour pass only (editor.js)
    const hidden = [];
    scene.traverse((o) => { if ((o.isLine || o.isLineSegments || o.isGridHelper || o.userData.helper || (depth && o.userData.finishOnly)) && o.visible) { hidden.push(o); } });
    const saved = { bg: scene.background, override: scene.overrideMaterial, fog: scene.fog };
    for (const o of hidden) o.visible = false;
    scene.userData.recording = true; // the Shoot panel pauses its Preview and live redraw while this is set
    if (depth) { scene.background = new THREE.Color(0x000000); scene.fog = null; scene.overrideMaterial = depthMaterial(depth.near, depth.far); }
    return {
      canvas,
      ready: () => scene.userData.prepareEffects?.(renderer), // sample effects must be loaded before the first frame
      draw(s, shootCam) {
        scene.userData.setCastTime?.(s.t); // the Shoot panel puts the cast where its routes say at this frame's time
        cam.fov = s.vfov; cam.near = shootCam.near; cam.far = shootCam.far; cam.updateProjectionMatrix();
        cam.position.set(...s.position); cam.lookAt(...s.target);
        cam.userData.weatherTime = s.t;   // rain and snow (weather-view.js) follow the clip's time, so a recording repeats exactly
        scene.userData.finish?.tick(s.t); // and so do wind and water of the Look
        if (depth || !pipe) renderer.render(scene, cam);
        else pipe.render(scene, cam, { time: s.t, recording: true, shot: { ...s, aperture: shootCam.aperture } }); // the aperture: lens blur
      },
      done() {
        scene.overrideMaterial?.dispose?.();
        scene.background = saved.bg; scene.overrideMaterial = saved.override; scene.fog = saved.fog;
        for (const o of hidden) o.visible = true;
        scene.userData.recording = false; scene.userData.restoreCast?.();
        scene.userData.releaseEffects?.(renderer);
        pipe?.dispose();
        renderer.dispose();
      }
    };
  }

  // The box around the set only. Editor helpers (grid, move handles, camera outlines, lines) and hidden objects are not in the recording,
  // and the move handles are huge, so counting them stretched the depth range to 1000 m for any world.
  const setBox = (o, box) => {
    if (!o.visible || o.isLine || o.isLineSegments || o.isGridHelper || o.userData.helper || o.userData.finishOnly) return box;
    const kids = o.children; o.children = []; // measure this object alone; its children are checked one by one below
    try { box.expandByObject(o); } finally { o.children = kids; }
    for (const c of o.children) setBox(c, box);
    return box;
  };
  const sceneBounds = () => { scene.updateMatrixWorld(true); const b = setBox(scene, new THREE.Box3()); return b.isEmpty() ? { min: [-1, 0, -1], max: [1, 1, 1] } : { min: b.min.toArray(), max: b.max.toArray() }; };

  async function encodePass(mb, codec, label, shoot, states, size, depth) {
    const drawer = makeDrawer(size.width, size.height, !depth, depth);
    try {
      await drawer.ready();
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
      const source = new mb.CanvasSource(drawer.canvas, { codec, quality: mb.QUALITY_HIGH });
      output.addVideoTrack(source, { frameRate: shoot.fps });
      await output.start();
      for (const f of states) {
        drawer.draw(f, shoot.cameras.find((c) => c.id === f.camera));
        await source.add(f.t - states[0].t, f.duration, f.keyFrame ? { keyFrame: true } : undefined);
        progress(label, f.index + 1, states.length);
        if (f.index % 8 === 7) await nextTurn();
      }
      source.close();
      await output.finalize();
      return new Uint8Array(output.target.buffer);
    } finally { drawer.done(); }
  }

  // ONE shot for the Film step: the Film panel asks with a 'syok-shot-render' event and reads the promise left on it. want 'ends' draws the shot's
  // first and last frame as pictures; anything else records that shot alone as a clip (not the whole shoot). Nothing is downloaded or sent here.
  async function renderShot({ shot, want }) {
    if (busy) throw new Error('A recording is running. Wait for it to finish.');
    lock(true);
    let endLook;
    try {
      endLook = scene.userData.finish?.beginRecording(); // one level of the Look for the whole recording
      if (scene.userData.beforeRecord) await scene.userData.beforeRecord();
      const { shoot, states } = shotFrames(app.nlStore().getWorld(), shot);
      const size = frameSize(shoot);
      const camera = shoot.cameras.find((c) => c.id === shot.cameraId);
      if (want === 'ends') {
        const drawer = makeDrawer(size.width, size.height, true, null);
        try {
          await drawer.ready();
          drawer.draw(states[0], camera); const first = drawer.canvas.toDataURL('image/png');
          drawer.draw(states[states.length - 1], camera); const last = drawer.canvas.toDataURL('image/png');
          say(`Drew the first and last frame of this shot.${creditWords(app.nlStore().getWorld())}`);
          return { first, last, width: size.width, height: size.height };
        } finally { drawer.done(); }
      }
      const mb = await loadWriter();
      const codec = await mb.getFirstEncodableVideoCodec(CODEC_LADDER, { width: size.width, height: size.height });
      if (!codec) throw new Error(codecMessage(null));
      const clip = await encodePass(mb, codec, 'Shot clip', shoot, states, size, null);
      say(`Recorded this shot only: ${states.length} frames.${creditWords(app.nlStore().getWorld())}`);
      return { blob: new Blob([clip], { type: 'video/mp4' }), name: CLIP_NAME, frames: states.length, fps: shoot.fps, seconds: states.length / shoot.fps, width: size.width, height: size.height };
    } finally { endLook?.(); lock(false); }
  }
  document.addEventListener('syok-shot-render', (e) => { const d = e.detail; if (d && d.shot) d.promise = renderShot(d); });

  btnRecord.addEventListener('click', async () => {
    if (busy) return;
    lock(true); btnFrames.hidden = true;
    let endLook;
    try {
      endLook = scene.userData.finish?.beginRecording();
      if (scene.userData.beforeRecord) { say('Preparing the cast...'); await scene.userData.beforeRecord(); }
      const shoot = shootFromWorld(app.nlStore().getWorld());
      const { states } = frameStates(shoot);
      const size = frameSize(shoot);
      say('Loading the video writer...');
      const mb = await loadWriter();
      const codec = await mb.getFirstEncodableVideoCodec(CODEC_LADDER, { width: size.width, height: size.height });
      if (!codec) { say(codecMessage(null), false); btnFrames.hidden = false; return; }
      const depth = depthRangeFor(shoot, sceneBounds());
      const clip = await encodePass(mb, codec, 'Colour clip', shoot, states, size, null);
      download(CLIP_NAME, clip, 'video/mp4');
      // Keep the finished colour clip in memory (not stored anywhere) so the Film panel can offer "Upload clip"; it is gone when the page is closed.
      document.dispatchEvent(new CustomEvent('syok-clip-ready', { detail: { blob: new Blob([clip], { type: 'video/mp4' }), name: CLIP_NAME } }));
      const depthClip = await encodePass(mb, codec, 'Depth clip', shoot, states, size, depth);
      await nextTurn(); download(DEPTH_NAME, depthClip, 'video/mp4');
      document.dispatchEvent(new CustomEvent('syok-depth-ready', { detail: { blob: new Blob([depthClip], { type: 'video/mp4' }), name: DEPTH_NAME } }));   // the Library keeps it
      const cp = cameraPathFile(shoot);
      await nextTurn(); download(PATH_NAME, cp.text, 'application/json');
      const credits = creditsText(app.nlStore().getWorld());
      if (credits) { await nextTurn(); download(CREDITS_NAME, credits, 'text/plain'); }
      document.documentElement.dataset.recorded = JSON.stringify({ codec, frames: states.length, fps: shoot.fps, width: size.width, height: size.height, clipBytes: clip.length, depthBytes: depthClip.length, depthNear: depth.near, depthFar: depth.far });
      say(`${codecMessage(codec)} Saved "${CLIP_NAME}", "${DEPTH_NAME}" (near is white, 8-bit, ${Math.round(depth.near * 100) / 100} to ${Math.round(depth.far * 100) / 100} m) and "${PATH_NAME}".${depth.warning ? ' ' + depth.warning : ''}${credits ? ` ${CREDITS_NAME} was saved too.${creditWords(app.nlStore().getWorld())}` : ''}`);
    } catch (e) { say(`Recording stopped: ${e.message}`, false); }
    finally { endLook?.(); lock(false); }
  });

  btnFrames.addEventListener('click', async () => {
    if (busy) return;
    lock(true);
    let endLook;
    try {
      endLook = scene.userData.finish?.beginRecording();
      if (scene.userData.beforeRecord) await scene.userData.beforeRecord();   // the same motion and heads as the video
      const shoot = shootFromWorld(app.nlStore().getWorld());
      const { states } = frameStates(shoot);
      const size = frameSize(shoot);
      const drawer = makeDrawer(size.width, size.height, true, null);
      const files = [];
      try {
        await drawer.ready();
        for (const f of states) {
          drawer.draw(f, shoot.cameras.find((c) => c.id === f.camera));
          const blob = await new Promise((res, rej) => drawer.canvas.toBlob((b) => (b ? res(b) : rej(new Error('could not make a PNG'))), 'image/png'));
          files.push({ name: frameFileName(f.index, states.length), data: new Uint8Array(await blob.arrayBuffer()) });
          progress('PNG frames', f.index + 1, states.length);
          if (f.index % 8 === 7) await nextTurn();
        }
      } finally { drawer.done(); }
      files.push({ name: PATH_NAME, data: new TextEncoder().encode(cameraPathFile(shoot).text) });
      const credits = creditsText(app.nlStore().getWorld());
      if (credits) files.push({ name: CREDITS_NAME, data: new TextEncoder().encode(credits) });
      const zip = zipStore(files);
      download('Whitebox frames.zip', zip, 'application/zip');
      document.documentElement.dataset.recordedFrames = JSON.stringify({ frames: states.length, zipBytes: zip.length });
      say(`Saved "Whitebox frames.zip": ${states.length} PNG frames and the camera path. Import them in any video tool at ${shoot.fps} frames a second.${creditWords(app.nlStore().getWorld())}`);
    } catch (e) { say(`Could not save the frames: ${e.message}`, false); }
    finally { endLook?.(); lock(false); }
  });
}
