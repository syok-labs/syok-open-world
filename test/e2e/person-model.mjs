// e2e for imported 3D persons that can be posed (site/editor/person-model.js), headless Chrome, software GL, no network. The people are built in
// code (test/helpers/people.mjs). Not wired into the cast yet, so the test calls the module in the page and draws the objects itself.
// It proves: a model without bones gets a skeleton (in a worker), one with bones uses its own (Mixamo in centimetres, Unreal, unnamed);
// elbows and knees land within 1 cm of the asked pose; no triangle flips over the bend test's limit; a chair and a car are refused in plain
// words; a 100,000 triangle person does not freeze the page for a second; the second load uses the kept skeleton.
import fs from "node:fs"; import path from "node:path";
import { main, OUT } from "./page.mjs";
import { glb, thingGlb, standIn } from "../helpers/people.mjs";
import { createHash } from "node:crypto";

fs.mkdirSync(OUT, { recursive: true });
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");
const about = (axis, deg) => { const q = [0, 0, 0, Math.cos((deg * Math.PI) / 360)]; q["xyz".indexOf(axis)] = Math.sin((deg * Math.PI) / 360); return q; };
const NAMES = standIn().joints.map((j) => j.name);
const rot = (turns) => NAMES.map((n) => turns[n] ?? [0, 0, 0, 1]);
const WALK = { rot: rot({ hip_L: about("x", -30), knee_L: about("x", 10), hip_R: about("x", 25), knee_R: about("x", 45), shoulder_L: about("x", 25), shoulder_R: about("x", -25), elbow_R: about("x", -30) }), root: [0, 0.88, 0] };
const SIT = { rot: rot({ spine: about("x", 10), hip_L: about("x", -85), knee_L: about("x", 85), hip_R: about("x", -85), knee_R: about("x", 85), elbow_L: about("x", -70), elbow_R: about("x", -70) }), root: [0, 0.52, -0.1] };
const WAVE = { rot: rot({ shoulder_L: about("z", 140), elbow_L: about("z", 30), shoulder_R: about("x", -80), elbow_R: about("x", -40) }), root: [0, 0.9, 0] };
const PEOPLE = [
  { name: "no bones, T-pose", how: "new skeleton", options: { arms: "T" } },
  { name: "no bones, arms down, faces +x", how: "new skeleton", options: { arms: "down", facing: 90 } },
  { name: "no bones, A-pose, faces away", how: "new skeleton", options: { arms: "A", facing: 180 } },
  { name: "Mixamo bones, centimetres", how: "own bones", options: { arms: "T", style: "mixamo", cm: true } },
  { name: "Unreal bones, A-pose", how: "own bones", options: { arms: "A", style: "unreal", facing: 180 } },
  { name: "bones with no names", how: "own bones", options: { arms: "down", style: "unnamed", facing: 270 } },
];
const BYTES = PEOPLE.map((p) => glb(p.options));

// In the page: keep the model as the import does, build the person, and leave it in window.__people.
const load = (page, id, bytes, options = {}) => page.evaluate(async ([key, data, hash, opts]) => {
  const { putModel } = await import("./editor/clipstore.js");
  const { modelClipId } = await import("./editor/src/glbimport.mjs");
  const { loadPerson } = await import("./editor/person-model.js");
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  await putModel(new Blob([bytes]), { id: modelClipId(hash), name: `${key}.glb` });
  const long = [];
  const watch = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => e.duration)));
  watch.observe({ type: "longtask" });
  const t0 = performance.now();
  const p = await loadPerson(hash, opts);
  const ms = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 100));
  long.push(...watch.takeRecords().map((e) => e.duration)); watch.disconnect();
  (window.__people ??= {})[key] = p;
  return { ok: p.ok, how: p.how, message: p.message, needFacing: p.needFacing, cached: p.cached, height: p.height, ms: Math.round(ms), longest: Math.round(Math.max(0, ...long)) };
}, [id, b64(bytes), hashOf(bytes), options]);

