# Licence notes: two open owner reads (fact notes, not legal advice)

Written 24 Dec 2026. **This is not legal advice.** It lists what the licence texts say, in their own words, what the repository ships, and what I could not settle. Where a sentence is my reading it says so. A lawyer should answer the questions at the end.

## (i) OpenStreetMap data in exported and shared worlds (ODbL 1.0)

Sources read in full on 24 Dec 2026: the ODbL 1.0 legal text, https://opendatacommons.org/licenses/odbl/1-0/ ; the OSM Foundation's guideline "Produced Work - Guideline" (status on the page: "Endorsed by the OSMF board 2014-06-06"), https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline (read as wiki source text); and https://www.openstreetmap.org/copyright .

### What the ODbL says

Definitions (section 1.0):

- "**Produced Work**" is "a work (such as an image, audiovisual material, text, or sounds) resulting from using the whole or a Substantial part of the Contents (via a search or other query) from this Database, a Derivative Database, or this Database as part of a Collective Database."
- "**Derivative Database**" is "a database based upon the Database, and includes any translation, adaptation, arrangement, modification, or any other alteration of the Database or of a Substantial part of the Contents. This includes, but is not limited to, Extracting or Re-utilising the whole or a Substantial part of the Contents in a new Database."
- "**Substantial**" means "substantial in terms of quantity or quality or a combination of both. The repeated and systematic Extraction or Re-utilisation of insubstantial parts of the Contents may amount to the Extraction or Re-utilisation of a Substantial part of the Contents."
- "**Publicly**" means "to Persons other than You or under Your control by either more than 50% ownership or by the power to direct their activities".
- "**Collective Database**" is "this Database in unmodified form as part of a collection of independent databases in themselves that together are assembled into a collective whole. A work that constitutes a Collective Database will not be considered a Derivative Database."

Conditions (section 4):

- **4.2** If You Publicly Convey the Database or a Derivative Database: do so only under ODbL (or a licence allowed by 4.4), include a copy of the licence or its URI, and keep copyright and licence notices intact.
- **4.3 Notice for using output.** "Creating and Using a Produced Work does not require the notice in Section 4.2. However, if you Publicly Use a Produced Work, You must include a notice associated with the Produced Work reasonably calculated to make any Person that uses, views, accesses, interacts with, or is otherwise exposed to the Produced Work aware that Content was obtained from the Database, Derivative Database, or the Database as part of a Collective Database, and that it is available under this License." The licence's own example notice: "Contains information from DATABASE NAME, which is made available here under the Open Database License (ODbL)." with the database name hyperlinked to the database and "Open Database License" hyperlinked to the licence text, or the plain URLs if links are not possible.
- **4.4 Share alike.** "Any Derivative Database that You Publicly Use must be only under the terms of: i. This License; ii. A later version of this License similar in spirit to this License; or iii. A compatible license." 4.4(b): "Extraction or Re-utilisation of the whole or a Substantial part of the Contents into a new database is a Derivative Database and must comply with Section 4.4." 4.4(c): "A Derivative Database is Publicly Used and so must comply with Section 4.4. if a Produced Work created from the Derivative Database is Publicly Used." 4.4(d): You "must not add Contents to Derivative Databases ... that are incompatible with the rights granted under this License."
- **4.5 Limits of share alike.** 4.4 does not apply (a) to a Collective Database ("but this License still applies to this Database or a Derivative Database as a part of the Collective Database"); (b) "Using this Database, a Derivative Database, or this Database as part of a Collective Database to create a Produced Work does not create a Derivative Database for purposes of Section 4.4"; (c) to use of a Derivative Database "internally within an organisation".
- **4.6 Access to Derivative Databases.** "If You Publicly Use a Derivative Database or a Produced Work from a Derivative Database, You must also offer to recipients of the Derivative Database or Produced Work a copy in a machine readable form of: a. The entire Derivative Database; or b. A file containing all of the alterations made to the Database or the method of making the alterations to the Database (such as an algorithm), including any additional Contents, that make up all the differences between the Database and the Derivative Database." It must be "free of charge if distributed over the internet".
- **1.0 "Convey"** excludes "interaction with a user through a computer network, or creating and Using a Produced Work, where no transfer of a copy of the Database or a Derivative Database occurs."

