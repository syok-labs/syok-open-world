// Every button does something: Lighting, Mesh Maker, Splat Viewer and Film Editor, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-5", groups: ["stage"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
