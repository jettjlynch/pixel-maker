"""Proof that nothing bleeds: every output cell is exactly one palette colour, the grid size is exact,
and the PNG / SVG writers add no colours of their own."""

import re

import numpy as np
import pytest
from PIL import Image

from pixel_maker import pixelate, to_svg
from pixel_maker.palettes import PRESETS, hex_to_rgb


def photo_like(w=300, h=220, seed=3):
    """Gradients, hard edges, a noisy patch and a thin line: the cases where smearing shows up."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w]
    img = np.stack([x / w * 255, y / h * 255, (x + y) / (w + h) * 255], -1)
    img[40:120, 60:200] = (230, 30, 40)
    img[100:180, 150:260] = (20, 90, 230)
    img[60:140, 220:230] = (250, 250, 10)
    img[30:200, 20:22] = (0, 0, 0)
    img[150:200, 20:120] += rng.normal(0, 25, (50, 100, 3))
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


CASES = [
    dict(cells=32, colors=8),
    dict(cells=64, colors=16, edges=0.0),
    dict(cells=48, colors=5, edges=1.0),
    dict(cells="40x25", colors=12, dither="ordered"),
    dict(cells=30, colors=6, palette="mono"),
    dict(cells=30, palette="gameboy"),
    dict(cells=30, palette="pico8", dither="ordered"),
    dict(cells=30, palette="#000000,#ff0000,#ffffff"),
]


@pytest.mark.parametrize("kw", CASES)
def test_every_cell_is_one_palette_colour_and_count_is_exact(kw):
    im = photo_like()
    res = pixelate(im, **kw)
    W, H = res.size
    if isinstance(kw["cells"], str):
        assert (W, H) == (40, 25)
    else:
        assert W == kw["cells"] and H == round(kw["cells"] * im.height / im.width)
    assert res.idx.shape == (H, W)
    assert res.idx.min() >= 0 and res.idx.max() < len(res.palette)

    scale = 7
    out = np.asarray(res.to_image(scale))
    assert out.shape[:2] == (H * scale, W * scale)  # integer upscale, exact
    pal = {tuple(int(v) for v in c) for c in res.palette}
    for cy in range(H):
        for cx in range(W):
            block = out[
                cy * scale : (cy + 1) * scale, cx * scale : (cx + 1) * scale
            ].reshape(-1, 3)
            colours = {tuple(int(v) for v in p) for p in block}
            assert len(colours) == 1, "cell (%d,%d) holds %d colours" % (
                cx,
                cy,
                len(colours),
            )
            assert colours <= pal
    # and the whole image uses no colour outside the palette
    assert {tuple(int(v) for v in p) for p in out.reshape(-1, 3)} <= pal


def test_fixed_palettes_use_only_their_colours():
    res = pixelate(photo_like(), cells=40, colors=4, palette="gameboy")
    allowed = {hex_to_rgb(c) for c in PRESETS["gameboy"]}
    assert {tuple(int(v) for v in c) for c in res.palette} <= allowed


def test_colour_count_is_respected():
    for k in (2, 4, 9, 16):
        assert len(pixelate(photo_like(), cells=48, colors=k).palette) <= k


def test_flat_colours_are_not_muddied():
    """A flat red patch must come out as red, not as a mix with its neighbours."""
    im = Image.new("RGB", (200, 200), (255, 255, 255))
    im.paste((200, 20, 30), (50, 50, 150, 150))
    res = pixelate(im, cells=20, colors=2, edges=0.0)
    pal = [tuple(int(v) for v in c) for c in res.palette]
    assert len(pal) == 2
    centre = tuple(int(v) for v in res.palette[res.idx[10, 10]])
    assert max(abs(a - b) for a, b in zip(centre, (200, 20, 30))) <= 3
    assert tuple(int(v) for v in res.palette[res.idx[0, 0]]) == (255, 255, 255)


def test_transparency_stays_binary():
    im = Image.new("RGBA", (120, 120), (0, 0, 0, 0))
    im.paste((10, 200, 90, 255), (30, 30, 90, 90))
    res = pixelate(im, cells=12, colors=3)
    assert (res.idx == -1).any() and (res.idx >= 0).any()
    a = np.asarray(res.to_image(5))[..., 3]
    assert set(np.unique(a)) <= {0, 255}


def test_bg_remove_cuts_plain_background():
    im = Image.new("RGB", (160, 160), (240, 240, 240))
    im.paste((30, 60, 200), (50, 50, 110, 110))
    res = pixelate(im, cells=16, colors=3, bg="remove")
    assert res.idx[0, 0] == -1 and res.idx[8, 8] >= 0


def test_svg_matches_png_cell_for_cell():
    res = pixelate(photo_like(), cells=24, colors=7)
    scale = 10
    svg = to_svg(res, scale)
    assert (
        'shape-rendering="crispEdges"' in svg
        and "<image" not in svg
        and "filter" not in svg
    )
    canvas = np.zeros((res.idx.shape[0] * scale, res.idx.shape[1] * scale, 3), np.uint8)
    for g in re.finditer(r'<g fill="#([0-9a-f]{6})">(.*?)</g>', svg):
        col = np.array(hex_to_rgb(g.group(1)), np.uint8)
        for x, y, w, h in re.findall(
            r'<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/>', g.group(2)
        ):
            x, y, w, h = map(int, (x, y, w, h))
            assert all(v % scale == 0 for v in (x, y, w, h))  # integer cell coords
            canvas[y : y + h, x : x + w] = col
    assert np.array_equal(canvas, np.asarray(res.to_image(scale)))


def test_deterministic():
    a = pixelate(photo_like(), cells=32, colors=8)
    b = pixelate(photo_like(), cells=32, colors=8)
    assert np.array_equal(a.idx, b.idx) and np.array_equal(a.palette, b.palette)
