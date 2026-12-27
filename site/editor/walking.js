// Walking routes (browser layer): loads the walking map library the first time it is needed, keeps routes walkable after each change,
// and draws the "Walking map" over the scene. All rules are in ./src/navmesh.mjs. No network calls of its own: the library is two
// pinned files of this site (site/vendor/recast).
import * as THREE from 'three';
import { createNavmesh, walkWorld, walkArea, meshKey, expandRouteOps, refineRouteOps, planRoute, routeNote, touchesRoutes } from './src/navmesh.mjs';
import { createCrowdWalk, crowdArea, crowdKey, crowdObstacles } from './src/crowdwalk.mjs';
import { buildCastPlan } from './src/editor/shoot-panel.mjs';

const CORE = '../vendor/recast/recast-core.mjs';
const WASM = '../vendor/recast/recast-navigation.wasm-compat.js';
const NO_MAP = 'The walking map could not load in this browser, so routes use simple detours.';
const GREEN = 0x2f8f4e;
const ONE_BLOCK = 'The walking map could not load in this browser, so the crowd moves as one block.';
const EACH = 'The people in the crowd walk one by one and keep out of everyone\'s way.';
const NO_GROUND = 'There is no walkable ground for this crowd, so it moves as one block.';
const LOAD_WAIT_MS = 30000; // a library that has not arrived by then counts as not loadable, so a recording never waits for ever

