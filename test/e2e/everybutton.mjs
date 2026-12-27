// Every button does something: the Scene Builder, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton", groups: ["scene"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
