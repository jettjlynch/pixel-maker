"""SVG writer: one <rect> per merged run of same-colour cells, integer coords, crispEdges."""

from .palettes import rgb_to_hex


def to_svg(result, scale=12, title="pixel art"):
    H, W = result.idx.shape
    idx = result.idx
    rects = {}  # colour index -> list of (x, y, w, h) in cells
    active = {}  # (x, w, c) -> y_start
    for y in range(H + 1):
        runs = set()
        if y < H:
            row = idx[y]
            x = 0
            while x < W:
                c = int(row[x])
                e = x
                while e + 1 < W and row[e + 1] == c:
                    e += 1
                if c >= 0:
                    runs.add((x, e - x + 1, c))
                x = e + 1
        for key in list(active):
            if key not in runs:
                x, w, c = key
                y0 = active.pop(key)
                rects.setdefault(c, []).append((x, y0, w, y - y0))
        for key in runs:
            active.setdefault(key, y)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" '
        'shape-rendering="crispEdges" role="img" aria-label="%s">'
        % (W * scale, H * scale, W * scale, H * scale, title)
    ]
    for c in sorted(rects):
        out.append('<g fill="%s">' % rgb_to_hex(result.palette[c]))
        for x, y, w, h in rects[c]:
            out.append(
                '<rect x="%d" y="%d" width="%d" height="%d"/>'
                % (x * scale, y * scale, w * scale, h * scale)
            )
        out.append("</g>")
    out.append("</svg>")
    return "".join(out)
