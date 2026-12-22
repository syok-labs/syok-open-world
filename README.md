# Syok Open World

An open-source, browser-based 3D world builder. Describe a place in words, get a checked and editable 3D world, shoot it with a virtual camera, and turn the approved shots into film.

Status: Phase 1 in progress. The page has a template-based editor (move, delete, undo, save, export .glb); building a world from words is not wired in yet. Nothing is released yet. The plan, with each item's status and evidence, will live in PLAN.md in this repository.

## What is open and what is Syok

- Open (this repository, Apache-2.0): the editor, the world file format, the operation schema, the licence gate and the tests.
- Syok (syok-ai.com): the hosted page at syok-ai.com/syok-open-world that runs this same code, the sign-in bridge, and the optional app inside Syok. The Syok website copy must match this repository, and a sync check fails when it does not.
- Your own accounts: heavy jobs run on a GPU you rent yourself, and paid video engines run only on your own key. Nothing is bundled.

## Licence

Apache-2.0, see LICENSE. See NOTICE for credits. The planned base is Blockout by Sam Wasserman (Apache-2.0).
