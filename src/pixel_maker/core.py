"""pixel-maker core: photo -> grid of cells, each cell exactly one palette colour.

Pipeline
  1. exact fractional area-average of the source into an S x S sub-sample per cell (OKLab, alpha-weighted)
  2. cell colour = mean of its sub-samples, or (edge-aware) the majority colour when the cell straddles an edge
  3. source k-means in OKLab, optionally Bayer-dithered, then single-cell cleanup
  4. lightness-ranked recolouring preserves the same band map for auto, mono and preset/custom ramps.
Output is an index grid + palette. PNG / SVG writers only repeat cells, they never filter.
"""
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps

from .palettes import PRESETS, hex_to_rgb

MAX_SRC = 1600  # long-side limit before a source is pre-reduced (same as web/index.html)
SUB = 4  # sub-samples per cell side (used for the edge-aware pass)

BAYER4 = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], dtype=np.float32) + 0.5) / 16.0


# ---------------------------------------------------------------- colour space (Bjorn Ottosson's OKLab)
def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


_M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                [0.2119034982, 0.6806995451, 0.1073969566],
                [0.0883024619, 0.2817188376, 0.6299787005]])
_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                [1.9779984951, -2.4285922050, 0.4505937099],
                [0.0259040371, 0.7827717662, -0.8086757660]])
_M1I = np.linalg.inv(_M1)
_M2I = np.linalg.inv(_M2)


def rgb_to_oklab(rgb):
    """rgb float 0..1 sRGB, shape (...,3) -> OKLab (...,3)."""
    lms = srgb_to_linear(rgb) @ _M1.T
    return np.cbrt(lms) @ _M2.T


def oklab_to_rgb(lab, clip=True):
    lms = (lab @ _M2I.T) ** 3
    rgb = linear_to_srgb(lms @ _M1I.T)
    return np.clip(rgb, 0, 1) if clip else rgb


def rgb8_to_oklab(rgb8):
    return rgb_to_oklab(np.asarray(rgb8, dtype=np.float64) / 255.0)


def oklab_to_rgb8(lab):
    return np.rint(oklab_to_rgb(lab) * 255.0).astype(np.uint8)


# ---------------------------------------------------------------- area average
def _area_weights(n_src, n_dst):
    """(n_dst, n_src) matrix: exact fractional box-filter weights, rows sum to 1."""
    scale = n_src / float(n_dst)
    lo = np.arange(n_dst)[:, None] * scale
    hi = lo + scale
    j = np.arange(n_src)[None, :]
    w = np.clip(np.minimum(hi, j + 1) - np.maximum(lo, j), 0.0, None)
    return w / w.sum(axis=1, keepdims=True)


def _resample(plane, wy, wx):
    """plane (h,w,c) -> (H,W,c) via separable weights."""
    out = np.tensordot(wy, plane, axes=(1, 0))      # (H, w, c)
    return np.tensordot(wx, out, axes=(1, 1)).transpose(1, 0, 2)  # (W,H,c) -> (H,W,c)


# ---------------------------------------------------------------- k-means in OKLab
def kmeans(points, k, iters=40, seed=0, weights=None):
    # Same seeded initialisation, sample cap and stopping rule as the browser.
    state = 7 + seed
    def rnd():
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xffffffff
        t = ((state ^ (state >> 15)) * (1 | state)) & 0xffffffff
        t ^= (t + (((t ^ (t >> 7)) * (61 | t)) & 0xffffffff)) & 0xffffffff
        return ((t ^ (t >> 14)) & 0xffffffff) / 4294967296
    n = len(points)
    if weights is None:
        weights = np.ones(n)
    def pick(w):
        cum = np.cumsum(w)
        return min(n - 1, np.searchsorted(cum, rnd() * cum[-1]))
    c = []
    d2 = np.full(n, np.inf)
    selected = pick(weights)
    for q in range(min(k, n)):
        c.append(points[selected].copy())
        d2 = np.minimum(d2, ((points - c[-1]) ** 2).sum(1))
        if (d2 * weights).sum() <= 0:
            break
        selected = pick(d2 * weights)
    c = np.array(c)
    for _ in range(30):
        a = ((points[:, None] - c[None]) ** 2).sum(2).argmin(1)
        nc = c.copy()
        for q in range(len(c)):
            m = a == q
            if m.any():
                nc[q] = (points[m] * weights[m,None]).sum(0) / weights[m].sum()
        moved = np.abs(nc-c).sum()
        c = nc
        if moved < 1e-5:
            break
    return c


