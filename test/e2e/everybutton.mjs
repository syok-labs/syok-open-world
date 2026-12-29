// Every button does something: the Scene Builder, signed out, empty world, but a person (everybutton-9). See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton", groups: ["scene"], except: "a person with a route", without: "#act-box", combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
