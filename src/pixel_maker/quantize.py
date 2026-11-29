"""Choose source tone bands and map them onto colour ramps."""

import numpy as np
from .colour import rgb8_to_oklab, oklab_to_rgb8
from .palettes import PRESETS, hex_to_rgb


def kmeans(points, k, seed=0, weights=None):
    # Same seeded initialisation, sample cap and stopping rule as the browser.
    state = 7 + seed

    def rnd():
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((state ^ (state >> 15)) * (1 | state)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    n = len(points)
    if weights is None:
        weights = np.ones(n)

    def pick(w):
        cum = np.cumsum(w)
        return min(n - 1, np.searchsorted(cum, rnd() * cum[-1]))

    c = []
    d2 = np.full(n, np.inf)
    selected = pick(weights)
    for _ in range(min(k, n)):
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
                nc[q] = (points[m] * weights[m, None]).sum(0) / weights[m].sum()
        moved = np.abs(nc - c).sum()
        c = nc
        if moved < 1e-5:
            break
    return c


def map_palette(source, spec, tint=None):
    """Recolour ranked source tones without changing their spatial assignments.

    Presets are colour ramps: counts above their native size interpolate in OKLab.
    """
    k = len(source)
    if spec == "auto":
        return source
    if spec == "mono":
        lab = rgb8_to_oklab(source)
        lab[:, 1:] = 0
        if tint:
            t = rgb8_to_oklab(hex_to_rgb(tint))
            lab[:, 1:] = t[1:] * np.clip(lab[:, 0, None] / max(t[0], 1e-3), 0.25, 1.5)
        return oklab_to_rgb8(lab)
    rgb = _fixed(spec)
    lab = rgb8_to_oklab(rgb)
    order = np.argsort(lab[:, 0], kind="stable")
    rgb, lab = rgb[order], lab[order]
    result = []
    for i in range(k):
        pos = (len(lab) - 1) * (i / (k - 1) if k > 1 else 0.5)
        lo, hi = int(np.floor(pos)), int(np.ceil(pos))
        result.append(
            rgb[lo]
            if lo == hi
            else oklab_to_rgb8(lab[lo] * (hi - pos) + lab[hi] * (pos - lo))
        )
    return np.array(result, dtype=np.uint8)


def _fixed(spec):
    if spec in PRESETS:
        cols = PRESETS[spec]
    else:
        cols = [c for c in spec.split(",") if c.strip()]
        if len(cols) < 2:
            raise ValueError(
                "unknown palette %r (presets: auto, mono, %s, or a comma list of hex colours)"
                % (spec, ", ".join(PRESETS))
            )
    return np.array([hex_to_rgb(c) for c in cols], dtype=np.uint8)


def _nearest(lab_pts, pal_lab):
    d = ((lab_pts[:, None, :] - pal_lab[None, :, :]) ** 2).sum(2)
    return d.argmin(1)
