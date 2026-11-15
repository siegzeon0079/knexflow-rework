"""128x64 monochrome LCD graphics and animation utilities for K'NEX Control Box.

The physical K'NEX Control Box features a 128x64 monochrome graphic LCD.
The controller flash reserves a 32 KB partition (imageArea) for up to 32
distinct 1,024-byte bitmap frames (selectors 0x00..0x1F).

Native Hardware Layout:
- 128 columns wide x 64 rows high.
- Arranged in 8 horizontal page bands of 8 vertical rows each:
  Band 0: rows 0..7
  Band 1: rows 8..15
  ...
  Band 7: rows 56..63
- Within each band, 128 column bytes are stored left-to-right (x = 0..127).
- In each column byte:
  Bit 7 is the top row of the band (row = band * 8 + 0).
  Bit 0 is the bottom row of the band (row = band * 8 + 7).
- 1 = dark pixel (visible on green LCD), 0 = light background.
"""

from __future__ import annotations

import functools
import math
from pathlib import Path
from typing import Any, Sequence

FRAME_WIDTH = 128
FRAME_HEIGHT = 64
FRAME_BYTES = 1024  # 128 * 64 // 8
MAX_FRAMES = 32
IMAGE_AREA_CAPACITY = 32768  # 32 * 1024


ROBOT_EYE_EXPRESSIONS: dict[str, int] = {
    "neutral": 0,
    "center": 0,
    "left": 1,
    "glance_left": 1,
    "right": 3,
    "glance_right": 3,
    "blink_down": 5,
    "blink": 6,
    "closed": 6,
    "blink_up": 7,
    "happy": 9,
    "smile": 9,
    "squint": 9,
    "alert": 11,
    "surprise": 11,
    "shock": 11,
    "wink": 12,
    "sleepy": 13,
}

DASHBOARD_SCREENS: dict[str, int] = {
    "system": 0,
    "diag": 0,
    "diagnostics": 0,
    "radar": 1,
    "distance": 1,
    "motors": 2,
    "actuators": 2,
    "mascot": 3,
    "lion": 3,
}

NAMED_IMAGE_PRESETS: dict[str, int] = {
    **ROBOT_EYE_EXPRESSIONS,
    **DASHBOARD_SCREENS,
}


def create_blank_grid(color: int = 0) -> list[list[int]]:
    """Create a 128x64 pixel grid initialized to color (0=background, 1=pixel on)."""
    val = 1 if color else 0
    return [[val for _ in range(FRAME_WIDTH)] for _ in range(FRAME_HEIGHT)]


def encode_bitmap_frame(pixels: Sequence[Sequence[int]]) -> bytes:
    """Encode a 128x64 grid of binary pixels into the controller's native 1,024-byte layout."""
    if len(pixels) != FRAME_HEIGHT:
        raise ValueError(f"Pixel grid must have exactly {FRAME_HEIGHT} rows, got {len(pixels)}.")

    out = bytearray(FRAME_BYTES)
    for band in range(8):
        band_y = band * 8
        band_offset = band * FRAME_WIDTH
        for x in range(FRAME_WIDTH):
            byte_val = 0
            for bit in range(8):
                y = band_y + bit
                row = pixels[y]
                if len(row) != FRAME_WIDTH:
                    raise ValueError(f"Row {y} must have exactly {FRAME_WIDTH} columns, got {len(row)}.")
                if row[x]:
                    byte_val |= 1 << (7 - bit)
            out[band_offset + x] = byte_val
    return bytes(out)


def decode_bitmap_frame(frame_bytes: bytes) -> list[list[int]]:
    """Decode a 1,024-byte native controller frame into a 128x64 binary pixel grid."""
    if len(frame_bytes) != FRAME_BYTES:
        raise ValueError(f"Frame bytes must be exactly {FRAME_BYTES} bytes, got {len(frame_bytes)}.")

    grid = [[0 for _ in range(FRAME_WIDTH)] for _ in range(FRAME_HEIGHT)]
    for band in range(8):
        band_y = band * 8
        band_offset = band * FRAME_WIDTH
        for x in range(FRAME_WIDTH):
            byte_val = frame_bytes[band_offset + x]
            for bit in range(8):
                if byte_val & (1 << (7 - bit)):
                    grid[band_y + bit][x] = 1
    return grid


def build_image_area(frames: Sequence[bytes | bytearray]) -> tuple[bytes, int]:
    """Assemble up to 32 bitmap frames into the 32 KB imageArea partition.

    Returns:
        tuple[bytes, int]: (32768-byte padded imageArea, total_usable_image_length)
    """
    if len(frames) > MAX_FRAMES:
        raise ValueError(f"Maximum supported frames is {MAX_FRAMES}, got {len(frames)}.")

    area = bytearray(IMAGE_AREA_CAPACITY)
    for idx, frame in enumerate(frames):
        if len(frame) != FRAME_BYTES:
            raise ValueError(f"Frame {idx} must be exactly {FRAME_BYTES} bytes, got {len(frame)}.")
        offset = idx * FRAME_BYTES
        area[offset : offset + FRAME_BYTES] = frame

    usable_length = len(frames) * FRAME_BYTES
    return bytes(area), usable_length