// Where the joints are after a pose, how far from where they should be, and what the pose did to the mesh.
const measure = (page, id, body, from) => page.evaluate(async ([key, pose, rest]) => {
  const THREE = await import("three");
  const { poseQuality, qMul, qRot, PARENT, JOINTS } = await import("./editor/src/personrig.mjs");
  const p = window.__people[key], v = new THREE.Vector3();
  const skinned = () => {
    p.object.updateMatrixWorld(true);
    const out = [];
    p.object.traverse((o) => {
      if (!o.isMesh) return;
      o.skeleton?.update();
      const at = o.geometry.attributes.position, pos = new Float32Array(at.count * 3);
      for (let i = 0; i < at.count; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld).toArray(pos, i * 3); }
      out.push({ pos, idx: o.geometry.index.array });
    });
    return out;
  };
  const joints = () => Object.fromEntries(JOINTS.map((n) => [n, p.joint(n, new THREE.Vector3())?.toArray()]));
  p.pose(null);
  const before = skinned(), at0 = joints();
  p.pose({ ...pose, from: rest ?? undefined });
  const after = skinned(), at1 = joints();
  const quality = before.map((m, i) => poseQuality(m.pos, after[i].pos, m.idx));
  // the elbows and knees as they should be: this body's own lengths, pointed the way the asked turns point the stand-in's
  const turn = [];
  for (let j = 0; j < 17; j++) turn[j] = PARENT[j] < 0 ? pose.rot[j] : qMul(turn[PARENT[j]], pose.rot[j]);
  const off = {};
  for (const [a, b] of ["L", "R"].flatMap((s) => [[`shoulder_${s}`, `elbow_${s}`], [`hip_${s}`, `knee_${s}`]])) {
    const i = JOINTS.indexOf(a), k = JOINTS.indexOf(b), own = at0[b].map((c, x) => c - at0[a][x]), length = Math.hypot(...own);
    const dir = rest ? rest.joints[k].pos.map((c, x) => c - rest.joints[i].pos[x]) : own;
    const unit = dir.map((c) => c / Math.hypot(...dir));
    const want = qRot(turn[i], unit).map((c, x) => at1[a][x] + c * length);
    off[b] = Math.hypot(...want.map((c, x) => c - at1[b][x]));
  }
  p.pose(null);
  const back = skinned();
  let drift = 0;
  back.forEach((m, i) => m.pos.forEach((c, x) => { drift = Math.max(drift, Math.abs(c - before[i].pos[x])); }));
  let top = -Infinity, low = Infinity;
  for (const m of before) for (let i = 1; i < m.pos.length; i += 3) { top = Math.max(top, m.pos[i]); low = Math.min(low, m.pos[i]); }
  return { off, drift, top, low, left: at0.elbow_L[0], flipped: Math.max(...quality.map((q) => q.flippedFraction)), stretch: Math.max(...quality.map((q) => q.maxEdgeStretch)), moved: Math.max(...JOINTS.filter((n) => at0[n]).map((n) => Math.hypot(...at1[n].map((c, x) => c - at0[n][x])))) };
}, [id, body, from]);

// A picture of everybody in one pose, seen from the front and a little to the side.
const draw = (page, ids, body, from, turned) => page.evaluate(async ([keys, pose, rest, yaw]) => {
  const THREE = await import("three");
  let c = document.getElementById("people-canvas");
  if (!c) { c = document.createElement("canvas"); c.id = "people-canvas"; c.style.cssText = "position:fixed;left:0;top:0;width:1280px;height:640px;z-index:99999"; document.body.append(c); window.__renderer = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true }); window.__renderer.setSize(1280, 640, false); }
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf4f3ee);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(2, 4, 3); scene.add(sun);
  const grid = new THREE.GridHelper(12, 24, 0xbbbbbb, 0xdddddd); scene.add(grid);
  keys.forEach((k, i) => { const p = window.__people[k]; p.pose(pose && { ...pose, from: rest }); p.object.position.set((i - (keys.length - 1) / 2) * 1.45, 0, 0); p.object.rotation.y = yaw; scene.add(p.object); });
  const camera = new THREE.OrthographicCamera(-4.4, 4.4, 2.2 + 0.9, -2.2 + 0.9, 0.1, 50); camera.position.set(0, 0.9, 8); camera.lookAt(0, 0.9, 0);
  window.__renderer.render(scene, camera);
  for (const k of keys) { const p = window.__people[k]; scene.remove(p.object); p.object.position.set(0, 0, 0); p.object.rotation.y = 0; }
}, [ids, body, from, turned]);

const ids = PEOPLE.map((_, i) => `p${i}`);
const shot = async (page, name) => { await page.screenshot({ path: path.join(OUT, name) }); };

