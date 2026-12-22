# Plan list

One list, one status per item, with evidence. Status: done (proven), in progress, not started. "Done" needs a link or a command that shows it.

## Phase 0: Ground rules

| Item | Status | Evidence |
|---|---|---|
| Public repo, Apache-2.0, NOTICE with Blockout credit, README with the open line | done | github.com/syok-labs/syok-open-world, files LICENSE, NOTICE, README.md on main |
| Licence gate (fails on a model or library outside the approved list) | done | policy/approved.json, src/gate.mjs, test/gate.test.mjs (red on a non-commercial model, green once removed). Merged in PR #1, public run green on main bdf2dc5. |
| World file format, five layers, save and reload unchanged | done | src/world.mjs, test/world.test.mjs. Merged in PR #1, public run green on main bdf2dc5. |
| Operation schema (words become checked operations) | done | src/ops.mjs, test/ops.test.mjs. Merged in PR #1, public run green on main bdf2dc5. |
| Plan list in the repo | done | this file Merged in PR #1, public run green on main bdf2dc5. |
| Page shell at syok-ai.com/syok-open-world, sign-in bridge, sync check against the Syok website copy | not started | |
| Trial job: Syok Code builds and tests a 3D scene (headless browser, screenshots) | not started | unproven on record |
| Hands-on comparison of open director stages (Blockout, 3D Director Desk, Director Stage), one choice | not started | front-runner: Blockout's code in the browser (decision 1) |
| Test: three.js generators and the splat viewer (Spark) share one scene on a weak laptop | not started | also try three.js GaussianSplat object |
| Confirm the free built-in AI model needs no key, against current code | not started | |
| Trial 1: twenty varied sentences each give a usable scene (one week, stop rule) | not started | |
| Trial 2: captured place stays recognisable after a video engine repaints a whitebox shot (one week, stop rule) | not started | |
| Trademark search by a professional before the name is fixed | not started | owner's call |

Phases 1 to 9 follow the masterplan; items are added here when their phase starts.
