// Drag proof. Chromium touch goes through CDP; WebKit drag uses synthetic
// touch PointerEvents (Playwright exposes native taps only), explicitly labelled.
const pw = require(process.env.PLAYWRIGHT_PATH || "playwright");
const fs = require("fs"),
  path = require("path"),
  assert = require("assert");
const root = path.resolve(__dirname, "..");
async function sliders(page, dest, engine, input, strict = true) {
  const settle = async () => {
    await page.waitForFunction(
      () =>
        typeof ready !== "undefined" &&
        ready &&
        (typeof workerBusy === "undefined" || !workerBusy) &&
        (typeof pendingRender === "undefined" || !pendingRender) &&
        (typeof appliedToken === "undefined" || appliedToken === token) &&
        !raf,
      null,
      { timeout: 60000 },
    );
    await page.waitForTimeout(650);
  };
  await page.setInputFiles(
    "#file",
    process.env.SLIDER_PHOTO || root + "/tests/fixtures/sunset_sample.png",
  );
  await settle();
  await page.evaluate(() => {
    window.dragProof = { frames: [], events: [], renders: [], samples: [] };
    let last = performance.now();
    const frame = (t) => {
      dragProof.frames.push({
        t,
        ms: t - last,
        drag: document.querySelectorAll(".sl.drag").length > 0,
      });
      last = t;
      window.proofFrame = requestAnimationFrame(frame);
    };
    window.proofFrame = requestAnimationFrame(frame);
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "input",
      "change",
    ])
      document.addEventListener(type, (e) => {
        if (e.target.matches("#size,#colors"))
          dragProof.events.push({
            type,
            trusted: e.isTrusted,
            pointerType: e.pointerType,
            x: e.clientX,
            y: e.clientY,
            value: e.target.value,
            t: performance.now(),
          });
      });
    if (typeof applyRender === "function") {
      const original = applyRender;
      applyRender = function (r, id, ...rest) {
        const before = performance.now();
        original(r, id, ...rest);
        dragProof.renders.push({
          id,
          token,
          W: r?.W,
          H: r?.H,
          accepted: typeof appliedToken !== "undefined" && appliedToken === id,
          time: performance.now() - before,
          t: performance.now(),
          quality:
            typeof renderQuality === "undefined" ? "legacy" : renderQuality,
        });
      };
    }
  });
  const cdp =
    input === "cdp-touch" ? await page.context().newCDPSession(page) : null;
  async function send(id, type, x, y) {
    if (cdp)
      await cdp.send("Input.dispatchTouchEvent", {
        type: {
          down: "touchStart",
          move: "touchMove",
          up: "touchEnd",
          cancel: "touchCancel",
        }[type],
        touchPoints:
          type === "up" || type === "cancel" ? [] : [{ x, y, id: 1 }],
      });
    else if (input === "synthetic-touch")
      await page
        .locator("#" + id)
        .dispatchEvent("pointer" + type, {
          pointerType: "touch",
          pointerId: 19,
          isPrimary: true,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: type === "up" ? 0 : 1,
          bubbles: true,
          cancelable: true,
        });
    else {
      if (type === "move" || type === "down") await page.mouse.move(x, y);
      if (type === "down") await page.mouse.down();
      if (type === "up" || type === "cancel") await page.mouse.up();
    }
  }
  const samples = [];
  const initialScroll = await page.evaluate(() => [
    scrollX,
    scrollY,
    document.querySelector(".card").scrollTop,
  ]);
  async function sample(id, caseName, x, phase) {
    const s = await page.evaluate(
      ({ id, x, caseName, phase }) => {
        const el = document.getElementById(id),
          r = el.getBoundingClientRect(),
          v = +el.value,
          p = (v - el.min) / (el.max - el.min),
          thumb = 26;
        const label = document.getElementById(
          id === "size" ? "cellsV" : "colorsV",
        );
        const expectedX = Math.max(
          r.x + thumb / 2,
          Math.min(r.right - thumb / 2, x),
        );
        const thumbX = r.x + thumb / 2 + p * (r.width - thumb);
        return {
          id,
          caseName,
          phase,
          t: performance.now(),
          pointerX: x,
          thumbX,
          expectedX,
          error: thumbX - expectedX,
          stepPx: ((r.width - thumb) / (el.max - el.min)) * (+el.step || 1),
          value: v,
          label: document.getElementById(id === "size" ? "cellsV" : "colorsV")
            .textContent,
          requestedLabel: gridOf(st.cells),
          requestedCells: st.cells,
          requestedColors: st.colors,
          renderedCells: res?.W,
          renderedRows: res?.H,
          paletteCount: res?.pal.length,
          bubbleCount: document.querySelectorAll(".bubble").length,
          fill: el.style.getPropertyValue("--fill"),
          scroll: [scrollX, scrollY, document.querySelector(".card").scrollTop],
          labelOpacity: +getComputedStyle(label).opacity,
          dragging: el.closest(".sl").classList.contains("drag"),
          previousOpacity: +(
            document.getElementById("previous")?.style.opacity || 0
          ),
          quality:
            typeof renderQuality === "undefined" ? "legacy" : renderQuality,
          worker: typeof renderWorker !== "undefined" && !!renderWorker,
        };
      },
      { id, x, caseName, phase },
    );
    samples.push(s);
    return s;
  }
  for (const id of ["size", "colors"]) {
    for (const [name, fractions, delay] of [
      ["slow", [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], 45],
      ["fast", [0.1, 0.9, 0.3, 0.8, 0.2, 0.7], 0],
      ["flick", [0.1, 0.95], 0],
      ["ends", [0.5, 1.3, -0.3, 0.7], 15],
      ["vertical", [0.3, 0.35, 0.4, 0.45, 0.5], 20],
      ["tap", [0.72], 0],
      ["hold", [0.3, 0.4, 0.5], 1200],
    ]) {
      const r = await page.locator("#" + id).boundingBox(),
        at = (f) => r.x + 13 + f * (r.width - 26),
        y = r.y + r.height / 2;
      // Start on track; the first sample also detects WebKit's native step-towards tap.
      await send(id, "down", at(fractions[0]), y);
      for (let i = 0; i < fractions.length; i++) {
        const x = at(fractions[i]),
          dy = name === "vertical" ? i * 18 : 0;
        if (i) await send(id, "move", x, y + dy);
        if (name === "hold" && i) {
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => resolve())),
          );
          const edge = await sample(id, name, x, "continued-hold");
          if (strict)
            assert(
              edge.labelOpacity === 1,
              "live label stays visible throughout a held drag",
            );
        }
        if (delay) await page.waitForTimeout(delay);
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => resolve())),
        );
        const s = await sample(id, name, x, "drag");
        if (strict) {
          assert(
            Math.abs(s.error) <= s.stepPx / 2 + 1.1,
            `${engine}/${input}/${id}/${name}: thumb error ${s.error}`,
          );
          assert.equal(s.bubbleCount, 0, "floating bubbles removed");
          assert.equal(s.labelOpacity, 1, "live label remains visible");
          assert.deepEqual(s.scroll, initialScroll, "drag must not scroll");
          assert.equal(
            s.renderedCells,
            s.requestedCells,
            "preview grid follows within one frame",
          );
          assert.equal(
            s.previousOpacity,
            0,
            "preview must not blend old grids",
          );
          if (name === "hold") {
            assert.equal(s.labelOpacity, 1, "held label remains visible");
            assert(s.dragging, "held gesture remains active");
          }
          assert.equal(
            s.label,
            id === "size" ? s.requestedLabel : String(s.requestedColors),
            "label must retain requested value",
          );
        }
        if (name === "slow" && [0, 4, 8].includes(i))
          await page.screenshot({
            path: `${dest}/${engine}-${input}-${id}-${name}-${i}.png`,
          });
      }
      await send(id, "up", at(fractions.at(-1)), y);
      await settle();
      const s = await sample(id, name, at(fractions.at(-1)), "settled");
      if (strict) {
        assert.equal(s.renderedCells, s.requestedCells);
        assert.equal(s.previousOpacity, 0, "no stale crossfade after drag");
      }
    }
    await page.locator("#" + id).focus();
    const before = +(await page.locator("#" + id).inputValue());
    await page.keyboard.press("ArrowRight");
    await settle();
    const after = +(await page.locator("#" + id).inputValue());
    if (strict)
      assert(
        Math.abs(
          after -
            before -
            (+(await page.locator("#" + id).getAttribute("step")) || 1),
        ) < 1e-6,
        "keyboard step",
      );
    await sample(id, "keyboard", 0, "settled");
  }
  const values = await page.evaluate(() => [st.cells, st.colors]);
  await page.click('[data-v="mint"]');
  await settle();
  if (strict)
    assert.deepEqual(
      await page.evaluate(() => [st.cells, st.colors]),
      values,
      "palette retains sliders",
    );
  await page.setInputFiles(
    "#file",
    root + "/examples/src/great-wave-hokusai.jpg",
  );
  await settle();
  if (strict)
    assert.deepEqual(
      await page.evaluate(() => [st.cells, st.colors]),
      values,
      "photo retains sliders",
    );
  // Native WebKit touch tap is separate from synthetic drag proof.
  if (input === "synthetic-touch") {
    const r = await page.locator("#colors").boundingBox();
    await page.touchscreen.tap(r.x + r.width * 0.65, r.y + r.height / 2);
    await settle();
    await sample("colors", "native-touch-tap", r.x + r.width * 0.65, "settled");
  }
  const proof = await page.evaluate(() => {
    cancelAnimationFrame(window.proofFrame);
    return dragProof;
  });
  proof.samples = samples;
  proof.engine = engine;
  proof.input = input;
  proof.summary = {
    maxFrameMs: Math.max(...proof.frames.map((f) => f.ms)),
    maxDragFrameMs: Math.max(
      ...proof.frames.filter((f) => f.drag).map((f) => f.ms),
    ),
    p95FrameMs: proof.frames.map((f) => f.ms).sort((a, b) => a - b)[
      Math.floor(proof.frames.length * 0.95)
    ],
    maxThumbError: Math.max(
      ...samples
        .filter((s) => s.phase === "drag")
        .map((s) => Math.abs(s.error)),
    ),
    renders: proof.renders.length,
    acceptedRenders: proof.renders.filter((r) => r.accepted).length,
  };
  fs.writeFileSync(
    `${dest}/${engine}-${input}-drag.log`,
    JSON.stringify(proof, null, 2),
  );
  if (cdp) await cdp.detach();
  return proof.summary;
}
module.exports = { sliders };
if (require.main === module)
  (async () => {
    const dest = process.argv[2],
      url = process.argv[3] || "file://" + root + "/web/index.html",
      strict = process.argv.includes("--assert");
    fs.mkdirSync(dest, { recursive: true });
    for (const [engine, input] of [
      ["chromium", "mouse"],
      ["chromium", "cdp-touch"],
      ["webkit", "mouse"],
      ["webkit", "synthetic-touch"],
    ]) {
      if (process.env.SLIDER_INPUT && input !== process.env.SLIDER_INPUT)
        continue;
      const browser = await pw[engine].launch();
      try {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          hasTouch: input !== "mouse",
          isMobile: input !== "mouse",
        });
        await page.goto(url);
        console.log(
          engine,
          input,
          await sliders(page, dest, engine, input, strict),
        );
      } finally {
        await browser.close();
      }
    }
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

