# Pixel Maker

![The Great Wave stepping from coarse to fine pixels](examples/banner.gif)

Turn photos into pixel art in your browser, on your Mac, or from Python.

![Pixel Maker with The Great Wave loaded](examples/app.png)

## Bricks

Choose **Bricks** under **Pixel style** to turn every pixel into a studded plate. **Vibrance** makes the colours stronger or softer.

![The Great Wave in Bricks](examples/bricks.png)

Bricks export as PNG in four sizes:

| Size | Pixels per brick | A 64 × 44 grid becomes |
| --- | --- | --- |
| Small | 32 | 2,048 × 1,408 |
| Medium | 64 | 4,096 × 2,816 |
| Large | 128 | 8,192 × 5,632 |
| Full | 512 | 32,768 × 22,528 |

Full is meant for large prints: that example is about 100 MB. The limit is 800 megapixels, or 200 on phones and tablets. The Export dialog turns off any size above it, so at 64 columns Full fits wide photos but not 4:3, square or portrait ones. Close the dialog to cancel an export.

Bricks work in the web and Mac apps, not on the command line. Exporting them needs [`CompressionStream`](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream) and works in Safari 16.4, Chrome 100, Firefox 113 or later. The Mac app uses the system's WebKit; exporting Bricks from it on macOS 12 is untested.

## Try it live

[Open Pixel Maker](https://jettjlynch.github.io/pixel-maker/)

You can also open `web/index.html` locally. Keep the other files in `web/` beside it. Photos stay on your device; there is no server or build step.

## Mac app

Requires macOS 12 or later, Xcode command line tools and Python 3.9+.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install .
bash app/build.sh
open dist/PixelMaker.app
```

The build creates `dist/PixelMaker-mac.zip`, containing a universal Apple Silicon/Intel app. It is ad-hoc signed, not notarised. Open photos with Cmd-O and save PNG with Cmd-S. **Export** offers PNG, SVG, scale and background removal.

## Command line

Install with the Python steps above, then run:

```sh
pixel-maker photo.jpg -o out.png --cells 64 --colors 16 --svg out.svg
pixel-maker --help
```

## Architecture

```text
photo -> sampling -> palette bands -> cleanup -> recolour -> render/export
```

OKLab sampling chooses a representative colour for each cell. Shared tone bands preserve shapes when you switch palettes. Cleanup removes isolated cells and small boundary bumps. PNG repeats solid cells; SVG merges them into rectangles.

| Folder | Purpose |
| --- | --- |
| `src/pixel_maker/` | Python library and command-line entry points |
| `web/` | Offline editor: `index.html` markup, `styles.css`, `engine.js` processing, `sample.js` bundled Great Wave, `app.js` controls, `bricks.js` brick renderer and streaming PNG writer, `bricks-material.js` brick lighting |
| `app/` | Swift WebKit wrapper, bundle metadata, icon generator and build script |
| `tests/` | Python regressions, JavaScript parity and browser interaction checks |
| `examples/` | Example renders, source images and the README screenshot |
| `scripts/` | Regenerate example renders and comparison grids |
| `.github/workflows/` | Manually triggered Pages deployment |

Python stages live in `sampling.py`, `quantize.py` and `cleanup.py`. `colour.py` handles colour-space conversions; `result.py` and `svg.py` render outputs. `core.py` connects the stages. `palettes.py` holds preset colours, and `cli.py` handles command-line options.

The browser loads classic scripts so local files work without a server. `engine.js` supplies the same functions to a Blob worker; the main thread provides a fallback. The Mac build bundles the web files. Pages publishes the same folder.

## Development and checks

Use Node.js for parity tests and Playwright with Chromium and WebKit for browser checks.

```sh
pip install -e '.[test]'
python -m pytest -q
npm install --no-save --package-lock=false playwright
npx playwright install chromium webkit
mkdir -p evidence/browser
node tests/studio_check.cjs evidence/browser
node tests/bricks_check.cjs evidence/browser
node tests/render_check.js chromium 1280 800 tests/fixtures/sunset_sample.png
bash app/build.sh
```

If Playwright is already installed elsewhere, set `PLAYWRIGHT_PATH` to its module directory. Python tests skip Node-dependent checks when Node is missing; a release check needs Node and no skipped parity tests.

`tests/js_harness.js` runs `web/engine.js` on raw RGBA pixels. Python tests compare cell colours, band assignments and palette values with the Python engine. Some comparisons allow up to 0.4% differing cells for floating-point rounding; others require exact equality. Keep arithmetic order and seeded palette selection aligned when changing either engine. For refactors, also compare each engine's render hashes before and after, plus browser screenshots at 390, 1280 and 1920 pixels.

The browser suite covers controls, gestures, exports and decoded output pixels. Clipboard and sharing success use stubs; native OS dialogs need a manual check. Format Python with Black, web and browser-test files with Prettier, and Swift with `swift-format`. Keep generated builds and verification output out of Git.

## Licence

[MIT](LICENSE).

## Credits

The brick textures are generated images, made for this project.

The Great Wave off Kanagawa, after Hokusai, is public domain. The bundled image is a modern recut copy, referenced from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:The_Great_Wave_off_Kanagawa.jpg). The 4,335 × 2,990 scan scales to the bundled 1,800 × 1,241 image; exact scan provenance is not verified.