### What the OSM Foundation guideline says

- "The published result of your project is either a Produced Worked or a Derivative Database within the meaning of the ODbL. If the published result of your project is intended for the extraction of the original data, then it is a database and not a Produced Work. Otherwise it is a Produced Work. However, if you publish a produced work, the underlying database has to be published as well (or alternations to the original database as is the case of derived databases), according to section 4.6 of ODbL."
- "We can clearly define things that are USUALLY Produced Works: .PNG, JPG, .PDF, SVG images and any raster image; a map in a physically printed work." and "Database dumps are usually not Produced Works, e.g a Planet dump."
- "The basic idea means that you can release your map under any license that you like and also add other separate distinct layers to your map from sources with incompatible licensing terms."
- The guideline's "Examples" section says "None". The page points to a community wiki page for discussion and says that text "is NOT part of the formal guideline".
- https://www.openstreetmap.org/copyright : where you use OSM data you must "Provide credit to OpenStreetMap by displaying our attribution notice" and "Make clear that the data is available under the Open Database License"; "If you alter or build upon our data, you may distribute the result only under the same license." Different attribution rules apply to a browsable map, a printed map or a static image; the page says you may link to the copyright page to make clear the data is under the ODbL.

### What Syok Open World actually does with the data (read from the code, this branch)

- The page loads OpenStreetMap-derived building and road tiles (OpenFreeMap vector tiles) and turns them into items in its own `map_data` layer in metres (`src/mapbuild.mjs`, `src/mapitems.mjs`, `src/geo.mjs`). `checkMapCredits` in `src/geo.mjs` refuses a save where a map layer has no credit text, and `src/mapplan.mjs` ties each credit line to its source. The credit text for OSM is `osmCreditLine()` in `src/geo.mjs`.
- The credit is written into the GLB (`asset.copyright` and `asset.extras`, `src/glb.mjs`, tested in `test/e2e/mapload.mjs`) and into the world file layer.
- A **world file** (JSON) holds the extruded footprints and roads as editable items, with their positions and heights. A **GLB** holds meshes.

### Facts that follow, and what stays open

1. A raster still or a clip rendered from the scene is the kind of thing the guideline calls "USUALLY" a Produced Work. The ODbL then asks for a notice (4.3), not for share alike.
2. A world file that carries the buildings and roads as editable data is *intended* to be loaded again and edited. The guideline's test is "intended for the extraction of the original data". Whether that makes a shared world file a "Derivative Database" (then 4.4 share alike and 4.6 access apply when it is shared Publicly) or only a work that contains Contents is **not decided by the texts above**; the guideline gives no example. My reading: it is at least arguable either way, so this is a question for a lawyer, not something to settle by wording in the UI.
3. A GLB with the OSM-derived meshes in it could be called a Produced Work (a 3D rendering of query results) or an extraction of Contents into a new file. The texts do not say. Same question.
4. 4.6 as written covers "a Produced Work from a Derivative Database", while the OSMF guideline sentence says that if you publish a Produced Work "the underlying database has to be published as well (or alternations ...)". These two do not read the same. Another question for the lawyer.
5. **Mixing layers.** The guideline's "separate distinct layers" idea and ODbL 4.5(a) (Collective Database) support keeping the OSM layer apart from the user's own work, which is the design the masterplan already chose. Whether a world file that holds both in one JSON is a collective database or one database is also not answered by the texts.
6. **Credit wording** in the product is `osmCreditLine()` plus the tile provider's own line (see `docs/phase3-map-loading.md`). It names OpenStreetMap contributors and ODbL with a link to the OSM copyright page, which matches what the OSM copyright page asks for ("credit" plus "make clear ... Open Database License"). I did not check it against the OSM attribution guidelines page for each way a world is shown (a still, a clip, a GLB opened elsewhere): the credit is in the files, but a clip rendered to MP4 carries no credit text of its own.
7. The whole-document Share Alike duty of ODbL concerns the *database*, not the user's own added buildings, scripts or media; 4.4(d) says added Contents must not be incompatible with the licence if added to a Derivative Database. Whether user-added items inside the same world file would be "Contents added to a Derivative Database" is again the question in point 2.

