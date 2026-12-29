// Every button does something: the card of a person in the Scene Builder, with every ready movement, signed out, empty world. See everybutton-lib.mjs.
import { crawl } from "./everybutton-lib.mjs";
process.exit(await crawl({ name: "everybutton-9", groups: ["scene"], only: "a person with a route", within: "#shoot-panel", combos: [{ signed: false, world: "empty" }] }) ? 0 : 1);
