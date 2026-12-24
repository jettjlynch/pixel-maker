"""Public image conversion API."""

from .core import Result, pixelate, load
from .svg import to_svg

__all__ = ["Result", "pixelate", "load", "to_svg"]
__version__ = "0.3.0"
