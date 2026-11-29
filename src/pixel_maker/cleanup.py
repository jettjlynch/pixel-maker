"""Preserve supported lines and remove isolated cells and edge fringes."""

import numpy as np


def clean_bands(idx, palette=None):
    """Synchronous 8-neighbour cleanup in cell space, independent of resolution.

    Preserve lines with support along their direction. Remove isolated points
    and three-sided notches; compare nearby source tones as a group so a
    smooth band boundary cannot shelter a bright speck.
    """
    out = idx.copy()
    h, w = out.shape
    for _ in range(2):
        before = out.copy()
        for y in range(h):
            for x in range(w):
                v = before[y, x]
                if v < 0:
                    continue
                coords = [
                    (yy, xx)
                    for yy in range(max(0, y - 1), min(h, y + 2))
                    for xx in range(max(0, x - 1), min(w, x + 2))
                    if (yy, xx) != (y, x)
                ]
                ns = np.array([before[yy, xx] for yy, xx in coords])
                if not len(ns) or (ns < 0).any():
                    continue
                # Opposed neighbours preserve single-cell diagonals and lines.
                supported = any(
                    0 <= y - dy < h
                    and 0 <= y + dy < h
                    and 0 <= x - dx < w
                    and 0 <= x + dx < w
                    and before[y - dy, x - dx] == v
                    and before[y + dy, x + dx] == v
                    for dy, dx in [(0, 1), (1, 0), (1, 1), (1, -1)]
                )
                if supported:
                    continue
                same = np.count_nonzero(ns == v)
                # A short line's endpoint has a neighbour with only one or
                # two matching neighbours; a bump on a filled shape does not.
                thin = False
                if same <= 2:
                    for yy, xx in coords:
                        if before[yy, xx] == v:
                            patch = before[
                                max(0, yy - 1) : min(h, yy + 2),
                                max(0, xx - 1) : min(w, xx + 2),
                            ]
                            if np.count_nonzero(patch == v) <= 3:
                                thin = True
                if thin:
                    continue
                vals, counts = np.unique(ns, return_counts=True)
                best = vals[counts.argmax()]
                if same == 0:
                    if counts.max() >= len(ns) / 2:
                        out[y, x] = best
                    elif palette is not None:
                        # Pick the medoid of neighbours; require six nearby
                        # votes and a perceptually separate centre.
                        labs = palette[ns]
                        distances = np.linalg.norm(labs[:, None] - labs[None], axis=2)
                        k = np.argmin(distances.sum(1))
                        if (distances[k] < 0.04).sum() >= len(
                            ns
                        ) * 0.75 and np.linalg.norm(palette[v] - labs[k]) > 0.04:
                            out[y, x] = ns[k]
                elif (
                    same >= 2
                    and 0 < y < h - 1
                    and 0 < x < w - 1
                    and [
                        before[y - 1, x],
                        before[y + 1, x],
                        before[y, x - 1],
                        before[y, x + 1],
                    ].count(v)
                    == 1
                ):
                    # One-cell tip at a three-colour junction: continue the
                    # background opposite the sole attached cardinal side.
                    for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                        if before[y + dy, x + dx] == v:
                            out[y, x] = before[y - dy, x - dx]
                            break
                elif counts.max() >= 5:
                    cardinal = [
                        before[yy, xx]
                        for yy, xx in [(y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)]
                        if 0 <= yy < h and 0 <= xx < w
                    ]
                    if cardinal.count(best) >= 3:
                        out[y, x] = best
    return out


def snap_fringes(lab, alpha, edges, coherent=None):
    """Resolve an antialiased middle tone against two locally supported sides.

    Only sharp transitions qualify. A third colour off the segment (e.g. an
    eye or coloured thread) is not an antialias fringe and is retained.
    """
    out = lab.copy()
    h, w = alpha.shape
    threshold = 0.08 + 0.08 * (1 - min(edges, 1))
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if coherent is not None and coherent[y, x]:
                near = max(
                    np.linalg.norm(lab[y, x] - lab[y - 1, x]),
                    np.linalg.norm(lab[y, x] - lab[y + 1, x]),
                )
                far = max(
                    np.linalg.norm(lab[y - 1, x] - lab[max(0, y - 2), x]),
                    np.linalg.norm(lab[y + 1, x] - lab[min(h - 1, y + 2), x]),
                )
                if near <= far * 3 + 0.015:
                    continue
            if np.min(alpha[y - 1 : y + 2, x - 1 : x + 2]) < 0.5:
                continue
            ns = lab[y - 1 : y + 2, x - 1 : x + 2].reshape(9, 3)
            lo, hi = (
                ns[np.argmin(np.round(ns[:, 0], 6))],
                ns[np.argmax(np.round(ns[:, 0], 6))],
            )
            delta = hi - lo
            d2 = delta @ delta
            if d2 < threshold**2:
                continue
            v = lab[y, x]
            t = (v - lo) @ delta / d2
            if not 0.015 < t < 0.985 or np.linalg.norm(v - (lo + t * delta)) > 0.04:
                continue
            # Both sides need support, not just one extreme source pixel.
            if (np.linalg.norm(ns - lo, axis=1) < 0.025).sum() < 2 or (
                np.linalg.norm(ns - hi, axis=1) < 0.025
            ).sum() < 2:
                continue
            out[y, x] = lo if t <= 0.5 + 1e-7 else hi
    return out
