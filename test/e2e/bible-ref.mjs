// e2e for Bible reference files (headless Chrome, software GL, no network). Proves: a text file and a small image can be attached, shown, saved with Save Bible as ONE undo step,
// survive Save to this browser + reload + Load; a PDF, an SVG, a text file renamed .png, a binary file named .txt and an over-size image are refused with a plain message and
// change nothing; Remove works; and neither the files nor the page made any request outside the local server.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#bible-panel", `data-${key}`);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const attach = (page, file) => page.setInputFiles("#bible-ref-file", file);

const steps = [
  { name: "the Reference files input is on the page and accepts only the listed types", async run({ page, assert }) {
    await page.waitForSelector("#bible-ref-file", { state: "attached" });
    const accept = await page.getAttribute("#bible-ref-file", "accept");
    assert.match(accept, /\.fountain/); assert.match(accept, /image\/png/); assert.ok(!/svg/.test(accept), accept);   // PDF and Word are attached through test/e2e/bible-docs.mjs
    assert.equal(await ds(page, "references"), "0");
  } },
  { name: "attach a Markdown file and a PNG: both listed, text is previewable, the image has a thumbnail with alt text, nothing saved yet", async run({ page, assert }) {
    await attach(page, { name: "look.md", mimeType: "text/markdown", buffer: Buffer.from("# Look\r\nWarm light.\u200b\n") });
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "1");
    assert.match(await text(page, "#bible-status"), /Attached look\.md\. Not saved yet/);
    await attach(page, { name: "mood.png", mimeType: "image/png", buffer: PNG });
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "2");
    assert.equal(await page.locator("#bible-references img").getAttribute("alt"), "mood.png");
    assert.match(await page.locator("#bible-references img").getAttribute("src"), /^data:image\/png;base64,/);
    await page.locator("#bible-ref-r1 summary").click();
    assert.equal((await text(page, "#bible-ref-r1 pre")).trim(), "# Look\nWarm light.");
    assert.equal(await ds(page, "dirty"), "true"); assert.equal(await page.isEnabled("#undo"), false);
  } },
  { name: "refused with a plain message and nothing added: PDF, SVG, a text file renamed .png, a binary .txt, an image over the size cap", async run({ page, assert }) {
    const cases = [
      [{ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 hello") }, /could not be read as a PDF/],
      [{ name: "a.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg onload='alert(1)'></svg>") }, /only plain text/],
      [{ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not really an image at all") }, /only plain text|UTF-8|binary|text/],
      [{ name: "bin.txt", mimeType: "text/plain", buffer: Buffer.from([104, 0, 105, 0]) }, /binary/],
      [{ name: "big.png", mimeType: "image/png", buffer: Buffer.concat([PNG, Buffer.alloc(160000)]) }, /too big/],
    ];
    for (const [file, re] of cases) {
      await attach(page, file);
      await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("bible-status").textContent), re.source);
      assert.match(await text(page, "#bible-status"), re, file.name);
      assert.equal(await page.getAttribute("#bible-status", "data-ok"), "false", file.name);
      assert.equal(await ds(page, "references"), "2", file.name + " added nothing");
    }
  } },
  { name: "Save Bible: one undo step; Undo removes both references, Redo brings them back", async run({ page, assert }) {
    await page.click("#bible-save");
    assert.equal(await ds(page, "dirty"), "false"); assert.equal(await ds(page, "references"), "2");
    await page.click("#undo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "0");
    await page.click("#redo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "2");
    assert.equal(await page.locator("#bible-references img").count(), 1);
  } },
  { name: "Save to this browser, reload, Load: the references come back, the image intact", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "2");
    const ok = await page.$eval("#bible-references img", (i) => new Promise((res) => { if (i.complete) res(i.naturalWidth); else i.onload = () => res(i.naturalWidth); }));
    assert.equal(ok, 1, "the image decodes");
  } },
  { name: "Remove drops one (not saved until Save Bible); Discard changes brings it back; the page made no outside request", async run({ page, assert }) {
    await page.click("#bible-r2-remove");
    assert.equal(await ds(page, "references"), "1"); assert.equal(await ds(page, "dirty"), "true");
    await page.click("#bible-revert");
    assert.equal(await ds(page, "references"), "2");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "bible-ref.png" });
process.exit(r.ok ? 0 : 1);
