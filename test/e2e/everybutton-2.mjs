// Every button does something: the Scene Builder, signed in, template world, but a person (everybutton-10). See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-2", groups: ["scene"], except: "a person with a route", without: "#act-box", combos: [{ signed: true, world: "template" }] }) ? 0 : 1);
