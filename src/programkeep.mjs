// Keeps shader programs from being thrown away and built again.
//
// three.js builds one shader program for each kind of material under each set of lights, and throws a program away when the last material that
// was drawn with it is let go. Scene Builder puts the scene's objects together again on every change to the world, with new materials. So a
// change that also switches the lights (the lamps coming on at dusk, the sun's shadow going) left the day's programs with no material, and coming
// back to the day built them all again: about a second each time on a small graphics chip (measured on an Intel UHD 620, 9 to 16 programs).
//
// The keeper is handed every material that leaves the scene. When the scene has been drawn it lets them go, except one material for each
// program that would otherwise be left with none. Those few are kept (the oldest go first past `limit`), so each program is built once.
//
// programsOf(material) -> the programs that material was drawn with (any iterable), or nothing. Pure: no three.js, no DOM.
export function createProgramKeeper({ programsOf, limit = 96 }) {
  const retired = new Set();
  let keepers = [];
  return {
    // materials that have just left the scene
    retire(materials) { for (const m of materials ?? []) if (m) retired.add(m); },
    waiting: () => retired.size,
    kept: () => keepers.length,
    // inUse: a Set of the materials of everything in the scene now. Returns how many materials were let go.
    settle(inUse) {
      const live = new Set();
      const add = (m) => { for (const p of programsOf(m) ?? []) live.add(p); };
      const alone = (m) => { for (const p of programsOf(m) ?? []) if (!live.has(p)) return true; return false; };
      for (const m of inUse) add(m);
      const next = [];
      let gone = 0;
      for (const m of [...keepers, ...retired]) {
        if (inUse.has(m)) continue;                       // a shared material the scene uses again: the scene holds it now
        if (alone(m)) { next.push(m); add(m); } else { m.dispose(); gone++; }
      }
      retired.clear();
      while (next.length > limit) { next.shift().dispose(); gone++; }
      keepers = next;
      return gone;
    },
    // lets everything go (the view is closing)
    dispose() { for (const m of [...keepers, ...retired]) m.dispose(); keepers = []; retired.clear(); },
  };
}
