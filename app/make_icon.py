"""Draws the app icon: a pixel-art picture on a dark rounded square. Output: AppIcon.icns (needs Pillow and macOS iconutil)."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw

rows = [
    "333333333333",
    "300000000003",
    "300000022003",
    "300000022003",
    "300000000003",
    "300040000403",
    "304444004443",
    "344444444443",
    "333333333333",
]
col = {"3": (138, 160, 150), "2": (255, 226, 138), "4": (109, 240, 184)}
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle(
    (40, 40, S - 40, S - 40),
    radius=210,
    fill=(10, 13, 12, 255),
    outline=(40, 52, 47, 255),
    width=6,
)
cell = 62
w, h = 12 * cell, 9 * cell
ox, oy = (S - w) // 2, (S - h) // 2
for y, r in enumerate(rows):
    for x, v in enumerate(r):
        if v in col:
            d.rectangle(
                (
                    ox + x * cell,
                    oy + y * cell,
                    ox + (x + 1) * cell - 1,
                    oy + (y + 1) * cell - 1,
                ),
                fill=col[v],
            )
out = sys.argv[1]
# Retain intermediates with the local build outputs for reproducibility.
root = Path(out).resolve().parent / "_icon-builds"
root.mkdir(exist_ok=True)
t = tempfile.mkdtemp(dir=root)
iset = os.path.join(t, "AppIcon.iconset")
os.mkdir(iset)
for sz in (16, 32, 128, 256, 512):
    img.resize((sz, sz), Image.LANCZOS).save(f"{iset}/icon_{sz}x{sz}.png")
    img.resize((sz * 2, sz * 2), Image.LANCZOS).save(f"{iset}/icon_{sz}x{sz}@2x.png")
subprocess.check_call(["iconutil", "-c", "icns", iset, "-o", out])
