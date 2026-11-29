"""Compare slider scrollport crops with unclipped references (Pillow only)."""
import json
import sys
from pathlib import Path
from PIL import Image, ImageChops

root = Path(sys.argv[1])
results = []
for file in sorted(root.glob('*-clip.png')):
    actual = Image.open(file).convert('RGB')
    reference = Image.open(str(file).replace('-clip.png', '-unclipped.png')).convert('RGB')
    diff = ImageChops.difference(actual, reference)
    w, h = diff.size
    # The scroll layer changes Chromium's edge antialiasing by a few levels.
    # Require exact boundary pixels and no meaningful missing pixels anywhere.
    maximum = max(hi for lo, hi in diff.getextrema())
    edges = [(0, 0, 8, h), (w - 8, 0, w, h), (0, 0, w, 8)]
    boundary_equal = all(diff.crop(box).getbbox() is None for box in edges)
    assert maximum <= 8 and boundary_equal, (file.name, maximum, diff.getbbox())
    results.append({'file': file.name, 'max_channel_delta': maximum, 'boundary_exact': boundary_equal})
assert len(results) == 48, len(results)
print(json.dumps({'pairs': len(results), 'passed': True, 'results': results}, indent=2))
