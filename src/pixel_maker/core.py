"""Orchestrate sampling, grading, quantisation, cleanup and palette mapping."""

import numpy as np
from PIL import Image, ImageOps

from .cleanup import clean_bands

# Retain the original helper import path for library callers.
from .cleanup import snap_fringes as snap_fringes
from .colour import rgb8_to_oklab, oklab_to_rgb8
from .sampling import _cell_colours, _crop_ratio, _flood_bg, parse_cells
from .quantize import kmeans, map_palette, _nearest
from .result import Result

BAYER4 = (
    np.array(
        [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], dtype=np.float32
    )
    + 0.5
) / 16.0


def pixelate(
    image,
    cells=64,
    colors=16,
    palette="auto",
    dither="none",
    edges=0.6,
    contrast=1.0,
    saturation=1.0,
    vivid=1.0,
    levels=False,
    gamma=1.0,
    tint=None,
    bg=None,
    bg_tol=0.09,
    crop=None,
    seed=0,
    clean=True,
):
    """Convert a PIL image to pixel art. Returns Result."""
    im = ImageOps.exif_transpose(image)
    if crop:
        im = _crop_ratio(im, crop)
    W, H = parse_cells(cells, *im.size)
    lab, alpha = _cell_colours(im, W, H, edges, clean=clean)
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
    if (
        gamma != 1.0
    ):  # < 1 lifts shadows (lightness is perceptual, so this is not a gamma curve on light)
        lab[..., 0] = np.clip(lab[..., 0], 0, 1) ** gamma
    if contrast != 1.0:
        mid = lab[opaque, 0].mean()
        lab[..., 0] = mid + (lab[..., 0] - mid) * contrast
    if saturation != 1.0:
        lab[..., 1:] *= saturation

    if int(colors) < 2 or int(colors) > 256:
        raise ValueError("colors must be between 2 and 256")
    pts = lab[opaque]
    step = max(1, int(np.ceil(len(pts) / 6000)))
    sample = pts[::step]
    chroma = np.sqrt((sample[:, 1:] ** 2).sum(1))
    pal8 = oklab_to_rgb8(
        kmeans(sample, int(colors), seed=seed, weights=1 + vivid * chroma / 0.08)
    )
    # Preserve first occurrence and stable lightness order, identically to JavaScript.
    _, first = np.unique(pal8, axis=0, return_index=True)
    pal8 = pal8[np.sort(first)]
    pal8 = pal8[np.argsort(rgb8_to_oklab(pal8)[:, 0], kind="stable")]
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
        idx = clean_bands(idx, pal_lab)
    # drop unused palette entries so the palette is exactly what the image uses
    used = np.unique(idx[idx >= 0])
    remap = np.full(len(pal8), -1, dtype=np.int32)
    remap[used] = np.arange(len(used))
    idx = np.where(idx >= 0, remap[np.maximum(idx, 0)], -1)
    return Result(idx=idx, palette=map_palette(pal8[used], palette, tint))


def load(path):
    return Image.open(path)
