// Editor controls, previews, gestures, file loading and export actions.
"use strict";
const $ = (s) => document.querySelector(s);
// Mark one button in a group as pressed.
const setPressed = (group, isPressed) =>
  $(group)
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-pressed", isPressed(b)));
/* ---------- UI ---------- */
const PAL_NAMES = {
  auto: "Original",
  mint: "Mint",
  gameboy: "Game Boy",
  mono: "Mono",
  pico8: "PICO-8",
  sunset: "Sunset",
  vaporwave: "Vaporwave",
  sepia: "Sepia",
  mustang: "Mustang",
  ocean: "Ocean",
  film: "Film",
  night: "Night",
};
const st = {
  style: "pixels",
  vibrance: 0,
  cells: 64,
  colors: 16,
  palette: "auto",
  clean: true,
  dither: false,
  edges: 0.6,
  vivid: 1,
  contrast: 1,
  sat: 1,
  gamma: 1,
  levels: false,
  square: false,
  bg: false,
};
let res = null,
  raf = 0,
  exportScale = 8,
  brickSize = 64,
  ready = false,
  frame = { w: 0, h: 0, dpr: 0 },
  token = 0;
const out = $("#out"),
  stage = $("#stage"),
  origC = $("#orig"),
  body = document.body,
  main = $("#main"),
  side = $("#side");
const cellsOf = (v) => Math.round(16 * Math.pow(20, v / 100)); // 16 (chunky) .. 320 (fine), log feel
const gridOf = (c) => {
  if (!src) return c + "";
  const [, , sw, sh] = cropBox(st.square);
  return c + " x " + Math.max(1, Math.round((c * sh) / sw));
};

/* Critically damped, interruptible scalar springs. Retargeting preserves velocity. */
const motionReduce = matchMedia("(prefers-reduced-motion: reduce)");
const springs = new Map();
let springFrame = 0,
  springTime = 0;
function spring(key, target, apply, initial = target) {
  let q = springs.get(key);
  if (!q) {
    q = { x: initial, v: 0, target, apply };
    springs.set(key, q);
  } else {
    q.target = target;
    q.apply = apply;
  }
  if (motionReduce.matches) {
    q.x = target;
    q.v = 0;
    apply(target);
    springs.delete(key);
    return;
  }
  if (!springFrame) {
    springTime = performance.now();
    springFrame = requestAnimationFrame(tickSprings);
  }
}
function tickSprings(now) {
  const dt = Math.min(0.032, (now - springTime) / 1000);
  springTime = now;
  springFrame = 0;
  for (const [key, q] of springs) {
    // Small integration steps remain stable after a delayed frame.
    const steps = Math.max(1, Math.ceil(dt / 0.008)),
      d = dt / steps;
    for (let i = 0; i < steps; i++) {
      q.v += (360 * (q.target - q.x) - 38 * q.v) * d;
      q.x += q.v * d;
    }
    if (Math.abs(q.target - q.x) < 0.001 && Math.abs(q.v) < 0.01) {
      q.x = q.target;
      q.apply(q.x);
      springs.delete(key);
    } else q.apply(q.x);
  }
  if (springs.size) springFrame = requestAnimationFrame(tickSprings);
}

