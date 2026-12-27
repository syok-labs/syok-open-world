// Every button does something: the Scene Builder, signed in, template world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-2", groups: ["scene"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