## (ii) The OCR engine's image libraries

### What we ship (read from the repository and the npm package)

- `policy/components.json` lists `tesseract.js` 7.0.0 (Apache-2.0), `tesseract.js-core` 7.0.0 (Apache-2.0, "Tesseract compiled to WebAssembly (SIMD, LSTM only) ... contains Leptonica and image libraries") and two language models (Apache-2.0). `policy/vendor.json` pins the files by SHA-256.
- The file is `site/vendor/tesseract/tesseract-core-simd-lstm.wasm.js`. I ran `npm pack tesseract.js-core@7.0.0` and compared: the file is **byte for byte the npm file** (`cmp` found no difference). The package holds the WebAssembly inside that file and ships no licence file for the C libraries; its `LICENSE` is Apache-2.0 (the same text as `site/vendor/tesseract/LICENSE-CORE`).
- The package's source repository lists its submodules in `.gitmodules` (read at tag v7.0.0): Leptonica, libjpeg (from the LuaDist mirror), giflib, libpng, libtiff, libwebp, zlib, Tesseract (a fork) and openlibm.
- **What is really inside the binary** (strings in `tesseract-core-simd-lstm.wasm`, read 24 Dec 2026): libpng messages and the version string `1.6.38.git`; zlib `1.2.12`; JPEG library messages and the line `Copyright (C) 2014, Thomas G. Lane, Guido Vollbeding`; libtiff messages (`libtiff does not allow writing more than 2147483647 bytes in a tag`, `LIBTIFF_STRILE_ARRAY_MAX_RESIZE_COUNT`); WebP reader and writer; Leptonica (`pixReadMemWebP`, many "Leptonica" parameter texts); Tesseract version `5.1.0-288-g2a9c1`. **Not readable from the binary:** the exact versions of Leptonica, libtiff, libwebp and the JPEG library (the JPEG line above matches an IJG release from 2014; I did not identify the release).
- Before this change `NOTICE` said only that these libraries are inside, named their licences in a few words, and said the four were "not named on policy/approved.json; the owner should confirm them". It did not hold the licence texts.

### Each licence, at its primary source, and the exact obligation

All quotes read on 24 Dec 2026.