/* Native range semantics and keyboard handling; pointer geometry is shared across browsers. */
const activeSliders = new Set();
function premiumSlider(o) {
  const el = $(o.input),
    wrap = el.closest(".sl"),
    tk = $(o.ticks),
    min = +el.min,
    max = +el.max,
    THUMB = 26;
  const pct = (v) => (v - min) / (max - min);
  const ticks = o.stops.map((s) => {
    const i = document.createElement("i");
    i.style.left = `calc(${pct(s) * 100}% + ${(0.5 - pct(s)) * THUMB}px)`;
    tk.appendChild(i);
    return i;
  });
  let hideT = 0,
    last = null;
  const sync = () => {
    const v = +el.value;
    el.style.setProperty(
      "--fill",
      `calc(${pct(v) * 100}% + ${(0.5 - pct(v)) * THUMB}px)`,
    );
    ticks.forEach((t, i) => t.classList.toggle("hit", o.stops[i] === last));
  };
  const show = () => {
    wrap.classList.add("drag");
    clearTimeout(hideT);
  };
  const hide = () => {
    if (activeSliders.has(el)) return;
    clearTimeout(hideT);
    hideT = setTimeout(() => wrap.classList.remove("drag"), 450);
  };
  el.addEventListener("input", () => {
    let v = +el.value;
    const s = o.stops.find((x) => Math.abs(x - v) <= o.magnet);
    if (s !== undefined) {
      if (s !== last && navigator.vibrate) {
        try {
          navigator.vibrate(6);
        } catch (e) {}
      }
      last = s;
    } else last = null;
    show();
    sync();
    o.onInput(v);
    hide();
  });
  let pointer = null,
    startValue = "";
  const move = (e) => {
    const r = el.getBoundingClientRect();
    const fraction = Math.max(
      0,
      Math.min(1, (e.clientX - r.left - THUMB / 2) / (r.width - THUMB)),
    );
    const step = Number(el.step) || 1;
    const next = min + Math.round((fraction * (max - min)) / step) * step;
    const before = el.value;
    el.value = String(next);
    if (el.value !== before)
      el.dispatchEvent(new Event("input", { bubbles: true }));
    sync();
  };
  el.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0 || pointer !== null) return;
    e.preventDefault(); // Own the gesture: no native step-towards tap or scroll takeover.
    el.focus({ preventScroll: true });
    pointer = e.pointerId;
    startValue = el.value;
    activeSliders.add(el);
    clearTimeout(previewTimer);
    try {
      el.setPointerCapture(pointer);
    } catch (_) {
      /* synthetic test events */
    }
    show();
    move(e);
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pointer) return;
    e.preventDefault();
    move(e);
  });
  const finish = (e) => {
    if (
      pointer === null ||
      (e.pointerId !== undefined && e.pointerId !== pointer)
    )
      return;
    if (e.type === "pointerup") move(e);
    const id = pointer;
    pointer = null;
    activeSliders.delete(el);
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    if (el.value !== startValue)
      el.dispatchEvent(new Event("change", { bubbles: true }));
    schedule(); // Commit even after cancellation: the last displayed value wins.
    hide();
  };
  el.addEventListener("pointerup", finish);
  el.addEventListener("pointercancel", finish);
  el.addEventListener("lostpointercapture", finish);
  window.addEventListener("blur", finish);
  new ResizeObserver(sync).observe(el);
  sync();
}
const sizeEl = $("#size");
premiumSlider({
  input: "#size",
  ticks: "#tkSize",
  magnet: 1.3,
  stops: [16, 24, 32, 48, 64, 96, 128, 160, 240, 320].map(
    (c) => 100 * (Math.log(c / 16) / Math.log(20)),
  ),
  onInput: (v) => {
    st.cells = cellsOf(v);
    $("#cellsV").textContent = gridOf(st.cells);
    schedule();
  },
});
premiumSlider({
  input: "#colors",
  ticks: "#tkCol",
  magnet: 0.8,
  stops: [4, 8, 16, 32, 64],
  onInput: (v) => {
    st.colors = v;
    $("#colorsV").textContent = v;
    schedule();
  },
});
premiumSlider({
  input: "#vibrance",
  ticks: "#tkVibrance",
  magnet: 1,
  stops: [-100, 0, 100],
  onInput: (v) => {
    st.vibrance = v / 100;
    $("#vibranceV").textContent = v > 0 ? "+" + v : v;
    schedule();
  },
});
$("#vibrance").addEventListener("change", () => schedule());
function setStyle(style) {
  const bricks = style === "bricks";
  st.style = style;
  body.classList.toggle("bricks", bricks);
  $("#styleV").textContent = bricks ? "Bricks" : "Pixels";
  setPressed("#styleChips", (b) => b.dataset.style === style);
  $("#vibranceRow").hidden = !bricks;
  // Bricks export as PNG only and have their own sizes.
  $("#formats").hidden = $("#sizes").hidden = bricks;
  $("#brickSizes").hidden = !bricks;
  $("#customRow").hidden =
    bricks ||
    $('[data-scale="custom"]').getAttribute("aria-pressed") !== "true";
  schedule();
}
$("#styleChips")
  .querySelectorAll("button")
  .forEach((b) => {
    b.onclick = () => setStyle(b.dataset.style);
  });
st.cells = cellsOf(+sizeEl.value);
$("#cellsV").textContent = gridOf(st.cells);
$("#colorsV").textContent = st.colors;

/* ---- cached photo previews; regenerate only after committed control changes ---- */
const chipBox = $("#palChips");
function setPalette(k) {
  st.palette = k;
  $("#paletteV").textContent = PAL_NAMES[k];
  chipBox
    .querySelectorAll(".chip")
    .forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === k));
  schedule();
}
Object.keys(PAL_NAMES).forEach((k) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.dataset.v = k;
  b.setAttribute("aria-pressed", k === "auto");
  b.innerHTML = `<canvas aria-hidden="true"></canvas><small>${PAL_NAMES[k]}</small>`;
  b.addEventListener("click", () => {
    setPalette(k);
    spring(b, 1, (v) => (b.style.transform = `scale(${v})`), 0.94);
    const r = b.getBoundingClientRect(),
      c = chipBox.getBoundingClientRect();
    if (
      !matchMedia("(min-width:900px)").matches &&
      !side.classList.contains("expanded")
    )
      chipBox.scrollTo({
        left:
          chipBox.scrollLeft + (r.left + r.width / 2) - (c.left + c.width / 2),
        behavior: "smooth",
      });
  });
  chipBox.appendChild(b);
});

/* Lift shadows and stretch lightness for dark or flat photos. */
function autoTone() {
  const step = Math.max(1, Math.floor((src.w * src.h) / 20000)),
    Ls = [];
  for (let i = 0; i < src.w * src.h; i += step)
    if (src.al[i] > 0.5) Ls.push(src.pl[i] / src.al[i]);
  if (Ls.length < 10) {
    st.levels = false;
    st.gamma = 1;
    return;
  }
  Ls.sort((p, q) => p - q);
  const at = (f) => Ls[Math.floor(f * (Ls.length - 1))],
    med = at(0.5),
    range = at(0.99) - at(0.01);
  st.levels = range < 0.88 || med < 0.5;
  st.gamma =
    med < 0.5 ? Math.min(1, Math.max(0.7, 0.7 + (med - 0.3) * 1.5)) : 1;
}

