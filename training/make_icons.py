#!/usr/bin/env python3
"""Generate the maskable PWA icons from a tiny vector-inspired recipe."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


def gradient(size: int) -> Image.Image:
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    t = np.clip((x * 0.55 + y * 0.75), 0, 1)
    stops = [
        (0.0, np.array([255, 164, 108], dtype=np.float32)),
        (0.5, np.array([255, 111, 145], dtype=np.float32)),
        (1.0, np.array([118, 128, 255], dtype=np.float32)),
    ]
    out = np.zeros((size, size, 3), dtype=np.float32)
    for i in range(len(stops) - 1):
        a, ca = stops[i]
        b, cb = stops[i + 1]
        mask = (t >= a) & (t <= b)
        local = np.clip((t - a) / (b - a), 0, 1)
        for c in range(3):
            out[..., c] = np.where(mask, ca[c] * (1 - local) + cb[c] * local, out[..., c])
    # soft vignette helps the dark waveform read at small sizes
    vignette = 1 - 0.16 * np.clip(((x - 0.5) ** 2 + (y - 0.5) ** 2) * 2.2, 0, 1)
    out *= vignette[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def make_icon(size: int = 1024) -> Image.Image:
    image = gradient(size)
    draw = ImageDraw.Draw(image)
    # central dark rounded square, keeping content inside the maskable safe zone
    side = int(size * 0.62)
    cx = cy = size // 2
    x0 = cx - side // 2
    y0 = cy - side // 2
    draw.rounded_rectangle(
        (x0, y0, x0 + side, y0 + side),
        radius=int(side * 0.28),
        fill=(8, 16, 22, 250),
    )
    # waveform bars
    bars = [(0.22, 0.26), (0.36, 0.48), (0.5, 0.70), (0.64, 0.40), (0.78, 0.22)]
    bar_width = side * 0.095
    radius = bar_width * 0.38
    for xf, hf in bars:
        bx = int(x0 + side * xf - bar_width / 2)
        y1 = int(cy + side * hf * 0.5)
        by0 = int(cy - side * hf * 0.5)
        draw.rounded_rectangle(
            (bx, by0, bx + int(bar_width), y1),
            radius=radius,
            fill=(255, 246, 233, 255),
        )
    # green "live" dot
    dot = size * 0.062
    dx = int(size * 0.78)
    dy = int(size * 0.20)
    draw.ellipse((dx - dot / 2, dy - dot / 2, dx + dot / 2, dy + dot / 2), fill=(127, 220, 153, 255))
    return image


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    out = root / "assets"
    out.mkdir(exist_ok=True)
    master = make_icon(1024)
    master.resize((512, 512), Image.LANCZOS).save(out / "icon-512.png", optimize=True)
    master.resize((192, 192), Image.LANCZOS).save(out / "icon-192.png", optimize=True)
    print("wrote", out / "icon-512.png", out / "icon-192.png")
