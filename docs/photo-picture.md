# Photo picture

Export menu → **Photo picture** (or say "make a photo of this"). It draws the view you see now with real light bounces (path
tracing), in your own browser on your own graphics chip, and lets you save it as a PNG or keep it in the Library. Nothing is sent
anywhere. It needs WebGPU: a current Chrome or Edge on a computer.

## What you get

- The picture appears after the first pass and gets cleaner: "Pass 12 of 100, about 40 seconds left". The time is measured from the
  passes done so far; before two passes there is no estimate.
- **Quality**: Quick (about 60 passes) or Fine (about 300). **Size**: Automatic, 960, 1280 or 1920 wide, in the view's own shape
  (never taller than 2160). Automatic is 960, or 1280 for a large view on a computer that reports 8 GB or more.
- **Stop** keeps what is on screen. **Close** ends the work and frees the memory. The 3D view rests while the picture is made.
- Map credits (and the Dutch aerial photo's credit) are written along the bottom of the picture, as View Maker's pictures have them.

## How it works

| File | Part |
| --- | --- |
| `site/editor/finish.js` `grab(scene, camera, fn)` | runs `fn` inside one drawing with the Look, so the sky, the endless ground, lamps and sun are in the scene; at level plain that one drawing is made at good |
| `site/editor/photo-copy.js`, `photo-sky.js` | copy what is drawn into ordinary materials and pictures (the page's own shaders cannot be path traced) |
| `src/photopic.mjs` | the pure parts: size, time left, limits, words, texture maths, the pose of people and animals |
| `site/editor/photo-picture.js` | the panel |
| `site/vendor/pathtracer/` | three 0.188.0, three-gpu-pathtracer 0.0.31 and three-mesh-bvh 0.10.1 (all MIT), about 1.5 MB, fetched only when the button is pressed |

To rebuild the bundle: `(cd tools/pathtracer && npm install) && node scripts/build-pathtracer.mjs`, then put the printed sha256
values into `policy/vendor.json`.

## What a photo picture does not draw

The result line names what was left out of that picture: falling rain or snow, fire and smoke effects, captured scans, some special
surfaces, and the far haze. In rain and snow the haze is thick on the page, so those pictures look clearly sharper than the view.

Also different from the page:

- Weathering on walls and roofs (dirt, streaks, moss) is not copied.
- Stains on paving and roads are simpler.
- Water is a smooth mirror with fixed ripples; it has no moving waves, foam or shore line.
- Leaves are made lighter and half of them cast no shadow, in place of the page's sunlight through leaves.
- A sky photo that things stand in is drawn as the page draws it, but its ground cannot catch shadows.
- Names over people, outlines, camera shapes and other helpers are left out, and a selected item has its own colours.

## Limits

A world is refused with a sentence when its shapes take more triangles than the graphics chip's largest store can hold (at most
1,500,000 kept once for each shape, 600,000 on a computer reporting 4 GB or less), or when it shows more than 6,000,000 triangles
counting every copy. These limits are worked out from the size of the stored data; they have **not** been tried on a real chip.
The largest picture proven on a real chip is 176,000 triangles at 900 wide (Intel UHD 620, 63 passes in 52 seconds, the prototype
this is built from).

## What is tested, and what only by hand

A test machine has no graphics chip, and path tracing crashes headless Chrome's software WebGPU. So CI **does not path trace**.

- `test/photopic.test.mjs`: sizes, time left, limits, words, texture maths, water colours against `water-surface.mjs`, the skeleton
  pose against three.js's own.
- `test/e2e/photopic.mjs`: the path tracer is replaced by a stand-in that draws the copied scene the ordinary way; its colours are
  compared with the page's own view (lower three fifths, within 20 of 255 for the whole and 24 for patches), and the panel's states
  are checked.

Proven only by hand, and still to be done for this code: the path tracer itself on a real graphics chip (the bundle's build, the
materials and sky going into it, the time estimate, Stop during the work, and a lost or stuck chip). To try it, open the page in
Chrome or Edge, load City park and press Export → Photo picture.