/* ---- layout: the frame is cut to the photo's own shape and only changes when the photo or the window does, never while a slider moves ---- */
function layout() {
  if (!src) return false;
  const workspace = $("#workspace"),
    cs = getComputedStyle(workspace);
  const availW =
    workspace.clientWidth -
    parseFloat(cs.paddingLeft) -
    parseFloat(cs.paddingRight);
  const availH =
    workspace.clientHeight -
    parseFloat(cs.paddingTop) -
    parseFloat(cs.paddingBottom);
  const [, , sw, sh] = cropBox(st.square),
    asp = sw / sh;
  let fw = Math.min(availW, availH * asp),
    fh = fw / asp;
  fw = Math.max(96, Math.floor(fw));
  fh = Math.max(96, Math.floor(fh));
  const dpr = window.devicePixelRatio || 1;
  if (fw === frame.w && fh === frame.h && dpr === frame.dpr) return false;
  frame = { w: fw, h: fh, dpr };
  stage.style.setProperty("--fw", fw + "px");
  stage.style.setProperty("--fh", fh + "px");
  out.width = origC.width = Math.round(fw * dpr);
  out.height = origC.height = Math.round(fh * dpr);
  out.getContext("2d").imageSmoothingEnabled = false; // a resize resets canvas state: switch smoothing off again every time
  const x = origC.getContext("2d");
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = "high";
  const [cx0, cy0, cw, ch] = cropBox(st.square);
  x.drawImage(srcCanvas, cx0, cy0, cw, ch, 0, 0, origC.width, origC.height);
  return true;
}

/* ---- paint: every device pixel is looked up in the cell grid, so each cell is one solid colour and the canvas size never depends on the cell count ---- */
let img32 = null,
  imgData = null,
  colMap = null,
  rowMap = null;
function paint(r) {
  if (st.style === "bricks") {
    Bricks.paint(out, r, st.vibrance);
    return;
  }
  const cw = out.width,
    ch = out.height,
    ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  if (!imgData || imgData.width !== cw || imgData.height !== ch) {
    imgData = ctx.createImageData(cw, ch);
    img32 = new Uint32Array(imgData.data.buffer);
  }
  if (!colMap || colMap.length !== cw || colMap.W !== r.W) {
    colMap = new Int32Array(cw);
    for (let x = 0; x < cw; x++)
      colMap[x] = Math.min(r.W - 1, Math.floor((x * r.W) / cw));
    colMap.W = r.W;
  }
  if (!rowMap || rowMap.length !== ch || rowMap.H !== r.H) {
    rowMap = new Int32Array(ch);
    for (let y = 0; y < ch; y++)
      rowMap[y] = Math.min(r.H - 1, Math.floor((y * r.H) / ch));
    rowMap.H = r.H;
  }
  const pal = new Uint32Array(r.pal.length + 1);
  r.pal.forEach((c, i) => {
    pal[i] = ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  });
  const nothing = r.pal.length; // transparent cells: alpha 0
  pal[nothing] = 0;
  for (let y = 0; y < ch; y++) {
    const row = rowMap[y] * r.W,
      o = y * cw;
    for (let x = 0; x < cw; x++) {
      const k = r.idx[row + colMap[x]];
      img32[o + x] = pal[k < 0 ? nothing : k];
    }
  }
  ctx.putImageData(imgData, 0, 0);
}
// The exact engine runs only for committed state. Drag previews are disposable,
// source-sampled grids; their dimensions always match the requested cell count.
let previewSource = null,
  previewColours = [],
  previewPaletteKey = "",
  previewPalette = [];
const previewCanvas = document.createElement("canvas");
function fastPreview() {
  if (previewSource !== src) {
    previewSource = src;
    previewPaletteKey = "";
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const x = c.getContext("2d");
    x.drawImage(srcCanvas, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data;
    previewColours = [];
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3] >= 128) previewColours.push([d[i], d[i + 1], d[i + 2]]);
    previewColours.sort(
      (a, b) =>
        a[0] * 0.2126 +
        a[1] * 0.7152 +
        a[2] * 0.0722 -
        (b[0] * 0.2126 + b[1] * 0.7152 + b[2] * 0.0722),
    );
  }
  const key = st.colors + "|" + st.palette;
  if (key !== previewPaletteKey) {
    previewPaletteKey = key;
    const colours = previewColours.length ? previewColours : [[0, 0, 0]];
    const n = Math.min(st.colors, colours.length);
    previewPalette = mapPalette(
      Array.from(
        { length: n },
        (_, i) =>
          colours[
            Math.min(
              colours.length - 1,
              Math.floor(((i + 0.5) * colours.length) / n),
            )
          ],
      ),
      st.palette,
    );
  }
  const W = st.cells,
    [, , sw, sh] = cropBox(st.square),
    H = Math.max(1, Math.round((W * sh) / sw));
  previewCanvas.width = W;
  previewCanvas.height = H;
  const ctx = previewCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(srcCanvas, ...cropBox(st.square), 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data,
    idx = new Int16Array(W * H),
    lookup = new Map();
  // A small RGB lookup bounds nearest-colour work, even on a large grid.
  for (let i = 0; i < idx.length; i++) {
    const o = i * 4;
    if (d[o + 3] < 128) {
      idx[i] = -1;
      continue;
    }
    const key = (d[o] >> 4) * 256 + (d[o + 1] >> 4) * 16 + (d[o + 2] >> 4);
    let best = lookup.get(key);
    if (best === undefined) {
      let distance = Infinity;
      best = 0;
      for (let j = 0; j < previewPalette.length; j++) {
        const p = previewPalette[j],
          v =
            (d[o] - p[0]) ** 2 +
            (d[o + 1] - p[1]) ** 2 +
            (d[o + 2] - p[2]) ** 2;
        if (v < distance) {
          best = j;
          distance = v;
        }
      }
      lookup.set(key, best);
    }
    idx[i] = best;
  }
  return { W, H, idx, pal: previewPalette };
}
let renderWorker = null,
  workerSource = null,
  workerBusy = false,
  pendingRender = null,
  appliedToken = 0,
  renderQuality = "none";
