# Pixel Maker

![Pixel Maker on Mac with a photo loaded](examples/app.png)

Turn photos into pixel art in your browser, on your Mac, or from Python.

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
| `web/` | Offline editor: `index.html` markup, `styles.css`, `engine.js` processing, `app.js` controls |
| `app/` | Swift WebKit wrapper, bundle metadata, icon generator and build script |
| `tests/` | Python regressions, JavaScript parity and browser interaction checks |
| `examples/` | Example renders, source images and the README screenshot |
| `scripts/` | Regenerate example renders and comparison grids |
| `.github/workflows/` | Manually triggered Pages deployment |

Python stages live in `sampling.py`, `quantize.py` and `cleanup.py`. `colour.py` handles colour-space conversions; `result.py` and `svg.py` render outputs. `core.py` connects the stages. `palettes.py` holds preset colours, and `cli.py` handles command-line options.

The browser loads classic scripts so local files work without a server. `engine.js` supplies the same functions to a Blob worker; the main thread provides a fallback. The Mac build bundles all four web files. Pages publishes that same folder.

## Development and checks

Use Node.js for parity tests and Playwright with Chromium and WebKit for browser checks.

```sh
pip install -e '.[test]'
python -m pytest -q
npm install --no-save --package-lock=false playwright
npx playwright install chromium webkit
mkdir -p evidence/browser
node tests/studio_check.cjs evidence/browser
node tests/render_check.js chromium 1280 800 tests/fixtures/sunset_sample.png
bash app/build.sh
```

If Playwright is already installed elsewhere, set `PLAYWRIGHT_PATH` to its module directory. Python tests skip Node-dependent checks when Node is missing; a release check needs Node and no skipped parity tests.

`tests/js_harness.js` runs `web/engine.js` on raw RGBA pixels. Python tests compare cell colours, band assignments and palette values with the Python engine. Some comparisons allow up to 0.4% differing cells for floating-point rounding; others require exact equality. Keep arithmetic order and seeded palette selection aligned when changing either engine. For refactors, also compare each engine's render hashes before and after, plus browser screenshots at 390, 1280 and 1920 pixels.

The browser suite covers controls, gestures, exports and decoded output pixels. Clipboard and sharing success use stubs; native OS dialogs need a manual check. Format Python with Black, web and browser-test files with Prettier, and Swift with `swift-format`. Keep generated builds and verification output out of Git.

## Licence

[MIT](LICENSE).

## Credits

The example cat photo is by Jett Lynch, licensed under MIT with this repository.

The paintings are public domain. Wikimedia Commons scan references:

- [The Great Wave off Kanagawa, after Hokusai](https://commons.wikimedia.org/wiki/File:The_Great_Wave_off_Kanagawa.jpg): a modern recut copy. The 4,335 × 2,990 scan scales to the bundled 1,800 × 1,241 image; exact scan provenance is not verified.
- [Daniel in the Lions' Den, Briton Rivière, 1872](https://commons.wikimedia.org/wiki/File:Daniel_in_the_Lions%27_Den,_by_Briton_Rivi%C3%A8re.jpg): the scan and bundled image are both 1,600 × 1,006; exact scan provenance is not verified.
