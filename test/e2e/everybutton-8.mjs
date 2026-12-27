// Every button does something: the work, settings and developer pages, signed in, template world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-8", groups: ["work"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
