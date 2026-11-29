"""Compare the JavaScript and Python engines on the same raw source pixels.

Covers sampling, edge cleanup, grading, dithering and palette mapping.
Node-dependent tests are skipped when Node.js is unavailable.
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from pixel_maker import pixelate
from pixel_maker.palettes import PRESETS
from test_nobleed import photo_like

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "web" / "engine.js"
HARNESS = ROOT / "tests" / "js_harness.js"
pytestmark = pytest.mark.skipif(
    shutil.which("node") is None, reason="node not installed"
)


def js_run(im, tmp_path, **opt):
    rgba = np.asarray(im.convert("RGBA"))
    f = tmp_path / "rgba.bin"
    f.write_bytes(rgba.tobytes())
    out = subprocess.check_output(
        [
            "node",
            str(HARNESS),
            str(ENGINE),
            str(f),
            str(im.width),
            str(im.height),
            json.dumps(opt),
        ]
    )
    r = json.loads(out)
    return np.array(r["idx"]).reshape(r["H"], r["W"]), np.array(r["pal"])


def images():
    out = {"synthetic": photo_like()}
    for name, f in (
        ("wave", "great-wave-hokusai.jpg"),
        ("portrait", "../../tests/fixtures/portrait_sample.png"),
    ):
        p = ROOT / "examples" / "src" / f
        if p.exists():
            im = Image.open(p)
            im.thumbnail((700, 700))
            out[name] = im.convert("RGB")
    return out


def colours(idx, pal):
    """cell colours with transparent cells as -1 rows, so palette order never matters"""
    out = np.full(idx.shape + (3,), -1, dtype=np.int64)
    m = idx >= 0
    out[m] = pal[idx[m]]
    return out


@pytest.mark.parametrize("cells", [12, 16, 37, 50, 64, 100])
@pytest.mark.parametrize("palette", ["pico8", "mint", "sunset"])
def test_cells_match_python(tmp_path, cells, palette):
    for name, im in images().items():
        jidx, jpal = js_run(im, tmp_path, cells=cells, palette=palette)
        p = pixelate(im, cells=cells, palette=palette)
        assert jidx.shape == p.idx.shape, name
        diff = (colours(jidx, jpal) != colours(p.idx, p.palette)).any(2)
        # float32 (JS) vs float64 (numpy) can flip a cell that sits exactly on a palette boundary: allow a hair, not a pattern
        assert diff.sum() <= max(
            1, int(0.004 * diff.size)
        ), "%s %d %s: %d of %d cells differ" % (
            name,
            cells,
            palette,
            diff.sum(),
            diff.size,
        )


@pytest.mark.parametrize(
    "kw",
    [dict(edges=0.0), dict(edges=1.0), dict(levels=True, gamma=0.7), dict(dither=True)],
)
def test_grading_edges_dither_match_python(tmp_path, kw):
    im = images()["synthetic"]
    jkw = dict(cells=48, palette="gameboy", **kw)
    jidx, jpal = js_run(im, tmp_path, **jkw)
    pkw = dict(
        cells=48,
        palette="gameboy",
        edges=kw.get("edges", 0.6),
        levels=kw.get("levels", False),
        gamma=kw.get("gamma", 1.0),
        dither="ordered" if kw.get("dither") else "none",
    )
    p = pixelate(im, **pkw)
    diff = (colours(jidx, jpal) != colours(p.idx, p.palette)).any(2)
    assert diff.sum() <= max(1, int(0.004 * diff.size)), "%s: %d of %d cells differ" % (
        kw,
        diff.sum(),
        diff.size,
    )


def test_mono_ramp_matches_python(tmp_path):
    im = images()["synthetic"]
    jidx, jpal = js_run(im, tmp_path, cells=40, palette="mono", colors=5)
    p = pixelate(im, cells=40, palette="mono", colors=5)
    diff = (colours(jidx, jpal) != colours(p.idx, p.palette)).any(2)
    assert diff.sum() <= max(1, int(0.004 * diff.size))


def test_palette_lists_are_the_same_in_page_and_package(tmp_path):
    html = ENGINE.read_text()
    block = html[
        html.index("const PRESETS = {") : html.index(
            "};", html.index("const PRESETS = {")
        )
    ]
    js = {
        m.group(1): re.findall(r"#[0-9a-f]{6}", m.group(2))
        for m in re.finditer(r"^\s+(\w+):\s*\[([^\]]*)\]", block, re.M | re.S)
    }
    assert js, "no palettes found in the page"
    for name, cols in js.items():
        assert PRESETS[name] == cols, name
    for name in (
        "mint",
        "sunset",
        "vaporwave",
        "sepia",
        "mustang",
        "ocean",
        "film",
        "night",
        "gameboy",
        "pico8",
    ):
        assert name in js


    for name in ("film", "night"):
        im = images()["synthetic"]
        jidx, jpal = js_run(im, tmp_path, cells=48, palette=name)
        expected = pixelate(im, cells=48, palette=name)
        difference = (colours(jidx, jpal) != colours(expected.idx, expected.palette)).any(2)
        assert difference.sum() <= max(1, int(0.004 * difference.size)), name


def test_new_palettes_are_dark_to_light_ramps():
    from pixel_maker.core import rgb8_to_oklab
    from pixel_maker.palettes import hex_to_rgb

    for name in ("mint", "sunset", "sepia", "mustang", "ocean", "film", "night"):
        L = rgb8_to_oklab(np.array([hex_to_rgb(c) for c in PRESETS[name]]))[:, 0]
        assert L[0] < 0.2, name  # starts near black
        assert L[:8].max() > 0.6 or L.max() > 0.85, name
