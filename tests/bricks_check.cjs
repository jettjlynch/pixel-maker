// Bricks: material, palettes, vibrance, layout and streamed PNG export.
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const fs = require("fs"),
  path = require("path"),
  assert = require("assert");
const { execFileSync } = require("child_process");
const root = path.resolve(__dirname, ".."),
  dest = process.argv[2];
if (!dest) throw Error("Evidence directory required");
fs.mkdirSync(dest, { recursive: true });
const bytes = Array.from(
  fs.readFileSync(root + "/examples/src/great-wave-hokusai.jpg"),
);
const settle = (page) =>
  page.waitForFunction(
    () =>
      ready &&
      !workerBusy &&
      !pendingRender &&
      appliedToken === token &&
      springs.size === 0,
  );
function rssTree(pid) {
  const rows = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,rss="], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((s) => s.trim().split(/\s+/).map(Number));
  const ids = new Set([pid]);
  for (let i = 0; i < 8; i++)
    for (const [id, parent] of rows) if (ids.has(parent)) ids.add(id);
  return rows.reduce(
    (sum, [id, , rss]) => sum + (ids.has(id) ? rss * 1024 : 0),
    0,
  );
}
(async () => {
  const reports = [];
  for (const engine of ["chromium", "webkit"]) {
    const server = await pw[engine].launchServer();
    const browser = await pw[engine].connect(server.wsEndpoint());
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 1000 },
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("file://" + root + "/web/index.html");
      await page.evaluate(async (bytes) => {
        await loadFile(
          new File([new Uint8Array(bytes)], "wave.jpg", { type: "image/jpeg" }),
        );
      }, bytes);
      await settle(page);
      await page.evaluate(() => Bricks.load());
      assert(await page.locator("#vibranceRow").isHidden());
      const original = await page.evaluate(() => out.toDataURL());
      await page.locator('[data-style="bricks"]').click();
      await settle(page);
      assert(await page.locator("#vibranceRow").isVisible());
      assert(await page.locator('[data-format="svg"]').isHidden());
      assert.notEqual(await page.evaluate(() => out.toDataURL()), original);
      // A second, direct implementation of the lighting. It uses no lookup table,
      // so a mistake in bricks.js cannot hide in shared code.
      const reference = `
   export function adjustVibrance(rgb, amount) {
     const c=rgb.map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4);
     const y=c[0]*.2126+c[1]*.7152+c[2]*.0722;
     const saturation=(Math.max(...c)-Math.min(...c))/Math.max(Math.max(...c),1e-7);
     const delta=c.map(v=>(v-y)*(1+amount*(1-saturation)));
     let scale=1;
     for(const v of delta)if(v>0)scale=Math.min(scale,(1-y)/v);else if(v<0)scale=Math.min(scale,-y/v);
     return delta.map(v=>Math.max(0,Math.min(1,y+v*scale)));
   }
   export function materialPixel(color,shade,spec) {
     return color.map(c=>{const v=Math.max(0,Math.min(1,c*shade*(1-spec)+spec));
       return Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055));});
   }`;
      const material = await page.evaluate(async (reference) => {
        const m = await import(
          "data:text/javascript;base64," + btoa(reference)
        );
        const maps = await Promise.all(
          ["neutral", "dark"].map(async (n) => {
            const i = new Image();
            i.src = BRICK_MATERIAL[n];
            await i.decode();
            const c = document.createElement("canvas");
            c.width = c.height = 512;
            const x = c.getContext("2d");
            x.drawImage(i, 0, 0);
            return x.getImageData(0, 0, 512, 512).data;
          }),
        );
        let maxDelta = 0,
          checks = 0;
        for (const rgb of [
          [0, 0, 0],
          [12, 12, 14],
          [255, 255, 255],
          [230, 18, 38],
          [13, 94, 245],
          [170, 173, 180],
        ])
          for (const v of [-1, 0, 1]) {
            const target = m.adjustVibrance(rgb, v),
              lum =
                target[0] * 0.2126 + target[1] * 0.7152 + target[2] * 0.0722,
              w = Math.max(0, Math.min(1, (0.025 - lum) / 0.02));
            const d = Bricks.tile(rgb, v, 512)
              .getContext("2d")
              .getImageData(0, 0, 512, 512).data;
            for (let i = 0; i < d.length; i += 4 * 997) {
              const shade = (maps[0][i] * (1 - w) + maps[1][i] * w) / 255,
                spec = (maps[0][i + 1] * (1 - w) + maps[1][i + 1] * w) / 255;
              const expected = m.materialPixel(target, shade, spec);
              for (let k = 0; k < 3; k++)
                maxDelta = Math.max(maxDelta, Math.abs(d[i + k] - expected[k]));
              checks++;
            }
          }
        return { maxDelta, checks };
      }, reference);
      assert(material.maxDelta <= 1, JSON.stringify(material));
      const paletteRenders = [];
      for (const palette of await page.evaluate(() => Object.keys(PAL_NAMES))) {
        await page.evaluate((p) => setPalette(p), palette);
        await settle(page);
        paletteRenders.push(await page.evaluate(() => out.toDataURL()));
      }
      assert(
        new Set(paletteRenders).size === 12,
        "every palette changes Bricks",
      );
      await page.evaluate(() => {
        setPalette("auto");
        setStyle("pixels");
      });
      await settle(page);
      assert.equal(
        await page.evaluate(() => out.toDataURL()),
        original,
        "Pixels canvas unchanged after style roundtrip",
      );
      await page.evaluate(() => setStyle("bricks"));
      await settle(page);
      const vibrance = page.locator("#vibrance");
      await vibrance.scrollIntoViewIfNeeded();
      await vibrance.focus();
      await vibrance.press("End");
      await settle(page);
      assert.equal(await vibrance.inputValue(), "100");
      await vibrance.press("Home");
      await settle(page);
      assert.equal(await vibrance.inputValue(), "-100");
      await page.evaluate(() => {
        const e = document.querySelector("#vibrance");
        e.value = 0;
        e.dispatchEvent(new Event("input"));
      });
      await settle(page);
      const small = await page.evaluate(async () => {
        const fixture = {
          W: 2,
          H: 2,
          pal: [
            [230, 18, 38],
            [13, 94, 245],
          ],
          idx: new Int16Array([-1, 0, 1, 0]),
        };
        const blob = await Bricks.png(fixture);
        const bitmap = await createImageBitmap(blob);
        const c = document.createElement("canvas");
        c.width = bitmap.width;
        c.height = bitmap.height;
        c.getContext("2d").drawImage(bitmap, 0, 0);
        const x = c.getContext("2d"),
          clear = x.getImageData(0, 0, 512, 512).data,
          red = x.getImageData(512, 0, 512, 512).data;
        const expected = Bricks.tile(fixture.pal[0], 0, 512)
          .getContext("2d")
          .getImageData(0, 0, 512, 512).data;
        return {
          width: c.width,
          height: c.height,
          clear: clear.every((v) => v === 0),
          equal: red.every((v, i) => v === expected[i]),
          b64: await new Promise((ok) => {
            const r = new FileReader();
            r.onload = () => ok(r.result.split(",")[1]);
            r.readAsDataURL(blob);
          }),
        };
      });
      assert(
        small.width === 1024 &&
          small.height === 1024 &&
          small.clear &&
          small.equal,
        "streamed PNG decode including tile boundary and alpha",
      );
      fs.writeFileSync(
        `${dest}/${engine}-fixture.png`,
        Buffer.from(small.b64, "base64"),
      );
      for (const width of [390, 1280, 1920, 2000]) {
        await page.setViewportSize({
          width,
          height: width === 390 ? 844 : 1000,
        });
        for (const [style, palette] of [
          ["pixels", "auto"],
          ["bricks", "auto"],
          ["bricks", "mint"],
        ]) {
          await page.evaluate(
            ([s, p]) => {
              setPalette(p);
              setStyle(s);
            },
            [style, palette],
          );
          await settle(page);
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth),
            width,
          );
          await page
            .locator(style === "bricks" ? "#vibrance" : '[data-style="bricks"]')
            .scrollIntoViewIfNeeded();
          const geometry = await page.evaluate(() => {
            const style = document
              .querySelector('[data-style="bricks"]')
              .getBoundingClientRect();
            const palette = document
              .querySelector("#palChips .chip")
              .getBoundingClientRect();
            const slider = document
              .querySelector("#vibrance")
              .getBoundingClientRect();
            const card = document
              .querySelector(".card")
              .getBoundingClientRect();
            return {
              cardWidth: style.width,
              paletteWidth: palette.width,
              sliderInset: Math.min(
                slider.left - card.left,
                card.right - slider.right,
              ),
            };
          });
          assert(
            Math.abs(geometry.cardWidth - geometry.paletteWidth) < 1,
            "same three-column sizing",
          );
          if (style === "bricks")
            assert(geometry.sliderInset >= 12, "vibrance thumb inset");
          await page.screenshot({
            path: `${dest}/${engine}-${width}-${style}-${palette}.png`,
          });
          if (width === 390 && style === "bricks" && palette === "auto") {
            for (const value of [-100, 0, 100]) {
              await page.evaluate((v) => {
                const el = document.querySelector("#vibrance");
                el.value = v;
                el.dispatchEvent(new Event("input"));
                el.focus();
              }, value);
              await settle(page);
              await page.waitForTimeout(500);
              const clipped = await page.locator("#slVibrance").screenshot({
                path: `${dest}/${engine}-vibrance-${value}-clip.png`,
              });
              await page
                .locator(".card")
                .evaluate((el) => (el.style.overflow = "visible"));
              const reference = await page.locator("#slVibrance").screenshot({
                path: `${dest}/${engine}-vibrance-${value}-unclipped.png`,
              });
              const comparison = await page.evaluate(
                async ([a, b]) => {
                  const read = async (s) => {
                    const i = new Image();
                    i.src = "data:image/png;base64," + s;
                    await i.decode();
                    const c = document.createElement("canvas");
                    c.width = i.width;
                    c.height = i.height;
                    c.getContext("2d").drawImage(i, 0, 0);
                    return {
                      width: c.width,
                      data: c
                        .getContext("2d")
                        .getImageData(0, 0, c.width, c.height).data,
                    };
                  };
                  const x = await read(a),
                    y = await read(b);
                  let maximum = 0,
                    edgesEqual = true;
                  for (let i = 0; i < x.data.length; i++) {
                    const delta = Math.abs(x.data[i] - y.data[i]);
                    maximum = Math.max(maximum, delta);
                    const column = Math.floor(i / 4) % x.width;
                    if (column < 4 || column >= x.width - 4)
                      edgesEqual &&= delta === 0;
                  }
                  return { maximum, edgesEqual };
                },
                [clipped.toString("base64"), reference.toString("base64")],
              );
              // Changing overflow also changes edge smoothing, so compare the outer
              // columns only, then measure the thumb and its focus ring directly.
              assert(comparison.edgesEqual, "slider outer edges differ");
              await page
                .locator(".card")
                .evaluate((el) => (el.style.overflow = ""));
              const fits = await page.evaluate(() => {
                const e = document.querySelector("#vibrance"),
                  r = e.getBoundingClientRect(),
                  c = document.querySelector(".card").getBoundingClientRect();
                const fraction = (+e.value - +e.min) / (+e.max - +e.min);
                const x = r.left + 13 + fraction * (r.width - 26),
                  y = r.top + r.height / 2;
                return (
                  x - 20 >= c.left + 8 &&
                  x + 20 <= c.right - 8 &&
                  y - 20 >= c.top &&
                  y + 20 <= c.bottom &&
                  y + 20 <=
                    document.querySelector("#exportBtn").getBoundingClientRect()
                      .top
                );
              });
              assert(
                fits,
                "whole thumb and focus halo fit the scrollport at each endpoint",
              );
            }
            await page.evaluate(() => {
              const el = document.querySelector("#vibrance");
              el.value = 0;
              el.dispatchEvent(new Event("input"));
              el.blur();
            });
            await settle(page);
          }
        }
      }
      const crop = await page.evaluate(() => {
        const c = Bricks.tile(res.pal[Math.floor(res.pal.length / 2)], 0, 512);
        return c.toDataURL().split(",")[1];
      });
      fs.writeFileSync(
        `${dest}/${engine}-tile-100percent.png`,
        Buffer.from(crop, "base64"),
      );
      // Sizes. A PNG stores its width and height at bytes 16 and 20.
      await page.evaluate(() => {
        setPalette("auto");
        setStyle("bricks");
      });
      await settle(page);
      await page.locator("#exportBtn").click();
      const exportAs = async (name) => {
        await page.locator("#brickSizes button", { hasText: name }).click();
        const label = await page.locator("#pngPx").innerText();
        const file = `${dest}/${engine}-${name}.png`;
        const download = page.waitForEvent("download", { timeout: 240000 });
        await page.locator("#saveExport").click();
        await (await download).saveAs(file);
        const head = fs.readFileSync(file).subarray(0, 24);
        assert.equal(
          label,
          `${head.readUInt32BE(16)} × ${head.readUInt32BE(20)} px`,
        );
        return { label, bytes: fs.statSync(file).size };
      };
      assert.equal(
        await page.locator("#pngPx").innerText(),
        "4096 × 2816 px",
        "Medium is the default",
      );
      const report = { engine, material, small: await exportAs("Small") };
      report.medium = await exportAs("Medium");
      if (engine === "chromium") {
        const before = rssTree(server.process().pid);
        let peak = before;
        const timer = setInterval(() => {
          peak = Math.max(peak, rssTree(server.process().pid));
        }, 100);
        try {
          report.full = await exportAs("Full");
        } finally {
          clearInterval(timer);
        }
        report.full.addedMemory = peak - before;
        assert(
          report.full.addedMemory < 512 * 1024 * 1024,
          "the full export streams instead of filling memory",
        );
      }
      // Closing the dialog stops a running export, and the next one still works.
      const size = (name) =>
        page.locator("#brickSizes button", { hasText: name });
      let late = 0;
      const countDownload = () => late++;
      page.on("download", countDownload);
      await size("Full").click();
      assert(await page.locator("#exportWarning").isVisible());
      await page.screenshot({ path: `${dest}/${engine}-export-warning.png` });
      await page.locator("#saveExport").click();
      await page.waitForFunction(() =>
        /[1-9]%/.test(document.querySelector("#exportStatus").textContent),
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !exportDialog.open && !exportBusy);
      await page.waitForTimeout(500);
      assert.equal(late, 0, "nothing downloads after the dialog closes");
      page.off("download", countDownload);
      await page.locator("#exportBtn").click();
      assert.equal(await page.locator("#exportStatus").innerText(), "");
      await exportAs("Small");
      assert(await page.locator("#exportWarning").isHidden());
      await page.locator("#cancelExport").click();

      // Sizes over the limit are turned off and explained before Save.
      await page.setInputFiles(
        "#file",
        root + "/tests/fixtures/portrait_sample.png",
      );
      await settle(page);
      await page.evaluate(() => (brickSize = 512));
      await page.locator("#exportBtn").click();
      assert(await size("Full").isDisabled());
      assert.equal(await size("Large").getAttribute("aria-pressed"), "true");
      assert.match(
        await page.locator("#brickLimit").innerText(),
        /^Full is too large for a 64 × \d+ grid\.$/,
      );
      await page.locator("#cancelExport").click();

      // Leaving Bricks brings back the format chosen for pixels.
      await page.evaluate(() => setStyle("pixels"));
      await settle(page);
      await page.locator("#exportBtn").click();
      await page.locator('[data-format="svg"]').click();
      await page.locator("#cancelExport").click();
      for (const [style, label] of [
        ["bricks", "Save PNG"],
        ["pixels", "Save SVG"],
      ]) {
        await page.evaluate((s) => setStyle(s), style);
        await settle(page);
        assert.equal(await page.locator("#saveExport").textContent(), label);
      }

      // A phone has a lower limit, even at the finest grid.
      const phone = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
      });
      await phone.goto("file://" + root + "/web/index.html");
      await phone.setInputFiles(
        "#file",
        root + "/tests/fixtures/portrait_sample.png",
      );
      await settle(phone);
      await phone.evaluate(() => {
        st.cells = 320;
        setStyle("bricks");
      });
      await settle(phone);
      await phone.locator("#exportBtn").click();
      assert.deepEqual(
        await phone.evaluate(() =>
          [...document.querySelectorAll("#brickSizes button")].map(
            (b) => b.disabled,
          ),
        ),
        [false, true, true, true],
      );
      assert.match(
        await phone.locator("#brickLimit").innerText(),
        /^Medium, Large and Full are too large .* on this device\.$/,
      );
      await phone.screenshot({ path: `${dest}/${engine}-390-export.png` });
      await phone.close();
      reports.push(report);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close();
    }
  }
  fs.writeFileSync(dest + "/checks.json", JSON.stringify(reports, null, 2));
  console.log(
    "PASS: material reference, 12 palettes, unchanged Pixels, vibrance, PNG alpha/boundaries, 4 widths, export sizes, limits and cancel, format memory.",
  );
  console.log(JSON.stringify(reports));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
