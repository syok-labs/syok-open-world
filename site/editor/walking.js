// Walking routes (browser layer): loads the walking map library the first time it is needed, keeps routes walkable after each change,
// and draws the "Walking map" over the scene. All rules are in ./src/navmesh.mjs. No network calls of its own: the library is two
// pinned files of this site (site/vendor/recast).
import * as THREE from 'three';
import { createNavmesh, walkWorld, walkArea, meshKey, expandRouteOps, refineRouteOps, planRoute, routeNote, touchesRoutes } from './src/navmesh.mjs';

const CORE = '../vendor/recast/recast-core.mjs';
const WASM = '../vendor/recast/recast-navigation.wasm-compat.js';
const NO_MAP = 'The walking map could not load in this browser, so routes use simple detours.';
const GREEN = 0x2f8f4e;

export function createWalking({ app, say }) {
  let lib = null, state = 'idle', loading = null, cached = null, note = '', told = false;
  const corners = new Set(); // points added around things in this visit, so "Remove last waypoint" takes them too
  const root = document.documentElement;
  const mark = () => { root.dataset.walking = state; };
  mark();

  // Resolves to true when the library is ready, false when it cannot be used. Never rejects.
  function load() {
    loading ??= (async () => {
      state = 'loading'; mark();
      const t0 = performance.now();
      try {
        const core = await import(CORE), wasm = await import(WASM);
        await core.init(wasm.default);
        lib = core; state = 'ready'; root.dataset.walkingMs = String(Math.round(performance.now() - t0));
      } catch (e) { state = 'failed'; }
      mark();
      return state === 'ready';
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

  return { load, expand, leg, takeNote, attachView, state: () => state };
}
