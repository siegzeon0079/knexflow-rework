#!/usr/bin/env python3
"""Generate crisp SVG, PNG, and animated GIF assets for the official K'NEX Flow Lion Mascot."""

from pathlib import Path
from knexflow_library.image import (
    generate_lion_mascot_frame,
    generate_lion_mascot_animation,
    decode_bitmap_frame,
)
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ASSETS_DIR = ROOT / "docs" / "assets"
ASSETS_DIR.mkdir(parents=True, exist_ok=True)

frame = generate_lion_mascot_frame(roaring=False, step=0, steps=16)
grid = decode_bitmap_frame(frame)

scale = 4
lcd_x0 = 16
lcd_y0 = 38
width = 128 * scale + lcd_x0 * 2
height = 64 * scale + lcd_y0 + 16
lcd_w = 128 * scale
lcd_h = 64 * scale

# 1. Generate SVG
rects = []
for y in range(64):
    in_run = False
    start_x = 0
    for x in range(128):
        if grid[y][x]:
            if not in_run:
                in_run = True
                start_x = x
        else:
            if in_run:
                w = x - start_x
                rects.append(
                    f'<rect x="{lcd_x0 + start_x * scale}" y="{lcd_y0 + y * scale}" '
                    f'width="{w * scale - 1}" height="{scale - 1}" rx="1" fill="#34d399"/>'
                )
                in_run = False
    if in_run:
        w = 128 - start_x
        rects.append(
            f'<rect x="{lcd_x0 + start_x * scale}" y="{lcd_y0 + y * scale}" '
            f'width="{w * scale - 1}" height="{scale - 1}" rx="1" fill="#34d399"/>'
        )

rects_str = "\n    ".join(rects)

svg_lines = [
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="100%" '
    'style="max-width: 580px; display: block; margin: 1em auto; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">',
    '  <defs>',
    '    <filter id="glow" x="-10%" y="-10%" width="120%" height="120%">',
    '      <feDropShadow dx="0" dy="0" stdDeviation="1.2" flood-color="#34d399" flood-opacity="0.35"/>',
    '    </filter>',
    '  </defs>',
    f'  <rect x="2" y="2" width="{width - 4}" height="{height - 4}" rx="10" fill="#0f172a" stroke="#334155" stroke-width="2"/>',
    f'  <text x="{width // 2}" y="20" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="bold" letter-spacing="1">K\'NEX FLOW OFFICIAL FELINE MASCOT: THE LION 🦁</text>',
    f'  <text x="{width // 2}" y="32" text-anchor="middle" fill="#94a3b8" font-size="9" letter-spacing="0.5">Pride of STEM Robotics &amp; Creative Engineering • 128×64 Graphic LCD Matrix</text>',
    f'  <rect x="{lcd_x0 - 2}" y="{lcd_y0 - 2}" width="{lcd_w + 4}" height="{lcd_h + 4}" rx="4" fill="#022c22" stroke="#059669" stroke-width="1.5"/>',
    '  <g filter="url(#glow)">',
    f'    {rects_str}',
    '  </g>',
    '</svg>',
]

svg_path = ASSETS_DIR / "knexflow_lion_mascot.svg"
svg_path.write_text("\n".join(svg_lines), encoding="utf-8")
print(f"Generated {svg_path} ({svg_path.stat().st_size} bytes)")

# 2. Generate PNG
png_img = Image.new("RGB", (width, height), (15, 23, 42))
draw = ImageDraw.Draw(png_img)
draw.rounded_rectangle([2, 2, width - 3, height - 3], radius=10, outline=(51, 65, 85), width=2)
draw.text((width // 2 - 145, 10), "K'NEX FLOW OFFICIAL FELINE MASCOT: THE LION", fill=(248, 250, 252))
draw.text((width // 2 - 175, 23), "Pride of STEM Robotics & Creative Engineering • 128x64 Graphic LCD Matrix", fill=(148, 163, 184))
draw.rounded_rectangle([lcd_x0 - 2, lcd_y0 - 2, lcd_x0 + lcd_w + 1, lcd_y0 + lcd_h + 1], radius=4, fill=(2, 44, 34), outline=(5, 150, 105), width=1)

for y in range(64):
    for x in range(128):
        px = lcd_x0 + x * scale
        py = lcd_y0 + y * scale
        if grid[y][x]:
            draw.rectangle([px, py, px + scale - 1, py + scale - 1], fill=(52, 211, 153))
        else:
            draw.rectangle([px, py, px + scale - 1, py + scale - 1], fill=(4, 52, 42))

png_path = ASSETS_DIR / "knexflow_lion_mascot.png"
png_img.save(png_path)
print(f"Generated {png_path} ({png_path.stat().st_size} bytes)")

# 3. Generate Animated GIF
frames = generate_lion_mascot_animation(16)
pil_frames = []
for f_bytes in frames:
    f_grid = decode_bitmap_frame(f_bytes)
    f_img = Image.new("P", (width, height))
    # Create an RGB image first then quantize for high quality palette
    rgb = Image.new("RGB", (width, height), (15, 23, 42))
    f_draw = ImageDraw.Draw(rgb)
    f_draw.rounded_rectangle([2, 2, width - 3, height - 3], radius=10, outline=(51, 65, 85), width=2)
    f_draw.text((width // 2 - 145, 10), "K'NEX FLOW OFFICIAL FELINE MASCOT: THE LION", fill=(248, 250, 252))
    f_draw.text((width // 2 - 175, 23), "Pride of STEM Robotics & Creative Engineering • 128x64 Graphic LCD Matrix", fill=(148, 163, 184))
    f_draw.rounded_rectangle([lcd_x0 - 2, lcd_y0 - 2, lcd_x0 + lcd_w + 1, lcd_y0 + lcd_h + 1], radius=4, fill=(2, 44, 34), outline=(5, 150, 105), width=1)

    for y in range(64):
        for x in range(128):
            px = lcd_x0 + x * scale
            py = lcd_y0 + y * scale
            if f_grid[y][x]:
                f_draw.rectangle([px, py, px + scale - 1, py + scale - 1], fill=(52, 211, 153))
            else:
                f_draw.rectangle([px, py, px + scale - 1, py + scale - 1], fill=(4, 52, 42))
    
    pil_frames.append(rgb.quantize(colors=32))

gif_path = ASSETS_DIR / "knexflow_lion_mascot.gif"
pil_frames[0].save(
    gif_path,
    save_all=True,
    append_images=pil_frames[1:],
    duration=130,
    loop=0,
    optimize=True,
)
print(f"Generated {gif_path} ({gif_path.stat().st_size} bytes)")