try {
  const url = URL.createObjectURL(
    new Blob(
      [
        ENGINE_WORKER_SOURCE +
          `
onmessage=e=>{const d=e.data;if(d.src){src=d.src;cache={key:"",grid:null};}
try { const r=pixelate(d.o); const base=d.previews?pixelate({...d.o,cells:Math.min(d.o.cells,48),palette:"auto"}):null;
postMessage({id:d.id,r,base,previewKey:d.previewKey}); }
catch(error){postMessage({id:d.id,error:String(error)});}};`,
      ],
      { type: "text/javascript" },
    ),
  );
  renderWorker = new Worker(url);
  URL.revokeObjectURL(url);
  renderWorker.onmessage = (e) => {
    workerBusy = false;
    if (e.data.id === token) {
      if (e.data.error) toast("Could not render that image.");
      else {
        applyRender(e.data.r, e.data.id);
        if (e.data.base) applyPreviews(e.data.base, e.data.previewKey);
      }
    }
    dispatchRender();
  };
  renderWorker.onerror = () => {
    renderWorker.terminate();
    renderWorker = null;
    workerBusy = false;
    toast("Preview uses compatibility mode.");
    schedule();
  };
} catch (e) {
  renderWorker = null;
}
function dispatchRender() {
  if (workerBusy || !pendingRender) return;
  const job = pendingRender;
  pendingRender = null;
  if (job.id !== token) return;
  if (!renderWorker) {
    applyRender(pixelate(job.o), job.id);
    if (job.previews)
      applyPreviews(
        pixelate({
          ...job.o,
          cells: Math.min(job.o.cells, 48),
          palette: "auto",
        }),
        job.previewKey,
      );
    return;
  }
  const message = { ...job };
  if (workerSource !== src) {
    message.src = src;
    workerSource = src;
  }
  workerBusy = true;
  renderWorker.postMessage(message);
}
function applyRender(r, mine, quality = "full") {
  if (!r || mine !== token) return;
  if (st.style === "bricks" && !Bricks.loaded) {
    // Preview once the material is ready, unless a newer render replaced this one.
    Bricks.load()
      .then(() => {
        if (mine === token) applyRender(r, mine, quality);
      })
      .catch(() =>
        toast("Could not load the brick material. Choose Pixels or reload."),
      );
    return;
  }
  // Direct manipulation must not reveal the previous grid through a spring.
  const previous = $("#previous");
  springs.delete(previous);
  previous.style.opacity = 0;
  res = r;
  paint(r);
  updateStylePreviews(r);
  appliedToken = mine;
  renderQuality = quality;
  $("#exportBtn").disabled = quality !== "full";
  $("#cellsV").textContent = gridOf(st.cells);
  updateSizeLabel();
  if (!ready) {
    ready = true;
    body.classList.add("shown");
    out.classList.add("in");
    spring(
      stage,
      1,
      (v) => {
        stage.style.opacity = v;
        stage.style.transform = `scale(${0.975 + 0.025 * v})`;
      },
      0,
    );
  } else out.classList.add("in");
}
function draw() {
  raf = 0;
  if (!src) return;
  layout();
  if (activeSliders.size) {
    applyRender(fastPreview(), token, "preview");
    return;
  }
  const key = JSON.stringify([st.cells, st.colors, st.clean, st.dither]);
  pendingRender = {
    id: token,
    o: { ...st },
    previews: key !== previewKey,
    previewKey: key,
  };
  dispatchRender();
}
function schedule() {
  // Invalidate in the input task, before an old worker message can arrive.
  ++token;
  pendingRender = null;
  $("#exportBtn").disabled = true;
  if (!raf) raf = requestAnimationFrame(draw);
}
window.addEventListener("pagehide", () => {
  if (renderWorker) renderWorker.terminate();
});
// The style cards show the current colours, so they change with the palette.
let stylePreviewKey = "";
function updateStylePreviews(r) {
  if (!Bricks.loaded) return;
  const key = JSON.stringify([r.pal, st.vibrance]);
  if (key === stylePreviewKey) return;
  stylePreviewKey = key;
  const sample = {
    W: 4,
    H: 3,
    pal: r.pal.slice(0, 12),
    idx: Int16Array.from({ length: 12 }, (_, i) => i % r.pal.length),
  };
  const pixels = $("#styleChips [data-style='pixels'] canvas");
  pixels.width = 4;
  pixels.height = 3;
  pixels.getContext("2d").putImageData(toImageData(sample, 1), 0, 0);
  const bricks = $("#styleChips [data-style='bricks'] canvas");
  bricks.width = 192;
  bricks.height = 144;
  Bricks.paint(bricks, sample, st.vibrance);
}
Bricks.load()
  .then(() => {
    if (res) updateStylePreviews(res);
  })
  .catch(() => {});
