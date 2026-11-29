"""Regenerate the example pixel art and comparison grids. Run from the repo root."""

import sys
from pathlib import Path

from PIL import Image

from pixel_maker import pixelate, to_svg

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "examples" / "src"
OUT = ROOT / "examples"

JOBS = {
    "great-wave": ("great-wave-hokusai.jpg", dict(cells=120, colors=14)),
    "lions": ("lions-riviere-1872.jpg", dict(cells=128, colors=18, vivid=2.5)),
    "cat-mustang": (
        "cat-mustang-crop.png",
        dict(cells=104, colors=18, levels=True, gamma=0.7),
    ),
}


def flat(im, bg=(14, 18, 16)):
    im = im.convert("RGBA")
    b = Image.new("RGBA", im.size, bg + (255,))
    b.alpha_composite(im)
    return b.convert("RGB")


def main():
    for name, (f, kw) in JOBS.items():
        src = Image.open(SRC / f)
        res = pixelate(src, **kw)
        res.to_image(10).save(OUT / (name + ".png"))
        (OUT / (name + ".svg")).write_text(to_svg(res, 10))
        print(name, res.size, len(res.palette))
    # before/after grid: the pixel art is scaled by a whole number only, the photo is matched to its height
    rows = []
    for name, (f, kw) in JOBS.items():
        after = flat(Image.open(OUT / (name + ".png")))
        k = max(1, 400 // (after.height // 10))
        after = after.resize(
            (after.width // 10 * k, after.height // 10 * k), Image.NEAREST
        )
        before = flat(Image.open(SRC / f))
        before = before.resize(
            (round(before.width * after.height / before.height), after.height),
            Image.LANCZOS,
        )
        rows.append((before, after))
    W = max(b.width + a.width for b, a in rows) + 30
    sheet = Image.new(
        "RGB", (W, sum(a.height for _, a in rows) + 10 * (len(rows) + 1)), (14, 18, 16)
    )
    y = 10
    for b, a in rows:
        sheet.paste(b, (10, y))
        sheet.paste(a, (20 + b.width, y))
        y += a.height + 10
    sheet.save(OUT / "before-after.png")
    # Comparison hero: the wave and the cat only
    hero = [rows[0], rows[2]]
    W = max(b.width + a.width for b, a in hero) + 30
    sheet = Image.new("RGB", (W, sum(a.height for _, a in hero) + 30), (14, 18, 16))
    y = 10
    for b, a in hero:
        sheet.paste(b, (10, y))
        sheet.paste(a, (20 + b.width, y))
        y += a.height + 10
    sheet.save(OUT / "hero.png")


if __name__ == "__main__":
    sys.exit(main())
