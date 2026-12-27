// Every button does something: the tool pages, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-3", groups: ["tools"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
