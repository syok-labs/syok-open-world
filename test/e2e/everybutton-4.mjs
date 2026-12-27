// Every button does something: View Maker, Layout Builder and Picture Maker, signed in, template world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-4", groups: ["layout"], combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