function updateSizeLabel() {
  if (!res) return;
  const bricks = st.style === "bricks",
    scale = bricks ? updateBrickSizes() : exportScale;
  $("#pngPx").textContent = res.W * scale + " × " + res.H * scale + " px";
  $("#exportHint").textContent =
    "Each " +
    (bricks ? "brick is " : "pixel becomes a ") +
    scale +
    " × " +
    scale +
    (bricks ? " pixels." : " block.");
  $("#saveExport").textContent = "Save " + chosenFormat().toUpperCase();
  $("#exportWarning").hidden =
    !bricks || brickPixels(scale) < LARGE_BRICK_PIXELS;
}
// Offer only the sizes that fit, and use the largest one up to the chosen size.
function updateBrickSizes() {
  const buttons = [...$("#brickSizes").querySelectorAll("button")],
    tooLarge = buttons.filter(
      (b) => brickPixels(b.dataset.size) > brickLimit(),
    );
  buttons.forEach((b) => (b.disabled = tooLarge.includes(b)));
  const names = tooLarge.map((b) => b.textContent.trim());
  $("#brickLimit").textContent = names.length
    ? `${new Intl.ListFormat("en-GB").format(names)} ${names.length > 1 ? "are" : "is"} too large ` +
      `for a ${res.W} × ${res.H} grid${coarsePointer.matches ? " on this device" : ""}.`
    : "";
  $("#brickLimit").hidden = !names.length;
  const size = Math.max(
    +buttons[0].dataset.size,
    ...buttons
      .filter((b) => !b.disabled && b.dataset.size <= brickSize)
      .map((b) => +b.dataset.size),
  );
  setPressed("#brickSizes", (b) => +b.dataset.size === size);
  return size;
}
window.addEventListener("resize", () => {
  frame.w = 0;
  schedule();
});
new ResizeObserver(() => {
  schedule();
}).observe(main);

/* load */
let toastT = 0;
function toast(t) {
  const el = $("#toast");
  el.textContent = t;
  el.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove("on"), 2800);
}
async function loadFile(f) {
  if (!f || !(f.type || "").startsWith("image/")) {
    if (f) toast("That is not an image I can open.");
    return;
  }
  let bmp;
  try {
    bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  } catch (e) {
    try {
      bmp = await new Promise((ok, no) => {
        const im = new Image();
        im.onload = () => ok(im);
        im.onerror = no;
        im.src = URL.createObjectURL(f);
      });
    } catch (e2) {
      toast("Could not read that photo. Try a JPG or PNG.");
      return;
    }
  }
  const w = bmp.width || bmp.naturalWidth,
    h = bmp.height || bmp.naturalHeight;
  setSource(loadCanvasFrom(bmp, w, h));
  autoTone();
  show();
}
function show() {
  resetView();
  previewKey = "";
  ready = false;
  $("#exportBtn").disabled = true;
  out.classList.remove("in");
  frame.w = 0;
  body.classList.add("has-photo");
  syncSheet();
  schedule();
}
const fileIn = $("#file");
const pick = () => fileIn.click();
$("#drop").addEventListener("click", pick);
$("#change").onclick = pick;
fileIn.onchange = () => {
  loadFile(fileIn.files[0]);
  fileIn.value = "";
};

let dragN = 0;
document.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragN++;
  body.classList.add("over");
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("dragleave", () => {
  if (--dragN <= 0) {
    dragN = 0;
    body.classList.remove("over");
  }
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  dragN = 0;
  body.classList.remove("over");
  const f = e.dataTransfer && e.dataTransfer.files[0];
  if (f) loadFile(f);
});
document.addEventListener("paste", (ev) => {
  const f = [...(ev.clipboardData ? ev.clipboardData.files : [])][0];
  if (f) loadFile(f);
});

// A data URL keeps the bundled sample canvas-readable even on file:// pages.
const waveImage = new Image();
waveImage.onload = () => {
  const image = loadCanvasFrom(
    waveImage,
    waveImage.naturalWidth,
    waveImage.naturalHeight,
  );
  const photo = $("#demoPhoto"),
    pixel = $("#demoPixel");
  photo.width = image.width;
  photo.height = image.height;
  photo.getContext("2d").drawImage(image, 0, 0);
  // Loading a photo can finish first; the welcome preview must not replace it.
  const saved = { src, srcCanvas, cache };
  setSource(image);
  const example = pixelate({ ...st, cells: 48, colors: 8 });
  pixel.width = example.W;
  pixel.height = example.H;
  pixel.getContext("2d").putImageData(toImageData(example, 1), 0, 0);
  ({ src, srcCanvas, cache } = saved);
};
waveImage.onerror = () =>
  toast("Could not load the sample. Choose a photo instead.");
waveImage.src = GREAT_WAVE_SOURCE;

/* Image tools: one transform for both layers; clipping stays in screen space. */
let zoom = 1,
  panX = 0,
  panY = 0,
  compare = false;
