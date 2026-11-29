# Pixel Maker

![Pixel Maker on Mac with a photo loaded](examples/app.png)

Turn photos into pixel art in your browser, on your Mac, or from Python.

## Try it live

[Open Pixel Maker](https://jettjlynch.github.io/pixel-maker/) [GAP: GitHub Pages is not published yet.]

You can also open `web/index.html` locally. Photos stay on your device.

## Mac app

Requires macOS 12 or later, Xcode command line tools and Python 3.9+.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install .
bash app/build.sh
open dist/PixelMaker.app
```

The build creates `dist/PixelMaker-mac.zip` for release, containing a universal Apple Silicon/Intel app. It is ad-hoc signed, not notarised. Open photos with Cmd-O and export with Cmd-S or **Export**.

## CLI

Install with the Python steps above, then run:

```sh
pixel-maker photo.jpg -o out.png --cells 64 --colors 16 --svg out.svg
pixel-maker --help
```

## How it works

OKLab median sampling chooses a representative colour for each cell. Shared palette bands keep the same shapes when you change palettes. Sharp-edge cleanup removes isolated cells and straightens small boundary bumps. PNG exports use solid blocks; SVG exports use rectangles.

## Licence

[MIT](LICENSE). The bundled Hokusai and Riviere paintings are public domain; the cat photo is Jett's.
