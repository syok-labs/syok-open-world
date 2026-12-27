// Every button does something, with an empty world, signed out: every other page. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-3", groups: ["tools", "work"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
