// Source sampling, tone bands, palette mapping and exact PNG/SVG rendering.
"use strict";
const MAXSRC = 1600;
const PRESETS = {
  mint: [
    "#07110d",
    "#0f2a21",
    "#175040",
    "#23806a",
    "#3fb995",
    "#6df0b8",
    "#b4f8d8",
    "#effff7",
  ],
  gameboy: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
  pico8: [
    "#000000",
    "#1d2b53",
    "#7e2553",
    "#008751",
    "#ab5236",
    "#5f574f",
    "#c2c3c7",
    "#fff1e8",
    "#ff004d",
    "#ffa300",
    "#ffec27",
    "#00e436",
    "#29adff",
    "#83769c",
    "#ff77a8",
    "#ffccaa",
  ],
  sunset: [
    "#14082a",
    "#2e1050",
    "#5a1a63",
    "#8c2563",
    "#c23a5a",
    "#e8584a",
    "#f67c3c",
    "#fba447",
    "#fdca6a",
    "#ffe8a3",
    "#fff6dc",
  ],
  vaporwave: [
    "#0a0526",
    "#1d1259",
    "#43237f",
    "#6d2fa3",
    "#a53fc4",
    "#e052c7",
    "#ff71ce",
    "#ff9ee0",
    "#01cdfe",
    "#7af0ff",
    "#05ffa1",
    "#fffb96",
    "#f6efff",
  ],
  sepia: [
    "#110b07",
    "#26190f",
    "#41291a",
    "#5f3f27",
    "#80583a",
    "#a1754f",
    "#c29a6e",
    "#dbbb91",
    "#eed6b0",
    "#f8ebd2",
  ],
  mustang: [
    "#08080a",
    "#1c0609",
    "#3d0b13",
    "#6e101d",
    "#a5162b",
    "#d72638",
    "#f2514c",
    "#ff9a8c",
    "#ffd9d1",
    "#fff4f1",
  ],
  ocean: [
    "#020d18",
    "#04223a",
    "#073c5e",
    "#0a5b83",
    "#1080a3",
    "#20a6b8",
    "#4cc9c6",
    "#8de3d8",
    "#c6f3e8",
    "#f0fbf6",
    "#ead9b0",
  ],
  film: [
    "#09171b",
    "#15393f",
    "#315849",
    "#874330",
    "#bb4f35",
    "#df7842",
    "#edac68",
    "#f3cd91",
    "#f7e5bc",
    "#fff5dc",
  ],
  night: [
    "#080d24",
    "#101c4c",
    "#192d7d",
    "#2445b4",
    "#3766de",
    "#588dec",
    "#81b2f2",
    "#aed3fa",
    "#d5ebff",
    "#f2f9ff",
  ],
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

/* ---------- OKLab ---------- */
const s2l = (c) =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const l2s = (c) => {
  c = Math.min(1, Math.max(0, c));
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
};
function rgb2lab(r, g, b, o, i) {
  r = s2l(r);
  g = s2l(g);
  b = s2l(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  o[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  o[i + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  o[i + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}
function lab2rgb8(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b,
    m_ = L - 0.1055613458 * a - 0.0638541728 * b,
    s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_,
    m = m_ * m_ * m_,
    s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.round(l2s(v) * 255));
}
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) =>
  "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

/* ---------- source ---------- */
let src = null; // {w,h,pl,pa,pb,al}  premultiplied OKLab planes
let srcCanvas = null; // downscaled RGBA copy for the "original" view
let cache = { key: "", grid: null };

function loadCanvasFrom(drawable, w, h) {
  let cw = w,
    ch = h;
  const k = Math.min(1, MAXSRC / Math.max(w, h));
  let tw = Math.max(1, Math.round(w * k)),
    th = Math.max(1, Math.round(h * k));
  let cur = drawable;
  // halve step by step: far better than one big smooth jump, and still only a pre-reduction
  while (cw / 2 >= tw && ch / 2 >= th) {
    const c = document.createElement("canvas");
    c.width = Math.round(cw / 2);
    c.height = Math.round(ch / 2);
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(cur, 0, 0, c.width, c.height);
    cur = c;
    cw = c.width;
    ch = c.height;
  }
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const x = c.getContext("2d");
  x.imageSmoothingQuality = "high";
  x.drawImage(cur, 0, 0, tw, th);
  return c;
}
function setSource(canvas) {
  srcCanvas = canvas;
  const w = canvas.width,
    h = canvas.height,
    d = canvas.getContext("2d").getImageData(0, 0, w, h).data,
    n = w * h;
  const pl = new Float32Array(n),
    pa = new Float32Array(n),
    pb = new Float32Array(n),
    al = new Float32Array(n),
    t = new Float64Array(3);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    al[i] = a;
    if (a > 0) {
      // canvas gives non-premultiplied RGBA back, which is what we want
      rgb2lab(d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255, t, 0);
      pl[i] = t[0] * a;
      pa[i] = t[1] * a;
      pb[i] = t[2] * a;
    }
  }
  src = { w, h, pl, pa, pb, al };
  cache = { key: "", grid: null };
}

function cropBox(square) {
  if (!square) return [0, 0, src.w, src.h];
  const s = Math.min(src.w, src.h);
  return [Math.floor((src.w - s) / 2), Math.floor((src.h - s) / 2), s, s];
}

/* Grid geometry and completed tone maps cached by cell count + crop. */
function gridFor(cells, square) {
  const key = cells + "|" + square;
  if (cache.key === key) return cache.grid;
  const [x0, y0, sw, sh] = cropBox(square);
  const W = cells,
    H = Math.max(1, Math.round((cells * sh) / sw));
  const g = { W, H, x0, y0, sw, sh };
  cache = { key, grid: g };
  return g;
}

/* Weighted source median, then a trimmed OKLab consensus. Never average
   source outliers into sub-samples before deciding which side owns a cell. */
function cellColours(g, edges, clean = true) {
  const { W, H, x0, y0, sw, sh } = g,
    lab = new Float64Array(W * H * 3),
    alpha = new Float64Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const left = x0 + (x * sw) / W,
        right = x0 + ((x + 1) * sw) / W,
        top = y0 + (y * sh) / H,
        bottom = y0 + ((y + 1) * sh) / H;
      const pts = [],
        votes = [];
      let total = 0;
      for (let yy = Math.floor(top); yy < Math.ceil(bottom); yy++)
        for (let xx = Math.floor(left); xx < Math.ceil(right); xx++) {
          const i = yy * src.w + xx,
            A = src.al[i],
            vote =
              (Math.min(bottom, yy + 1) - Math.max(top, yy)) *
              (Math.min(right, xx + 1) - Math.max(left, xx)) *
              A;
          pts.push(
            A > 0 ? [src.pl[i] / A, src.pa[i] / A, src.pb[i] / A] : [0, 0, 0],
          );
          votes.push(vote);
          total += vote;
        }
      const i = y * W + x;
      alpha[i] = total / ((bottom - top) * (right - left));
      if (total <= 1e-9) continue;
      const median = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const order = pts
          .map((_, k) => k)
          .sort((a, b) => pts[a][c] - pts[b][c]);
        let sum = 0;
        for (const k of order) {
          sum += votes[k];
          median[c] = pts[k][c];
          if (sum >= total * (0.5 - 1e-12)) break;
        }
      }
      let sum = 0;
      const value = [0, 0, 0];
      pts.forEach((p, k) => {
        if (p.reduce((d, v, c) => d + (v - median[c]) ** 2, 0) <= 0.02 ** 2) {
          sum += votes[k];
          for (let c = 0; c < 3; c++) value[c] += p[c] * votes[k];
        }
      });
      for (let c = 0; c < 3; c++)
        lab[i * 3 + c] = sum > 1e-9 ? value[c] / sum : median[c];
    }
  const coherent = new Uint8Array(W * H);
  const median = (values) => {
    values.sort((a, b) => a - b);
    return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2;
  };
  for (let y = 0; y < H; y++) {
    const opaque = [];
    for (let x = 0; x < W; x++)
      if (alpha[y * W + x] >= 0.5) opaque.push(y * W + x);
    if (opaque.length < Math.max(4, W * 0.5)) continue;
    const med = [0, 1, 2].map((c) => median(opaque.map((i) => lab[i * 3 + c])));
    const near = opaque.filter(
      (i) => Math.hypot(...med.map((v, c) => lab[i * 3 + c] - v)) < 0.008,
    );
    if (near.length >= Math.max(4, W * 0.5)) {
      const row = [0, 1, 2].map((c) => median(near.map((i) => lab[i * 3 + c])));
      for (const i of near) {
        coherent[i] = 1;
        if (clean) lab.set(row, i * 3);
      }
    }
  }
  if (edges > 0) snapFringes(lab, alpha, W, H, edges, coherent);
  return { lab, alpha };
}
function snapFringes(lab, alpha, W, H, edges, coherent) {
  const source = lab.slice(),
    threshold = 0.08 + 0.08 * (1 - Math.min(edges, 1));
  const dist = (a, b) => Math.hypot(...a.map((v, c) => v - b[c]));
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (coherent[y * W + x]) {
        const at = (yy) =>
          Array.from(source.slice((yy * W + x) * 3, (yy * W + x) * 3 + 3));
        const near = Math.max(dist(at(y), at(y - 1)), dist(at(y), at(y + 1)));
        const far = Math.max(
          dist(at(y - 1), at(Math.max(0, y - 2))),
          dist(at(y + 1), at(Math.min(H - 1, y + 2))),
        );
        if (near <= far * 3 + 0.015) continue;
      }
      const ns = [];
      let opaque = true;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const i = (y + dy) * W + x + dx;
          if (alpha[i] < 0.5) opaque = false;
          ns.push(Array.from(source.slice(i * 3, i * 3 + 3)));
        }
      if (!opaque) continue;
      let lo = ns[0],
        hi = ns[0];
      for (const p of ns) {
        if (Math.round(p[0] * 1e6) < Math.round(lo[0] * 1e6)) lo = p;
        if (Math.round(p[0] * 1e6) > Math.round(hi[0] * 1e6)) hi = p;
      }
      const delta = hi.map((v, c) => v - lo[c]),
        d2 = delta.reduce((d, v) => d + v * v, 0);
      if (d2 < threshold ** 2) continue;
      const v = ns[4],
        t = v.reduce((d, a, c) => d + (a - lo[c]) * delta[c], 0) / d2;
      if (
        t <= 0.015 ||
        t >= 0.985 ||
        dist(
          v,
          lo.map((a, c) => a + t * delta[c]),
        ) > 0.04
      )
        continue;
      if (
        ns.filter((p) => dist(p, lo) < 0.025).length < 2 ||
        ns.filter((p) => dist(p, hi) < 0.025).length < 2
      )
        continue;
      lab.set(t <= 0.5 + 1e-7 ? lo : hi, (y * W + x) * 3);
    }
}

