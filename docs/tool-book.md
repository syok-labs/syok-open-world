# The tool book and the rules for adding a tool

The people who use Open World are beginners. These are the owner's rules:

> Target user of Open World are beginner. So, all tools must have a description when the mouse pointer hovers around it. The built-in AI must also know which tool to use to accomplish the job. Never expect user to find tools by themselves. Fully automated if possible. Write it in the rules for AI to pick up.

## Rules for anyone (person or AI) who adds or changes a tool

1. **A tool is not finished until it has an entry in `src/toolbook.mjs`.** The entry is the one place the tool is written down: `id`, `name`, `where`, `tip`, `asks`, `does`, `auto`, `ops`, `spends`, `effect`. Write it in beginner words, from what the code really does. `effect` is `reads` (changes nothing in the world), `changes` (adds or alters things) or `removes` (can delete something from the world); a tool that runs other tools takes the strictest effect of anything it can run. The AI is told it, and the help list shows it.
2. **Every control carries `data-tip`.** One sentence, 3 to 20 words, ending with a full stop, saying what the control does. It must not only repeat the label. This includes controls made in code, hidden file boxes, disabled buttons (say why they are off) and links. Code that makes controls through a helper takes the tip as an argument of the helper. Do not use `title` for new controls.
3. **A tool is not finished until a plain sentence reaches it through `pickTool`** (`src/toolpick.mjs`). Add `asks` phrases a beginner might say, and add those sentences to `test/toolbook.test.mjs`. An ordinary build sentence must still reach no tool.
4. **Never expect the person to find a tool.** If something can run by itself safely and for free, make it run by itself and say so in `auto`.
5. **Anything that can cost money or credits keeps its estimate, tick and press.** Set `spends: true`. The picker may open such a tool; it must never press its send button.
6. **Do not grow a prompt to teach a tool.** The picker uses no model and no network.
7. **A tool that lets the AI change the world says what really changed.** Use `reportChange` from `site/editor/ai-changes.js` with the world before and after: it gives the line to show ("Words box: Added 2 trees." or "Words box: Nothing changed.") and writes the logbook row under Settings > Logbook. Never report success from the number of operations.

## What checks these rules

| Check | Where |
| --- | --- |
| Shape of every entry, unique ids, real pages, real operations | `test/toolbook.test.mjs` |
| Sentences that must reach each tool, and build sentences that must reach none | `test/toolbook.test.mjs` |
| Every static control of `site/index.html` and `site/editor/phone.html` has `data-tip` | `test/toolbook.test.mjs` |
| Every control of every page, panel and section has a good description; hover, focus, long press and Escape | `test/e2e/tips.mjs` |
| A sentence opens the right tool and says so; a build sentence still builds | `test/e2e/toolpick.mjs` |

The browser test cannot reach controls that only appear after signing in or after a paid result, so rule 2 matters most there: give the helper the tip.

## How the description shows

`site/editor/tip.js` draws one bubble for the whole page: on mouse hover after a short wait, on keyboard focus, and on a long press on a touch screen. Escape, scrolling and leaving close it. A very large drawing surface (more than half the window both ways) shows its description on keyboard focus only.

## How the picker behaves

The typed words box and Talk ask `pickTool` first. A request the director already does is left to the director. When a sentence clearly asks for another tool, the page opens it and says `Opened <name>: <what it does>`. Every other sentence goes to the words box unchanged. Asking "what can you do", "what tools are there" or "help" lists all tools with links.

## The Look check

`src/lookcheck.mjs` lists things about the world that make it look fake and offers one fix for each. Its box is "Look check" (tool book id `look-check`). The sentences "what looks fake" and "check the look" open it; "fix what looks fake" and "fix the look" fix everything that can be fixed, as one Undo step (`src/lookcheckwords.mjs`). It never changes anything by itself.
