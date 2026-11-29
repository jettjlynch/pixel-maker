# Pixel Maker

Turn a photo into pixel art in your browser, on your Mac, or from Python.

![A wave and a cat, before and after](examples/hero.png)

## Try it live

The public site is not published yet. Open [web/index.html](web/index.html) locally; photos stay on your device.

Choose a photo or sample, adjust **Pixel size** (16 to 320 cells across), choose **Colours**, then a palette. Hold to compare; export PNG or SVG.

**Clean** removes isolated cells surrounded by a strict majority. Disable it to retain tiny details such as stars. **Dither** starts off.

## Mac app

Requires Xcode command line tools and the Python dependencies below:

```sh
bash app/build.sh
open dist/PixelMaker.app
```

The build creates `dist/PixelMaker-mac.zip` and retains previous bundles and compiler outputs. It is ad-hoc signed, not notarised. If prompted, right-click **PixelMaker.app**, choose **Open**, then confirm **Open**.

Native panels, Cmd-O and Cmd-S are wired in code. Their interaction and the visible window still need an unlocked-Mac check; the current console is locked. The bundled landing page renders in a WebKit snapshot.

## Command line

Requires Python 3.9+, NumPy and Pillow.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install .
pixel-maker photo.jpg -o out.png --cells 64 --colors 16 --svg out.svg
```

| Option | Effect |
|---|---|
| `--cells 64` or `64x48` | Cells across, or exact grid |
| `--colors 16` | Band count for every palette |
| `--palette auto` | Source colours |
| `--palette mint` | Preset; all names in `--help` |
| `--palette '#000000,#ff0000,#ffffff'` | Custom ramp |
| `--no-clean` | Keep isolated cells |
| `--dither ordered` | Ordered dithering; default `none` |
| `--edges 0.6` | Majority colours at edges; 0 disables |
| `--scale 12` | Integer upscale |
| `--bg remove` | Border flood fill, not subject segmentation |
| `--levels --gamma 0.7` | Stretch lightness, lift shadows |
| `--crop 1:1` | Centre crop |

As a library:

```python
from pixel_maker import pixelate, load, to_svg

result = pixelate(load("photo.jpg"), cells=64, colors=16)
result.to_image(12).save("out.png")
with open("out.svg", "w") as output:
    output.write(to_svg(result, 12))
```

## Processing and limits

OKLab area averaging and edge handling precede source quantisation. Palettes recolour lightness-ranked bands without changing cell assignments. Extra bands interpolate shades: 16-band Game Boy exceeds its four hardware colours. Export repeats solid-colour cells without filtering.

Browser auto-levels and shadow lift need explicit matching Python settings. Sources above 1600 pixels are reduced; browser/Pillow resampling can differ. Parity tests allow floating-point boundary tolerance; the sunset fixture checks exact band maps across palettes.

## Checks and publishing

```sh
pip install -e '.[test]'
pytest
```

Browser checks require Playwright. The manual-only Pages workflow stages `web/index.html`, excluding backups. Configure Pages to use Actions before publishing; this workflow has not been run.

## Licence

MIT; no new third-party runtime code. Hokusai's Great Wave and Riviere's 1872 lions are public domain; the cat photo is Jett's. [Palette attributions](src/pixel_maker/palettes.py).