def frame_to_ascii(
    frame_bytes: bytes,
    scale_x: int = 2,
    invert: bool = False,
    border: bool = True,
) -> str:
    """Render a 1,024-byte bitmap frame into a compact terminal preview.

    Uses Unicode upper/lower half-blocks ('▀', '▄', '█', ' ') so each character
    represents 2 vertical pixels.
    """
    grid = decode_bitmap_frame(frame_bytes)
    lines: list[str] = []

    # Target width after horizontal downsampling
    cols = FRAME_WIDTH // max(1, scale_x)

    if border:
        lines.append("┌" + "─" * cols + "┐")

    for y in range(0, FRAME_HEIGHT, 2):
        row_str = []
        for col_idx in range(cols):
            x = col_idx * scale_x
            # Sample pixels
            top = grid[y][x]
            bot = grid[y + 1][x] if y + 1 < FRAME_HEIGHT else 0

            if invert:
                top = 0 if top else 1
                bot = 0 if bot else 1

            if top and bot:
                char = "█"
            elif top and not bot:
                char = "▀"
            elif not top and bot:
                char = "▄"
            else:
                char = " "
            row_str.append(char)

        line_body = "".join(row_str)
        if border:
            lines.append("│" + line_body + "│")
        else:
            lines.append(line_body)

    if border:
        lines.append("└" + "─" * cols + "┘")

    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Drawing Primitives (Pure Python, Zero External Dependencies)
# ---------------------------------------------------------------------------

def draw_rectangle(
    grid: list[list[int]],
    x: int,
    y: int,
    w: int,
    h: int,
    fill: bool = False,
    color: int = 1,
) -> None:
    """Draw a rectangle on the pixel grid."""
    x0 = max(0, min(FRAME_WIDTH - 1, x))
    y0 = max(0, min(FRAME_HEIGHT - 1, y))
    x1 = max(0, min(FRAME_WIDTH, x + w))
    y1 = max(0, min(FRAME_HEIGHT, y + h))

    for cy in range(y0, y1):
        for cx in range(x0, x1):
            if fill or cy in (y0, y1 - 1) or cx in (x0, x1 - 1):
                grid[cy][cx] = color


def draw_circle(
    grid: list[list[int]],
    cx: int,
    cy: int,
    radius: int,
    fill: bool = False,
    color: int = 1,
) -> None:
    """Draw a circle centered at (cx, cy) with given radius."""
    r_sq = radius * radius
    y_min = max(0, cy - radius)
    y_max = min(FRAME_HEIGHT - 1, cy + radius)
    x_min = max(0, cx - radius)
    x_max = min(FRAME_WIDTH - 1, cx + radius)

    for y in range(y_min, y_max + 1):
        for x in range(x_min, x_max + 1):
            dist_sq = (x - cx) ** 2 + (y - cy) ** 2
            if fill:
                if dist_sq <= r_sq:
                    grid[y][x] = color
            else:
                if abs(dist_sq - r_sq) <= radius * 1.5:
                    grid[y][x] = color


def draw_line(
    grid: list[list[int]],
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    color: int = 1,
) -> None:
    """Draw a line using Bresenham's algorithm."""
    dx = abs(x1 - x0)
    dy = -abs(y1 - y0)
    sx = 1 if x0 < x1 else -1
    sy = 1 if y0 < y1 else -1
    err = dx + dy

    while True:
        if 0 <= x0 < FRAME_WIDTH and 0 <= y0 < FRAME_HEIGHT:
            grid[y0][x0] = color
        if x0 == x1 and y0 == y1:
            break
        e2 = 2 * err
        if e2 >= dy:
            err += dy
            x0 += sx
        if e2 <= dx:
            err += dx
            y0 += sy


# ---------------------------------------------------------------------------
# Animated Procedural Generators
# ---------------------------------------------------------------------------

