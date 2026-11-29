"""Sample fractional source cells with weighted OKLab consensus."""

import numpy as np
from PIL import Image, ImageOps
from .colour import rgb_to_oklab
from .cleanup import snap_fringes

MAX_SRC = 1600


def parse_cells(cells, src_w, src_h):
    if isinstance(cells, (tuple, list)):
        return int(cells[0]), int(cells[1])
    s = str(cells).lower()
    if "x" in s:
        w, h = s.split("x")
        return int(w), int(h)
    w = int(s)
    return w, max(
        1, int(w * src_h / src_w + 0.5)
    )  # round half up, like the web page (Python's round() goes to even)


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


def _cell_colours(im, W, H, edges, clean=True):
    """Return robust source colours (H,W,3) and fractional opaque coverage (H,W)."""
    im = ImageOps.exif_transpose(im).convert("RGBA")
    # Pre-reduce large sources with premultiplied alpha to avoid colour bleed.
    pre = im.convert("RGBa")
    if max(pre.size) > MAX_SRC:
        k = MAX_SRC / float(max(pre.size))
        pre = pre.resize(
            (max(1, round(pre.width * k)), max(1, round(pre.height * k))), Image.BOX
        )
    arr = np.asarray(pre).astype(np.float64)
    a = arr[..., 3:4] / 255.0
    prem = arr[..., :3] / 255.0  # premultiplied sRGB
    rgb = np.where(a > 0, prem / np.maximum(a, 1e-9), 0.0).clip(0, 1)
    lab = rgb_to_oklab(rgb)
    # Work on source pixels, before any area averaging can turn a star or an
    # antialiased edge into an invented colour. Fractional overlap and alpha
    # are votes. A weighted median gives a minority less than half the votes.
    height, width = a.shape[:2]
    result = np.zeros((H, W, 3))
    alpha = np.zeros((H, W))
    for y in range(H):
        y0, y1 = y * height / H, (y + 1) * height / H
        ys = np.arange(int(np.floor(y0)), int(np.ceil(y1)))
        wy = np.minimum(y1, ys + 1) - np.maximum(y0, ys)
        for x in range(W):
            x0, x1 = x * width / W, (x + 1) * width / W
            xs = np.arange(int(np.floor(x0)), int(np.ceil(x1)))
            wx = np.minimum(x1, xs + 1) - np.maximum(x0, xs)
            votes = (wy[:, None] * wx * a[ys[:, None], xs, 0]).ravel()
            pts = lab[ys[:, None], xs].reshape(-1, 3)
            total = votes.sum()
            alpha[y, x] = total / ((y1 - y0) * (x1 - x0))
            if total <= 1e-9:
                continue
            median = np.zeros(3)
            for c in range(3):
                order = np.argsort(pts[:, c], kind="stable")
                k = np.searchsorted(np.cumsum(votes[order]), total * (0.5 - 1e-12))
                median[c] = pts[order[min(k, len(order) - 1)], c]
            # Trim perceptual outliers around the median; average only the
            # consensus so smooth gradients remain smooth, rather than noisy.
            keep = ((pts - median) ** 2).sum(1) <= 0.02**2
            weights = votes * keep
            result[y, x] = (
                (pts * weights[:, None]).sum(0) / weights.sum()
                if weights.sum() > 1e-9
                else median
            )
    coherent = np.zeros((H, W), dtype=bool)
    # Canvas gradients contain sub-byte raster noise. A horizontal consensus
    # must stay one tone across the row, not straddle quantiser thresholds.
    # Only a majority of nearly identical opaque cells qualifies; contrasting
    # details are excluded and a horizontal colour ramp is not flattened.
    for y in range(H):
        opaque = alpha[y] >= 0.5
        if opaque.sum() < max(4, W * 0.5):
            continue
        median = np.median(result[y, opaque], axis=0)
        near = opaque & (np.linalg.norm(result[y] - median, axis=1) < 0.008)
        if near.sum() >= max(4, W * 0.5):
            coherent[y] = near
            if clean:
                result[y, near] = np.median(result[y, near], axis=0)
    if edges > 0:
        result = snap_fringes(result, alpha, edges, coherent)
    return result, alpha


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
