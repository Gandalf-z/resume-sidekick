"""Build the compressed TrueType assets from the bundled static web fonts.

Run with Python, fonttools and brotli. The web app needs no Python at runtime.
"""
from gzip import compress
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont

for path in Path(__file__).resolve().parent.glob("resume-*.woff2"):
    with TTFont(path) as font:
        bold = font["OS/2"].usWeightClass >= 700
        # Some consumers infer weight from these flags instead of usWeightClass.
        font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~(32 | 64) | (32 if bold else 64)
        font["head"].macStyle = font["head"].macStyle & ~1 | int(bold)
        font.flavor = None
        buffer = BytesIO()
        font.save(buffer)
        path.with_suffix(".ttf.gz").write_bytes(compress(buffer.getvalue(), compresslevel=9, mtime=0))