def generate_robot_eyes_animation() -> list[bytes]:
    """Generate expressive 128x64 animated robot eyes (like Vector/Cozmo).

    Returns 12 frames:
    - Neutral eyes
    - Glance left
    - Return center
    - Glance right
    - Return center
    - Blink down
    - Closed eyes
    - Open back up
    - Happy / smile eyes squint
    - Return center
    """
    frames: list[bytes] = []

    def make_eye_pair(left_x: int, left_y: int, right_x: int, right_y: int, w: int, h: int, radius: int = 6) -> bytes:
        grid = create_blank_grid(0)
        # Left eye
        draw_rectangle(grid, left_x, left_y, w, h, fill=True)
        # Right eye
        draw_rectangle(grid, right_x, right_y, w, h, fill=True)
        return encode_bitmap_frame(grid)

    # 1. Neutral Center: two 36x36 rounded blocks (y=6..42, leaving Line 4 y=48..63 clean)
    f_center = make_eye_pair(20, 6, 72, 6, 36, 36)
    frames.append(f_center)

    # 2. Glance Left
    frames.append(make_eye_pair(10, 6, 62, 6, 36, 36))
    frames.append(f_center)

    # 3. Glance Right
    frames.append(make_eye_pair(30, 6, 82, 6, 36, 36))
    frames.append(f_center)

    # 4. Blink: squeeze vertically
    frames.append(make_eye_pair(20, 16, 72, 16, 36, 16))
    frames.append(make_eye_pair(20, 22, 72, 22, 36, 4))   # Fully closed slit
    frames.append(make_eye_pair(20, 16, 72, 16, 36, 16))
    frames.append(f_center)

    # 5. Happy squint: bottom halves cut out
    grid_happy = create_blank_grid(0)
    for x in range(36):
        for y in range(24):
            # inverted curve arc for happy eyes
            if y < (x * (35 - x)) // 35 + 8:
                grid_happy[10 + y][20 + x] = 1
                grid_happy[10 + y][72 + x] = 1
    frames.append(encode_bitmap_frame(grid_happy))
    frames.append(f_center)

    # 6. Alert / Surprise / Shock: wide blocks with white pupil cutouts (y=4..42)
    grid_alert = create_blank_grid(0)
    draw_rectangle(grid_alert, 16, 4, 42, 38, fill=True)
    draw_rectangle(grid_alert, 70, 4, 42, 38, fill=True)
    draw_rectangle(grid_alert, 28, 14, 18, 18, fill=False)
    draw_rectangle(grid_alert, 82, 14, 18, 18, fill=False)
    frames.append(encode_bitmap_frame(grid_alert))

    # 7. Wink: left eye open, right eye closed slit
    grid_wink = create_blank_grid(0)
    draw_rectangle(grid_wink, 20, 6, 36, 36, fill=True)
    draw_rectangle(grid_wink, 72, 22, 36, 4, fill=True)
    frames.append(encode_bitmap_frame(grid_wink))

    # 8. Sleepy / Droopy: lowered eyelids
    grid_sleepy = create_blank_grid(0)
    draw_rectangle(grid_sleepy, 20, 18, 36, 22, fill=True)
    draw_rectangle(grid_sleepy, 72, 18, 36, 22, fill=True)
    frames.append(encode_bitmap_frame(grid_sleepy))
    frames.append(f_center)

    return frames


