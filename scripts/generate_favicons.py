#!/usr/bin/env python3
"""Generate İyilik Hamlesi favicon images from the existing official logo.

Requires Pillow. Preserves the logo; crops only the three-card symbol.
Run: python scripts/generate_favicons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import re

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "online" / "public"
VERSION = "20261026a"

def main():
    source = Image.open(PUBLIC / "logo.png").convert("RGB")
    if source.size != (1536, 1024):
        raise ValueError(f"Logo image size changed: {source.size}; review icon crop")

    symbol = source.crop((108, 307, 502, 701)).convert("RGBA")
    size = 1024
    artwork = symbol.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((-150, -100, size + 150, size + 100), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(100))
    canvas = Image.new("RGBA", (size, size), (248, 247, 241, 255))
    canvas.paste(artwork, (0, 0), mask)

    for name, px in (
        ("favicon-32x32.png", 32),
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ):
        canvas.resize((px, px), Image.Resampling.LANCZOS).convert("RGB").save(
            PUBLIC / name, optimize=True
        )
    canvas.save(PUBLIC / "favicon.ico", format="ICO",
                sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

    icon_tags = (
        f'<link rel="icon" href="/favicon.ico?v={VERSION}" sizes="any">\n'
        f'<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v={VERSION}">\n'
        f'<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png?v={VERSION}">\n'
        f'<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v={VERSION}">\n'
    )
    for page in ("index.html", "account.html", "legal.html"):
        path = PUBLIC / page
        text = path.read_text(encoding="utf-8")
        # Repeatable, replacing prior icon block if run again.
        text = re.sub(r'<link rel="(?:icon|apple-touch-icon)"[^>]*>\s*', "", text)
        match = re.search(r"</title>", text)
        if not match:
            raise ValueError(f"Missing document title in {page}")
        text = text[:match.end()] + "\n" + icon_tags + text[match.end():]
        path.write_text(text, encoding="utf-8")

    # Validate file formats and sizes, including multi-resolution ICO.
    for name, px in (("favicon-32x32.png", 32), ("apple-touch-icon.png", 180),
                     ("icon-192.png", 192), ("icon-512.png", 512)):
        with Image.open(PUBLIC / name) as image:
            image.verify()
        with Image.open(PUBLIC / name) as image:
            assert image.size == (px, px)
    with Image.open(PUBLIC / "favicon.ico") as ico:
        assert {(16,16),(32,32),(48,48),(64,64)} <= ico.ico.sizes()
    print("Favicon assets and page links prepared")

if __name__ == "__main__":
    main()