export function createWalking({ app, say }) {
  let lib = null, state = 'idle', loading = null, cached = null, note = '', told = false;
  const corners = new Set(); // points added around things in this visit, so "Remove last waypoint" takes them too
  const root = document.documentElement;
  const mark = () => { root.dataset.walking = state; };
  mark();

  // Resolves to true when the library is ready, false when it cannot be used. Never rejects, and never takes longer than LOAD_WAIT_MS.
  function load() {
    loading ??= (async () => {
      state = 'loading'; mark();
      const t0 = performance.now();
      let timer, gaveUp = false;
      const arrive = (async () => {
        try {
          const core = await import(CORE), wasm = await import(WASM);
          await core.init(wasm.default);
          if (gaveUp) return false; // too late: the page has already carried on without it, and stays that way
          lib = core; root.dataset.walkingMs = String(Math.round(performance.now() - t0));
          return true;
        } catch (e) { return false; }
      })();
      const ok = await Promise.race([arrive, new Promise((r) => { timer = setTimeout(r, LOAD_WAIT_MS, false); })]);
      clearTimeout(timer);
      gaveUp = !ok; state = ok ? 'ready' : 'failed';
      mark();
      return ok;
    })();
    return loading;
  }
  // One built mesh is kept; it is rebuilt only when the ground, the solid things, the water or the area covered change.
  function mesh(ww, area) {
    const key = meshKey(ww, area);
    if (cached?.key !== key) {
      cached?.built.destroy?.();
      cached = { key, built: createNavmesh(lib, ww, area) };
      root.dataset.walkingBuilds = String((Number(root.dataset.walkingBuilds) || 0) + 1);
    }
    return cached.built;
  }
  const ready = () => (state === 'ready' ? mesh : null);
  const failedNote = () => { if (state !== 'failed' || told) return ''; told = true; return NO_MAP; };
  // A note waits for the panel that made the change to put it in its own status line; otherwise it goes to the page status.
  function tell(text) {
    if (!text) return;
    note = text; root.dataset.walkingNote = text;
    setTimeout(() => { if (note) say({ ok: true, message: note }); note = ''; }, 0);
  }
  const takeNote = () => { const n = note; note = ''; return n; };

  // Called by the editor before it applies a batch: the extra operations that keep the routes walkable (same undo step).
  function expand(getWorld, ops, opts = {}) {
    if (!touchesRoutes(ops)) return null;
    let r = null;
    try { r = expandRouteOps(getWorld(), ops, { mesh: ready(), internal: !!opts.internal, corners }); } catch (e) { return null; } // a bad batch is refused by the store itself
    if (!r) return null;
    return {
      ops: r.ops,
      done() {
        for (const c of r.added) corners.add(c);
        if (!r.needsMap) return tell(r.note);
        if (state === 'failed') return tell([r.note, failedNote()].filter(Boolean).join(' '));
        tell(r.note);
        const after = JSON.stringify(app.nlStore().getWorld());
        load().then((ok) => {
          if (!ok) return say({ ok: false, message: failedNote() || NO_MAP });
          if (JSON.stringify(app.nlStore().getWorld()) !== after) return; // changed since: the route is left as it is
          const more = refineRouteOps(app.nlStore().getWorld(), r.chosen, mesh);
          for (const c of more.added) corners.add(c);
          if (more.ops.length) app.amendRoutes(more.ops);
          if (more.note) { root.dataset.walkingNote = more.note; say({ ok: true, message: more.note }); }
        });
      },
    };
  }

  // For the director: one walkable leg. needsMap = it should be asked again once load() has finished.
  function leg(world, a, b) {
    const plan = planRoute(walkWorld(world), [a, b], { mesh: ready() });
    return { points: plan.points, note: routeNote(plan), needsMap: plan.needsMap && state !== 'failed' };
  }

  // ---- crowds: a moving crowd walks person by person (./src/crowdwalk.mjs). Nothing is stored; it is worked out from the route ----
  const crowds = new Map(); // cast id -> { key, built, walk }
  const said = new Set();   // sentences already shown in this visit
  const sayOnce = (text, ok, id = '') => { if (said.has(text + id)) return; said.add(text + id); setTimeout(() => say({ ok, message: text }), 0); };
  const drop = (id) => { const c = crowds.get(id); c?.walk?.destroy(); c?.built?.destroy?.(); crowds.delete(id); };
  const movingCrowds = (plan) => plan.filter((e) => e.kind === 'crowd' && e.route);
  // Sets entry.walk on each moving crowd of the plan. Loads the library the first time, then calls changed() so they are drawn again.
  // Without the library (or without ground to walk on) entry.walk stays unset and the crowd moves as one block, as it always did.
  function attachCrowds(world, plan, changed) {
    const moving = movingCrowds(plan);
    for (const id of [...crowds.keys()]) if (!moving.some((e) => e.id === id)) drop(id);
    if (!moving.length) return;
    if (state === 'failed') return sayOnce(ONE_BLOCK, false);
    if (state !== 'ready') { load().then((ok) => (ok ? changed() : sayOnce(ONE_BLOCK, false))); return; }
    const ww = walkWorld(world);
    for (const e of moving) {
      const others = crowdObstacles(plan, e);   // people, animals, vehicles and the crowds listed before this one
      const area = crowdArea(ww, e), key = meshKey(ww, area) + crowdKey(e) + (others?.key ?? '');
      if (crowds.get(e.id)?.key !== key) {
        drop(e.id);
        let built = null, walk = null;
        try { built = createNavmesh(lib, ww, area); walk = createCrowdWalk(lib, built, ww, e, others); } catch (err) { walk = null; }
        crowds.set(e.id, { key, built, walk });
      }
      const { walk } = crowds.get(e.id);
      if (walk) { e.walk = (t) => walk.at(t); sayOnce(EACH, true, e.id); } else sayOnce(NO_GROUND, false, e.id);
    }
  }
  // Before frames are drawn: a world with a moving crowd waits for the library, so a recording never depends on how fast it arrived.
  async function crowdsReady(world, refresh) {
    if (!movingCrowds(buildCastPlan(world)).length) return;
    if (await load()) return refresh?.();
    said.delete(ONE_BLOCK); sayOnce(ONE_BLOCK, false); // said again at each recording
  }

  // ---- the "Walking map" switch: draws where people can walk; it changes nothing ----
  function attachView({ scene, invalidate }) {
    const button = document.getElementById('view-walkmap');
    if (!button) return;
    let shown = null, shownKey = '', on = false;
    const clear = () => { if (!shown) return; scene.remove(shown); shown.geometry.dispose(); shown.material.dispose(); shown = null; shownKey = ''; };
    function draw() {
      if (!on || state !== 'ready') return;
      const ww = walkWorld(app.nlStore().getWorld()), area = walkArea(ww), key = meshKey(ww, area);
      if (key === shownKey) return;
      clear();
      const built = mesh(ww, area);
      if (!built.ok) { button.dataset.triangles = '0'; say({ ok: false, message: 'There is no walkable ground to show in this world.' }); return invalidate(); }
      const [positions, indices] = lib.getNavMeshPositionsAndIndices(built.navMesh);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(indices);
      shown = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      shown.position.y = 0.06; shown.renderOrder = 5;
      shown.userData.helper = true; shown.userData.viewTool = true; // never in a recording
      scene.add(shown); shownKey = key;
      button.dataset.triangles = String(indices.length / 3);
      invalidate();
    }
    button.addEventListener('click', async () => {
      on = !on; button.setAttribute('aria-pressed', String(on));
      if (!on) { clear(); delete button.dataset.triangles; say({ ok: true, message: 'Walking map off.' }); return invalidate(); }
      if (!(await load())) { on = false; button.setAttribute('aria-pressed', 'false'); return say({ ok: false, message: failedNote() || NO_MAP }); }
      if (!on) return;
      draw();
      if (shown) say({ ok: true, message: 'Walking map on: the green ground is where people and animals can walk.' });
    });
    app.subscribe(draw);
  }

  return { load, expand, leg, takeNote, attachView, attachCrowds, crowdsReady, state: () => state };
}
