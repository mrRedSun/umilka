"""Subsets the fonts for the prototypes. A subset is a modified version under the OFL, and some of
these fonts reserve their names, so every subset gets a neutral internal name."""
import os, sys
from fontTools.ttLib import TTFont
from io import BytesIO
from fontTools.varLib import instancer
from fontTools import subset

RAW = "fonts/raw/"
TEXT = "".join(map(chr, range(0x20, 0x7F))) + "·…×→←↑↓↵⇧⌃⌘✓✗▸▾■●–’“”≥░█▌ "
MONA = RAW + "monasans/fonts/variable/"
SPACE = RAW + "monaspace/Variable Fonts/Monaspace {0}/Monaspace {0} Var.ttf"
JOBS = {
    "a-sans": (RAW + "InstrumentSans.ttf", {}, ["kern", "tnum", "mark"]),
    "a-mono": (RAW + "jbm/fonts/variable/JetBrainsMono[wght].ttf", {"wght": (400, 700)}, ["zero"]),
    "b-code": (SPACE.format("Neon"), {"wght": (400, 700), "wdth": 100, "slnt": 0}, ["calt"]),
    "b-text": (SPACE.format("Argon"), {"wght": (400, 700), "wdth": 100, "slnt": 0}, ["calt"]),
    "b-head": (SPACE.format("Xenon"), {"wght": (300, 700), "wdth": 100, "slnt": 0}, ["calt"]),
    "b-hand": (SPACE.format("Radon"), {"wght": 400, "wdth": 100, "slnt": 0}, ["calt"]),
    "c-sans": (MONA + "MonaSansVF[wdth,wght,opsz,ital].ttf", {"wdth": (75, 125), "wght": (400, 900), "opsz": 30, "ital": 0}, ["kern", "tnum", "mark"]),
    "c-mono": (MONA + "MonaSansMonoVF[wght].ttf", {"wght": (400, 700)}, []),
    "c-grid": (RAW + "Handjet.ttf", {"wght": (400, 800), "ELGR": 1, "ELSH": 3}, ["kern"]),
}
only = sys.argv[1:]
for name, (path, axes, features) in JOBS.items():
    if only and name not in only:
        continue
    font = TTFont(path)
    if "MATH" in font:
        del font["MATH"]
    options = subset.Options(layout_features=features, hinting=False, name_IDs=["*"], notdef_outline=True)
    cut = subset.Subsetter(options)
    cut.populate(text=TEXT)
    cut.subset(font)
    again = BytesIO()
    font.save(again)
    font = TTFont(again)
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    keep = {0, 13, 14}
    font["name"].names = [n for n in font["name"].names if n.nameID in keep]
    for i, value in {1: f"umk {name}", 2: "Regular", 4: f"umk {name}", 6: f"umk-{name}"}.items():
        font["name"].setName(value, i, 3, 1, 0x409)
    font.flavor = "woff2"
    out = f"fonts/{name}.woff2"
    font.save(out)
    print(out, os.path.getsize(out))
