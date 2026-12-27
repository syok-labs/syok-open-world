// Every button does something: the tool pages, signed in, template world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-4", groups: ["tools"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
