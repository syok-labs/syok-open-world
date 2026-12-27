// Every button does something: Lighting, Mesh Maker, Splat Viewer and Film Editor, signed in, template world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-6", groups: ["stage"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