/* ---------- palette ---------- */
function mulberry(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function kmeans(P, W8, k) {
  // P: Float32Array n*3, W8: weights
  const n = P.length / 3,
    rnd = mulberry(7);
  const pick = (cum, tot) => {
    let r = rnd() * tot,
      lo = 0,
      hi = n - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < r) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const cum = new Float64Array(n);
  let tot = 0;
  for (let i = 0; i < n; i++) {
    tot += W8[i];
    cum[i] = tot;
  }
  const C = [],
    d2 = new Float64Array(n).fill(Infinity);
  let c = pick(cum, tot);
  for (let q = 0; q < k; q++) {
    C.push([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]);
    let s = 0;
    for (let i = 0; i < n; i++) {
      const d =
        (P[i * 3] - C[q][0]) ** 2 +
        (P[i * 3 + 1] - C[q][1]) ** 2 +
        (P[i * 3 + 2] - C[q][2]) ** 2;
      if (d < d2[i]) d2[i] = d;
      s += d2[i] * W8[i];
      cum[i] = s;
    }
    if (s <= 0) break;
    c = pick(cum, s);
  }
  const K = C.length;
  for (let it = 0; it < 30; it++) {
    const sum = Array.from({ length: K }, () => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0,
        bd = Infinity;
      for (let q = 0; q < K; q++) {
        const d =
          (P[i * 3] - C[q][0]) ** 2 +
          (P[i * 3 + 1] - C[q][1]) ** 2 +
          (P[i * 3 + 2] - C[q][2]) ** 2;
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      const s = sum[best],
        w = W8[i];
      s[0] += P[i * 3] * w;
      s[1] += P[i * 3 + 1] * w;
      s[2] += P[i * 3 + 2] * w;
      s[3] += w;
    }
    let moved = 0;
    for (let q = 0; q < K; q++)
      if (sum[q][3] > 0) {
        const nc = [
          sum[q][0] / sum[q][3],
          sum[q][1] / sum[q][3],
          sum[q][2] / sum[q][3],
        ];
        moved +=
          Math.abs(nc[0] - C[q][0]) +
          Math.abs(nc[1] - C[q][1]) +
          Math.abs(nc[2] - C[q][2]);
        C[q] = nc;
      }
    if (moved < 1e-5) break;
  }
  return C;
}
function pctl(sorted, q) {
  // linear-interpolated percentile of a sorted array (matches numpy.percentile)
  const x = ((sorted.length - 1) * q) / 100,
    i = Math.floor(x),
    f = x - i;
  return i + 1 < sorted.length
    ? sorted[i] * (1 - f) + sorted[i + 1] * f
    : sorted[i];
}
/* ---------- flood fill background ---------- */
function floodBg(lab, alpha, W, H, tol) {
  const ring = [];
  for (let x = 0; x < W; x++) {
    ring.push(x, (H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    ring.push(y * W, y * W + W - 1);
  }
  const vals = [[], [], []];
  for (const i of ring)
    if (alpha[i] > 0.5)
      for (let c = 0; c < 3; c++) vals[c].push(lab[i * 3 + c]);
  if (!vals[0].length) return new Uint8Array(W * H);
  const med = vals.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
  const close = (i) =>
    Math.hypot(
      lab[i * 3] - med[0],
      lab[i * 3 + 1] - med[1],
      lab[i * 3 + 2] - med[2],
    ) < tol;
  const seen = new Uint8Array(W * H),
    st = [];
  for (const i of ring)
    if (!seen[i] && close(i)) {
      seen[i] = 1;
      st.push(i);
    }
  while (st.length) {
    const i = st.pop(),
      x = i % W,
      y = (i / W) | 0;
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!seen[j] && close(j)) {
        seen[j] = 1;
        st.push(j);
      }
    }
  }
  return seen;
}

function colourLab(c) {
  const t = new Float64Array(3);
  rgb2lab(c[0] / 255, c[1] / 255, c[2] / 255, t, 0);
  return Array.from(t);
}
function mapPalette(source, name) {
  if (name === "auto") return source;
  if (name === "mono")
    return source.map((c) => lab2rgb8(colourLab(c)[0], 0, 0));
  const rgb = PRESETS[name]
      .map(hex2rgb)
      .sort((a, b) => colourLab(a)[0] - colourLab(b)[0]),
    lab = rgb.map(colourLab);
  return source.map((_, i) => {
    const p =
        (lab.length - 1) * (source.length > 1 ? i / (source.length - 1) : 0.5),
      lo = Math.floor(p),
      hi = Math.ceil(p);
    return lo === hi
      ? rgb[lo]
      : lab2rgb8(
          ...lab[lo].map((v, j) => v * (hi - p) + lab[hi][j] * (p - lo)),
        );
  });
}
function cleanBands(idx, W, H, palette = null) {
  for (let pass = 0; pass < 2; pass++) {
    const before = idx.slice();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x,
          v = before[i];
        if (v < 0) continue;
        const coords = [],
          ns = [];
        for (let yy = Math.max(0, y - 1); yy < Math.min(H, y + 2); yy++)
          for (let xx = Math.max(0, x - 1); xx < Math.min(W, x + 2); xx++)
            if (yy !== y || xx !== x) {
              coords.push([yy, xx]);
              ns.push(before[yy * W + xx]);
            }
        if (!ns.length || ns.includes(-1)) continue;
        if (
          [
            [0, 1],
            [1, 0],
            [1, 1],
            [1, -1],
          ].some(
            ([dy, dx]) =>
              y - dy >= 0 &&
              y + dy < H &&
              x - dx >= 0 &&
              x - dx < W &&
              x + dx >= 0 &&
              x + dx < W &&
              before[(y - dy) * W + x - dx] === v &&
              before[(y + dy) * W + x + dx] === v,
          )
        )
          continue;
        const same = ns.filter((k) => k === v).length;
        let thin = false;
        if (same <= 2)
          for (const [yy, xx] of coords)
            if (before[yy * W + xx] === v) {
              let count = 0;
              for (let a = Math.max(0, yy - 1); a < Math.min(H, yy + 2); a++)
                for (let b = Math.max(0, xx - 1); b < Math.min(W, xx + 2); b++)
                  if (before[a * W + b] === v) count++;
              if (count <= 3) thin = true;
            }
        if (thin) continue;
        const vals = [...new Set(ns)].sort((a, b) => a - b),
          counts = vals.map((k) => ns.filter((v) => v === k).length),
          count = Math.max(...counts),
          best = vals[counts.indexOf(count)];
        if (same === 0) {
          if (count >= ns.length / 2) idx[i] = best;
          else if (palette) {
            const dist = (a, b) =>
              Math.hypot(
                ...[0, 1, 2].map(
                  (c) => palette[a * 3 + c] - palette[b * 3 + c],
                ),
              );
            const sums = ns.map((a) => ns.reduce((s, b) => s + dist(a, b), 0)),
              k = sums.indexOf(Math.min(...sums));
            if (
              ns.filter((a) => dist(a, ns[k]) < 0.04).length >=
                ns.length * 0.75 &&
              dist(v, ns[k]) > 0.04
            )
              idx[i] = ns[k];
          }
        } else if (
          same >= 2 &&
          y > 0 &&
          y < H - 1 &&
          x > 0 &&
          x < W - 1 &&
          [before[i - W], before[i + W], before[i - 1], before[i + 1]].filter(
            (k) => k === v,
          ).length === 1
        ) {
          for (const [dy, dx] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ])
            if (before[(y + dy) * W + x + dx] === v) {
              idx[i] = before[(y - dy) * W + x - dx];
              break;
            }
        } else if (count >= 5) {
          const card = [
            [y - 1, x],
            [y + 1, x],
            [y, x - 1],
            [y, x + 1],
          ]
            .filter(([a, b]) => a >= 0 && a < H && b >= 0 && b < W)
            .map(([a, b]) => before[a * W + b]);
          if (card.filter((k) => k === best).length >= 3) idx[i] = best;
        }
      }
  }
}

