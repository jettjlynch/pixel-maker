// Endpoint clipping and the relocated hold button, using real browser pointers.
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const fs = require("fs"),
  path = require("path"),
  assert = require("assert");
const root = path.resolve(__dirname, ".."),
  dest = process.argv[2];
if (!dest) throw Error("Evidence directory required");
fs.mkdirSync(dest, { recursive: true });
(async () => {
  const measurements = [];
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
        await page.setInputFiles(
          "#file",
          root + "/examples/src/great-wave-hokusai.jpg",
        );
        await page.waitForFunction(
          () =>
            ready && !workerBusy && !pendingRender && appliedToken === token,
        );
        await page.waitForTimeout(800);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        for (const id of ["size", "colors"]) {
          for (const [name, fraction] of [
            ["min", 0],
            ["mid", 0.5],
            ["max", 1],
          ]) {
            const r = await page.locator("#" + id).boundingBox();
            // Move from the middle to each endpoint while the pointer is held.
            await page.mouse.move(r.x + r.width / 2, r.y + 22);
            await page.mouse.down();
            await page.mouse.move(
              r.x + 13 + fraction * (r.width - 26),
              r.y + 22,
              { steps: 8 },
            );
            await page.waitForTimeout(700);
            const metrics = await page.evaluate((id) => {
              const input = document.getElementById(id),
                r = input.getBoundingClientRect();
              const card = document
                .querySelector(".card")
                .getBoundingClientRect();
              const p = (input.value - input.min) / (input.max - input.min);
              const x = r.left + 13 + p * (r.width - 26);
              // 26px thumb + 7px focus ring, enlarged to 1.14 on drag.
              const radius = (13 + 7) * 1.14;
              const labels = [
                ...document.querySelectorAll(
                  ".sliders .lab > *, .col-control .lab > *",
                ),
              ]
                .filter((el) => el.offsetParent)
                .map((el) => {
                  const range = document.createRange();
                  range.selectNodeContents(el);
                  const b = range.getBoundingClientRect();
                  return {
                    text: el.textContent,
                    left: b.left - card.left,
                    right: card.right - b.right,
                    opacity: +getComputedStyle(el).opacity,
                  };
                });
              return {
                left: x - radius - card.left,
                right: card.right - x - radius,
                labels,
                bubbleCount: document.querySelectorAll(".bubble").length,
                dragging: input.closest(".sl").classList.contains("drag"),
                value: +input.value,
              };
            }, id);
            assert(metrics.dragging);
            assert(
              metrics.left >= 8 && metrics.right >= 8,
              JSON.stringify(metrics),
            );
            assert.equal(metrics.bubbleCount, 0);
            for (const label of metrics.labels) {
              assert(
                label.left >= 7 && label.right >= 7,
                JSON.stringify(label),
              );
              assert.equal(label.opacity, 1);
            }
            measurements.push({ engine, width, id, name, ...metrics });
            const prefix = `${dest}/${engine}-${width}-${id}-${name}`;
            await page.screenshot({ path: prefix + ".png" });
            const clip = await page.locator(".sliders").evaluate((el) => {
              const r = el.getBoundingClientRect(),
                bottom = document
                  .querySelector(".col-control")
                  .getBoundingClientRect().bottom;
              return {
                x: Math.floor(r.left - 8),
                y: Math.floor(r.top - 8),
                width: Math.ceil(r.width + 16),
                height: Math.ceil(bottom - r.top + 16),
              };
            });
            await page.screenshot({ path: prefix + "-clip.png", clip });
            // A pixel reference without the scrollport clip must be identical.
            await page
              .locator(".card")
              .evaluate((el) => (el.style.overflow = "visible"));
            await page.screenshot({ path: prefix + "-unclipped.png", clip });
            await page
              .locator(".card")
              .evaluate((el) => el.style.removeProperty("overflow"));
            await page.mouse.up();
          }
        }
        const b = await page.locator("#originalBtn").boundingBox();
        const workspace = await page.locator("#workspace").boundingBox();
        assert(
          b.y + b.height + 4 < workspace.y + workspace.height,
          "Original focus ring clears workspace edge",
        );
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await page.waitForFunction(
          () =>
            compare &&
            +getComputedStyle(document.querySelector("#origClip")).opacity ===
              1 &&
            +getComputedStyle(document.querySelector("#pixelPlane")).opacity ===
              0,
        );
        await page.screenshot({
          path: `${dest}/${engine}-${width}-original-held.png`,
        });
        await page.mouse.move(1, 1);
        await page.mouse.up();
        assert.equal(
          await page.evaluate(() => compare),
          false,
          "release outside button resets original",
        );
        for (const event of ["pointercancel", "lostpointercapture"]) {
          await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          await page.mouse.down();
          await page.locator("#originalBtn").dispatchEvent(event);
          assert.equal(await page.evaluate(() => compare), false);
          await page.mouse.up();
        }
        for (const key of ["Space", "Enter"]) {
          await page.locator("#originalBtn").focus();
          await page.keyboard.down(key);
          assert(await page.evaluate(() => compare));
          await page.keyboard.up(key);
          assert.equal(await page.evaluate(() => compare), false);
        }
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.locator("#size").focus();
        for (const key of ["Home", "End"]) await page.keyboard.press(key);
        assert.equal(await page.evaluate(() => st.cells), 320);
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  fs.writeFileSync(
    dest + "/measurements.log",
    JSON.stringify(measurements, null, 2),
  );
  console.log(
    "PASS: 48 held slider states, eight held Original screenshots, pointer cancellation, keyboard and reduced motion.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