def clean_bands(idx):
    """Remove single-cell specks surrounded by a strict majority; preserve alpha and connected details."""
    out = idx.copy()
    h, w = out.shape
    for y in range(h):
        for x in range(w):
            v = out[y,x]
            if v < 0:
                continue
            neighbours = [out[yy,xx] for yy in range(max(0,y-1),min(h,y+2))
                          for xx in range(max(0,x-1),min(w,x+2)) if (yy,xx)!=(y,x)]
            if not neighbours or v in neighbours or -1 in neighbours:
                continue
            vals, counts = np.unique(neighbours, return_counts=True)
            best = counts.argmax()
            if counts[best] > len(neighbours)/2:
                out[y,x] = vals[best]
    return out


def map_palette(source, spec, tint=None):
    """Recolour ranked source tones without changing their spatial assignments.

    Presets are colour ramps: counts above their native size interpolate in OKLab.
    """
    k = len(source)
    if spec == 'auto':
        return source
    if spec == 'mono':
        lab = rgb8_to_oklab(source)
        lab[:,1:] = 0
        if tint:
            t = rgb8_to_oklab(hex_to_rgb(tint))
            lab[:,1:] = t[1:] * np.clip(lab[:,0,None]/max(t[0],1e-3),.25,1.5)
        return oklab_to_rgb8(lab)
    rgb = _fixed(spec)
    lab = rgb8_to_oklab(rgb)
    order = np.argsort(lab[:,0], kind='stable')
    rgb, lab = rgb[order], lab[order]
    result = []
    for i in range(k):
        pos = (len(lab)-1) * (i/(k-1) if k>1 else .5)
        lo, hi = int(np.floor(pos)), int(np.ceil(pos))
        result.append(rgb[lo] if lo==hi else oklab_to_rgb8(lab[lo]*(hi-pos)+lab[hi]*(pos-lo)))
    return np.array(result,dtype=np.uint8)


# ---------------------------------------------------------------- palette builders
def _mono_ramp(lab_pts, k, tint=None):
    L = lab_pts[:, 0]
    lo, hi = np.percentile(L, 1), np.percentile(L, 99)
    levels = np.linspace(lo, hi, max(2, k))
    ramp = np.zeros((len(levels), 3))
    ramp[:, 0] = levels
    if tint is not None:
        t = rgb8_to_oklab(np.array(hex_to_rgb(tint)))
        ramp[:, 1:] = t[1:] * (levels[:, None] / max(t[0], 1e-3)).clip(0.25, 1.5)
    return ramp


def _fixed(spec):
    if spec in PRESETS:
        cols = PRESETS[spec]
    else:
        cols = [c for c in spec.split(",") if c.strip()]
        if len(cols) < 2:
            raise ValueError("unknown palette %r (presets: auto, mono, %s, or a comma list of hex colours)"
                             % (spec, ", ".join(PRESETS)))
    return np.array([hex_to_rgb(c) for c in cols], dtype=np.uint8)


# ---------------------------------------------------------------- result
@dataclass
class Result:
    idx: np.ndarray       # (H,W) int32, index into palette, -1 = transparent
    palette: np.ndarray   # (K,3) uint8

    @property
    def size(self):
        return self.idx.shape[1], self.idx.shape[0]

    def to_rgba(self):
        out = np.zeros(self.idx.shape + (4,), dtype=np.uint8)
        m = self.idx >= 0
        out[m, :3] = self.palette[self.idx[m]]
        out[m, 3] = 255
        return out

    def to_image(self, scale=1):
        """Integer upscale, nearest-neighbour by repetition: no resampling code path exists."""
        rgba = self.to_rgba()
        if scale > 1:
            rgba = np.repeat(np.repeat(rgba, scale, axis=0), scale, axis=1)
        if (self.idx < 0).any():
            return Image.fromarray(rgba, "RGBA")
        return Image.fromarray(rgba[..., :3], "RGB")


# ---------------------------------------------------------------- main entry
def parse_cells(cells, src_w, src_h):
    if isinstance(cells, (tuple, list)):
        return int(cells[0]), int(cells[1])
    s = str(cells).lower()
    if "x" in s:
        w, h = s.split("x")
        return int(w), int(h)
    w = int(s)
    return w, max(1, int(w * src_h / src_w + 0.5))   # round half up, like the web page (Python's round() goes to even)


