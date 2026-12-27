// Every button does something, with a template world, signed in: the Scene Builder. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-2", groups: ["scene"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
