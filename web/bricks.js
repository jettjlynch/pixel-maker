// Brick renderer: draws each cell of a pixelated image as a studded plate.
// Cell colours come from engine.js. The lighting comes from bricks-material.js.
"use strict";
const Bricks = (() => {
  const MATERIAL_SIZE = 512;
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const toLinear = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

  // Linear light to sRGB bytes. A table is much faster than ** for every pixel.
  const srgbLookup = new Uint8Array(65536);
  for (let i = 0; i < srgbLookup.length; i++) {
    const v = i / 65535;
    srgbLookup[i] = Math.round(
      255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
    );
  }

  function makeCanvas(width, height = width) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  // Safari keeps canvas memory until the canvas is collected or resized.
  function releaseCanvas(canvas) {
    canvas.width = canvas.height = 0;
  }

  /* ---- material ---- */
  let loading = null,
    maps = null;
  async function readMap(name) {
    const image = new Image();
    image.src = BRICK_MATERIAL[name];
    await image.decode();
    const ctx = makeCanvas(MATERIAL_SIZE).getContext("2d", {
      willReadFrequently: true,
    });
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, MATERIAL_SIZE, MATERIAL_SIZE).data;
  }
  function load() {
    loading ||= Promise.all([readMap("neutral"), readMap("dark")])
      .then((value) => {
        maps = value;
      })
      .catch((error) => {
        loading = null; // Let the next call try again.
        throw error;
      });
    return loading;
  }

  // Change saturation without changing luminance, then fit the result in gamut.
  // Muted colours move most. Vibrance runs from -1 to 1. Returns linear RGB.
  function colour(rgb, vibrance) {
    const c = rgb.map(toLinear),
      y = luminance(c),
      hi = Math.max(...c),
      saturation = (hi - Math.min(...c)) / Math.max(hi, 1e-7);
    const delta = c.map(
      (v) => (v - y) * (1 + clamp(vibrance, -1, 1) * (1 - saturation)),
    );
    let scale = 1;
    for (const v of delta) {
      if (v > 0) scale = Math.min(scale, (1 - y) / v);
      else if (v < 0) scale = Math.min(scale, -y / v);
    }
    return delta.map((v) => clamp(y + v * scale));
  }

  // One brick as a square canvas. Red in each map is shade, green is highlight.
  function tile(rgb, vibrance, size) {
    if (!maps) throw Error("Brick material is not loaded.");
    const target = colour(rgb, vibrance),
      darkness = clamp((0.025 - luminance(target)) / 0.02),
      [neutral, dark] = maps,
      image = new ImageData(MATERIAL_SIZE, MATERIAL_SIZE),
      { data } = image;
    const mix = (i) => (neutral[i] * (1 - darkness) + dark[i] * darkness) / 255;
    for (let i = 0; i < data.length; i += 4) {
      const highlight = mix(i + 1),
        diffuse = mix(i) * (1 - highlight);
      for (let k = 0; k < 3; k++) {
        const v = clamp(target[k] * diffuse + highlight);
        data[i + k] = srgbLookup[Math.round(v * 65535)];
      }
      data[i + 3] = 255;
    }
    const full = makeCanvas(MATERIAL_SIZE);
    full.getContext("2d").putImageData(image, 0, 0);
    if (size === MATERIAL_SIZE) return full;
    const scaled = makeCanvas(size),
      ctx = scaled.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(full, 0, 0, size, size);
    releaseCanvas(full);
    return scaled;
  }

  /* ---- preview ---- */
  const tileSets = new WeakMap(); // The latest tiles for each preview canvas.
  function previewTiles(canvas, palette, vibrance, size) {
    const key = JSON.stringify([palette, vibrance, size]),
      current = tileSets.get(canvas);
    if (current?.key === key) return current.tiles;
    current?.tiles.forEach(releaseCanvas);
    const tiles = palette.map((c) => tile(c, vibrance, size));
    tileSets.set(canvas, { key, tiles });
    return tiles;
  }
  function paint(canvas, result, vibrance = 0) {
    if (!maps) return;
    const { W, H, idx, pal } = result;
    // Four samples per displayed pixel keep the stud edges clean when zoomed.
    const size = clamp(Math.ceil(canvas.width / W) * 4, 16, MATERIAL_SIZE),
      tiles = previewTiles(canvas, pal, vibrance, size),
      ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // Whole-pixel edges, so neighbouring bricks never overlap or leave a gap.
    const edgeX = (x) => Math.round((x * canvas.width) / W),
      edgeY = (y) => Math.round((y * canvas.height) / H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const index = idx[y * W + x];
        if (index < 0) continue;
        const left = edgeX(x),
          top = edgeY(y);
        ctx.drawImage(
          tiles[index],
          left,
          top,
          edgeX(x + 1) - left,
          edgeY(y + 1) - top,
        );
      }
  }

  /* ---- PNG export ----
     Browsers limit canvas size, and a brick image can exceed that limit. The
     PNG is written one scanline at a time, so only the tiles stay in memory. */
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  function chunk(type, data) {
    const bytes = new Uint8Array(data.length + 12),
      view = new DataView(bytes.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
    bytes.set(data, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < bytes.length - 4; i++)
      crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    view.setUint32(bytes.length - 4, (crc ^ 0xffffffff) >>> 0);
    return bytes;
  }
  function headerChunk(width, height) {
    const data = new Uint8Array(13),
      view = new DataView(data.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    data[8] = 8; // bits per channel
    data[9] = 6; // RGBA
    return chunk("IHDR", data);
  }
  // PNG's Sub filter stores each byte as the difference from the pixel before.
  // Filtering a tile once lets every scanline copy it, except at the left edge.
  function exportTile(pixels, size) {
    const filtered = new Uint8Array(pixels.length),
      stride = size * 4;
    for (let i = 0; i < pixels.length; i++)
      filtered[i] = pixels[i] - (i % stride < 4 ? 0 : pixels[i - 4]);
    return { pixels, filtered };
  }
  async function png(
    result,
    { vibrance = 0, size = MATERIAL_SIZE, onProgress = () => {}, signal } = {},
  ) {
    if (typeof CompressionStream !== "function")
      throw Error("Bricks export needs a newer browser. Update and try again.");
    await load();
    const { W, H, idx, pal } = result,
      width = W * size,
      height = H * size,
      stride = size * 4;
    const tiles = pal.map((rgb) => {
      const canvas = tile(rgb, vibrance, size),
        { data } = canvas.getContext("2d").getImageData(0, 0, size, size);
      releaseCanvas(canvas);
      return exportTile(data, size);
    });
    const empty = exportTile(new Uint8Array(size * stride), size);

    const parts = [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      headerChunk(width, height),
    ];
    const stream = new CompressionStream("deflate"),
      writer = stream.writable.getWriter(),
      reader = stream.readable.getReader();
    const collecting = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        // Blobs can live on disk, so a large export does not fill memory.
        parts.push(new Blob([chunk("IDAT", value)]));
      }
    })();
    collecting.catch(() => {}); // Reported by the await below.
    try {
      for (let y = 0; y < height; y++) {
        signal?.throwIfAborted();
        const row = new Uint8Array(width * 4 + 1),
          cells = Math.floor(y / size) * W,
          start = (y % size) * stride;
        row[0] = 1; // Sub filter
        let previous = empty;
        for (let x = 0; x < W; x++) {
          const current = tiles[idx[cells + x]] || empty,
            offset = 1 + x * stride;
          row.set(current.filtered.subarray(start, start + stride), offset);
          for (let k = 0; k < 4; k++)
            row[offset + k] =
              current.pixels[start + k] -
              previous.pixels[start + stride - 4 + k];
          previous = current;
        }
        await writer.write(row);
        if (y % 64 === 63) {
          onProgress((y + 1) / height);
          await new Promise((resolve) => setTimeout(resolve)); // Stay responsive.
        }
      }
      await writer.close();
      await collecting;
    } catch (error) {
      await writer.abort(error).catch(() => {});
      await reader.cancel(error).catch(() => {});
      throw error;
    }
    parts.push(chunk("IEND", new Uint8Array()));
    onProgress(1);
    return new Blob(parts, { type: "image/png" });
  }

  return {
    load,
    paint,
    tile,
    png,
    get loaded() {
      return !!maps;
    },
  };
})();
