// System status, the "Last save" row: a new visitor who has changed nothing sees a neutral row that is not counted as a fault; after one change
// and no save it needs attention; after Save it works. Signed out, no network.
import { main } from "./page.mjs";

const outside = [];
const beforeGoto = (page, srv) => page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { outside.push(route.request().url()); route.abort("blockedbyclient"); });
async function status(page) {
  await page.evaluate(() => { document.getElementById("status-summary").textContent = ""; document.getElementById("acct-status").click(); });
  await page.waitForFunction(() => /attention/.test(document.getElementById("status-summary").textContent));
  const got = await page.evaluate(() => {
    const row = document.querySelector('#status-rows li[data-row="save"]');
    return { state: row.dataset.state, label: row.querySelector(".status-state").textContent, text: row.querySelector("small").textContent,
      problems: document.querySelectorAll('#status-rows li[data-state="problem"]').length, summary: document.getElementById("status-summary").textContent };
  });
  await page.click("#status-close");
  return got;
}
const counted = (got, assert) => assert.match(got.summary, new RegExp(`, ${got.problems} needs? attention,`));
let before;

const steps = [
  { name: "a new visitor: nothing to save yet, not counted as needing attention", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    before = await status(page);
    assert.equal(before.state, "none"); assert.equal(before.label, "Nothing to save yet");
    assert.match(before.text, /new world with no changes/);
    counted(before, assert);
  } },
  { name: "one change and no save: the row needs attention and is counted", async run({ page, assert }) {
    await page.click("#starter-shoot");
    const got = await status(page);
    assert.equal(got.state, "problem"); assert.equal(got.label, "Needs attention");
    assert.equal(got.problems, before.problems + 1); counted(got, assert);
  } },
  { name: "Undo back to the new world: neutral again; after Save it works", async run({ page, assert }) {
    await page.click("#undo");
    assert.equal((await status(page)).state, "none");
    await page.click("#save");
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    const got = await status(page);
    assert.equal(got.state, "ok"); assert.equal(got.problems, before.problems);
    assert.deepEqual(outside, []);
  } },
];
await main(steps, { beforeGoto, screenshot: "status.png" });