const pointers = new Map();
let pinch = null;
function view() {
  panX = Math.max(
    (-frame.w * (zoom - 1)) / 2,
    Math.min((frame.w * (zoom - 1)) / 2, panX),
  );
  panY = Math.max(
    (-frame.h * (zoom - 1)) / 2,
    Math.min((frame.h * (zoom - 1)) / 2, panY),
  );
  for (const id of ["pixelPlane", "photoPlane"])
    $("#" + id).style.transform =
      `translate(${panX}px,${panY}px) scale(${zoom})`;
}
function setZoom(z, x = 0, y = 0) {
  const next = Math.max(1, Math.min(8, z)),
    ratio = next / zoom;
  panX = x - (x - panX) * ratio;
  panY = y - (y - panY) * ratio;
  zoom = next;
  view();
}
function resetView() {
  zoom = 1;
  panX = panY = 0;
  pointers.clear();
  pinch = null;
  view();
  setCompare(false);
}
function setCompare(v) {
  compare = v;
  stage.classList.toggle("compare", v);
  originalBtn.setAttribute("aria-pressed", String(v));
}
const originalBtn = $("#originalBtn");
originalBtn.addEventListener("keydown", (e) => {
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    setCompare(true);
  }
});
originalBtn.addEventListener("keyup", (e) => {
  if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    setCompare(false);
  }
});
originalBtn.addEventListener("blur", () => setCompare(false));
originalBtn.addEventListener("pointerdown", (e) => {
  if (!ready || !e.isPrimary || e.button !== 0) return;
  e.preventDefault();
  originalBtn.focus({ preventScroll: true });
  originalBtn.setPointerCapture(e.pointerId);
  setCompare(true);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  originalBtn.addEventListener(event, () => setCompare(false));
originalBtn.addEventListener("contextmenu", (e) => e.preventDefault());
stage.addEventListener("pointerdown", (e) => {
  if (!ready || e.button > 0) return;
  setCompare(true);
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  pinch = null;
});
stage.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  const old = pointers.get(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()],
      d = Math.hypot(a.x - b.x, a.y - b.y),
      mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2;
    if (pinch) {
      const r = stage.getBoundingClientRect();
      setZoom(
        (zoom * d) / pinch.d,
        mx - r.left - r.width / 2,
        my - r.top - r.height / 2,
      );
      panX += mx - pinch.x;
      panY += my - pinch.y;
      view();
    }
    pinch = { d, x: mx, y: my };
  } else {
    panX += e.clientX - old.x;
    panY += e.clientY - old.y;
    view();
  }
});
for (const e of ["pointerup", "pointercancel", "lostpointercapture"])
  stage.addEventListener(e, (v) => {
    pointers.delete(v.pointerId);
    pinch = null;
    if (!pointers.size) setCompare(false);
  });
stage.addEventListener("contextmenu", (e) => e.preventDefault());
let spaceCompare = null;
window.addEventListener("keydown", (e) => {
  if (
    !exportDialog.open &&
    e.code === "Space" &&
    !e.repeat &&
    !/^(INPUT|BUTTON)$/.test(document.activeElement.tagName) &&
    ready
  ) {
    e.preventDefault();
    spaceCompare = compare;
    setCompare(true);
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" && spaceCompare !== null) {
    setCompare(spaceCompare);
    spaceCompare = null;
  }
});
window.addEventListener("blur", () => {
  pointers.clear();
  pinch = null;
  setCompare(false);
  if (spaceCompare !== null) {
    setCompare(spaceCompare);
    spaceCompare = null;
  }
});

/* The sheet follows the finger, then settles with the existing interruptible spring. */
let sheetY = 0,
  sheetOpen = true,
  sheetDrag = null,
  suppressSheetClick = false;
const grabber = $("#grabber");
function sheetMax() {
  return Math.max(0, side.clientHeight - 208);
}
function applySheet(y) {
  sheetY = y;
  side.style.setProperty("--sheet-y", y + "px");
  if (!matchMedia("(min-width:900px)").matches) {
    $("#workspace").style.height =
      main.clientHeight - side.clientHeight + y + "px";
    layout();
    if (res) paint(res);
  } else $("#workspace").style.height = "";
}
function settleSheet(open, velocity = 0) {
  sheetOpen = open;
  side.classList.toggle("expanded", true);
  grabber.setAttribute("aria-expanded", open);
  grabber.textContent = open ? "Show more of the photo" : "Show all controls";
  spring(
    "sheet",
    open ? 0 : sheetMax(),
    (y) => {
      applySheet(y);
      if (!sheetOpen && Math.abs(y - sheetMax()) < 0.1)
        side.classList.remove("expanded");
    },
    sheetY,
  );
  if (springs.has("sheet")) springs.get("sheet").v = velocity;
}
function syncSheet() {
  main.style.setProperty(
    "--panel-height",
    Math.min(560, Math.max(320, main.clientHeight - 200)) + "px",
  );
  springs.delete("sheet");
  side.classList.toggle("expanded", sheetOpen);
  applySheet(sheetOpen ? 0 : sheetMax());
}
grabber.onclick = (e) => {
  if (e.detail > 0 && suppressSheetClick) {
    suppressSheetClick = false;
    return;
  }
  suppressSheetClick = false;
  settleSheet(!sheetOpen);
};
grabber.onpointerdown = (e) => {
  springs.delete("sheet");
  sheetDrag = {
    id: e.pointerId,
    y: e.clientY,
    start: sheetY,
    last: e.clientY,
    t: performance.now(),
    v: 0,
    moved: false,
  };
  side.classList.add("expanded");
  grabber.setPointerCapture(e.pointerId);
};
grabber.onpointermove = (e) => {
  if (!sheetDrag || sheetDrag.id !== e.pointerId) return;
  const d = sheetDrag,
    now = performance.now();
  d.v = (e.clientY - d.last) / Math.max(1, now - d.t);
  d.last = e.clientY;
  d.t = now;
  d.moved ||= Math.abs(e.clientY - d.y) > 4;
  const y = d.start + e.clientY - d.y,
    max = sheetMax();
  applySheet(y < 0 ? y * 0.15 : y > max ? max + (y - max) * 0.15 : y);
};
grabber.onpointerup = (e) => {
  if (!sheetDrag || sheetDrag.id !== e.pointerId) return;
  suppressSheetClick = sheetDrag.moved;
  if (sheetDrag.moved)
    settleSheet(
      sheetY + sheetDrag.v * 140 < sheetMax() / 2,
      sheetDrag.v * 1000,
    );
  else settleSheet(sheetOpen);
  sheetDrag = null;
};
grabber.onpointercancel = () => {
  settleSheet(sheetOpen);
  sheetDrag = null;
};
window.addEventListener("resize", () => {
  syncSheet();
  view();
});
side.addEventListener("focusin", (e) => {
  if (!sheetOpen && e.target.closest(".sliders,.col-control,.export-options"))
    settleSheet(true);
});

