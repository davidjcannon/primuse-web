# SPDX-License-Identifier: AGPL-3.0-only
# Original Primuse Web mark, not an upstream app icon.
# Run with Pillow installed from the web directory.
from pathlib import Path
from PIL import Image, ImageDraw
import math

out = Path("public/icons")
out.mkdir(parents=True, exist_ok=True)
for size in (192, 512):
    scale = 4
    n = size * scale
    image = Image.new("RGB", (n, n), "#151c22")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((int(n*.19), int(n*.19), int(n*.81), int(n*.81)),
                           radius=int(n*.16), fill="#a9e5be")
    for y in (.40, .50, .60):
        points = [(round(n*(.34+.32*i/60)), round(n*(y-.032*math.sin(i/60*2*math.pi)))) for i in range(61)]
        width = round(n*.026)
        draw.line(points, fill="#172b23", width=width, joint="curve")
        for x, yy in (points[0], points[-1]):
            draw.ellipse((x-width//2, yy-width//2, x+width//2, yy+width//2), fill="#172b23")
    image.resize((size,size), Image.Resampling.LANCZOS).save(out / f"app-{size}.png", optimize=True)
