// Every button does something: the work, settings and developer pages, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-5", groups: ["work"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
