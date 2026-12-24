// Verify the shared offline welcome sample and editor against the source image.
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const fs = require("fs"),
  path = require("path"),
  assert = require("assert"),
  crypto = require("crypto");
const root = path.resolve(__dirname, ".."),
  dest = process.argv[2];
fs.mkdirSync(dest, { recursive: true });
const source = fs.readFileSync(root + "/examples/src/great-wave-hokusai.jpg");
const asset = fs.readFileSync(root + "/web/sample.js", "utf8");
const embedded = Buffer.from(asset.match(/base64,([^"\n]+)/)[1], "base64");
assert.deepEqual(
  embedded,
  source,
  "bundled sample is exactly the supplied Great Wave",
);
(async () => {
  for (const engine of ["chromium", "webkit"]) {
    const browser = await pw[engine].launch();
    try {
      for (const width of [390, 1280, 1920, 2000]) {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 1000 },
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto("file://" + root + "/web/index.html");
        await page.waitForFunction(
          () => document.querySelector("#demoPixel").width > 1,
        );
        assert.equal(
          await page.evaluate(() =>
            document.body.classList.contains("has-photo"),
          ),
          false,
          "preserve welcome screen",
        );
        assert.equal(await page.locator("#sample").count(), 0);
        assert.equal(
          await page.getByText("Try sunset", { exact: true }).count(),
          0,
        );
        assert.equal(await page.locator(".sample").count(), 0);
        const box = await page.locator("#drop").boundingBox();
        if (width >= 900) {
          assert(Math.abs(box.height - 720) < 2, "desktop drop is 72vh");
          assert(
            Math.abs(box.x + box.width / 2 - width / 2) < 1,
            "horizontally centred",
          );
          const demo = await page.locator(".demo").boundingBox();
          assert(
            Math.abs(demo.width / demo.height - 300 / 211) < 0.01,
            "phone preview proportions",
          );
        } else {
          assert.equal(box.width, 326, "phone drop width unchanged");
          assert(
            Math.abs(box.height - 273) < 0.1,
            "phone drop height unchanged within subpixel rounding",
          );
        }
        assert.equal(
          (await page.locator("#drop").innerText()).trim(),
          "Drop a photo here",
        );
        for (const activate of [
          () => page.locator("#demoPixel").click(),
          () => page.locator("#drop").press("Enter"),
          () => page.locator("#drop").press("Space"),
        ]) {
          const chooser = page.waitForEvent("filechooser");
          await activate();
          await chooser;
        }
        await page.screenshot({
          path: `${dest}/${engine}-${width}-welcome.png`,
        });
        await page.setInputFiles(
          "#file",
          root + "/examples/src/great-wave-hokusai.jpg",
        );
        const settle = () =>
          page.waitForFunction(
            () =>
              ready && !workerBusy && !pendingRender && appliedToken === token,
          );
        await settle();
        await page.waitForTimeout(600);
        const sample = await page.evaluate(() =>
          JSON.stringify({
            W: res.W,
            H: res.H,
            idx: Array.from(res.idx),
            pal: res.pal,
          }),
        );
        await page.screenshot({
          path: `${dest}/${engine}-${width}-great-wave.png`,
        });
        await page.reload();
        const bytes = Array.from(source);
        await page.evaluate((bytes) => {
          const dt = new DataTransfer();
          dt.items.add(
            new File([new Uint8Array(bytes)], "wave.jpg", {
              type: "image/jpeg",
            }),
          );
          document
            .querySelector("#drop")
            .dispatchEvent(
              new DragEvent("drop", { bubbles: true, dataTransfer: dt }),
            );
        }, bytes);
        await settle();
        assert.equal(
          await page.evaluate(() =>
            JSON.stringify({
              W: res.W,
              H: res.H,
              idx: Array.from(res.idx),
              pal: res.pal,
            }),
          ),
          sample,
          "drag-drop matches file picker",
        );
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log(
    "PASS: Great Wave source SHA256 " +
      crypto.createHash("sha256").update(source).digest("hex") +
      "; eight offline welcome/editor picker and drag-drop checks.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
