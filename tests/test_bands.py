"""Regression tests for palette-independent bands and connected detail."""

from pathlib import Path
import numpy as np
import pytest
import shutil
from PIL import Image
from pixel_maker import pixelate
from pixel_maker.palettes import PRESETS
from test_js_parity import js_run, colours

FIXTURE = Path(__file__).parent / "fixtures" / "sunset.png"


def isolated(idx):
    n = 0
    for y in range(1, idx.shape[0] - 1):
        for x in range(1, idx.shape[1] - 1):
            a = idx[y - 1 : y + 2, x - 1 : x + 2].copy().ravel()
            n += idx[y, x] >= 0 and np.count_nonzero(a == idx[y, x]) == 1
    return n


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_palette_independent_bands(tmp_path):
    im = Image.open(FIXTURE)
    base = pixelate(im, cells=64, colors=8)
    ji, _ = js_run(im, tmp_path, cells=64, colors=8)
    for pal in ["mono", *PRESETS]:
        p = pixelate(im, cells=64, colors=8, palette=pal)
        assert np.array_equal(p.idx, base.idx), pal
        # Web supports the palettes exposed by its own UI.
        if pal in [
            "mono",
            "mint",
            "gameboy",
            "pico8",
            "sunset",
            "vaporwave",
            "sepia",
            "mustang",
            "ocean",
        ]:
            j, jp = js_run(im, tmp_path, cells=64, colors=8, palette=pal)
            assert np.array_equal(j, ji), pal
            assert np.array_equal(colours(j, jp), colours(p.idx, p.palette)), pal


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_clean_removes_isolated_sky_cells(tmp_path):
    im = Image.open(FIXTURE)
    raw = pixelate(im, cells=64, colors=8, clean=False)
    clean = pixelate(im, cells=64, colors=8)
    assert isolated(raw.idx) > 0
    assert isolated(clean.idx) == 0
    j, _ = js_run(im, tmp_path, cells=64, colors=8)
    assert isolated(j.reshape(clean.idx.shape)) == 0


def test_band_count_active_for_fixed_palette():
    im = Image.open(FIXTURE)
    a = pixelate(im, cells=64, colors=4, palette="gameboy")
    b = pixelate(im, cells=64, colors=12, palette="gameboy")
    assert len(a.palette) == 4 and 4 < len(b.palette) <= 12
    assert not np.array_equal(a.idx, b.idx)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_skin_single_cell_outlier_and_connected_detail(tmp_path):
    # Synthetic highlight beside a connected two-cell detail.
    im = Image.new("RGB", (160, 200), (170, 113, 85))
    im.paste((255, 250, 242), (78, 96, 79, 97))
    im.paste((90, 52, 41), (55, 85, 57, 86))
    raw = pixelate(im, cells=160, colors=64, edges=0, clean=False)
    p = pixelate(im, cells=160, colors=64, edges=0)
    assert raw.idx[96, 78] != raw.idx[96, 77]
    assert p.idx[96, 78] == p.idx[96, 77]
    assert p.idx[85, 55] == p.idx[85, 56] != p.idx[85, 54]
    j, jpal = js_run(im, tmp_path, cells=160, colors=64, edges=0)
    assert np.array_equal(colours(j, jpal), colours(p.idx, p.palette))


def test_clean_preserves_alpha_boundary():
    from pixel_maker.core import clean_bands

    a = np.array([[-1, -1, -1], [-1, 2, 0], [-1, 0, 0]])
    assert np.array_equal(clean_bands(a), a)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_320_cells_and_parity(tmp_path):
    im = Image.open(FIXTURE)
    p = pixelate(im, cells=320, colors=8)
    j, jpal = js_run(im, tmp_path, cells=320, colors=8)
    assert p.size == (320, 240)
    diff = (colours(j, jpal) != colours(p.idx, p.palette)).any(2)
    assert diff.sum() <= int(0.004 * diff.size)
