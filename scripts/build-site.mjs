// Copies the pure modules the browser editor needs from src/ into site/editor/src/, byte for byte,
// so src/ stays the one source of truth and the live site (which serves only site/) can import them.
// Run: npm run build:site. Test: test/site.test.mjs fails if a copy differs from src/.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const ENTRY = ['toolbook.mjs', 'toolpick.mjs', 'mapbuild.mjs', 'mvt.mjs', 'worlddraw.mjs', 'editor/app.mjs', 'editor/store.mjs', 'editor/selection.mjs', 'editor/scene.mjs', 'editor/ui-nl.mjs', 'editor/guide.mjs', 'editor/keys.mjs', 'editor/panels.mjs', 'editor/shoot-panel.mjs', 'nl.mjs', 'nl-bridge.mjs', 'voice.mjs', 'templates.mjs', 'glb.mjs', 'storage.mjs', 'world.mjs', 'recorder-ui.mjs', 'zip.mjs', 'city-search.mjs', 'film.mjs', 'filmsend.mjs', 'share.mjs', 'library.mjs', 'editexport.mjs', 'charsheet.mjs', 'shotcheck.mjs', 'clipupload.mjs', 'soundplan.mjs', 'soundshots.mjs', 'soundgen.mjs', 'soundreal.mjs', 'levelexport.mjs', 'capturegate.mjs', 'advsettings.mjs', 'versions.mjs', 'bible.mjs', 'animate.mjs', 'shotchecks.mjs', 'clarify.mjs', 'videoedit.mjs', 'clipcheck.mjs', 'agentapi.mjs', 'tour.mjs', 'bibleref.mjs', 'splatlayer.mjs', 'frontdoor.mjs', 'splatjob.mjs', 'streetsearch.mjs', 'entrygate.mjs', 'editor/shell.mjs', 'activity.mjs', 'editor/frame.mjs', 'editor/viewtools.mjs', 'picturemaker.mjs', 'viewmaker.mjs', 'lighting.mjs', 'meshmaker.mjs', 'splatview.mjs', 'scanview.mjs', 'workspace.mjs', 'layoutbuilder.mjs', 'keepclear.mjs', 'timeline.mjs', 'engines.mjs', 'filmjob.mjs', 'systemstatus.mjs',
  'skyphoto.mjs',
  // reading the building front parts (site/editor/fronts)
  'frontkit.mjs',
  // the Dutch aerial photo on the ground
  'groundphoto.mjs',
  // saving a captured place as .spz or .ply
  'splatsave.mjs',
  // fallen positions and camera moves for exports
  'exportrest.mjs',
  // keep and share: world files with everything, the person's own storage, files for friends
  'worldbundle.mjs', 'cloudworlds.mjs', 'livefiles.mjs',
  // the brief and Check my world
  'brief.mjs', 'worldcheck.mjs',
  // the words box: finding, links and files; lines the AI suggests; director defaults; the AI's look at the view
  'wordsinput.mjs', 'briefguess.mjs', 'filmworld.mjs', 'lookvision.mjs',
  // seam P1 begin
  'actions.mjs',
  // seam P1 end

  // seam P2 begin
  'director.mjs',
  // Look check
  'lookcheck.mjs', 'lookcheckwords.mjs',
  // Ground tool
  'ground.mjs',
  // falling and colliding
  'motion.mjs', 'physics.mjs', 'falling.mjs', 'play.mjs',
  // seam P2 end

  // seam P3 begin
  'multicam.mjs',
  // seam P3 end

  // seam P4 begin
  'camrig.mjs',
  // seam P4 end

  // the Relief view setting
  'relief.mjs',

  // free materials on surfaces
  'assettargets.mjs',

  // seam P5 begin
  'glbimport.mjs',
  // Fab: what may leave this browser, zips and too-large models
  'fab-refs.mjs', 'leaving.mjs', 'modelzip.mjs', 'modelshrink.mjs', 'bibleref.mjs',
  // a model made from one picture, on the person's own account
  'picturemesh.mjs',
  // a new movement described in words, made on the person's own account (site/editor/act-panel.js)
  'motionjob.mjs',
  // View Maker's three starts: a 3D place made on the person's own account
  'scanjob.mjs',
  // walking further into a place made from one picture (site/editor/step-in.js)
  'stepin.mjs',
  'glbmerge.mjs',
  'modelfiles.mjs',
  'weather.mjs',
  'picturebuild.mjs',
  // seam P5 end

  // seam P8 begin
  'scenesound.mjs', 'soundmake.mjs', 'soundfilm.mjs',
  // seam P8 end

  // the Look: how a world is drawn (styles, levels, detailed shapes and surfaces)
  'finish.mjs', 'programkeep.mjs', 'richdraw.mjs', 'richkinds.mjs', 'surfaces.mjs',
  // the Look: the numbers of soft corner shadows, sun rays and lens blur
  'lightmath.mjs',
  // the Look's ground: grass, flowers, stones, ground colour
  'groundcover.mjs', 'groundshapes.mjs', 'groundsurfaces.mjs', 'groundrich.mjs',
  // the Look: buildings and street things, piece by piece
  'richbuildings.mjs', 'buildkit.mjs', 'buildsurfaces.mjs', 'build-houses.mjs', 'build-towers.mjs', 'build-street.mjs', 'build-car.mjs', 'flagsurface.mjs',
  'surfacekinds.mjs',   // Look: glass, windows, glow (imported for its effect only, which the copier does not follow)
  // Look: water
  'water.mjs', 'water-surface.mjs',

  // sway: loose parts lag and settle
  'sway.mjs', 'swaywords.mjs',
  // animals' legs, wings and tails while they walk
  'gait.mjs',
  // vehicles keep to the roads
  'drive.mjs',
  // clothes and hair by a typed sentence
  'lookwords.mjs',
  // effects picker
  'effects.mjs', 'dig.mjs', 'effects-particles.mjs',
  // real trees: the three extra kinds, their sentences, their shapes and how they are drawn
  'kinds-trees.mjs', 'treewords.mjs', 'treeshapes.mjs', 'treesurfaces.mjs', 'treerich.mjs',

  // plan item 9: talk to build
  'talk.mjs',
  // Connectors page
  'connectors.mjs',
  // Templates page (pulls in the content modules under src/templates/)
  'templatecatalog.mjs',
  // seam P9b begin
  'livelink.mjs',
  'livemsg.mjs',
  'phonepose.mjs',
  'qr.mjs',
  // seam P9b end
  // walking routes (Recast)
  'navmesh.mjs', 'crowdwalk.mjs',
  // Templates: animal shapes, characters, animals and film layouts
  'kinds-animals.mjs', 'templates/people.mjs', 'templates/animals.mjs', 'templates/films.mjs',
  // Templates: urban places
  'templates/urban.mjs',
  // templates: nature places
  'templates/nature.mjs', 'kinds-nature.mjs',
  // Templates: indoor places
  'templates/indoor.mjs',
  // Free assets from Poly Haven (the service code; the saved names are in polyhaven-refs.mjs)
  'polyhaven.mjs',
  // Free models from Sketchfab (the saved names and credit lines are in sketchfab-refs.mjs)
  'sketchfab.mjs',
  // things from the Syok Community: the sentences and the service (the saved names and credit lines: community-refs.mjs, model-credits.mjs)
  'community.mjs', 'community-words.mjs', 'model-stamp.mjs',
  // sentences that ask for a real thing from Poly Haven
  'thingwords.mjs',
  // "Walk the camera down a street" (pulls in streetroute.mjs)
  'streetcamera.mjs',
  // what the AI really changed, and the logbook of it
  'worlddiff.mjs', 'logbook.mjs',
  // Find a place by name
  'placesearch.mjs',
  // Draw the area on a small map
  'drawarea.mjs',
  // later P7: film (imported by the browser layer only)
  'longshot.mjs', 'aimark.mjs', 'spendcap.mjs',
  // Photo picture: the sums behind the path-traced picture of the view
  'photopic.mjs',
  // the fronts of the map's buildings as ordinary shapes, for Photo picture
  'frontsolid.mjs',
  // an imported 3D person: its skeleton and its own bones (site/editor/person-model.js)
  'personrig.mjs', 'personbones.mjs',
  // the floor outline and soles of a cast person drawn as their own 3D model
  'ownfigure.mjs',
];
const root = new URL('../', import.meta.url);

// Every module reachable from ENTRY through relative imports, sorted.
export function closure() {
  const seen = new Set();
  const visit = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const text = readFileSync(new URL('src/' + rel, root), 'utf8');
    for (const m of text.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      visit(new URL(m[1], 'file:///src/' + rel).pathname.replace('/src/', ''));
    }
  };
  ENTRY.forEach(visit);
  return [...seen].sort();
}

export const TARGET = 'site/editor/src/';

if (process.argv[1]?.endsWith('build-site.mjs')) {
  for (const rel of closure()) {
    const to = new URL(TARGET + rel, root);
    mkdirSync(dirname(to.pathname), { recursive: true });
    writeFileSync(to, readFileSync(new URL('src/' + rel, root)));
    console.log('copied src/' + rel + ' -> ' + TARGET + rel);
  }
}
