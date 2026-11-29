"""sRGB and OKLab colour-space conversions."""

import numpy as np

_M1 = np.array(
    [
        [0.4122214708, 0.5363325363, 0.0514459929],
        [0.2119034982, 0.6806995451, 0.1073969566],
        [0.0883024619, 0.2817188376, 0.6299787005],
    ]
)
_M2 = np.array(
    [
        [0.2104542553, 0.7936177850, -0.0040720468],
        [1.9779984951, -2.4285922050, 0.4505937099],
        [0.0259040371, 0.7827717662, -0.8086757660],
    ]
)
_M1I = np.linalg.inv(_M1)
_M2I = np.linalg.inv(_M2)


def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def rgb_to_oklab(rgb):
    """rgb float 0..1 sRGB, shape (...,3) -> OKLab (...,3)."""
    lms = srgb_to_linear(rgb) @ _M1.T
    return np.cbrt(lms) @ _M2.T


def oklab_to_rgb(lab, clip=True):
    lms = (lab @ _M2I.T) ** 3
    rgb = linear_to_srgb(lms @ _M1I.T)
    return np.clip(rgb, 0, 1) if clip else rgb


def rgb8_to_oklab(rgb8):
    return rgb_to_oklab(np.asarray(rgb8, dtype=np.float64) / 255.0)


def oklab_to_rgb8(lab):
    return np.rint(oklab_to_rgb(lab) * 255.0).astype(np.uint8)
