"""Quality regressions use the actual browser sample, not the old gradient stub."""

from pathlib import Path
import numpy as np
import pytest
from PIL import Image
from pixel_maker import pixelate
from pixel_maker.core import _cell_colours, rgb8_to_oklab, clean_bands
from test_js_parity import js_run, colours

SAMPLE = Path(__file__).parent / "fixtures/sunset_sample.png"


@pytest.mark.parametrize("cells", [16, 32, 64, 160, 167, 192, 240, 272, 315, 320])
@pytest.mark.parametrize("grade", [{}, {"levels": True, "gamma": 0.8145461678504944}])
def test_sample_sky_has_no_outliers(cells, grade):
    im = Image.open(SAMPLE)
    r = pixelate(im, cells=cells, colors=48, palette="mustang", **grade)
    # Above sun/mountains, every row is a uniform horizontal gradient band.
    sky = r.idx[: int(cells * 180 / 800)]
    assert np.all(sky == sky[:, cells // 2, None])


@pytest.mark.parametrize("cells", [64, 160, 320])
def test_sample_mountain_no_fringe_or_notch(cells):
    r = pixelate(Image.open(SAMPLE), cells=cells, colors=48)
    rgb = r.to_rgba()[..., :3].astype(int)
    # Interior colours from the three solid source silhouettes.
    for colour in [(91, 42, 99), (46, 27, 77), (18, 13, 43)]:
        mask = np.max(abs(rgb - np.array(colour)), axis=2) <= 2
        assert mask.sum() > cells
        # Follow each solid silhouette through its unobscured central run.
        top = np.argmax(mask, axis=0)
        valid = mask.any(axis=0)
        for x in range(1, cells - 1):
            if valid[x - 1 : x + 2].all():
                assert not (top[x - 1] == top[x + 1] and abs(top[x] - top[x - 1]) == 1)
        # Where the surface is exposed to sky, the immediate lower pixel is solid,
        # not an extra interpolated colour between the sky and this silhouette.
        for x in range(cells):
            y = top[x]
            if valid[x] and y > 1 and colour == (91, 42, 99):
                above = rgb[y - 1, x]
                # Source sky is redder and lighter than the mountain.
                assert above[0] > 120 or np.max(abs(above - np.array(colour))) <= 2


def test_minority_source_pixel_cannot_flip_cell():
    im = Image.new("RGB", (8, 8), (30, 40, 70))
    im.paste("white", (0, 0, 3, 3))
    lab, _ = _cell_colours(im, 1, 1, 0)
    assert np.linalg.norm(lab[0, 0] - rgb8_to_oklab([30, 40, 70])) < 0.003


def test_cleanup_preserves_directional_lines():
    for direction in ["horizontal", "diagonal"]:
        a = np.zeros((11, 11), dtype=int)
        if direction == "horizontal":
            a[5, 2:9] = 1
        else:
            for i in range(2, 9):
                a[i, i] = 1
        assert np.array_equal(clean_bands(a), a)


@pytest.mark.parametrize("cells", [64, 160, 320])
def test_actual_sample_parity(tmp_path, cells):
    im = Image.open(SAMPLE)
    p = pixelate(im, cells=cells, colors=48, palette="mustang")
    j, pal = js_run(im, tmp_path, cells=cells, colors=48, palette="mustang")
    mismatch = (colours(j, pal) != colours(p.idx, p.palette)).any(2)
    assert mismatch.sum() <= max(1, int(0.004 * mismatch.size))


def test_edge_snap_keeps_distinct_thin_detail():
    from pixel_maker.core import snap_fringes

    lab = rgb8_to_oklab(np.full((9, 9, 3), [150, 150, 150]))
    line = rgb8_to_oklab([220, 20, 60])
    lab[:, 4] = line
    alpha = np.ones((9, 9))
    assert np.array_equal(snap_fringes(lab, alpha, 1), lab)


def test_cleanup_notch_bump_and_three_colour_junction():
    a = np.zeros((9, 9), dtype=int)
    a[5:] = 1
    a[4, 4] = 1
    b = clean_bands(a)
    assert b[4, 4] == 0 and np.all(b[5:] == 1)
    a = np.zeros((9, 9), dtype=int)
    a[:, :4] = 2
    a[5:] = 1
    a[4, 4] = 1
    assert clean_bands(a)[4, 4] != 1


@pytest.mark.parametrize("rotate", [False, True])
def test_antialiased_line_has_only_side_colours(rotate):
    im = Image.new("RGB", (32, 32), (30, 40, 70))
    im.paste((220, 180, 140), (16, 0, 32, 32))
    im.paste((125, 110, 105), (15, 0, 16, 32))
    if rotate:
        im = im.transpose(Image.Transpose.ROTATE_90)
    r = pixelate(im, cells=32, colors=8)
    assert set(map(tuple, r.palette)) == {(30, 40, 70), (220, 180, 140)}
