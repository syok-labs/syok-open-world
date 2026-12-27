// Every button does something, with an empty world, signed out: the Scene Builder. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton", groups: ["scene"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
