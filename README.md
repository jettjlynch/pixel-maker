# pixel-maker

Photo in, pixel art out. Every cell is exactly one solid colour: no bleed, no smear, no half-mixed pixels at the edges.

![A wave and a cat, before and after](examples/hero.png)

*Hokusai's Great Wave (public domain) and a cat on a Mustang (my photo).*

## Try it

**In the browser:** open `web/index.html`. One file, no build, no network calls, works on iPhone Safari. Drop a photo, drag the sliders, download PNG or SVG.

**On the command line:**

```
pip install .
pixel-maker photo.jpg -o out.png --cells 64 --colors 16 --svg out.svg
```

Needs Python 3.9+, numpy and Pillow. Nothing else.

| Flag | Does |
|---|---|
| `--cells 64` or `64x48` | cells across (or exact grid) |
| `--colors 16` | palette size |
| `--palette auto\|mono\|gameboy\|pico8\|cga\|c64\|sweetie16\|#hex,#hex` | palette source |
| `--dither none\|ordered` | Bayer threshold, still one palette colour per cell |
| `--edges 0.6` | edge-aware cleanup, 0 turns it off |
| `--scale 12` | integer upscale for PNG and SVG |
| `--svg out.svg` | one `<rect>` per run of same-colour cells |
| `--bg remove` | flood-fill a plain background to transparent |
| `--crop 1:1`, `--levels`, `--gamma`, `--contrast`, `--saturation`, `--vivid` | grading |

As a library:

```python
from pixel_maker import pixelate, load, to_svg
res = pixelate(load("photo.jpg"), cells=64, colors=16)
res.to_image(12).save("out.png")
open("out.svg", "w").write(to_svg(res, 12))
```

## Why the colours are right

1. Each cell is the exact area-average of the photo underneath it, computed in OKLab, so mixing happens in a space where distance means what your eye sees.
2. If a cell straddles an edge, it takes the colour of the side that fills most of it, not a muddy mix of both.
3. The palette comes from k-means in OKLab (weighted a little toward saturated colours so a gold boat is not averaged into grey).
4. Each cell is then assigned one palette entry. Nothing is blended after that. PNG upscaling repeats cells, it never resamples.

`tests/test_nobleed.py` checks that every output cell is a single palette colour, that the cell count is exact, and that the SVG redraws the PNG cell for cell.

## Compared with the usual tools

Same three images, similar cell counts and colour counts (`examples/`).

| | pixel-maker | [pyxelate](https://github.com/sedthh/pyxelate) (MIT) | [pixelit](https://github.com/giventofly/pixelit) (MIT) |
|---|---|---|---|
| Downsampling | exact area average, OKLab | Sobel-weighted, Bayesian GMM palette | browser canvas scale, then optional nearest-palette |
| Cells are single colours | yes, tested | yes | only if you give it a palette; otherwise thousands of blended colours |
| Wave sky (flat grey-beige gradient) | stays beige-grey | pushed to peach, speckled | smooth blur, not pixel art |
| Dependencies | numpy, Pillow | scikit-learn, scikit-image, numba | none (JS) |
| Speed on the wave | 0.3 s | about 3 s | instant |

Honest losses: pyxelate holds on to small saturated details better (the gold boats in the wave) and gives punchier lions. pixel-maker is the more faithful, pyxelate the more eye-catching. Low-contrast paintings like the lions come out soft at 128 cells and 18 colours; add `--saturation 1.15` or more colours if you want them to pop.

![Three photos, before and after](examples/before-after.png)

## Limits

- `--bg remove` only handles a roughly uniform background connected to the image border. It is not a subject segmenter. Use a cut-out with alpha for anything harder; alpha is respected.
- Dark photos need `--levels` and `--gamma 0.7` or the palette is spent on near-black.
- Ordered dither looks best with fixed retro palettes.

## Licence

MIT. Palettes are plain hex lists: Game Boy and CGA are the standard hardware sets, PICO-8 is Lexaloffle's, C64 is the Pepto set, Sweetie 16 is by GrafxKid (CC0). The Great Wave and the lions image (Briton Riviere, 1872) are public domain.