**Leptonica** (https://raw.githubusercontent.com/DanBloomberg/leptonica/master/leptonica-license.txt , "Copyright (C) 2001-2020 Leptonica. All rights reserved."). Two-clause BSD. Condition 2: "Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution." Condition 1 (source) does not apply to us. *Obligation:* the copyright line, the two conditions and the disclaimer must appear in documentation or other materials that accompany the binary. *Was it met?* No: `NOTICE` named the licence but did not hold the text. **Fixed in this change:** the full text is now in `NOTICE`.

**libpng** (https://raw.githubusercontent.com/glennrp/libpng/v1.6.38/LICENSE , "PNG Reference Library License version 2", copyright 1995-2022 The PNG Reference Library Authors and others). Terms: "Permission is hereby granted to use, copy, modify, and distribute this software, or portions hereof, for any purpose, without fee, subject to the following restrictions: 1. The origin of this software must not be misrepresented ... If you use this software in a product, an acknowledgment in the product documentation would be appreciated, but is not required. 2. Altered source versions must be plainly marked as such ... 3. This Copyright notice may not be removed or altered from any source or altered source distribution." *Obligation for an unmodified binary:* no notice is required; an acknowledgment is "appreciated, but is not required"; do not misrepresent origin. *Was it met?* Yes as far as the text goes. Added anyway: the notice, so the credit is there. (Libpng 1.6.38 is after 1.6.35, so licence version 2 applies per the file's own version split: "License version 1 (for libpng 0.5 through 1.6.35)".)

**IJG JPEG library** (the README of the IJG source release, https://www.ijg.org/files/jpegsrc.v9d.tar.gz , section LEGAL ISSUES; this is release 9d, 2020, and **not the release we ship** because the binary's line says 2014, so the wording could differ in the shipped version: *check the README of the actual release*). Conditions in that README: "(1) If any part of the source code for this software is distributed, then this README file must be included, with this copyright and no-warranty notice unaltered ... (2) If only executable code is distributed, then the accompanying documentation must state that 'this software is based in part on the work of the Independent JPEG Group'. (3) Permission for use of this software is granted only if the user accepts full responsibility for any undesirable consequences; the authors accept NO LIABILITY for damages of any kind." And: "Permission is NOT granted for the use of any IJG author's name or company name in advertising or publicity relating to this software or products derived from it." *Obligation for us:* we distribute executable code only, so the documentation must say the quoted sentence; do not use the authors' names in advertising. *Was it met?* No: the sentence was not in `NOTICE`. **Fixed in this change.**

**libtiff** (https://gitlab.com/libtiff/libtiff/-/raw/master/LICENSE.md , "Copyright © 1988-1997 Sam Leffler, Copyright © 1991-1997 Silicon Graphics, Inc."). "Permission to use, copy, modify, distribute, and sell this software and its documentation for any purpose is hereby granted without fee, provided that (i) the above copyright notices and this permission notice appear in all copies of the software and related documentation, and (ii) the names of Sam Leffler and Silicon Graphics may not be used in any advertising or publicity relating to the software without the specific, prior written permission of Sam Leffler and Silicon Graphics." The same file adds the Berkeley notice for `tif_lzw.c`: "Redistribution and use in source and binary forms are permitted provided that the above copyright notice and this paragraph are duplicated in all such forms and that any documentation, advertising materials, and other materials related to such distribution and use acknowledge that the software was developed by the University of California, Berkeley." *Obligation:* the copyright notices and permission notice must appear "in all copies of the software and related documentation"; the Berkeley paragraph must be duplicated in binary form too and the documentation must acknowledge that the software (the LZW code) was developed by the University of California, Berkeley; no use of the names in advertising. *Was it met?* No. **Fixed in this change:** both notices are in `NOTICE`, with a plain sentence that the LZW code was developed by the University of California, Berkeley. I did not check whether the shipped libtiff version compiles `tif_lzw.c` (it is in the default build); including the notice costs nothing.

**libwebp, giflib, openlibm (added in a later change, 24 Dec 2026).** Read at their sources: libwebp `COPYING` (https://raw.githubusercontent.com/webmproject/libwebp/main/COPYING): "Copyright (c) 2010, Google Inc. All rights reserved." three-clause BSD; the second condition says "Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution", the third bars the name of Google in endorsement. giflib `COPYING` from the `mirrorer/giflib` repository that the tesseract.js-core `.gitmodules` (tag v7.0.0) names: "Copyright (c) 1997 Eric S. Raymond", MIT: "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software." openlibm `LICENSE.md` (https://raw.githubusercontent.com/JuliaMath/openlibm/master/LICENSE.md): "OpenLibm contains code that is covered by various licenses": MIT (Julia project), ISC (Stephen L. Moshier), FreeBSD msun 2-clause BSD (binary form must reproduce the notice), FDLIBM (Sun Microsystems: "freely granted, provided that this notice is preserved"), and LGPL only for the test files. *Was it met?* No: `NOTICE` named the licences but held no text. **Fixed in this change:** the texts are in `NOTICE`. *What is still open:* (a) the versions inside the binary were not identified, and I read each licence file on the default branch (libwebp, openlibm) or in the mirror (giflib), not at the exact commit of the submodule; (b) openlibm source files can carry their own copyright lines (derived from OpenBSD and FreeBSD) that `LICENSE.md` does not repeat, and I did not read the source files one by one; (c) the libwebp repository also has a `PATENTS` file (an additional patent grant), which I fetched but did not copy; it is not a condition of the BSD licence text. zlib (Zlib) is still not given a notice: its licence needs none for a binary. BSD-3-Clause, MIT, BSD-2-Clause and ISC are on `policy/approved.json`; the FDLIBM notice (Sun Microsystems) is a permissive notice that is not named there.

### Is `NOTICE` where it needs to be?

`NOTICE` sits at the repository root and is linked from the page's front door ("Credits and third-party licences (file NOTICE)", `src/frontdoor.mjs`), pointing at the file on GitHub. It is **not** copied into `site/`, so a visitor of the site itself gets the binary without the notice text beside it; the visitor must follow a link to the repository. Whether a link satisfies "in the documentation and/or other materials provided with the distribution" (Leptonica) and "in all copies ... and related documentation" (libtiff) is a lawyer question. I did **not** add `NOTICE` to the site: `test/site.test.mjs` pins the exact list of shipped files, and that change belongs with the owner's decision.

### Does `policy/approved.json` need changing?

No change was made. The four licences are permissive, but none is named in `policy/approved.json` (the file `NOTICE` already says so). Adding them is the owner's decision; this note only supplies the texts and obligations.

## Questions only a lawyer should answer

1. Is a shared **world file** that stores OSM-derived footprints and roads as editable items a "Derivative Database" (ODbL 4.4, 4.6) or a work that merely contains Contents? Does the answer change if the file also holds the user's own items?
2. Is an exported **GLB** with OSM-derived meshes a "Produced Work" (notice only, 4.3) or a Derivative Database? Does the OSMF guideline sentence "if you publish a produced work, the underlying database has to be published as well" bind us, given that ODbL 4.6 is worded for a Produced Work "from a Derivative Database"?
3. If any of these is a Derivative Database, what exactly must be offered under 4.6 (the world file, or the alteration file or method) and where, for a static site with no accounts?
4. Is the credit that `osmCreditLine()` writes enough for 4.3 in a GLB opened in Blender, in a rendered MP4 that carries no text, and in a screenshot?
5. Does linking to `NOTICE` on GitHub satisfy the Leptonica and libtiff duty to reproduce the notice with a binary served from our own site, or must the text be served beside the file?
6. The IJG sentence "this software is based in part on the work of the Independent JPEG Group" must be in "the accompanying documentation": is `NOTICE` that documentation for a user who only sees the web page?
7. For the exact library versions in the shipped binary (not identified for Leptonica, libtiff, libwebp, giflib, openlibm; the IJG line says 2014 only), is anything else required, and may the unchanged npm file be served under its Apache-2.0 wrapper when the C libraries inside carry their own notice duties?
8. Does the Apache-2.0 `NOTICE` convention allow long third-party licence texts in the same file, or should they sit in a separate file shipped with the vendor folder?

## Effekseer: the runtime and its sample effects (26 December 2026)

Read from two shallow clones: `effekseer/Effekseer` at `b5700082b49bc5f919610880dafddc90211a9a4e` and `effekseer/EffekseerForWebGL` at
`accb827e32e60d3986fe9924237ebe81d98b55f0` (the 1.80.8 release metadata; its Effekseer submodule points at the first commit). This is a reading of
the files, not legal advice.

**Where the runtime comes from.** `npm view` found no official package (`effekseer`, `effekseer-webgl`, `effekseerforwebgl`, `@effekseer/effekseer-webgl`: all E404).
So it is taken from the official release archive `EffekseerForWebGL1.80.8.zip` (github.com/effekseer/Effekseer, release 1808), sha256
`cf52e634f7db0c46d925561341170b0c44cfb33b3299c852ee72018e18fce57e`. The archive holds no licence file for the runtime, so `site/vendor/effekseer/LICENSE` is the
WebGL repository's `LICENSE` at the commit above.

**Runtime files (`effekseer.min.js`, `effekseer.wasm`): MIT.**
- `LICENSE` (WebGL repository): "The MIT License (MIT) Copyright (c) 2011 Effekseer Project".
- `effekseer.min.js` banner and `src/js/license.js`: "This software is licensed under the MIT License."
- The WebAssembly also holds Emscripten's runtime, musl and libc++. Their licences are stated in `NOTICE` from knowledge of the toolchain; they were not read from these files.

**Sample files under `Release/Resources/` (effects, textures): covered by the repository's MIT licence.** No readme or licence file in that folder says otherwise, and a
search of the repository found no "do not redistribute" or "for testing only" note. Each file in the release archive that we ship is byte-identical to the repository's copy.

**What is not clear, so it is not shipped.**
- No file states where each texture came from. PNG metadata names only drawing tools.
- `stonewallnormal_mini.png` looks like a photograph and has no stated origin, so it, `block.efk` and `block.efkmodel` are left out.
- The sounds (`Laser.wav` and others) are left out: they are not needed, and their origin is not stated.
- `Simple_Ring_Shape2.efk` did not load in this runtime and `Simple_Sprite_FixedYAxis.efk` filled the whole view, so neither is shipped.

**Other statements seen, for files we do not ship.** `Effekseer/docs/readme_sample.txt`: "All the licenses of these effects are CC-0." It applies to the editor's own
sample projects (`.efkproj`, which the runtime cannot play). `readme_tool_win.txt`: "As long as you use the sample effect with Effekseer, you can use it freely".
The `ResourceData` and `TestData` submodules were not read.

**Shipped:** `Laser01.efk`, `Laser02.efk`, `Simple_Ring_Shape1.efk` and the six textures they name (`site/vendor/effekseer/samples/`, pinned in `policy/vendor.json`).

## Recast Navigation (walking routes), read 26 Dec 2026. This is not legal advice.

- Packages, pinned from the npm registry (integrity as the registry gives it):
  - `@recast-navigation/core@0.44.0`, sha512-N4YO9JBXrGFf3LkrhXmABa7pEwLHvq/gq6o7pLKKu5A4JAp+A5y/9424ps3cVpO1m7ibh3zlXmeewTut9LeXQw== (SPDX `MIT`, its `LICENSE` file)
  - `@recast-navigation/wasm@0.44.0`, sha512-VNv7xv50cFCdsGd2LdQWZqtLcWXB7nyi4Ilq9t5GMn3GEfCmJEbbeZWSXX5Mgdc4yj71QueTv15V7hPDAQ9gaw== (SPDX `MIT`, its `LICENSE` file)
- Copied: one file from each (no source maps, no examples) and the licence texts. The generators and three packages are not used.
- Recast and Detour (C++) inside the WebAssembly: SPDX `Zlib`; the notice was read at the head of the wasm package's own JavaScript file and is
  kept in `site/vendor/recast/LICENSE-RECAST`. The zlib licence asks that altered sources be marked; these files are not altered.
- Also compiled in, not separately labelled in the npm files (my reading of how Recast's tile cache and Emscripten builds are made, not checked
  inside the binary): FastLZ (`MIT`) and the Emscripten runtime (`MIT` / `NCSA`). Both are permissive; named in NOTICE.

## Jolt Physics (vendored 26 Dec 2026). Fact note, not legal advice

- Package: npm `jolt-physics` 1.1.2, integrity `sha512-rkwIYyagu1O7Kl4LbeUcfoYDKAHXcBl6KuJEXjGLcPWTrWO81sCB5IOMnMkiIjpgr+HnVqcAySAKnYlVW5mKXg==` (checked against the downloaded tarball with openssl).
- SPDX: MIT. Read: the `LICENSE` file inside the package ("Copyright (c) 2022-2024 Jorrit Rouwe", MIT text), the `license` field of its `package.json`, and the licence of the core library, https://raw.githubusercontent.com/jrouwe/JoltPhysics/master/LICENSE ("Copyright 2021 Jorrit Rouwe", MIT text). No other licence file is inside the package.
- Shipped, unchanged: `LICENSE`, `dist/jolt-physics.wasm.js`, `dist/jolt-physics.wasm.wasm` (the single-thread build with a separate WebAssembly file). Not shipped: the multi-thread, asm.js and embedded builds, type files, README.
- The compiled files also hold Emscripten's runtime and the C and C++ libraries it links (see NOTICE). Their texts are not inside the npm package; I did not read them for this build.


- Dutch aerial photo (Beeldmateriaal.nl via PDOK, CC BY 4.0, read 28 Dec 2026): fetched only for Dutch places, credited in the Area panel, About this place and View Maker pictures. Recordings show the picture without a burnt-in credit, so the panel tells the person to keep the credit with them. Details: docs/phase3-map-loading.md (f).