let previewKey = "",
  previewTimer = 0;
function applyPreviews(base, key) {
  if (!base) return;
  previewKey = key;
  chipBox.querySelectorAll(".chip").forEach((b) => {
    const c = b.querySelector("canvas");
    c.width = base.W;
    c.height = base.H;
    c.getContext("2d").putImageData(
      toImageData({ ...base, pal: mapPalette(base.pal, b.dataset.v) }, 1),
      0,
      0,
    );
  });
}
function queuePreviews() {
  // Committed renders also produce the palette thumbnails in the worker.
  // The change event covers accessibility tools that set a value directly.
  if (!activeSliders.size) schedule();
}
for (const id of ["size", "colors"])
  $("#" + id).addEventListener("change", queuePreviews);

/* export. Inside the Mac app the native save panel takes over (window.webkit bridge); in a browser it is a normal download. */
function save(blob, name) {
  const h =
    window.webkit &&
    window.webkit.messageHandlers &&
    window.webkit.messageHandlers.pmSave;
  if (h) {
    const r = new FileReader();
    r.onload = () =>
      h.postMessage({ name, data: String(r.result).split(",")[1] });
    r.readAsDataURL(blob);
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// Brick exports are streamed, so they can exceed the canvas limit used for pixels.
// Phones and tablets stop at 200 megapixels, about the largest photo a phone takes.
const LARGE_BRICK_PIXELS = 200000000,
  MAX_BRICK_PIXELS = 800000000,
  coarsePointer = matchMedia("(pointer: coarse)");
const brickLimit = () =>
  coarsePointer.matches ? LARGE_BRICK_PIXELS : MAX_BRICK_PIXELS;
const brickPixels = (size) => res.W * size * res.H * size;
let exportFormat = "png",
  exportBusy = false,
  exportAbort = null;
const chosenFormat = () => (st.style === "bricks" ? "png" : exportFormat);
const exportDialog = $("#exportDialog");
function exportStatus(message) {
  $("#exportStatus").textContent = message;
}
function openExport() {
  if (!ready) return;
  setCompare(false);
  updateSizeLabel();
  exportStatus("");
  exportDialog.showModal();
  spring(
    "export-sheet",
    1,
    (v) => {
      $("#exportSheet").style.transform = `translateY(${40 * (1 - v)}px)`;
    },
    0,
  );
  const probe = new File([""], "pixel-art." + chosenFormat(), {
    type: chosenFormat() === "png" ? "image/png" : "image/svg+xml",
  });
  $("#shareExport").hidden = !(
    navigator.share &&
    navigator.canShare &&
    navigator.canShare({ files: [probe] })
  );
}
function closeExport() {
  exportAbort?.abort(); // Nothing should download after the dialog closes.
  exportDialog.close();
  springs.delete("export-sheet");
  $("#exportBtn").focus();
}
$("#exportBtn").onclick = openExport;
$("#cancelExport").onclick = closeExport;
exportDialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  closeExport();
});
exportDialog.addEventListener("click", (e) => {
  if (e.target === exportDialog) closeExport();
});
$("#formats")
  .querySelectorAll("button")
  .forEach(
    (b) =>
      (b.onclick = () => {
        exportFormat = b.dataset.format;
        setPressed("#formats", (x) => x === b);
        updateSizeLabel();
        const file = new File([""], "pixel-art." + exportFormat, {
          type: exportFormat === "png" ? "image/png" : "image/svg+xml",
        });
        $("#shareExport").hidden = !(
          navigator.share &&
          navigator.canShare &&
          navigator.canShare({ files: [file] })
        );
      }),
  );
$("#sizes")
  .querySelectorAll("button")
  .forEach(
    (b) =>
      (b.onclick = () => {
        setPressed("#sizes", (x) => x === b);
        const custom = b.dataset.scale === "custom";
        $("#customRow").hidden = !custom;
        if (custom) {
          $("#customScale").focus();
          setCustomScale();
        } else {
          exportScale = +b.dataset.scale;
          exportStatus("");
          updateSizeLabel();
        }
      }),
  );
$("#brickSizes")
  .querySelectorAll("button")
  .forEach((b) => {
    b.onclick = () => {
      setPressed("#brickSizes", (x) => x === b);
      brickSize = +b.dataset.size;
      exportStatus("");
      updateSizeLabel();
    };
  });
