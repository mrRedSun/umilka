"""Makes the fonts in apps/web/src/fonts from the official releases of Mona Sans and Handjet.

Run it only to change what the subsets hold or to take a new release; the results are committed.

    python3 -m venv <scratch>/venv
    <scratch>/venv/bin/pip install fonttools==4.63.0 brotli==1.2.0
    <scratch>/venv/bin/python -I tools/fonts/subset.py <scratch>/downloads

It downloads what the directory does not have yet and refuses a file with another checksum.
A subset is a modified version under the OFL, and Mona Sans reserves the name "Mona", so every
subset gets a neutral name inside. The copyright and the licence stay in the files.
"""

import hashlib
import sys
import urllib.request
import zipfile
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = Path(__file__).resolve().parents[2] / "apps/web/src/fonts"

SOURCES = {
    "mona-sans.zip": (
        "https://github.com/github/mona-sans/releases/download/v2.0.27/mona-sans-variable-v2.0.27.zip",
        "a95127550b2957ff84cd636d4532b227ddc33d3485082437fa27816ef1d066ec",
    ),
    "handjet.ttf": (
        "https://raw.githubusercontent.com/rosettatype/handjet/75960e1d7b60a20820d49b8ac34af220b3102574"
        "/fonts/Handjet%5BELGR,ELSH,wght%5D.ttf",
        "746fbad35b1ee354ef756484298cdf406d7faf3e217684d1bfd945e603d5c3f8",
    ),
}
SANS = "fonts/variable/MonaSansVF[wdth,wght,opsz,ital].ttf"
MONO = "fonts/variable/MonaSansMonoVF[wght].ttf"

# What every page needs. fonts.css names the same ranges.
CORE = [
    *range(0x20, 0x7F),
    *range(0xA0, 0x100),
    *(0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026),
    *(0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265),
]
# Names and words in other Latin alphabets. Loaded only by a page that has one.
MORE = [*range(0x100, 0x180), *range(0x1E80, 0x1E86), 0x1E9E, 0x20AC, 0x2122]
DIGITS = [ord(character) for character in "0123456789"]

TEXT = ["kern", "mark", "tnum"]
JOBS = {
    "sans": (SANS, CORE, {"wdth": (100, 125), "wght": (400, 900), "opsz": 30, "ital": 0}, TEXT),
    "sans-more": (SANS, MORE, {"wdth": (100, 125), "wght": (400, 900), "opsz": 30, "ital": 0}, TEXT),
    "sans-italic": (SANS, CORE, {"wdth": 100, "wght": (400, 700), "opsz": 30, "ital": 1}, TEXT),
    "mono": (MONO, CORE, {"wght": (400, 700)}, ["mark"]),
    "mono-more": (MONO, MORE, {"wght": (400, 700)}, ["mark"]),
    "digits": ("handjet.ttf", DIGITS, {"wght": (400, 800), "ELGR": 1, "ELSH": 3}, []),
}


def fetch(directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    for name, (url, checksum) in SOURCES.items():
        file = directory / name
        if not file.exists():
            with urllib.request.urlopen(url, timeout=60) as answer:
                file.write_bytes(answer.read())
        found = hashlib.sha256(file.read_bytes()).hexdigest()
        if found != checksum:
            sys.exit(f"{file}: sha256 is {found}, not {checksum}")


def read(directory: Path, path: str) -> TTFont:
    if path in SOURCES:
        return TTFont(directory / path, recalcTimestamp=False)
    with zipfile.ZipFile(directory / "mona-sans.zip") as archive:
        return TTFont(BytesIO(archive.read(path)), recalcTimestamp=False)


def make(directory: Path, name: str) -> None:
    path, characters, axes, features = JOBS[name]
    font = read(directory, path)
    if "MATH" in font:
        del font["MATH"]
    cutter = subset.Subsetter(
        subset.Options(layout_features=features, hinting=False, name_IDs=["*"], notdef_outline=True)
    )
    cutter.populate(unicodes=characters)
    cutter.subset(font)
    # The instancer wants the tables as they are after a save.
    cut = BytesIO()
    font.save(cut)
    font = instancer.instantiateVariableFont(TTFont(cut, recalcTimestamp=False), axes)
    # It names styles with entries of the name table that go below. Firefox then drops it, and says so.
    if "STAT" in font:
        del font["STAT"]
    # Copyright, licence and its address stay.
    font["name"].names = [record for record in font["name"].names if record.nameID in (0, 13, 14)]
    for number, value in {1: f"App {name}", 2: "Regular", 4: f"App {name}", 6: f"App-{name}"}.items():
        font["name"].setName(value, number, 3, 1, 0x409)
    font.flavor = "woff2"
    file = OUT / f"{name}.woff2"
    font.save(file)
    missing = [f"U+{character:04X}" for character in characters if character not in font.getBestCmap()]
    print(f"{file.name}: {file.stat().st_size} bytes", f"without {' '.join(missing)}" if missing else "")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: subset.py <directory for the downloads>")
    downloads = Path(sys.argv[1])
    fetch(downloads)
    OUT.mkdir(parents=True, exist_ok=True)
    for job in JOBS:
        make(downloads, job)