def _crop_ratio(im, ratio):
    rw, rh = [float(v) for v in ratio.split(":")]
    w, h = im.size
    if w / h > rw / rh:
        nw = int(round(h * rw / rh))
        x0 = (w - nw) // 2
        return im.crop((x0, 0, x0 + nw, h))
    nh = int(round(w * rh / rw))
    y0 = (h - nh) // 2
    return im.crop((0, y0, w, y0 + nh))


def _cell_colours(im, W, H, edges):
    """Return (lab (H,W,3), alpha (H,W)) using exact area-average, plus edge-aware majority snapping."""
    im = ImageOps.exif_transpose(im).convert("RGBA")
    S = SUB
    # Exact area-average whenever affordable. Only a source larger than MAX_SRC on its long side is pre-reduced
    # (BOX, premultiplied so alpha cannot bleed). The web page does the same at the same limit.
    pre = im.convert("RGBa")
    if max(pre.size) > MAX_SRC:
        k = MAX_SRC / float(max(pre.size))
        pre = pre.resize((max(1, round(pre.width * k)), max(1, round(pre.height * k))), Image.BOX)
    arr = np.asarray(pre).astype(np.float64)
    a = arr[..., 3:4] / 255.0
    prem = arr[..., :3] / 255.0                       # premultiplied sRGB
    rgb = np.where(a > 0, prem / np.maximum(a, 1e-9), 0.0).clip(0, 1)
    lab = rgb_to_oklab(rgb)
    wy, wx = _area_weights(lab.shape[0], H * S), _area_weights(lab.shape[1], W * S)
    sub_a = _resample(a, wy, wx)[..., 0]                         # (HS,WS)
    sub_c = _resample(lab * a, wy, wx)                           # alpha-weighted colour sums
    sub_lab = sub_c / np.maximum(sub_a[..., None], 1e-9)
    # (H,S,W,S,.) -> (H,W,S*S,.)
    sl = sub_lab.reshape(H, S, W, S, 3).transpose(0, 2, 1, 3, 4).reshape(H, W, S * S, 3)
    sw = sub_a.reshape(H, S, W, S).transpose(0, 2, 1, 3).reshape(H, W, S * S)
    wsum = sw.sum(2)
    mean = (sl * sw[..., None]).sum(2) / np.maximum(wsum[..., None], 1e-9)
    alpha = wsum / (S * S)
    if edges > 0:
        thr = 0.25 * (1.0 - min(edges, 1.0)) + 0.03
        mean = _edge_snap(sl, sw, mean, thr)
    return mean, alpha


def _edge_snap(sl, sw, mean, thr):
    """Cells whose sub-samples split into two clearly different colours take the majority colour, not the mix."""
    Lc = np.where(sw > 0.05, sl[..., 0], np.nan)
    lo = np.nanargmin(np.where(np.isnan(Lc), np.inf, Lc), axis=2)
    hi = np.nanargmax(np.where(np.isnan(Lc), -np.inf, Lc), axis=2)
    take = lambda i: np.take_along_axis(sl, i[..., None, None], axis=2)[:, :, 0, :]
    c0, c1 = take(lo), take(hi)
    for _ in range(4):
        d0 = ((sl - c0[:, :, None, :]) ** 2).sum(3)
        d1 = ((sl - c1[:, :, None, :]) ** 2).sum(3)
        m1 = d1 < d0
        w1 = sw * m1
        w0 = sw * ~m1
        s0, s1 = w0.sum(2), w1.sum(2)
        c0 = np.where(s0[..., None] > 0, (sl * w0[..., None]).sum(2) / np.maximum(s0[..., None], 1e-9), c0)
        c1 = np.where(s1[..., None] > 0, (sl * w1[..., None]).sum(2) / np.maximum(s1[..., None], 1e-9), c1)
    sep = np.sqrt(((c0 - c1) ** 2).sum(2))
    total = s0 + s1
    major = np.where((s0 >= s1)[..., None], c0, c1)
    decisive = np.abs(s0 - s1) > 0.15 * np.maximum(total, 1e-9)
    snap = (sep > thr) & decisive
    return np.where(snap[..., None], major, mean)