function setCustomScale() {
  const n = Number($("#customScale").value);
  if (!Number.isInteger(n) || n < 1 || n > 32) {
    exportStatus("Choose a whole number from 1 to 32.");
    return false;
  }
  exportScale = n;
  exportStatus("");
  updateSizeLabel();
  return true;
}
$("#customScale").oninput = setCustomScale;
// Use the same border-connected background mask as the engine.
function exportResult(transparent) {
  const r = res;
  if (!transparent) return r;
  const g = gridFor(st.cells, st.square),
    { lab, alpha } = cellColours(g, st.edges, st.clean !== false);
  const mask = floodBg(lab, alpha, g.W, g.H, 0.09),
    idx = new Int16Array(r.idx);
  for (let i = 0; i < idx.length; i++) if (mask[i]) idx[i] = -1;
  return { ...r, idx };
}
async function exportBlob(format = chosenFormat(), signal) {
  if (!src) throw Error("Choose a photo first.");
  const start = performance.now();
  while (
    raf ||
    pendingRender ||
    appliedToken !== token ||
    renderQuality !== "full"
  ) {
    if (performance.now() - start > 30000)
      throw Error("The image is still rendering. Try again.");
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  if (st.style !== "bricks" && !$("#customRow").hidden && !setCustomScale())
    throw Error("Choose a whole number from 1 to 32.");
  const r = exportResult($("#transparent").checked),
    scale = exportScale;
  if (st.style === "bricks") {
    const size = updateBrickSizes();
    if (brickPixels(size) > brickLimit())
      throw Error("That image is too large. Choose a chunkier pixel size.");
    return Bricks.png(r, {
      vibrance: st.vibrance,
      size,
      signal,
      onProgress: (done) =>
        exportStatus("Rendering bricks… " + Math.floor(done * 100) + "%"),
    });
  }
  if (r.W * scale * r.H * scale > 32000000)
    throw Error("That image is too large. Choose a smaller scale.");
  if (format === "svg")
    return new Blob([toSvg(r, scale)], { type: "image/svg+xml" });
  const id = toImageData(r, scale),
    c = document.createElement("canvas");
  c.width = id.width;
  c.height = id.height;
  c.getContext("2d").putImageData(id, 0, 0);
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(Error("Could not create the image. Try a smaller scale.")),
      "image/png",
    ),
  );
}
async function exportAction(action) {
  if (exportBusy) return;
  exportBusy = true;
  exportAbort = new AbortController();
  const { signal } = exportAbort;
  const buttons = ["saveExport", "copyExport", "shareExport"];
  buttons.forEach((id) => ($("#" + id).disabled = true));
  try {
    if (
      action === "copy" &&
      (!navigator.clipboard?.write || !window.ClipboardItem)
    ) {
      exportStatus("Copy is unavailable here. Use Save to download the image.");
      return;
    }
    const format = action === "copy" ? "png" : chosenFormat();
    const blobPromise = exportBlob(format, signal),
      name = "pixel-art-" + res.W + "x" + res.H + "." + format;
    if (action === "copy") {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blobPromise }),
      ]);
      exportStatus("Image copied as PNG.");
    } else if (action === "share") {
      const file = new File([await blobPromise], name, {
        type: format === "png" ? "image/png" : "image/svg+xml",
      });
      if (signal.aborted) return;
      if (!navigator.canShare?.({ files: [file] })) {
        exportStatus("Sharing is unavailable here. Use Save instead.");
        return;
      }
      await navigator.share({ files: [file] });
      exportStatus("Share sheet opened.");
    } else {
      const blob = await blobPromise;
      if (signal.aborted) return;
      save(blob, name);
      exportStatus("Image ready to save.");
    }
  } catch (e) {
    if (!signal.aborted && e.name !== "AbortError")
      exportStatus(
        action === "copy"
          ? "Could not copy the image. Use Save instead."
          : e.message || "Could not export. Try Save again.",
      );
  } finally {
    exportBusy = false;
    buttons.forEach((id) => ($("#" + id).disabled = false));
  }
}
$("#saveExport").onclick = () => exportAction("save");
$("#copyExport").onclick = () => exportAction("copy");
$("#shareExport").onclick = () => exportAction("share");
function downloadPng() {
  exportBlob("png")
    .then((b) => save(b, "pixel-art.png"))
    .catch((e) => toast(e.message));
}
window.pmPick = pick;
window.pmSave = downloadPng;
window.pmOpenB64 = (b64, mime) =>
  fetch("data:" + mime + ";base64," + b64)
    .then((r) => r.blob())
    .then(loadFile); // Mac app: a file opened natively

/* pixel icon and title: bitmap drawn as whole cells (integer scale, no smoothing) */
(function () {
  const cs = getComputedStyle(document.documentElement),
    accent = cs.getPropertyValue("--accent").trim();
  const F = {
    P: "11110 10001 11110 10000 10000",
    I: "11111 00100 00100 00100 11111",
    X: "10001 01010 00100 01010 10001",
    E: "11111 10000 11110 10000 11111",
    L: "10000 10000 10000 10000 11111",
    M: "10001 11011 10101 10001 10001",
    A: "01110 10001 11111 10001 10001",
    K: "10010 10100 11000 10100 10010",
    R: "11110 10001 11110 10100 10010",
  };
  const text = "PIXEL MAKER",
    c = $("#title"),
    cols = text.split("").reduce((n, ch) => n + (ch === " " ? 3 : 6), -1);
  c.width = cols;
  c.height = 5;
  const x = c.getContext("2d");
  let ox = 0;
  x.fillStyle = accent;
  for (const ch of text) {
    if (ch === " ") {
      ox += 3;
      continue;
    }
    F[ch].split(" ").forEach((row, y) =>
      [...row].forEach((v, i) => {
        if (v === "1") x.fillRect(ox + i, y, 1, 1);
      }),
    );
    ox += 6;
  }
  c.style.height = "15px";
  c.style.width = cols * 3 + "px";
})();
