// Browser interactions, exports and responsive geometry.
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const path = require("path"),
  fs = require("fs"),
  assert = require("assert");
const root = path.resolve(__dirname, ".."),
  dest = process.argv[2];
if (!dest) throw Error("Evidence directory required");
(async () => {
  const reports = [];
  const { sliders, renderRaces } = require("./slider_check.cjs");
  for (const [engine, input] of [
    ["chromium", "mouse"],
    ["chromium", "cdp-touch"],
    ["webkit", "mouse"],
    ["webkit", "synthetic-touch"],
  ]) {
    const browser = await pw[engine].launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: input !== "mouse",
        isMobile: input !== "mouse",
      });
      await page.goto("file://" + root + "/web/index.html");
      reports.push({
        engine,
        input,
        sliders: await sliders(page, dest, engine, input),
      });
      if (input === "mouse") await renderRaces(page, dest, engine);
    } finally {
      await browser.close();
    }
  }
  for (const engine of ["chromium", "webkit"]) {
    const browser = await pw[engine].launch();
    try {
      for (const width of [390, 1280, 1920, 2000]) {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 800 },
          deviceScaleFactor: 1,
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto("file://" + root + "/web/index.html");
        await page.setInputFiles(
          "#file",
          root + "/tests/fixtures/sunset_sample.png",
        );
        const settle = () =>
          page.waitForFunction(
            () =>
              ready &&
              !workerBusy &&
              !pendingRender &&
              appliedToken === token &&
              springs.size === 0,
          );
        await settle();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        if (width > 900) {
          assert(
            await page.evaluate(() => {
              const c = document.querySelector(".card");
              return c.scrollHeight <= c.clientHeight;
            }),
            "desktop controls must all fit at 800px",
          );
        } else {
          assert(await page.evaluate(() => sheetOpen));
          assert(
            await page.evaluate(
              () =>
                document.querySelector("#side").getBoundingClientRect().top >=
                220,
            ),
          );
          await page.screenshot({
            path: dest + "/" + engine + "-expanded-390.png",
          });
        }
        const thumbs = await page.evaluate(() =>
          [...document.querySelectorAll("#palChips .chip canvas")].map((c) =>
            c.toDataURL(),
          ),
        );
        assert.equal(new Set(thumbs).size, 12);
        await page.locator("#colors").fill("24");
        await page.locator("#colors").dispatchEvent("change");
        await settle();
        await page.waitForTimeout(150);
        assert.notDeepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll("#palChips .chip canvas")].map((c) =>
              c.toDataURL(),
            ),
          ),
          thumbs,
        );
        await page.click('[data-v="mint"]');
        await settle();
        const cached = await page.evaluate(() => previewKey);
        await page.click('[data-v="sepia"]');
        await settle();
        assert.equal(await page.evaluate(() => previewKey), cached);
        assert.equal(await page.locator("#clean, #dither").count(), 0);
        assert.deepEqual(await page.evaluate(() => [st.clean, st.dither]), [
          true,
          false,
        ]);
        if (width === 390) {
          await page.click("#grabber");
          await settle();
          assert.equal(await page.evaluate(() => sheetOpen), false);
          const grab = await page.locator("#grabber").boundingBox();
          await page.mouse.move(grab.x + 100, grab.y + 22);
          await page.mouse.down();
          await page.mouse.move(grab.x + 100, 150, { steps: 12 });
          await page.mouse.up();
          await settle();
          assert(await page.evaluate(() => sheetOpen), "drag expands sheet");
          await page.locator("#grabber").focus();
          await page.keyboard.press("Enter");
          await settle();
          assert.equal(
            await page.evaluate(() => sheetOpen),
            false,
            "keyboard closes after drag",
          );
        }
        const stage = await page.locator("#stage").boundingBox();
        await page.mouse.move(
          stage.x + stage.width / 2,
          stage.y + stage.height / 2,
        );
        await page.mouse.down();
        assert(await page.evaluate(() => compare));
        await page.waitForFunction(
          () =>
            +getComputedStyle(document.querySelector("#origClip")).opacity ===
              1 &&
            +getComputedStyle(document.querySelector("#pixelPlane")).opacity ===
              0,
        );
        assert.equal(
          await page.evaluate(
            () =>
              +getComputedStyle(document.querySelector("#origClip")).opacity,
          ),
          1,
        );
        assert.equal(
          await page.evaluate(
            () =>
              +getComputedStyle(document.querySelector("#pixelPlane")).opacity,
          ),
          0,
        );
        await page.screenshot({
          path: dest + "/" + engine + "-peek-" + width + ".png",
        });
        await page.mouse.up();
        assert.equal(await page.evaluate(() => compare), false);
        await page.locator("#originalBtn").focus();
        await page.keyboard.down("Space");
        assert(await page.evaluate(() => compare));
        await page.keyboard.up("Space");
        assert.equal(await page.evaluate(() => compare), false);
        await page.locator("#stage").focus();
        await page.keyboard.down("Space");
        assert(await page.evaluate(() => compare));
        await page.keyboard.up("Space");
        assert.equal(await page.evaluate(() => compare), false);
        assert.equal(await page.locator("#split").count(), 0);
        assert.equal(await page.locator("#compareBtn").count(), 0);
        assert.equal(
          await page
            .locator("[data-zoom], .peek-hint, .original-pill, .bubble")
            .count(),
          0,
        );
        assert.equal(await page.locator("#stage #originalBtn").count(), 0);
        const original = await page.locator("#originalBtn").boundingBox();
        await page.mouse.move(
          original.x + original.width / 2,
          original.y + original.height / 2,
        );
        await page.mouse.down();
        await page.waitForFunction(
          () =>
            +getComputedStyle(document.querySelector("#origClip")).opacity ===
            1,
        );
        assert(await page.evaluate(() => compare));
        await page.screenshot({
          path: dest + "/" + engine + "-original-held-" + width + ".png",
        });
        await page.mouse.up();
        assert.equal(await page.evaluate(() => compare), false);
        await page.locator("#stage").focus();
        await page.keyboard.press("+");
        await page.mouse.move(
          stage.x + stage.width / 2,
          stage.y + stage.height / 2,
        );
        await page.mouse.wheel(0, -100);
        assert.equal(
          await page.evaluate(() => zoom),
          1,
          "desktop zoom removed",
        );
        // Chromium sends actual two-finger touch events through the browser input stack.
        if (engine === "chromium") {
          const session = await page.context().newCDPSession(page),
            x = stage.x + stage.width * 0.35,
            y = stage.y + stage.height * 0.5;
          const points = (d) => [
            { x, y, id: 1 },
            { x: x + d, y, id: 2 },
          ];
          await session.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: points(60),
          });
          await session.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: points(80),
          });
          await session.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: points(120),
          });
          await session.send("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
          assert(await page.evaluate(() => zoom > 1), "pinch zoom");
          await session.detach();
        }
        await page.evaluate(() => resetView());
        await page.click("#exportBtn");
        await settle();
        assert(await page.evaluate(() => exportDialog.open));
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !exportDialog.open);
        assert.equal(await page.evaluate(() => exportDialog.open), false);
        assert.equal(
          await page
            .locator("#exportBtn")
            .evaluate((e) => e === document.activeElement),
          true,
        );
        await page.click("#exportBtn");
        await settle();
        await page.click("#cancelExport");
        assert.equal(await page.evaluate(() => exportDialog.open), false);
        await page.click("#exportBtn");
        await settle();
        await page.click('[data-scale="custom"]');
        await page.fill("#customScale", "2.5");
        await page.click("#saveExport");
        assert.match(
          await page.locator("#exportStatus").innerText(),
          /whole number/,
        );
        await page.fill("#customScale", "3");
        assert.equal(await page.evaluate(() => exportScale), 3);
        await page.click('[data-scale="8"]');
        await page.screenshot({
          path: dest + "/" + engine + "-export-" + width + ".png",
        });
        for (const transparent of [false, true]) {
          await page.locator("#transparent").setChecked(transparent);
          for (const format of ["png", "svg"]) {
            await page.click('[data-format="' + format + '"]');
            const waiting = page.waitForEvent("download");
            await page.click("#saveExport");
            const download = await waiting;
            const saved =
              dest +
              "/" +
              engine +
              "-" +
              width +
              "-" +
              (transparent ? "transparent-" : "opaque-") +
              download.suggestedFilename();
            await download.saveAs(saved);
            assert.equal(await download.failure(), null);
            const bytes = fs.readFileSync(saved),
              dims = await page.evaluate(() => ({
                w: res.W * 8,
                h: res.H * 8,
              }));
            if (format === "svg") {
              const svg = bytes.toString();
              assert(svg.includes('width="' + dims.w + '"'));
              assert(svg.includes('height="' + dims.h + '"'));
              assert(svg.includes("<rect"));
              assert(!svg.includes("<image"));
              assert(
                (svg.match(/<rect/g) || []).length <
                  (await page.evaluate(() => res.W * res.H)),
              );
            }
            // Decode actual downloaded files and compare every output pixel to the requested cell grid.
            const decoded = await page.evaluate(
              async ({ data, format, transparent }) => {
                const image = new Image();
                image.src =
                  "data:" +
                  (format === "png" ? "image/png" : "image/svg+xml") +
                  ";base64," +
                  data;
                await image.decode();
                const c = document.createElement("canvas");
                c.width = image.width;
                c.height = image.height;
                const x = c.getContext("2d");
                x.drawImage(image, 0, 0);
                const actual = x.getImageData(0, 0, c.width, c.height).data;
                const expected = toImageData(exportResult(transparent), 8);
                let mismatch = 0,
                  clear = 0;
                for (let i = 0; i < actual.length; i++) {
                  if (actual[i] !== expected.data[i]) mismatch++;
                  if (i % 4 === 3 && !actual[i]) clear++;
                }
                return { w: c.width, h: c.height, mismatch, clear };
              },
              { data: bytes.toString("base64"), format, transparent },
            );
            assert.equal(decoded.w, dims.w);
            assert.equal(decoded.h, dims.h);
            assert.equal(decoded.mismatch, 0);
            if (transparent) assert(decoded.clear > 0, "background removed");
            else assert.equal(decoded.clear, 0);
          }
        }
        await page.evaluate(() => {
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: undefined,
          });
        });
        await page.click("#copyExport");
        assert.match(
          await page.locator("#exportStatus").innerText(),
          /Use Save/,
        );
        await page.evaluate(() => {
          window.copied = false;
          window.shared = false;
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
              write: async (items) => {
                const blob = await items[0].getType("image/png");
                window.copied = blob.type === "image/png" && blob.size > 0;
              },
            },
          });
          Object.defineProperty(navigator, "canShare", {
            configurable: true,
            value: ({ files }) => files[0] instanceof File,
          });
          Object.defineProperty(navigator, "share", {
            configurable: true,
            value: async ({ files }) => {
              window.shared = files[0].size > 0;
            },
          });
        });
        await page.click('[data-format="png"]');
        await page.click("#copyExport");
        await page.waitForFunction(() => window.copied);
        await page.click("#shareExport");
        await page.waitForFunction(() => window.shared);
        await page.click("#cancelExport");
        if (width === 390) {
          await page.click("#grabber");
          await settle();
        }
        await page.screenshot({
          path: dest + "/" + engine + "-after-" + width + ".png",
        });
        const oldToken = await page.evaluate(() => token);
        await page.setInputFiles(
          "#file",
          root + "/examples/src/great-wave-hokusai.jpg",
        );
        await page.waitForFunction((t) => token > t, oldToken);
        await settle();
        assert(await page.evaluate(() => zoom === 1 && !compare));
        assert.notDeepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll("#palChips .chip canvas")].map((c) =>
              c.toDataURL(),
            ),
          ),
          thumbs,
        );
        await page.screenshot({
          path: dest + "/" + engine + "-portrait-" + width + ".png",
        });
        assert.deepEqual(errors, []);
        reports.push({
          engine,
          width,
          errors,
          checks:
            "layout, preview refresh/cache, palettes, fixed UI defaults, hold-original pointer/keyboard, touch pinch and desktop zoom removal, export open/cancel/Escape, custom validation, 8x PNG/SVG decoded pixel parity and transparency, clipboard fallback/stub, share stub, replace photo",
        });
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log(JSON.stringify(reports, null, 2));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
