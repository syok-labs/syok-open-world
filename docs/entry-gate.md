# Entry gate

The page opens with a near-black full-window gate: the name "Syok Open World" top left and one round ENTER button in the middle. Pressing it (click, Enter or Space) fades the gate out and shows the front door as a frosted-glass card over a blurred backdrop drawn with CSS gradients. Only the layout idea (black gate, one ring, glass card) is borrowed; the drawing, wording and code are our own.

- Shown once. Pressing ENTER stores `1` under the key `syok-open-world:entered` in localStorage, inside try/catch. With storage blocked or missing the gate shows on every visit and ENTER still works.
- Skipped when the address has the query flag `gate=off` (for example `index.html?gate=off`), when the key is already set, and when the visitor arrives by a share link (`#world=...`). The flag stores nothing.
- Phones: the gate and the card fit the width; the card scrolls inside the window.
- Motion: the slow ring animation and the fade are CSS and switch off under `prefers-reduced-motion`.
- Tests: the decision is pure in `src/entrygate.mjs` (`test/entrygate.test.mjs`); the page behaviour is `test/e2e/gate.mjs`. Every other e2e test starts as a returning visitor: `test/e2e/page.mjs` sets the stored key before the page runs (marked "updated" in the code), except when a test passes `gate: true`.
