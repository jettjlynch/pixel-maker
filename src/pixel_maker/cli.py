"""Command-line image conversion."""

import argparse
import sys

from . import __version__
from .core import load, pixelate
from .palettes import PRESETS
from .svg import to_svg


def main(argv=None):
    p = argparse.ArgumentParser(
        prog="pixel-maker", description="Photo to crisp, colour-accurate pixel art."
    )
    p.add_argument("input")
    p.add_argument("-o", "--output", help="PNG path (default: <input>-pixel.png)")
    p.add_argument(
        "--svg",
        metavar="PATH",
        help="also write an SVG (one <rect> per run of same-colour cells)",
    )
    p.add_argument("--cells", default="64", help="cells across, or WxH (default 64)")
    p.add_argument(
        "--colors",
        type=int,
        default=16,
        help="tone band count for every palette (default 16)",
    )
    p.add_argument(
        "--palette",
        default="auto",
        help="auto | mono | %s | comma list of hex colours" % " | ".join(PRESETS),
    )
    p.add_argument("--tint", help="hex colour for --palette mono ramp")
    p.add_argument("--dither", choices=["none", "ordered"], default="none")
    p.add_argument(
        "--no-clean", action="store_true", help="keep isolated single-cell details"
    )
    p.add_argument(
        "--edges",
        type=float,
        default=0.6,
        help="edge-aware cleanup 0 (off) to 1 (default 0.6)",
    )
    p.add_argument("--contrast", type=float, default=1.0)
    p.add_argument("--saturation", type=float, default=1.0)
    p.add_argument(
        "--vivid",
        type=float,
        default=1.0,
        help="bias the auto palette toward saturated accents, 0 = plain k-means",
    )
    p.add_argument(
        "--levels",
        action="store_true",
        help="auto-stretch lightness (good for dark or flat photos)",
    )
    p.add_argument(
        "--gamma",
        type=float,
        default=1.0,
        help="lightness curve; below 1 lifts shadows",
    )
    p.add_argument(
        "--crop", metavar="W:H", help="centre crop to this aspect first, e.g. 1:1"
    )
    p.add_argument(
        "--bg",
        choices=["keep", "remove"],
        default="keep",
        help="remove: flood-fill a plain background from the border to transparent",
    )
    p.add_argument("--bg-tol", type=float, default=0.09)
    p.add_argument(
        "--scale", type=int, default=12, help="integer upscale for PNG/SVG (default 12)"
    )
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--version", action="version", version=__version__)
    a = p.parse_args(argv)
    res = pixelate(
        load(a.input),
        cells=a.cells,
        colors=a.colors,
        palette=a.palette,
        dither=a.dither,
        edges=a.edges,
        contrast=a.contrast,
        saturation=a.saturation,
        vivid=a.vivid,
        levels=a.levels,
        gamma=a.gamma,
        tint=a.tint,
        bg=None if a.bg == "keep" else "remove",
        bg_tol=a.bg_tol,
        crop=a.crop,
        seed=a.seed,
        clean=not a.no_clean,
    )
    out = a.output or a.input.rsplit(".", 1)[0] + "-pixel.png"
    res.to_image(a.scale).save(out)
    w, h = res.size
    print(
        "%dx%d cells, %d colours -> %s (%dx%d px)"
        % (w, h, len(res.palette), out, w * a.scale, h * a.scale)
    )
    if a.svg:
        open(a.svg, "w").write(to_svg(res, a.scale))
        print("svg -> " + a.svg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