async function renderRaces(page, dest, engine) {
  const crypto = require("crypto");
  const settle = () =>
    page.waitForFunction(
      () =>
        ready &&
        !raf &&
        !workerBusy &&
        !pendingRender &&
        appliedToken === token &&
        renderQuality === "full",
      null,
      { timeout: 60000 },
    );
  const oldEngine = require("child_process").execFileSync(
    "git",
    ["show", "f4016b7:web/engine.js"],
    { cwd: root, encoding: "utf8" },
  );
  const currentEngine = fs.readFileSync(root + "/web/engine.js", "utf8");
  assert.equal(
    currentEngine.slice(currentEngine.indexOf("const BAYER")),
    oldEngine.slice(oldEngine.indexOf("const BAYER")),
    "processing engine unchanged; only palette definitions added",
  );
  const results = [];
  for (const [cells, colors, palette, dither] of [
    [64, 16, "auto", false],
    [16, 2, "auto", false],
    [64, 16, "mint", false],
    [320, 64, "auto", false],
    [96, 32, "pico8", true],
  ]) {
    await page.evaluate(
      (o) => {
        Object.assign(st, o);
        schedule();
      },
      { cells, colors, palette, dither },
    );
    await settle();
    const data = await page.evaluate((code) => {
      const expected = new Function(
        "source",
        "options",
        code +
          '\nsrc=source;cache={key:"",grid:null};return pixelate(options);',
      )(src, { ...st });
      const pack = (r) => ({
        W: r.W,
        H: r.H,
        idx: Array.from(r.idx),
        pal: r.pal,
      });
      return { expected: pack(expected), actual: pack(res), o: { ...st } };
    }, oldEngine);
    assert.deepEqual(
      data.actual,
      data.expected,
      "committed result matches original engine",
    );
    const hash = (v) =>
      crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
    results.push({
      options: data.o,
      before: hash(data.expected),
      after: hash(data.actual),
    });
  }
  // The old-result hole was between input and the next animation frame.
  const rejection = await page.evaluate(() => {
    const old = res,
      id = token;
    st.cells = 73;
    schedule();
    const newer = token;
    applyRender({ ...old, W: 999 }, id);
    return { immediatelyInvalidated: newer > id, rejected: res === old };
  });
  assert.deepEqual(rejection, { immediatelyInvalidated: true, rejected: true });
  await settle();
  // Real worker completions, held and then delivered after newer state and photo.
  await page.evaluate(() => {
    window.proofOriginalMessage = renderWorker.onmessage;
    window.proofHeld = [];
    renderWorker.onmessage = (e) => proofHeld.push(e);
    st.cells = 240;
    schedule();
  });
  await page.waitForFunction(() => proofHeld.length > 0, null, {
    timeout: 60000,
  });
  await page.evaluate(() => {
    st.cells = 80;
    st.colors = 8;
    schedule();
  });
  await page.setInputFiles(
    "#file",
    root + "/tests/fixtures/portrait_sample.png",
  );
  await page.evaluate(() => {
    const handler = proofOriginalMessage;
    renderWorker.onmessage = handler;
    for (const e of proofHeld) handler(e);
  });
  await settle();
  assert(
    await page.evaluate(
      () => res.W === 80 && st.colors === 8 && renderQuality === "full",
    ),
  );
  // An export requested during a render must wait for the exact committed grid.
  const exported = await page.evaluate(async () => {
    st.cells = 48;
    st.colors = 16;
    schedule();
    const b = await exportBlob("svg");
    return {
      text: await b.text(),
      W: res.W,
      H: res.H,
      scale: exportScale,
      quality: renderQuality,
    };
  });
  assert.equal(exported.W, 48);
  assert.equal(exported.quality, "full");
  assert(exported.text.includes(`width="${exported.W * exported.scale}"`));
  // Canceled touch and lost capture must both commit and leave no drag owner.
  for (const type of ["pointercancel", "lostpointercapture"]) {
    const box = await page.locator("#size").boundingBox();
    await page
      .locator("#size")
      .dispatchEvent("pointerdown", {
        pointerId: 51,
        pointerType: "touch",
        isPrimary: true,
        button: 0,
        clientX: box.x + box.width * 0.4,
        clientY: box.y + 22,
      });
    await page
      .locator("#size")
      .dispatchEvent(type, { pointerId: 51, pointerType: "touch" });
    await settle();
    assert.equal(await page.evaluate(() => activeSliders.size), 0);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#size").focus();
  await page.keyboard.press("End");
  await settle();
  assert.equal(await page.evaluate(() => st.cells), 320);
  await page.keyboard.press("Home");
  await settle();
  assert.equal(await page.evaluate(() => st.cells), 16);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  fs.writeFileSync(
    dest + "/" + engine + "-render-races.log",
    JSON.stringify(
      {
        results,
        rejection,
        delayedWorker: "PASS",
        exportWhileRendering: "PASS",
        cancelAndCapture: "PASS",
        keyboardEndpoints: "PASS",
        engineSha256: crypto
          .createHash("sha256")
          .update(oldEngine)
          .digest("hex"),
      },
      null,
      2,
    ),
  );
}
module.exports.renderRaces = renderRaces;
