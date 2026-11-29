"""Built-in palettes. Hex lists only (colour values are facts, not creative work)."""

PRESETS = {
    # Nintendo Game Boy (DMG) four greens, the common emulator set
    "gameboy": ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
    # PICO-8 fantasy console, 16 colours
    "pico8": ["#000000", "#1d2b53", "#7e2553", "#008751", "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
              "#ff004d", "#ffa300", "#ffec27", "#00e436", "#29adff", "#83769c", "#ff77a8", "#ffccaa"],
    # IBM CGA palette 1 high intensity
    "cga": ["#000000", "#55ffff", "#ff55ff", "#ffffff"],
    # Commodore 64 (Pepto)
    "c64": ["#000000", "#ffffff", "#68372b", "#70a4b2", "#6f3d86", "#588d43", "#352879", "#b8c76f",
            "#6f4f25", "#433900", "#9a6759", "#444444", "#6c6c6c", "#9ad284", "#6c5eb5", "#959595"],
    # Sweetie 16 by GrafxKid (CC0)
    "sweetie16": ["#1a1c2c", "#5d275d", "#b13e53", "#ef7d57", "#ffcd75", "#a7f070", "#38b764", "#257179",
                  "#29366f", "#3b5dc9", "#41a6f6", "#73eff7", "#f4f4f4", "#94b0c2", "#566c86", "#333c57"],
}


def hex_to_rgb(h):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError("bad hex colour: %r" % h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgb_to_hex(c):
    return "#%02x%02x%02x" % tuple(int(v) for v in c)
