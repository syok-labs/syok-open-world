// Every button does something: View Maker, Layout Builder and Picture Maker, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-3", groups: ["layout"], combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