const steps = [
  { name: "a model without bones gets a skeleton, one with bones uses its own", async run({ page, assert }) {
    for (const [i, person] of PEOPLE.entries()) {
      const got = await load(page, ids[i], BYTES[i]);
      console.log(`     ${person.name}: ${got.how}, ${got.ms} ms, longest freeze ${got.longest} ms`);
      assert.equal(got.ok, true, `${person.name}: ${got.message}`);
      assert.equal(got.how, person.how, person.name);
      assert.ok(Math.abs(got.height - 1.75) < 0.03, `${person.name}: height ${got.height}`);
    }
    await draw(page, ids, null, null, 0);
    await shot(page, "person-model-rest.png");
  } },
  { name: "elbows and knees land within 1 cm of the asked pose, on their feet, facing the front, and the rest comes back", async run({ page, assert }) {
    for (const [i, person] of PEOPLE.entries()) {
      for (const [pose, body] of [["walk", WALK], ["sit", SIT], ["wave", WAVE]]) {
        const got = await measure(page, ids[i], body, standIn());
        for (const [joint, off] of Object.entries(got.off)) assert.ok(off < 0.01, `${person.name}, ${pose}: ${joint} ${(off * 100).toFixed(1)} cm off`);
        assert.ok(got.drift < 1e-4, `${person.name}: rest differs by ${got.drift}`);
        assert.ok(Math.abs(got.low) < 0.02 && Math.abs(got.top - 1.75) < 0.03, `${person.name}: from ${got.low} to ${got.top}`);
        assert.ok(got.left > 0.15, `${person.name}: its left elbow should be at +x, is ${got.left}`);
        assert.ok(got.moved > 0.05, `${person.name}, ${pose}: nothing moved`);
      }
    }
    for (const [name, body, yaw] of [["walk", WALK, -1.1], ["sit", SIT, -1.1], ["wave", WAVE, 0]]) {
      await draw(page, ids, body, standIn(), yaw);
      await shot(page, `person-model-${name}.png`);
    }
  } },
  { name: "the bend test: single 45 degree bends turn no triangles over past the limit", async run({ page, assert }) {
    for (const [i, person] of PEOPLE.entries()) {
      for (const [joint, q] of [["elbow_L", about("x", -45)], ["knee_L", about("x", 45)], ["hip_L", about("x", -45)], ["neck", about("y", 45)], ["shoulder_R", about("z", -45)]]) {
        const got = await measure(page, ids[i], { rot: rot({ [joint]: q }) }, null);
        assert.ok(got.flipped < 0.005, `${person.name}, ${joint}: ${(got.flipped * 100).toFixed(2)}% flipped`);
        assert.ok(got.stretch < 2, `${person.name}, ${joint}: an edge grew ×${got.stretch.toFixed(2)}`);
      }
    }
  } },
  { name: "a chair and a car are refused in plain words", async run({ page, assert }) {
    for (const name of ["chair", "car"]) {
      const got = await load(page, name, thingGlb(name));
      assert.equal(got.ok, false, name);
      assert.match(got.message, /^This does not look like a standing character: /, name);
      console.log(`     ${name}: ${got.message}`);
    }
  } },
  { name: "100,000 triangles: the page stays usable, and the second load uses the kept skeleton", async run({ page, assert }) {
    const big = glb({ arms: "T", detail: 4 });
    const triangles = JSON.parse(Buffer.from(big.subarray(20, 20 + new DataView(big.buffer).getUint32(12, true))).toString()).accessors[1].count / 3;
    assert.ok(triangles >= 100000, `${triangles}`);
    const first = await load(page, "big", big), second = await load(page, "big2", big);
    console.log(`     ${triangles} triangles: first ${first.ms} ms (longest freeze ${first.longest} ms), again ${second.ms} ms (longest freeze ${second.longest} ms)`);
    assert.equal(first.ok, true, first.message);
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.ok(first.longest < 1000, `froze ${first.longest} ms`);
    assert.ok(second.ms < first.ms, `${second.ms} then ${first.ms}`);
    await page.evaluate(() => { for (const k of ["big", "big2"]) window.__people[k].dispose(); document.getElementById("people-canvas").remove(); window.__renderer.dispose(); });
  } },
];

await main(steps, { screenshot: "person-model.png" });