def _flood_bg(lab, alpha, tol):
    """Cut out a roughly uniform background: flood fill from the border over cells close to the border colour."""
    H, W = alpha.shape
    ring = np.zeros((H, W), bool)
    ring[0, :] = ring[-1, :] = ring[:, 0] = ring[:, -1] = True
    ref = np.median(lab[ring & (alpha > 0.5)], axis=0)
    close = np.sqrt(((lab - ref) ** 2).sum(2)) < tol
    seen = np.zeros((H, W), bool)
    stack = [(y, x) for y in range(H) for x in range(W) if ring[y, x] and close[y, x]]
    for y, x in stack:
        seen[y, x] = True
    while stack:
        y, x = stack.pop()
        for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= ny < H and 0 <= nx < W and not seen[ny, nx] and close[ny, nx]:
                seen[ny, nx] = True
                stack.append((ny, nx))
    return seen


def _nearest(lab_pts, pal_lab):
    d = ((lab_pts[:, None, :] - pal_lab[None, :, :]) ** 2).sum(2)
    return d.argmin(1)


def pixelate(image, cells=64, colors=16, palette="auto", dither="none", edges=0.6,
             contrast=1.0, saturation=1.0, vivid=1.0, levels=False, gamma=1.0, tint=None, bg=None, bg_tol=0.09, crop=None, seed=0, clean=True):
    """Convert a PIL image to pixel art. Returns Result."""
    im = ImageOps.exif_transpose(image)
    if crop:
        im = _crop_ratio(im, crop)
    W, H = parse_cells(cells, *im.size)
    lab, alpha = _cell_colours(im, W, H, edges)
    opaque = alpha >= 0.5
    if bg == "remove":
        opaque &= ~_flood_bg(lab, alpha, bg_tol)
    if not opaque.any():
        raise ValueError("image has no opaque pixels")

    # grading, in OKLab, before the palette is chosen
    if levels:  # stretch lightness so dark or flat photos use the whole palette
        lo, hi = np.percentile(lab[opaque, 0], [0.5, 99.5])
        if hi - lo > 1e-3:
            lab[..., 0] = np.clip((lab[..., 0] - lo) / (hi - lo), 0, 1) * 0.92 + 0.04
    if gamma != 1.0:    # < 1 lifts shadows (lightness is perceptual, so this is not a gamma curve on light)
        lab[..., 0] = np.clip(lab[..., 0], 0, 1) ** gamma
    if contrast != 1.0:
        mid = lab[opaque, 0].mean()
        lab[..., 0] = mid + (lab[..., 0] - mid) * contrast
    if saturation != 1.0:
        lab[..., 1:] *= saturation

    if int(colors) < 2 or int(colors) > 256:
        raise ValueError("colors must be between 2 and 256")
    pts = lab[opaque]
    step = max(1, int(np.ceil(len(pts)/6000)))
    sample = pts[::step]
    chroma = np.sqrt((sample[:,1:]**2).sum(1))
    pal8 = oklab_to_rgb8(kmeans(sample, int(colors), seed=seed, weights=1 + vivid*chroma/.08))
    # Preserve first occurrence and stable lightness order, identically to JavaScript.
    _, first = np.unique(pal8,axis=0,return_index=True)
    pal8 = pal8[np.sort(first)]
    pal8 = pal8[np.argsort(rgb8_to_oklab(pal8)[:,0],kind='stable')]
    pal_lab = rgb8_to_oklab(pal8)

    if dither == "ordered":
        g = pal_lab
        if len(g) > 1:
            dd = np.sqrt(((g[:, None] - g[None]) ** 2).sum(2)) + np.eye(len(g)) * 9
            spread = float(np.median(dd.min(1)))
        else:
            spread = 0.0
        thr = BAYER4[np.arange(H)[:, None] % 4, np.arange(W)[None, :] % 4] - 0.5
        pts_d = lab.copy()
        pts_d[..., 0] += thr * spread
        pts_d[..., 1:] += thr[..., None] * spread * 0.4
        pts = pts_d[opaque]
    elif dither != "none":
        raise ValueError("dither must be none or ordered")

    idx = np.full((H, W), -1, dtype=np.int32)
    idx[opaque] = _nearest(pts, pal_lab)
    if clean:
        idx = clean_bands(idx)
    # drop unused palette entries so the palette is exactly what the image uses
    used = np.unique(idx[idx >= 0])
    remap = np.full(len(pal8), -1, dtype=np.int32)
    remap[used] = np.arange(len(used))
    idx = np.where(idx >= 0, remap[np.maximum(idx, 0)], -1)
    return Result(idx=idx, palette=map_palette(pal8[used], palette, tint))


def load(path):
    return Image.open(path)