def generate_radar_sweep_animation(steps: int = 16) -> list[bytes]:
    """Generate a rotating radar scan sweep animation."""
    frames: list[bytes] = []
    cx, cy, r = 64, 32, 28

    for step in range(steps):
        grid = create_blank_grid(0)
        # Draw outer radar ring
        draw_circle(grid, cx, cy, r, fill=False)
        draw_circle(grid, cx, cy, r // 2, fill=False)
        grid[cy][cx] = 1

        # Draw rotating sweep hand
        angle = (2 * math.pi * step) / steps
        x1 = int(cx + r * math.cos(angle))
        y1 = int(cy + r * math.sin(angle))
        draw_line(grid, cx, cy, x1, y1)

        # Draw simulated blip
        if step in (4, 5, 6):
            draw_circle(grid, cx + 12, cy - 10, 2, fill=True)

        frames.append(encode_bitmap_frame(grid))
    return frames


def generate_oiia_spinning_cat_animation(steps: int = 16) -> list[bytes]:
    """Generate 128x64 animated frames of the viral 'OIIA OIIA' spinning cat meme.

    Renders a 3D rotating cat head with rhythmic bounce, perspective-projected
    ears, animated face features, whiskers, and flashing 'OIIA OIIA' beat header.

    Args:
        steps: Number of rotation frames (default 16, up to 32).

    Returns:
        list[bytes]: Encoded 1,024-byte LCD bitmap frames.
    """
    total_steps = min(max(4, steps), MAX_FRAMES)
    frames: list[bytes] = []

    try:
        from PIL import Image, ImageDraw
        has_pillow = True
    except ImportError:
        has_pillow = False

    for step in range(total_steps):
        angle = (2 * math.pi * step) / total_steps
        cos_a = math.cos(angle)
        sin_a = math.sin(angle)
        bob = int(abs(math.sin(angle * 2)) * 3)
        cx, cy = 64, 34 + bob

        if has_pillow:
            im = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
            draw = ImageDraw.Draw(im)

            # Header banner with beat flash
            top_text = "* OIIA  OIIA *" if (step // 2) % 2 == 0 else "♫ OIIA  OIIA ♫"
            draw.text((28, 2), top_text, fill=1)
            draw.line([(0, 13), (127, 13)], fill=1)

            def rot(x: float, y: float, z: float) -> tuple[float, float, float]:
                xr = x * cos_a - z * sin_a
                zr = x * sin_a + z * cos_a
                return cx + xr, cy + y, zr

            ears = [
                ((-14, -8, 0), (-6, -14, 0), (-18, -24, 0)),
                ((6, -14, 0), (14, -8, 0), (18, -24, 0)),
            ]
            # Back ears
            for b1, b2, tip in ears:
                p1 = rot(*b1)
                p2 = rot(*b2)
                pt = rot(*tip)
                if pt[2] < 0:
                    draw.polygon([(p1[0], p1[1]), (pt[0], pt[1]), (p2[0], p2[1])], outline=1, fill=1)

            # Head body (outer ellipse and hollow face mask)
            draw.ellipse([cx - 22, cy - 16, cx + 22, cy + 16], outline=1, fill=1)
            draw.ellipse([cx - 20, cy - 14, cx + 20, cy + 14], outline=0, fill=0)

            # Front ears
            for b1, b2, tip in ears:
                p1 = rot(*b1)
                p2 = rot(*b2)
                pt = rot(*tip)
                if pt[2] >= 0:
                    draw.polygon([(p1[0], p1[1]), (pt[0], pt[1]), (p2[0], p2[1])], outline=1, fill=0)
                    draw.line([(p1[0], p1[1]), (pt[0], pt[1])], fill=1)
                    draw.line([(pt[0], pt[1]), (p2[0], p2[1])], fill=1)

            # Eyes
            for ex in (-10, 10):
                ep = rot(ex, -3, 14)
                if ep[2] > 2:
                    draw.ellipse([ep[0] - 3, ep[1] - 3, ep[0] + 3, ep[1] + 3], outline=1, fill=1)
                    draw.point((int(ep[0] - 1), int(ep[1] - 1)), fill=0)

            # Nose
            np = rot(0, 3, 16)
            if np[2] > 2:
                draw.polygon([(np[0] - 2, np[1]), (np[0] + 2, np[1]), (np[0], np[1] + 2)], fill=1)

            # Mouth (:3)
            mp = rot(0, 7, 16)
            if mp[2] > 2:
                draw.arc([mp[0] - 5, mp[1] - 2, mp[0], mp[1] + 2], 0, 180, fill=1)
                draw.arc([mp[0], mp[1] - 2, mp[0] + 5, mp[1] + 2], 0, 180, fill=1)

            # Whiskers
            for side in (-1, 1):
                w_base = rot(side * 8, 4, 15)
                w_tip1 = rot(side * 28, 2, 12)
                w_tip2 = rot(side * 27, 8, 12)
                if w_base[2] > 0:
                    draw.line([(w_base[0], w_base[1]), (w_tip1[0], w_tip1[1])], fill=1)
                    draw.line([(w_base[0], w_base[1]), (w_tip2[0], w_tip2[1])], fill=1)

            # Bottom caption
            draw.line([(0, 52), (127, 52)], fill=1)
            draw.text((22, 54), "~ SPINNING CAT ~", fill=1)

            grid = [[1 if im.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]
            frames.append(encode_bitmap_frame(grid))
        else:
            grid = create_blank_grid(0)
            draw_circle(grid, cx, cy, 18, fill=False)
            ear_x_off = int(14 * cos_a)
            draw_line(grid, cx - ear_x_off, cy - 14, cx - ear_x_off - 5, cy - 24)
            draw_line(grid, cx + ear_x_off, cy - 14, cx + ear_x_off + 5, cy - 24)
            if cos_a > 0.2:
                draw_circle(grid, int(cx - 7 * cos_a), cy - 2, 2, fill=True)
                draw_circle(grid, int(cx + 7 * cos_a), cy - 2, 2, fill=True)
            frames.append(encode_bitmap_frame(grid))

    return frames


@functools.lru_cache(maxsize=64)
def generate_lion_mascot_frame(
    roaring: bool = False,
    step: int = 0,
    steps: int = 16,
) -> bytes:
    """Generate a single 128x64 LCD bitmap frame of the official K'NEX Flow Lion mascot.

    The Lion is the proud, regal feline mascot of K'NEX Flow STEM robotics,
    featuring a radiant full mane, rounded feline ears nestled high in the mane,
    proud almond feline eyes, broad muzzle whisker pads, and chin tuft.

    Args:
        roaring: If True, renders the lion roaring with open jaws and canine fangs.
        step: Frame index for subtle animation timing and header star flashes.
        steps: Total steps in the animation cycle.

    Returns:
        bytes: 1,024-byte encoded native monochrome bitmap frame.
    """
    try:
        from PIL import Image, ImageDraw
        has_pillow = True
    except ImportError:
        has_pillow = False

    bob = int(round(abs(math.sin(2 * math.pi * step / max(1, steps))) * 2)) if steps > 0 else 0
    cx, cy = 64, 32 + bob

    if has_pillow:
        im = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        draw = ImageDraw.Draw(im)

        def draw_centered_text(text: str, y: int, fill: int = 1) -> int:
            bbox = draw.textbbox((0, 0), text)
            w = bbox[2] - bbox[0]
            x = max(0, (FRAME_WIDTH - w) // 2)
            draw.text((x, y), text, fill=fill)
            return x

        # Header banner text with stable, readable pacing (no fast flickering)
        if roaring:
            top_text = "* ROAAAR! *"
        elif steps <= 0 or step < max(1, int(steps * 0.65)):
            top_text = "* K'NEXFLOW LION *"
        else:
            top_text = "* PRIDE OF STEM *"

        draw_centered_text(top_text, 2)
        draw.line([(0, 12), (127, 12)], fill=1)

        # Radiant lion mane (24 flowing radial locks with subtle animation waving)
        num_mane = 24
        for i in range(num_mane):
            angle = (2 * math.pi * i) / num_mane + (0.05 * math.sin(step + i))
            r_in = 14
            r_out = 24 + (4 if i % 2 == 0 else 0) + (1 if (step + i) % 3 == 0 else 0)
            x1 = cx + int(r_in * math.cos(angle - 0.12))
            y1 = cy + int(r_in * math.sin(angle - 0.12))
            x2 = cx + int(r_out * math.cos(angle))
            y2 = cy + int(r_out * math.sin(angle))
            x3 = cx + int(r_in * math.cos(angle + 0.12))
            y3 = cy + int(r_in * math.sin(angle + 0.12))
            draw.polygon([(x1, y1), (x2, y2), (x3, y3)], outline=1, fill=1)

        # Face base mask clearing inner mane
        draw.ellipse([cx - 15, cy - 14, cx + 15, cy + 14], outline=1, fill=0)

        # Rounded feline lion ears nestled high in the mane
        draw.ellipse([cx - 18, cy - 18, cx - 10, cy - 10], outline=1, fill=1)
        draw.ellipse([cx - 16, cy - 16, cx - 12, cy - 12], outline=0, fill=0)
        draw.ellipse([cx + 10, cy - 18, cx + 18, cy - 10], outline=1, fill=1)
        draw.ellipse([cx + 12, cy - 16, cx + 16, cy - 12], outline=0, fill=0)

        # Determined brow line
        draw.line([(cx - 11, cy - 7), (cx - 3, cy - 5)], fill=1)
        draw.line([(cx + 3, cy - 5), (cx + 11, cy - 7)], fill=1)

        # Almond-shaped feline eyes with sharp highlight glints
        draw.ellipse([cx - 9, cy - 4, cx - 3, cy], outline=1, fill=1)
        draw.ellipse([cx + 3, cy - 4, cx + 9, cy], outline=1, fill=1)
        draw.point((cx - 7, cy - 2), fill=0)
        draw.point((cx + 7, cy - 2), fill=0)

        # Snout, muzzle, and mouth
        if roaring:
            draw.polygon([(cx - 6, cy + 1), (cx + 6, cy + 1), (cx + 5, cy + 9), (cx - 5, cy + 9)], outline=1, fill=1)
            draw.polygon([(cx - 4, cy + 3), (cx + 4, cy + 3), (cx + 3, cy + 7), (cx - 3, cy + 7)], outline=0, fill=0)
            draw.polygon([(cx - 3, cy + 3), (cx - 2, cy + 3), (cx - 2, cy + 5)], fill=1)
            draw.polygon([(cx + 2, cy + 3), (cx + 3, cy + 3), (cx + 2, cy + 5)], fill=1)
            draw.polygon([(cx - 3, cy), (cx + 3, cy), (cx, cy + 3)], fill=1)
        else:
            draw.ellipse([cx - 7, cy + 1, cx, cy + 7], outline=1, fill=0)
            draw.ellipse([cx, cy + 1, cx + 7, cy + 7], outline=1, fill=0)
            draw.polygon([(cx - 3, cy + 1), (cx + 3, cy + 1), (cx, cy + 4)], fill=1)
            draw.polygon([(cx - 3, cy + 7), (cx + 3, cy + 7), (cx, cy + 11)], outline=1, fill=1)

        # Whiskers spreading outward
        draw.line([(cx - 7, cy + 2), (cx - 24, cy - 1)], fill=1)
        draw.line([(cx - 7, cy + 4), (cx - 26, cy + 4)], fill=1)
        draw.line([(cx - 7, cy + 6), (cx - 23, cy + 9)], fill=1)
        draw.line([(cx + 7, cy + 2), (cx + 24, cy - 1)], fill=1)
        draw.line([(cx + 7, cy + 4), (cx + 26, cy + 4)], fill=1)
        draw.line([(cx + 7, cy + 6), (cx + 23, cy + 9)], fill=1)

        # Bottom banner with balanced margins
        draw.line([(0, 52), (127, 52)], fill=1)
        draw_centered_text("~ OFFICIAL MASCOT ~", 54)

        grid = [[1 if im.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]
        return encode_bitmap_frame(grid)
    else:
        grid = create_blank_grid(0)
        draw_rectangle(grid, 0, 0, 127, 11, fill=False)
        draw_rectangle(grid, 0, 52, 127, 63, fill=False)
        draw_circle(grid, cx, cy, 22, fill=True)
        draw_circle(grid, cx, cy, 14, fill=False)
        draw_circle(grid, cx - 14, cy - 14, 4, fill=True)
        draw_circle(grid, cx + 14, cy - 14, 4, fill=True)
        draw_circle(grid, cx - 6, cy - 2, 2, fill=True)
        draw_circle(grid, cx + 6, cy - 2, 2, fill=True)
        draw_line(grid, cx - 7, cy + 4, cx - 22, cy + 4)
        draw_line(grid, cx + 7, cy + 4, cx + 22, cy + 4)
        if roaring:
            draw_rectangle(grid, cx - 4, cy + 2, cx + 4, cy + 7, fill=True)
        else:
            draw_line(grid, cx - 3, cy + 4, cx + 3, cy + 4)
        return encode_bitmap_frame(grid)


def generate_lion_mascot_animation(steps: int = 16) -> list[bytes]:
    """Generate 128x64 animated frames of the official K'NEX Flow Lion mascot.

    Renders an animated sequence with dynamic breathing/bounce, swaying radiant
    mane locks, expressive feline eyes, and a majestic roar climax.

    Args:
        steps: Number of animation frames (default 16, up to 32).

    Returns:
        list[bytes]: List of 1,024-byte encoded native monochrome bitmap frames.
    """
    total_steps = min(max(4, steps), MAX_FRAMES)
    frames: list[bytes] = []

    roar_start = max(1, int(total_steps * 0.4))
    roar_end = min(total_steps - 1, int(total_steps * 0.65))

    for step in range(total_steps):
        is_roaring = (roar_start <= step <= roar_end) and (total_steps >= 8)
        frames.append(generate_lion_mascot_frame(roaring=is_roaring, step=step, steps=total_steps))

    return frames


def generate_dashboard_frames() -> list[bytes]:
    """Generate 4 distinct 128x64 dashboard telemetry and diagnostic screens.

    Returns:
        list[bytes]: 4 encoded 1,024-byte native bitmap frames:
        - Frame 0: System Diagnostics & Battery Gauge
        - Frame 1: Ultrasonic Distance Radar Scope
        - Frame 2: Motor Actuator Diagnostic Status
        - Frame 3: Official Feline Mascot Screen (K'NEX Flow Lion)
    """
    try:
        from PIL import Image, ImageDraw
        has_pillow = True
    except ImportError:
        has_pillow = False

    frames: list[bytes] = []

    if has_pillow:
        # Frame 0: System Diagnostics
        im0 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d0 = ImageDraw.Draw(im0)
        d0.rectangle([(0, 0), (127, 11)], fill=1)
        d0.text((6, 1), "[1/4] SYSTEM DIAGNOSTICS", fill=0)
        # Battery gauge
        d0.rectangle([(10, 18), (42, 32)], outline=1, fill=0)
        d0.rectangle([(42, 22), (45, 28)], fill=1)
        d0.rectangle([(13, 21), (32, 29)], fill=1)
        d0.text((50, 20), "7.4V  (82%)", fill=1)
        d0.line([(0, 38), (127, 38)], fill=1)
        d0.text((6, 42), "STATE: ACTIVE   SLOT: 4", fill=1)
        d0.text((6, 52), "TRI-LED: OK  [BTN1:NEXT]", fill=1)
        frames.append(encode_bitmap_frame([[1 if im0.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 1: Ultrasonic Radar Scope
        im1 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d1 = ImageDraw.Draw(im1)
        d1.rectangle([(0, 0), (127, 11)], fill=1)
        d1.text((6, 1), "[2/4] DISTANCE RADAR", fill=0)
        rcx, rcy, rr = 28, 38, 22
        d1.ellipse([(rcx - rr, rcy - rr), (rcx + rr, rcy + rr)], outline=1)
        d1.ellipse([(rcx - rr // 2, rcy - rr // 2), (rcx + rr // 2, rcy + rr // 2)], outline=1)
        d1.line([(rcx - rr, rcy), (rcx + rr, rcy)], fill=1)
        d1.line([(rcx, rcy - rr), (rcx, rcy + rr)], fill=1)
        d1.line([(rcx, rcy), (rcx + 16, rcy - 14)], fill=1)
        d1.rectangle([(rcx + 10, rcy - 12), (rcx + 13, rcy - 9)], fill=1)
        d1.text((56, 18), "PORT: 2 (US)", fill=1)
        d1.text((56, 28), "RANGE: 150 mm", fill=1)
        d1.rectangle([(56, 40), (120, 48)], outline=1)
        d1.rectangle([(58, 42), (90, 46)], fill=1)
        d1.text((56, 52), "ZONE: CLEAR", fill=1)
        frames.append(encode_bitmap_frame([[1 if im1.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 2: Motor Actuator Diagnostics
        im2 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d2 = ImageDraw.Draw(im2)
        d2.rectangle([(0, 0), (127, 11)], fill=1)
        d2.text((6, 1), "[3/4] MOTOR DIAGNOSTICS", fill=0)
        for idx, (m, status, active) in enumerate([("A", "FWD 30%", True), ("B", "OFF", False), ("C", "OFF", False), ("D", "OFF", False)]):
            col = idx % 2
            row = idx // 2
            bx = 6 + col * 60
            by = 16 + row * 22
            d2.rectangle([(bx, by), (bx + 54, by + 18)], outline=1, fill=1 if active else 0)
            d2.text((bx + 4, by + 4), f"[{m}] {status}", fill=0 if active else 1)
        frames.append(encode_bitmap_frame([[1 if im2.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 3: Official Feline Mascot Screen (K'NEX Flow Lion)
        frames.append(generate_lion_mascot_frame(roaring=False, step=0))
    else:
        for _ in range(4):
            grid = create_blank_grid(0)
            draw_rectangle(grid, 0, 0, 127, 11, fill=True)
            draw_rectangle(grid, 10, 20, 40, 30, fill=False)
            draw_circle(grid, 64, 40, 15, fill=False)
            frames.append(encode_bitmap_frame(grid))

    return frames


def generate_reaction_timer_frames() -> list[bytes]:
    """Generate 4 distinct 128x64 frames for reaction time benchmarks and stopwatch.

    Returns:
        list[bytes]: 4 encoded 1,024-byte native bitmap frames:
        - Frame 0: READY screen (Stopwatch graphic & "WAIT FOR GREEN")
        - Frame 1: GO! screen (Lightning bolt & "PRESS BUTTON NOW!")
        - Frame 2: RESULTS screen (Time recorded & rating)
        - Frame 3: FALSE START screen (Penalty X mark & "TOO EARLY")
    """
    try:
        from PIL import Image, ImageDraw
        has_pillow = True
    except ImportError:
        has_pillow = False

    frames: list[bytes] = []

    if has_pillow:
        # Frame 0: READY / WAIT
        im0 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d0 = ImageDraw.Draw(im0)
        d0.rectangle([(0, 0), (127, 11)], fill=1)
        d0.text((12, 1), "REACTION TEST - READY", fill=0)
        cx, cy = 64, 33
        d0.ellipse([(cx - 15, cy - 15), (cx + 15, cy + 15)], outline=1)
        d0.ellipse([(cx - 12, cy - 12), (cx + 12, cy + 12)], outline=1)
        d0.rectangle([(cx - 3, cy - 19), (cx + 3, cy - 15)], fill=1)
        d0.line([(cx, cy), (cx + 5, cy - 7)], fill=1)
        d0.text((14, 52), "WAIT FOR GREEN LIGHT!", fill=1)
        frames.append(encode_bitmap_frame([[1 if im0.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 1: GO! Lightning Bolt
        im1 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d1 = ImageDraw.Draw(im1)
        d1.rectangle([(0, 0), (127, 11)], fill=1)
        d1.text((10, 1), ">> GREEN LIGHT - GO! <<", fill=0)
        cx, cy = 64, 32
        d1.polygon([(cx + 4, cy - 18), (cx - 10, cy - 2), (cx - 2, cy - 2), (cx - 6, cy + 16), (cx + 10, cy), (cx + 2, cy)], fill=1)
        d1.text((12, 52), "PRESS BUTTON 1 NOW!", fill=1)
        frames.append(encode_bitmap_frame([[1 if im1.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 2: RESULTS
        im2 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d2 = ImageDraw.Draw(im2)
        d2.rectangle([(0, 0), (127, 11)], fill=1)
        d2.text((14, 1), "RESULTS - REACTION", fill=0)
        d2.rectangle([(16, 18), (112, 46)], outline=1)
        d2.text((24, 22), "TIME RECORDED!", fill=1)
        d2.text((24, 34), "BEST TIME SAVED", fill=1)
        d2.text((14, 52), "READY FOR NEXT ROUND", fill=1)
        frames.append(encode_bitmap_frame([[1 if im2.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))

        # Frame 3: FALSE START
        im3 = Image.new("1", (FRAME_WIDTH, FRAME_HEIGHT), 0)
        d3 = ImageDraw.Draw(im3)
        d3.rectangle([(0, 0), (127, 11)], fill=1)
        d3.text((8, 1), "!! FALSE START - FOUL !!", fill=0)
        cx, cy = 64, 32
        d3.line([(cx - 16, cy - 16), (cx + 16, cy + 16)], fill=1, width=3)
        d3.line([(cx - 16, cy + 16), (cx + 16, cy - 16)], fill=1, width=3)
        d3.text((10, 52), "TOO EARLY! WAIT 4 GREEN", fill=1)
        frames.append(encode_bitmap_frame([[1 if im3.getpixel((x, y)) else 0 for x in range(FRAME_WIDTH)] for y in range(FRAME_HEIGHT)]))
    else:
        for _ in range(4):
            grid = create_blank_grid(0)
            draw_rectangle(grid, 0, 0, 127, 11, fill=True)
            draw_circle(grid, 64, 34, 16, fill=False)
            frames.append(encode_bitmap_frame(grid))

    return frames


# ---------------------------------------------------------------------------
# GIF & Image File Conversion (Requires Pillow)
# ---------------------------------------------------------------------------

def convert_gif_to_frames(
    image_path: str | Path,
    max_frames: int = MAX_FRAMES,
    dither: bool = True,
    threshold: int = 128,
    invert: bool = False,
) -> list[bytes]:
    """Convert an animated GIF or image file into a list of 1,024-byte LCD frames.

    Args:
        image_path: Path to .gif, .png, .jpg, or .bmp image.
        max_frames: Maximum number of frames to extract (up to 32).
        dither: Whether to use Floyd-Steinberg dithering for grayscale images.
        threshold: Luminance threshold (0..255) when dithering is disabled.
        invert: Invert pixel polarity (default: 1 = dark on light LCD).

    Returns:
        list[bytes]: Up to 32 encoded 1,024-byte native bitmap frames.
    """
    try:
        from PIL import Image, ImageSequence, ImageOps
    except ImportError as error:
        raise RuntimeError(
            "Pillow is required for GIF and image conversion. Install with: pip install pillow"
        ) from error

    path = Path(image_path)
    if not path.exists():
        raise FileNotFoundError(f"Image file not found: {path}")

    raw_frames: list[Image.Image] = []
    with Image.open(path) as im:
        for frame in ImageSequence.Iterator(im):
            raw_frames.append(frame.copy())
            if len(raw_frames) >= max_frames:
                break

        # If GIF has only 1 frame or is a static image, just process that frame
        if not raw_frames:
            raw_frames = [im.copy()]

    encoded_frames: list[bytes] = []

    for frame in raw_frames:
        # Convert to RGB to flatten transparency over white background
        if frame.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", frame.size, (255, 255, 255))
            if "transparency" in frame.info:
                frame = frame.convert("RGBA")
            if frame.mode == "RGBA":
                bg.paste(frame, mask=frame.split()[3])
            else:
                bg.paste(frame.convert("RGB"))
            rgb_frame = bg
        else:
            rgb_frame = frame.convert("RGB")

        # Resize to fit 128x64 while preserving aspect ratio, centered with white padding
        rgb_frame.thumbnail((FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (FRAME_WIDTH, FRAME_HEIGHT), (255, 255, 255))
        offset_x = (FRAME_WIDTH - rgb_frame.width) // 2
        offset_y = (FRAME_HEIGHT - rgb_frame.height) // 2
        canvas.paste(rgb_frame, (offset_x, offset_y))

        # Convert to grayscale
        gray = canvas.convert("L")

        # Invert if dark background requested
        if invert:
            gray = ImageOps.invert(gray)

        # Convert to 1-bit monochrome
        # In PIL mode '1', 0 = black (dark pixel), 255 = white (light background)
        if dither:
            mono = gray.convert("1", dither=Image.Dither.FLOYDSTEINBERG)
        else:
            mono = gray.point(lambda p: 0 if p < threshold else 255, mode="1")

        # Convert PIL pixels to our grid where 1 = active dark pixel on LCD
        pixels: list[list[int]] = []
        for y in range(FRAME_HEIGHT):
            row: list[int] = []
            for x in range(FRAME_WIDTH):
                pixel = mono.getpixel((x, y))
                # 0 in PIL mono is dark pixel -> active LCD pixel (1)
                row.append(1 if pixel == 0 else 0)
            pixels.append(row)

        encoded_frames.append(encode_bitmap_frame(pixels))

    return encoded_frames
