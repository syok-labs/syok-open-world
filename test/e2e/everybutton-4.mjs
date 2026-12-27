// Every button does something, with a template world, signed in: every other page. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-4", groups: ["tools", "work"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
