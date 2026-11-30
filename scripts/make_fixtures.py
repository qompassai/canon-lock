#!/usr/bin/env python3
"""Canon-Lock demo fixtures — synthetic, self-made, no third-party art.

Draws one fictional character ("Fixture Faye") three times with PIL
shapes: a canonical reference, an on-model candidate (same bible
traits, slightly different framing), and a deliberately drifted
candidate planting exactly three drifts:
  1. eye colour teal -> blue
  2. gold star hairpin accessory MISSING
  3. palette altered (hair crimson -> magenta-pink, outfit navy -> purple)
Output: PNGs into app/public/fixtures/.
"""
from PIL import Image, ImageDraw
import math, os, sys

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
W, H = 512, 640

SKIN = (242, 201, 160)
CRIMSON = (193, 39, 45)
TEAL = (14, 124, 123)
NAVY = (31, 51, 80)
GOLD = (227, 179, 65)
CREAM = (245, 239, 226)
WHITE = (250, 250, 250)

BLUE = (36, 86, 200)
MAGENTA = (198, 44, 120)
PURPLE = (92, 52, 130)
PALE_BG = (120, 90, 30)  # off-palette brown; far from every bible colour


def star(draw, cx, cy, r, color):
    pts = []
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rad = r if i % 2 == 0 else r * 0.45
        pts.append((cx + rad * math.cos(ang), cy + rad * math.sin(ang)))
    draw.polygon(pts, fill=color)


def portrait(path, *, bg, hair, eyes, outfit, hairpin, dx=0, scale=1.0):
    img = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(img)
    cx = W // 2 + dx
    # outfit / torso
    d.polygon([(cx - 150 * scale, H), (cx - 105 * scale, 470 * scale),
               (cx + 105 * scale, 470 * scale), (cx + 150 * scale, H)], fill=outfit)
    # white collar
    d.polygon([(cx - 52 * scale, 472 * scale), (cx + 52 * scale, 472 * scale),
               (cx, 540 * scale)], fill=WHITE)
    # hair mass behind head
    d.ellipse([cx - 130 * scale, 70 * scale, cx + 130 * scale, 470 * scale], fill=hair)
    # face
    d.ellipse([cx - 92 * scale, 120 * scale, cx + 92 * scale, 380 * scale], fill=SKIN)
    # hair fringe over forehead
    d.pieslice([cx - 95 * scale, 95 * scale, cx + 95 * scale, 300 * scale],
               start=180, end=360, fill=hair)
    # eyes (large, unmistakable)
    for ex in (-42, 42):
        d.ellipse([cx + (ex - 17) * scale, 238 * scale,
                   cx + (ex + 17) * scale, 292 * scale], fill=eyes)
        d.ellipse([cx + (ex - 5) * scale, 248 * scale,
                   cx + (ex + 5) * scale, 262 * scale], fill=WHITE)
    # brows + mouth
    for ex in (-42, 42):
        d.arc([cx + (ex - 20) * scale, 205 * scale, cx + (ex + 20) * scale, 232 * scale],
              start=200, end=340, fill=(90, 60, 40), width=4)
    d.arc([cx - 22 * scale, 300 * scale, cx + 22 * scale, 345 * scale],
          start=15, end=165, fill=(150, 70, 60), width=4)
    # signature accessory: gold star hairpin on the left hair mass
    if hairpin:
        star(d, cx - 108 * scale, 170 * scale, 26 * scale, GOLD)
    img.save(path)
    print("wrote", path)


portrait(os.path.join(OUT, "faye-reference.png"),
         bg=CREAM, hair=CRIMSON, eyes=TEAL, outfit=NAVY, hairpin=True)
portrait(os.path.join(OUT, "faye-onmodel.png"),
         bg=CREAM, hair=CRIMSON, eyes=TEAL, outfit=NAVY, hairpin=True,
         dx=14, scale=1.0)
portrait(os.path.join(OUT, "faye-drifted.png"),
         bg=PALE_BG, hair=MAGENTA, eyes=BLUE, outfit=PURPLE, hairpin=False,
         dx=-10, scale=1.0)
