#!/bin/bash
# Builds dist/PixelMaker.app (universal, ad-hoc signed) and dist/PixelMaker-mac.zip from web/index.html.
# Needs only Xcode command line tools (swiftc, codesign, iconutil, lipo, ditto) and Pillow for the icon.
set -euo pipefail
cd "$(dirname "$0")/.."
# Fail before archiving a working build if an input is missing.
for input in web/index.html web/styles.css web/engine.js web/sample.js web/app.js web/bricks.js web/bricks-material.js app/PixelMaker.swift app/Info.plist app/make_icon.py; do
  [ -s "$input" ] || { echo "Missing build input: $input" >&2; exit 1; }
done
APP=dist/PixelMaker.app
TAG=$(date +%Y%m%d-%H%M%S)-$$
ARCHIVE="dist/_bak/$(date +%Y-%m)/$TAG"
mkdir -p "$ARCHIVE"
[ ! -e "$APP" ] || mv "$APP" "$ARCHIVE/PixelMaker.app"
[ ! -e dist/PixelMaker-mac.zip ] || mv dist/PixelMaker-mac.zip "$ARCHIVE/PixelMaker-mac.zip"
BUILD="dist/.build-$TAG"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$BUILD"
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12.0" app/PixelMaker.swift -o "$BUILD/PixelMaker-$arch"
done
lipo -create "$BUILD/PixelMaker-arm64" "$BUILD/PixelMaker-x86_64" -output "$APP/Contents/MacOS/PixelMaker"
cp app/Info.plist "$APP/Contents/Info.plist"
for asset in index.html styles.css engine.js sample.js app.js bricks.js bricks-material.js; do
  cp "web/$asset" "$APP/Contents/Resources/$asset"
  cmp "web/$asset" "$APP/Contents/Resources/$asset"
done
PY=python3; [ -x .venv/bin/python ] && PY=.venv/bin/python
$PY app/make_icon.py "$APP/Contents/Resources/AppIcon.icns"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
ditto -c -k --keepParent "$APP" dist/PixelMaker-mac.zip
# Retain compiler outputs and prior bundles for rollback.
echo "built $APP and dist/PixelMaker-mac.zip"
