"""Pixel grid and palette with exact RGBA and PNG conversion."""

from dataclasses import dataclass
import numpy as np
from PIL import Image


@dataclass
class Result:
    idx: np.ndarray  # (H,W) int32, index into palette, -1 = transparent
    palette: np.ndarray  # (K,3) uint8

    @property
    def size(self):
        return self.idx.shape[1], self.idx.shape[0]

    def to_rgba(self):
        out = np.zeros(self.idx.shape + (4,), dtype=np.uint8)
        m = self.idx >= 0
        out[m, :3] = self.palette[self.idx[m]]
        out[m, 3] = 255
        return out

    def to_image(self, scale=1):
        """Integer upscale, nearest-neighbour by repetition: no resampling code path exists."""
        rgba = self.to_rgba()
        if scale > 1:
            rgba = np.repeat(np.repeat(rgba, scale, axis=0), scale, axis=1)
        if (self.idx < 0).any():
            return Image.fromarray(rgba, "RGBA")
        return Image.fromarray(rgba[..., :3], "RGB")