/* ---------- pipeline ---------- */
function pixelate(o) {
  const g = gridFor(o.cells, o.square),
    { W, H } = g;
  const toneKey = JSON.stringify([
    o.colors,
    o.edges,
    o.vivid,
    o.contrast,
    o.sat,
    o.gamma,
    o.levels,
    o.bg,
    o.dither,
    o.clean !== false,
  ]);
  if (g.tones && g.tones.key === toneKey)
    return { ...g.tones, pal: mapPalette(g.tones.pal, o.palette) };
  const { lab, alpha } = cellColours(g, o.edges, o.clean !== false);
  const n = W * H,
    opaque = new Uint8Array(n);
  for (let i = 0; i < n; i++) opaque[i] = alpha[i] >= 0.5 ? 1 : 0;
  if (o.bg) {
    const cut = floodBg(lab, alpha, W, H, 0.09);
    for (let i = 0; i < n; i++) if (cut[i]) opaque[i] = 0;
  }
  let cnt = 0,
    mid = 0;
  for (let i = 0; i < n; i++)
    if (opaque[i]) {
      cnt++;
      mid += lab[i * 3];
    }
  if (!cnt) return null;
  mid /= cnt;
  if (o.levels) {
    const Ls = [];
    for (let i = 0; i < n; i++) if (opaque[i]) Ls.push(lab[i * 3]);
    const Ss = Float64Array.from(Ls).sort();
    const lo = pctl(Ss, 0.5),
      hi = pctl(Ss, 99.5);
    if (hi - lo > 1e-3)
      for (let i = 0; i < n; i++)
        lab[i * 3] =
          Math.min(1, Math.max(0, (lab[i * 3] - lo) / (hi - lo))) * 0.92 + 0.04;
    mid = 0;
    for (let i = 0; i < n; i++) if (opaque[i]) mid += lab[i * 3];
    mid /= cnt;
  }
  if (o.gamma !== 1)
    for (let i = 0; i < n; i++)
      lab[i * 3] = Math.pow(Math.min(1, Math.max(0, lab[i * 3])), o.gamma);
  if (o.gamma !== 1) {
    mid = 0;
    for (let i = 0; i < n; i++) if (opaque[i]) mid += lab[i * 3];
    mid /= cnt;
  }
  if (o.contrast !== 1)
    for (let i = 0; i < n; i++)
      lab[i * 3] = mid + (lab[i * 3] - mid) * o.contrast;
  if (o.sat !== 1)
    for (let i = 0; i < n; i++) {
      lab[i * 3 + 1] *= o.sat;
      lab[i * 3 + 2] *= o.sat;
    }

  // points (subsampled for k-means speed, assignment is always over every cell)
  const ids = [];
  for (let i = 0; i < n; i++) if (opaque[i]) ids.push(i);
  let pal8;
  {
    const step = Math.max(1, Math.ceil(ids.length / 6000)),
      m = Math.ceil(ids.length / step);
    const P = new Float32Array(m * 3),
      Wt = new Float64Array(m);
    for (let q = 0, j = 0; q < ids.length; q += step, j++) {
      const i = ids[q];
      P[j * 3] = lab[i * 3];
      P[j * 3 + 1] = lab[i * 3 + 1];
      P[j * 3 + 2] = lab[i * 3 + 2];
      Wt[j] = 1 + (o.vivid * Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2])) / 0.08;
    }
    pal8 = kmeans(P, Wt, Math.min(o.colors, m)).map((c) =>
      lab2rgb8(c[0], c[1], c[2]),
    );
  }
  // dedupe after 8-bit rounding
  const seenC = new Set();
  pal8 = pal8.filter((c) => {
    const k = c.join(",");
    if (seenC.has(k)) return false;
    seenC.add(k);
    return true;
  });
  pal8.sort((a, b) => colourLab(a)[0] - colourLab(b)[0]);
  const K = pal8.length,
    pl = new Float32Array(K * 3),
    t = new Float64Array(3);
  pal8.forEach((c, i) => {
    rgb2lab(c[0] / 255, c[1] / 255, c[2] / 255, t, 0);
    pl[i * 3] = t[0];
    pl[i * 3 + 1] = t[1];
    pl[i * 3 + 2] = t[2];
  });
  let spread = 0;
  if (o.dither && K > 1) {
    const mins = [];
    for (let i = 0; i < K; i++) {
      let m = 9;
      for (let j = 0; j < K; j++)
        if (i !== j)
          m = Math.min(
            m,
            Math.hypot(
              pl[i * 3] - pl[j * 3],
              pl[i * 3 + 1] - pl[j * 3 + 1],
              pl[i * 3 + 2] - pl[j * 3 + 2],
            ),
          );
      mins.push(m);
    }
    mins.sort((p, q) => p - q);
    spread = (mins[(mins.length - 1) >> 1] + mins[mins.length >> 1]) / 2; // true median, like numpy
  }
  const idx = new Int16Array(n).fill(-1),
    used = new Int32Array(K).fill(-1);
  for (const i of ids) {
    let l = lab[i * 3],
      a = lab[i * 3 + 1],
      b = lab[i * 3 + 2];
    if (spread) {
      const th = BAYER[(((i / W) | 0) % 4) * 4 + ((i % W) % 4)] - 0.5;
      l += th * spread;
      a += th * spread * 0.4;
      b += th * spread * 0.4;
    }
    let best = 0,
      bd = Infinity;
    for (let q = 0; q < K; q++) {
      const d =
        (l - pl[q * 3]) ** 2 +
        (a - pl[q * 3 + 1]) ** 2 +
        (b - pl[q * 3 + 2]) ** 2;
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    idx[i] = best;
  }
  if (o.clean !== false) cleanBands(idx, W, H, pl);
  used.fill(-1);
  for (const k of idx) if (k >= 0) used[k] = 0;
  const remap = new Int32Array(K).fill(-1),
    pal = [];
  let r = 0;
  for (let q = 0; q < K; q++)
    if (used[q] === 0) {
      remap[q] = r++;
      pal.push(pal8[q]);
    }
  for (let i = 0; i < n; i++) if (idx[i] >= 0) idx[i] = remap[idx[i]];
  g.tones = { key: toneKey, W, H, idx, pal };
  return { ...g.tones, pal: mapPalette(pal, o.palette) };
}

