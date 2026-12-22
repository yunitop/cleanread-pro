#!/usr/bin/env python3
"""Generate CleanRead Pro icons (16/32/48/128 PNG) with Pillow.

Usage: python3 scripts/make_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

S = 1024
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "icons")
STORE_DIR = os.path.join(ROOT, "store")

C1 = (11, 95, 89)      # deep teal
C2 = (15, 118, 110)    # teal
C3 = (45, 212, 191)    # mint


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_canvas(size):
    img = Image.new("RGBA", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            if t < 0.55:
                c = lerp(C1, C2, t / 0.55)
            else:
                c = lerp(C2, C3, (t - 0.55) / 0.45)
            px[x, y] = c + (255,)
    hl = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(hl)
    d.ellipse([-size * 0.25, -size * 0.35, size * 0.55, size * 0.45], fill=(255, 255, 255, 60))
    hl = hl.filter(ImageFilter.GaussianBlur(size * 0.09))
    img = Image.alpha_composite(img, hl)
    return img


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def build_icon():
    size = S
    base = gradient_canvas(size)
    mask = rounded_mask(size, int(size * 0.23))
    base.putalpha(mask)

    # page shadow
    card = [int(size * 0.215), int(size * 0.16), int(size * 0.785), int(size * 0.84)]
    sh = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sh)
    ds.rounded_rectangle([card[0], card[1] + int(size * 0.03), card[2], card[3] + int(size * 0.03)],
                         radius=int(size * 0.075), fill=(6, 44, 41, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(size * 0.035))
    base = Image.alpha_composite(base, Image.composite(sh, Image.new("RGBA", (size, size), (0, 0, 0, 0)), mask))

    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # white page
    d.rounded_rectangle(card, radius=int(size * 0.075), fill=(255, 255, 255, 252))

    # title line (deep teal)
    d.rounded_rectangle([int(size * 0.29), int(size * 0.265), int(size * 0.66), int(size * 0.325)],
                        radius=int(size * 0.028), fill=(15, 118, 110, 255))

    # highlighted reading line (soft mint band + ink line)
    d.rounded_rectangle([int(size * 0.275), int(size * 0.405), int(size * 0.725), int(size * 0.475)],
                        radius=int(size * 0.022), fill=(204, 251, 241, 255))
    d.rounded_rectangle([int(size * 0.30), int(size * 0.428), int(size * 0.70), int(size * 0.453)],
                        radius=int(size * 0.012), fill=(15, 118, 110, 255))

    # body lines
    ink = (148, 163, 184, 255)
    soft = (196, 206, 218, 255)
    ys = [0.53, 0.605, 0.68, 0.755]
    widths = [0.69, 0.60, 0.66, 0.44]
    for y, w in zip(ys, widths):
        d.rounded_rectangle([int(size * 0.30), int(size * y), int(size * (0.30 + w * 0.6)), int(size * (y + 0.032))],
                            radius=int(size * 0.016), fill=soft if w < 0.5 else ink)

    # bookmark ribbon at top-right of the page
    rx0, rx1 = int(size * 0.655), int(size * 0.735)
    ry0, ry1 = int(size * 0.125), int(size * 0.30)
    d.rectangle([rx0, ry0, rx1, ry1], fill=(11, 95, 89, 255))
    d.polygon([(rx0, ry1), (rx1, ry1), ((rx0 + rx1) // 2, ry1 + int(size * 0.055))], fill=(11, 95, 89, 255))

    out = Image.alpha_composite(base, layer)
    out.putalpha(mask)
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(STORE_DIR, exist_ok=True)
    icon = build_icon()
    for s in (128, 48, 32, 16):
        res = icon.resize((s, s), Image.LANCZOS)
        path = os.path.join(OUT_DIR, f"icon{s}.png")
        res.save(path, "PNG", optimize=True)
        print("wrote", path, os.path.getsize(path), "bytes")
    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT_DIR, "icon512-preview.png"), "PNG", optimize=True)
    icon.resize((512, 512), Image.LANCZOS).save(os.path.join(STORE_DIR, "icon-512.png"), "PNG", optimize=True)
    icon.resize((128, 128), Image.LANCZOS).save(os.path.join(STORE_DIR, "icon-128.png"), "PNG", optimize=True)


if __name__ == "__main__":
    main()
