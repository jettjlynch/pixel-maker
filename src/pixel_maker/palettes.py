"""Built-in palettes. Hex lists only (colour values are facts, not creative work)."""

PRESETS = {
    # Our own hand-picked ramps (no third-party source). All ramps run dark to light so photos keep their shape.
    "mint": [
        "#07110d",
        "#0f2a21",
        "#175040",
        "#23806a",
        "#3fb995",
        "#6df0b8",
        "#b4f8d8",
        "#effff7",
    ],
    "sunset": [
        "#14082a",
        "#2e1050",
        "#5a1a63",
        "#8c2563",
        "#c23a5a",
        "#e8584a",
        "#f67c3c",
        "#fba447",
        "#fdca6a",
        "#ffe8a3",
        "#fff6dc",
    ],
    "vaporwave": [
        "#0a0526",
        "#1d1259",
        "#43237f",
        "#6d2fa3",
        "#a53fc4",
        "#e052c7",
        "#ff71ce",
        "#ff9ee0",
        "#01cdfe",
        "#7af0ff",
        "#05ffa1",
        "#fffb96",
        "#f6efff",
    ],
    "sepia": [
        "#110b07",
        "#26190f",
        "#41291a",
        "#5f3f27",
        "#80583a",
        "#a1754f",
        "#c29a6e",
        "#dbbb91",
        "#eed6b0",
        "#f8ebd2",
    ],
    "mustang": [
        "#08080a",
        "#1c0609",
        "#3d0b13",
        "#6e101d",
        "#a5162b",
        "#d72638",
        "#f2514c",
        "#ff9a8c",
        "#ffd9d1",
        "#fff4f1",
    ],
    "ocean": [
        "#020d18",
        "#04223a",
        "#073c5e",
        "#0a5b83",
        "#1080a3",
        "#20a6b8",
        "#4cc9c6",
        "#8de3d8",
        "#c6f3e8",
        "#f0fbf6",
        "#ead9b0",
    ],
    # Nintendo Game Boy (DMG) four greens, the common emulator set
    "gameboy": ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
    # PICO-8 fantasy console, 16 colours
    "pico8": [
        "#000000",
        "#1d2b53",
        "#7e2553",
        "#008751",
        "#ab5236",
        "#5f574f",
        "#c2c3c7",
        "#fff1e8",
        "#ff004d",
        "#ffa300",
        "#ffec27",
        "#00e436",
        "#29adff",
        "#83769c",
        "#ff77a8",
        "#ffccaa",
    ],
    # IBM CGA palette 1 high intensity
    "cga": ["#000000", "#55ffff", "#ff55ff", "#ffffff"],
    # Commodore 64 (Pepto)
    "c64": [
        "#000000",
        "#ffffff",
        "#68372b",
        "#70a4b2",
        "#6f3d86",
        "#588d43",
        "#352879",
        "#b8c76f",
        "#6f4f25",
        "#433900",
        "#9a6759",
        "#444444",
        "#6c6c6c",
        "#9ad284",
        "#6c5eb5",
        "#959595",
    ],
    # Sweetie 16 by GrafxKid (CC0)
    "sweetie16": [
        "#1a1c2c",
        "#5d275d",
        "#b13e53",
        "#ef7d57",
        "#ffcd75",
        "#a7f070",
        "#38b764",
        "#257179",
        "#29366f",
        "#3b5dc9",
        "#41a6f6",
        "#73eff7",
        "#f4f4f4",
        "#94b0c2",
        "#566c86",
        "#333c57",
    ],
    # Original Film and Night ramps; shared with the offline editor.
    "film": ["#09171b", "#15393f", "#315849", "#874330", "#bb4f35", "#df7842", "#edac68", "#f3cd91", "#f7e5bc", "#fff5dc"],
    "night": ["#080d24", "#101c4c", "#192d7d", "#2445b4", "#3766de", "#588dec", "#81b2f2", "#aed3fa", "#d5ebff", "#f2f9ff"],

}


def hex_to_rgb(h):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError("bad hex colour: %r" % h)
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def rgb_to_hex(c):
    return "#%02x%02x%02x" % tuple(int(v) for v in c)