/* ---------- output ---------- */
function toImageData(res, scale) {
  const { W, H, idx, pal } = res,
    w = W * scale,
    h = H * scale,
    d = new Uint8ClampedArray(w * h * 4);
  for (let cy = 0; cy < H; cy++)
    for (let cx = 0; cx < W; cx++) {
      const k = idx[cy * W + cx];
      if (k < 0) continue;
      const c = pal[k];
      for (let y = 0; y < scale; y++) {
        let p = ((cy * scale + y) * w + cx * scale) * 4;
        for (let x = 0; x < scale; x++, p += 4) {
          d[p] = c[0];
          d[p + 1] = c[1];
          d[p + 2] = c[2];
          d[p + 3] = 255;
        }
      }
    }
  return new ImageData(d, w, h);
}
function toSvg(res, scale) {
  const { W, H, idx, pal } = res,
    rects = new Map();
  let active = new Map();
  for (let y = 0; y <= H; y++) {
    const runs = new Set();
    if (y < H) {
      let x = 0;
      while (x < W) {
        const c = idx[y * W + x];
        let e = x;
        while (e + 1 < W && idx[y * W + e + 1] === c) e++;
        if (c >= 0) runs.add(x + "," + (e - x + 1) + "," + c);
        x = e + 1;
      }
    }
    for (const key of [...active.keys()])
      if (!runs.has(key)) {
        const [x, w, c] = key.split(",").map(Number);
        const y0 = active.get(key);
        active.delete(key);
        if (!rects.has(c)) rects.set(c, []);
        rects.get(c).push([x, y0, w, y - y0]);
      }
    for (const key of runs) if (!active.has(key)) active.set(key, y);
  }
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W * scale} ${H * scale}" shape-rendering="crispEdges" role="img" aria-label="pixel art">`;
  [...rects.keys()]
    .sort((p, q) => p - q)
    .forEach((c) => {
      s +=
        `<g fill="${rgb2hex(pal[c])}">` +
        rects
          .get(c)
          .map(
            ([x, y, w, h]) =>
              `<rect x="${x * scale}" y="${y * scale}" width="${w * scale}" height="${h * scale}"/>`,
          )
          .join("") +
        "</g>";
    });
  return s + "</svg>";
}

// Classic scripts keep file:// and the native app working without a server.
const ENGINE_WORKER_SOURCE =
  `"use strict";
const MAXSRC=${MAXSRC}, PRESETS=${JSON.stringify(PRESETS)}, BAYER=${JSON.stringify(BAYER)};
let src=null, srcCanvas=null, cache={key:"",grid:null};
const s2l=${s2l.toString()}, l2s=${l2s.toString()}, hex2rgb=${hex2rgb.toString()}, rgb2hex=${rgb2hex.toString()};
` +
  [
    rgb2lab,
    lab2rgb8,
    loadCanvasFrom,
    setSource,
    cropBox,
    gridFor,
    cellColours,
    snapFringes,
    mulberry,
    kmeans,
    pctl,
    floodBg,
    colourLab,
    mapPalette,
    cleanBands,
    pixelate,
    toImageData,
    toSvg,
  ]
    .map((fn) => fn.toString())
    .join("\n");
