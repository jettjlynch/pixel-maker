// Browser proof for the web page. Usage: node tests/render_check.js <webkit|chromium> <w> <h> <photo>
// Needs Playwright (set PLAYWRIGHT_PATH, or have `playwright` resolvable from node).
// 1. Sweeps both sliders and every palette as fast as possible (no waiting between events).
// 2. After each step checks, from the real canvas pixels, that the frame never moved or changed size and that every cell
//    is ONE solid palette colour (or transparent) and equals the index grid the pipeline produced.
const path = require("path");
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const [, , eng, W, H, photo] = process.argv;
(async () => {
  const b = await pw[eng].launch();
  const p = await (
    await b.newContext({
      viewport: { width: +W, height: +H },
      deviceScaleFactor: 2,
    })
  ).newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("file://" + path.resolve(__dirname, "../web/index.html"));
  await p.setInputFiles("#file", photo);
  await p.waitForFunction(() => document.body.classList.contains("shown"));
  await p.waitForFunction(
    () => springs.size === 0 && !workerBusy && appliedToken === token,
  );
  const report = await p.evaluate(async () => {
    const raf = async () => {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      const start = performance.now();
      while (workerBusy || pendingRender || appliedToken !== token) {
        if (performance.now() - start > 15000)
          throw Error("render did not settle");
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    const bad = [],
      base = stage.getBoundingClientRect(),
      baseCanvas = [out.width, out.height];
    let steps = 0,
      cellsChecked = 0;
    function verify(tag) {
      const r = stage.getBoundingClientRect();
      if (
        r.x !== base.x ||
        r.y !== base.y ||
        r.width !== base.width ||
        r.height !== base.height
      )
        bad.push(tag + ": frame moved/resized");
      if (out.width !== baseCanvas[0] || out.height !== baseCanvas[1])
        bad.push(tag + ": canvas size changed");
      const cw = out.width,
        ch = out.height,
        d = out.getContext("2d").getImageData(0, 0, cw, ch).data,
        { W: cx, H: cy, idx, pal } = res;
      for (let j = 0; j < cy; j++) {
        const y0 = Math.ceil((j * ch) / cy),
          y1 = Math.ceil(((j + 1) * ch) / cy); // device rows that belong to cell row j
        for (let i = 0; i < cx; i++) {
          const x0 = Math.ceil((i * cw) / cx),
            x1 = Math.ceil(((i + 1) * cw) / cx),
            k = idx[j * cx + i];
          const want = k < 0 ? [0, 0, 0, 0] : [...pal[k], 255];
          for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) {
              const o = (y * cw + x) * 4;
              if (
                d[o] !== want[0] ||
                d[o + 1] !== want[1] ||
                d[o + 2] !== want[2] ||
                d[o + 3] !== want[3]
              ) {
                bad.push(`${tag}: cell ${i},${j} wrong at ${x},${y}`);
                return;
              }
            }
          cellsChecked++;
        }
      }
    }
    const set = (el, v) => {
      el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // rapid sweep: several events per frame, then check what finally rendered
    for (let round = 0; round < 40; round++) {
      for (let k = 0; k < 5; k++) set($("#size"), Math.random() * 100);
      if (round % 4 === 0)
        set($("#colors"), 2 + Math.floor(Math.random() * 62));
      await raf();
      verify("sweep" + round);
      steps++;
    }
    for (const c of document.querySelectorAll("#palChips .chip")) {
      c.click();
      set($("#size"), 20 + Math.random() * 70);
      await raf();
      verify("palette " + c.dataset.v);
      steps++;
    }
    for (const v of [0, 100, 50, 100, 0]) {
      set($("#size"), v);
      await raf();
      verify("end " + v);
      steps++;
    }
    return {
      steps,
      cellsChecked,
      bad: bad.slice(0, 5),
      badCount: bad.length,
      frame: [base.width, base.height],
      canvas: baseCanvas,
    };
  });
  console.log(
    eng,
    W + "x" + H,
    JSON.stringify(report),
    "errors",
    JSON.stringify(errs),
  );
  await b.close();
  process.exit(report.badCount || errs.length ? 1 : 0);
})();
