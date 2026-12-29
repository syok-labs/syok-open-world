// The 3D view shared by Splat Viewer and Mesh Maker: our own three.js renderer with the pinned Spark splat renderer (site/vendor/spark, MIT),
// which is loaded only when a file is picked. The file is read here with the browser's file picker and never sent anywhere.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inspectSplat, HEADER_BYTES } from './src/splatlayer.mjs';
import { readSplatCentres, boundsOf, flipCentres } from './src/meshmaker.mjs';
import { fitCamera } from './src/splatview.mjs';
import { findUpFor, firstPhotoView, madeByScan, levelCentres, standingView, turnView } from './src/scanview.mjs';
import { rotationFromTo } from './src/splatlevel.mjs';

const SPARK = '../vendor/spark/spark.module.min.js';
let sparkModule = null;

export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
/* Our own 24x24 line icons. */
const PATHS = {
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM8.5 13a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0',
  video: 'M3 7h12v10H3zM15 11l6-3v8l-6-3',
  palette: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M7 10a1 1 0 1 0 2 0a1 1 0 1 0-2 0M11 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0M15 10a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  gizmo: 'M12 13V4M12 13l8 4M12 13l-8 4M10 6l2-2 2 2',
  lasso: 'M4 10c0-3 4-5 8-5s8 2 8 5-4 5-8 5c-2 0-4-.5-5-1M7 14c-1 2 0 4 2 6',
  target: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7', up: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  dots: 'M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  menu: 'M4 6h16M4 12h16M4 18h16', panel: 'M3 5h18v14H3zM9 5v14', chevron: 'M9 6l6 6-6 6',
};
export function icon(name, size = 18) {
  /* the HTML parser gives an <svg> inside a template its proper kind by itself */
  const t = document.createElement('template');
  t.innerHTML = `<svg class="sp-ic" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${PATHS[name]}"></path></svg>`;
  return t.content.firstChild;
}
export function iconButton(id, name, label, tip, onClick) {
  const b = el('button', { id, type: 'button', title: label }, icon(name));
  b.dataset.tip = tip;
  b.setAttribute('aria-label', label);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
export function download(blob, name) {
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* Checks the file and reads it. Resolves { ok, bytes, fileName, format, count, size, centres (or null), centresNote } or { ok:false, message }. */
export async function openSplatFile(file) {
  try {
    const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
    const info = await inspectSplat({ fileName: file.name, head, size: file.size });
    if (!info.ok) return info;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const c = await readSplatCentres({ fileName: info.fileName, bytes, format: info.format });
    return { ok: true, bytes, fileName: info.fileName, format: info.format, count: info.count, size: file.size, centres: c.ok ? c.centres : null, colours: c.ok ? (c.colours ?? null) : null, read: c.ok ? c.read : 0, centresNote: c.ok ? '' : c.message };
  } catch (e) { return { ok: false, message: `Could not read that file: ${e?.message ?? e}` }; }
}

/* A canvas inside `host` with orbit controls. Draws only while host is on screen. */
export function createStage(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  host.append(canvas);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.01, 5000), controls = new OrbitControls(camera, canvas);
  camera.position.set(3, 2, 4);
  let splat = null, spark = null, raw = null, flipped = false, edit = null, axes = null, run = 0, w = 0, h = 0;
  let upright = null, turned = null;   /* set by level(): the found up direction, and the points turned to match */
  const size = () => {
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H || (W === w && H === h)) return;
    w = W; h = H; renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
  };
  const render = () => { size(); renderer.render(scene, camera); };
  const tick = () => { if (host.offsetParent !== null) render(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);

  const centresNow = () => { const c = turned ?? raw?.centres; return !c ? null : flipped ? flipCentres(c) : c; };
  function bounds(trim = 0) {
    const c = centresNow();
    if (c) return boundsOf(c, trim);
    if (!splat) return { min: [-1, -1, -1], max: [1, 1, 1] };
    splat.updateMatrixWorld(true);
    const b = splat.getBoundingBox(true).clone().applyMatrix4(splat.matrixWorld);
    return { min: b.min.toArray(), max: b.max.toArray() };
  }
  function fit() {
    size();
    const f = fitCamera(bounds(0.01), camera.fov, camera.aspect);
    camera.near = Math.max(f.distance / 2000, 0.001); camera.far = f.distance * 200; camera.updateProjectionMatrix();
    camera.position.set(...f.position); controls.target.set(...f.target); controls.update();
  }
  /* The turn that levels the scan first, then "Upside down" (half a turn about x). */
  function turn() {
    if (!splat) return;
    splat.quaternion.identity();
    if (upright) { const R = rotationFromTo(upright, [0, 1, 0]); splat.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1)); }
    if (flipped) splat.quaternion.premultiply(new THREE.Quaternion(1, 0, 0, 0));
    splat.updateMatrixWorld(true);
  }
  /* Stands the scan up from its own points, when it is a wide and flat place. Returns true when it did. */
  function level() {
    const found = raw?.centres ? findUpFor(raw.centres, { yUp: madeByScan(raw.fileName) }) : null;
    upright = found?.flat ? found.up : null;
    turned = upright ? levelCentres(raw.centres, upright) : null;
    turn();
    return !!upright;
  }
  /* The direction in the file that is drawn pointing up. */
  const up = () => (upright ?? [0, 1, 0]).map((v) => +((flipped ? -v : v) || 0).toFixed(5));
  /* The first view: where the first photo was taken for a place made by our own job, else from inside a levelled place; anything else whole, as fit() shows it. */
  function openView() {
    fit();
    const first = upright && madeByScan(raw.fileName) ? turnView(firstPhotoView(raw.centres), rotationFromTo(upright, [0, 1, 0])) : null, v = first ?? (upright ? standingView(centresNow()) : null);
    if (!v) return;
    camera.position.set(...v.position); controls.target.set(...v.target); controls.update();
    camera.near = Math.max(camera.position.distanceTo(controls.target) / 500, 0.001); camera.updateProjectionMatrix();
  }
  function setFlip(on) {
    flipped = !!on;
    turn();
    if (axes?.visible) setAxes(true);
  }
  function setAxes(on) {
    if (axes) { scene.remove(axes); axes.dispose(); axes = null; }
    if (!on) return;
    const b = bounds(0.01), mid = b.min.map((v, k) => (v + b.max[k]) / 2), span = Math.max(...b.max.map((v, k) => v - b.min[k]));
    axes = new THREE.AxesHelper(splat ? span / 2 : 1);
    axes.material.depthTest = false; axes.material.transparent = true; axes.renderOrder = 10;   /* drawn after the splat, not under it */
    if (splat) axes.position.set(...mid);
    scene.add(axes);
  }
  /* Hides every splat point outside the box { min, max }; null shows them all again. */
  function setCrop(box) {
    if (!sparkModule) return;
    if (!box) { if (edit) { scene.remove(edit); edit = null; } return; }
    const { SplatEdit, SplatEditSdf, SplatEditSdfType, SplatEditRgbaBlendMode } = sparkModule;
    if (!edit) {
      edit = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY, sdfSmooth: 0, softEdge: 0, invert: true });
      edit.addSdf(new SplatEditSdf({ type: SplatEditSdfType.BOX, opacity: 0, color: new THREE.Color(1, 1, 1) }));
      scene.add(edit);
    }
    const sdf = edit.sdfs[0];
    sdf.position.set(...box.min.map((v, k) => (v + box.max[k]) / 2));
    sdf.scale.set(...box.min.map((v, k) => Math.max((box.max[k] - v) / 2, 1e-4)));
    edit.updateMatrixWorld(true);
  }
  /* Draws an opened file (openSplatFile). Resolves true when it is on screen, false when a newer call replaced it; throws when Spark cannot read it. */
  async function show(file) {
    const mine = ++run;
    if (!sparkModule) sparkModule = await import(SPARK);
    if (!spark) { spark = new sparkModule.SparkRenderer({ renderer }); scene.add(spark); }
    const next = new sparkModule.SplatMesh({ fileBytes: file.bytes.slice(), fileName: file.fileName });
    await next.initialized;
    if (mine !== run) { next.dispose?.(); return false; }
    remove(); run = mine;
    splat = next; raw = file; scene.add(splat);
    return true;
  }
  function remove() {
    run++;
    if (splat) { scene.remove(splat); splat.dispose?.(); }
    setCrop(null); setAxes(false);
    splat = null; raw = null; flipped = false; upright = null; turned = null;
  }
  return { THREE, renderer, scene, camera, controls, canvas, render, show, remove, fit, level, openView, up, bounds, centres: centresNow, setFlip, setAxes, setCrop, get splat() { return splat; }, get flipped() { return flipped; }, get spark() { return sparkModule; } };
}
