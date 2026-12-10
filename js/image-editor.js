'use strict';

/**
 * K'NEX Flow Studio — Visual 128x64 LCD Pixel Canvas & Sprite Studio
 *
 * Provides a pixel-precise 128x64 drawing canvas, frame manager (0..31),
 * drawing tools (pencil, eraser, line, rect, circle, fill, invert, clear, shift),
 * preset graphic stamps (Lion mascot, robot eyes, radar, icons), animation playback,
 * and bit-exact native controller bitmap serialization (8 bands x 128 cols).
 *
 * Compatible with python/knexflow_library/image.py native layout and Development Slot 255.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexImageEditor = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const FRAME_WIDTH = 128;
  const FRAME_HEIGHT = 64;
  const FRAME_BYTES = 1024; // 128 * 64 / 8
  const MAX_FRAMES = 32;

  /**
   * Create an empty 128x64 binary pixel grid (0 = off/background, 1 = on/pixel).
   */
  function createBlankGrid(fillVal = 0) {
    const val = fillVal ? 1 : 0;
    const grid = new Array(FRAME_HEIGHT);
    for (let y = 0; y < FRAME_HEIGHT; y++) {
      grid[y] = new Uint8Array(FRAME_WIDTH);
      if (val) grid[y].fill(1);
    }
    return grid;
  }

  /**
   * Clone a 128x64 grid.
   */
  function cloneGrid(grid) {
    if (!grid) return createBlankGrid(0);
    const copy = new Array(FRAME_HEIGHT);
    for (let y = 0; y < FRAME_HEIGHT; y++) {
      copy[y] = new Uint8Array(grid[y]);
    }
    return copy;
  }

  /**
   * Encode a 128x64 pixel grid into native 1,024-byte layout:
   * 8 page bands x 128 columns.
   * In each column byte: Bit 7 is top of band (row = band*8 + 0), Bit 0 is bottom (row = band*8 + 7).
   * 1 = dark pixel, 0 = light background.
   */
  function encodeBitmapFrame(grid) {
    const out = new Uint8Array(FRAME_BYTES);
    for (let band = 0; band < 8; band++) {
      const bandY = band * 8;
      const bandOffset = band * FRAME_WIDTH;
      for (let x = 0; x < FRAME_WIDTH; x++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const y = bandY + bit;
          if (grid[y] && grid[y][x]) {
            byteVal |= 1 << (7 - bit);
          }
        }
        out[bandOffset + x] = byteVal;
      }
    }
    return out;
  }

  /**
   * Decode 1,024-byte native controller frame into a 128x64 binary pixel grid.
   */
  function decodeBitmapFrame(bytes) {
    if (!bytes || bytes.length < FRAME_BYTES) {
      throw new Error(`Frame bytes must be at least ${FRAME_BYTES} bytes, got ${bytes ? bytes.length : 0}.`);
    }
    const grid = createBlankGrid(0);
    for (let band = 0; band < 8; band++) {
      const bandY = band * 8;
      const bandOffset = band * FRAME_WIDTH;
      for (let x = 0; x < FRAME_WIDTH; x++) {
        const byteVal = bytes[bandOffset + x];
        for (let bit = 0; bit < 8; bit++) {
          if (byteVal & (1 << (7 - bit))) {
            grid[bandY + bit][x] = 1;
          }
        }
      }
    }
    return grid;
  }

  /**
   * Bresenham's line algorithm.
   */
  function drawLineOnGrid(grid, x0, y0, x1, y1, color = 1) {
    if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) {
      return;
    }
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);

    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let steps = 0;
    const maxSteps = FRAME_WIDTH + FRAME_HEIGHT + 8;

    while (steps++ < maxSteps) {
      if (x0 >= 0 && x0 < FRAME_WIDTH && y0 >= 0 && y0 < FRAME_HEIGHT) {
        grid[y0][x0] = color ? 1 : 0;
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  /**
   * Draw a rectangle (outline or filled).
   */
  function drawRectOnGrid(grid, x, y, w, h, fill = false, color = 1) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
      return;
    }
    x = Math.round(x);
    y = Math.round(y);
    w = Math.round(w);
    h = Math.round(h);

    const x0 = Math.max(0, Math.min(FRAME_WIDTH - 1, w < 0 ? x + w : x));
    const y0 = Math.max(0, Math.min(FRAME_HEIGHT - 1, h < 0 ? y + h : y));
    const x1 = Math.max(0, Math.min(FRAME_WIDTH, w < 0 ? x : x + Math.abs(w)));
    const y1 = Math.max(0, Math.min(FRAME_HEIGHT, h < 0 ? y : y + Math.abs(h)));
    const c = color ? 1 : 0;

    for (let cy = y0; cy < y1; cy++) {
      for (let cx = x0; cx < x1; cx++) {
        if (fill || cy === y0 || cy === y1 - 1 || cx === x0 || cx === x1 - 1) {
          grid[cy][cx] = c;
        }
      }
    }
  }

  /**
   * Draw a circle (outline or filled).
   */
  function drawCircleOnGrid(grid, cx, cy, radius, fill = false, color = 1) {
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius)) {
      return;
    }
    cx = Math.round(cx);
    cy = Math.round(cy);
    radius = Math.max(0, Math.round(radius));

    const rSq = radius * radius;
    const yMin = Math.max(0, cy - radius);
    const yMax = Math.min(FRAME_HEIGHT - 1, cy + radius);
    const xMin = Math.max(0, cx - radius);
    const xMax = Math.min(FRAME_WIDTH - 1, cx + radius);
    const c = color ? 1 : 0;

    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        const distSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (fill) {
          if (distSq <= rSq) grid[y][x] = c;
        } else {
          if (Math.abs(distSq - rSq) <= radius * 1.5) {
            grid[y][x] = c;
          }
        }
      }
    }
  }

  /**
   * 5x7 Monochrome Bitmap Font covering printable ASCII 32..126.
   * Each glyph is 7 rows of 5-bit integers (bit 4 = leftmost col, bit 0 = rightmost col).
   */
  const BITMAP_FONT_5X7 = Object.freeze({
    ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
    '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
    '"': [0x0A, 0x0A, 0x0A, 0x00, 0x00, 0x00, 0x00],
    '#': [0x0A, 0x0A, 0x1F, 0x0A, 0x1F, 0x0A, 0x0A],
    '$': [0x04, 0x0F, 0x14, 0x0E, 0x05, 0x1E, 0x04],
    '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
    '&': [0x0C, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0D],
    "'": [0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00],
    '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
    ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
    '*': [0x00, 0x04, 0x15, 0x0E, 0x15, 0x04, 0x00],
    '+': [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
    ',': [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
    '-': [0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00],
    '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C],
    '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
    '0': [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
    '1': [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
    '2': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F],
    '3': [0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E],
    '4': [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
    '5': [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
    '6': [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
    '7': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
    '8': [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
    '9': [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
    ':': [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00],
    ';': [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x04, 0x08],
    '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
    '=': [0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00],
    '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
    '?': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
    '@': [0x0E, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0E],
    'A': [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
    'B': [0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E],
    'C': [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
    'D': [0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C],
    'E': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
    'F': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
    'G': [0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F],
    'H': [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
    'I': [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
    'J': [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0C],
    'K': [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
    'L': [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
    'M': [0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11],
    'N': [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11],
    'O': [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
    'P': [0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10],
    'Q': [0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D],
    'R': [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
    'S': [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
    'T': [0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
    'U': [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
    'V': [0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04],
    'W': [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0A],
    'X': [0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11],
    'Y': [0x11, 0x11, 0x11, 0x0A, 0x04, 0x04, 0x04],
    'Z': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
    '[': [0x0E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0E],
    '\\': [0x10, 0x10, 0x08, 0x04, 0x02, 0x01, 0x01],
    ']': [0x0E, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0E],
    '^': [0x04, 0x0A, 0x11, 0x00, 0x00, 0x00, 0x00],
    '_': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F],
    '`': [0x08, 0x04, 0x02, 0x00, 0x00, 0x00, 0x00],
    'a': [0x00, 0x00, 0x0E, 0x01, 0x0F, 0x11, 0x0F],
    'b': [0x10, 0x10, 0x16, 0x19, 0x11, 0x11, 0x1E],
    'c': [0x00, 0x00, 0x0E, 0x10, 0x10, 0x11, 0x0E],
    'd': [0x01, 0x01, 0x0D, 0x13, 0x11, 0x11, 0x0F],
    'e': [0x00, 0x00, 0x0E, 0x11, 0x1F, 0x10, 0x0E],
    'f': [0x06, 0x09, 0x08, 0x1C, 0x08, 0x08, 0x08],
    'g': [0x00, 0x0F, 0x11, 0x11, 0x0F, 0x01, 0x0E],
    'h': [0x10, 0x10, 0x16, 0x19, 0x11, 0x11, 0x11],
    'i': [0x04, 0x00, 0x0C, 0x04, 0x04, 0x04, 0x0E],
    'j': [0x02, 0x00, 0x06, 0x02, 0x02, 0x12, 0x0C],
    'k': [0x10, 0x10, 0x12, 0x14, 0x18, 0x14, 0x12],
    'l': [0x0C, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
    'm': [0x00, 0x00, 0x1A, 0x15, 0x15, 0x11, 0x11],
    'n': [0x00, 0x00, 0x16, 0x19, 0x11, 0x11, 0x11],
    'o': [0x00, 0x00, 0x0E, 0x11, 0x11, 0x11, 0x0E],
    'p': [0x00, 0x00, 0x1E, 0x11, 0x1E, 0x10, 0x10],
    'q': [0x00, 0x00, 0x0D, 0x13, 0x0F, 0x01, 0x01],
    'r': [0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10],
    's': [0x00, 0x00, 0x0E, 0x10, 0x0E, 0x01, 0x1E],
    't': [0x08, 0x08, 0x1C, 0x08, 0x08, 0x09, 0x06],
    'u': [0x00, 0x00, 0x11, 0x11, 0x11, 0x13, 0x0D],
    'v': [0x00, 0x00, 0x11, 0x11, 0x11, 0x0A, 0x04],
    'w': [0x00, 0x00, 0x11, 0x11, 0x15, 0x15, 0x0A],
    'x': [0x00, 0x00, 0x11, 0x0A, 0x04, 0x0A, 0x11],
    'y': [0x00, 0x00, 0x11, 0x11, 0x0F, 0x01, 0x0E],
    'z': [0x00, 0x00, 0x1F, 0x02, 0x04, 0x08, 0x1F],
    '{': [0x02, 0x04, 0x04, 0x08, 0x04, 0x04, 0x02],
    '|': [0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
    '}': [0x08, 0x04, 0x04, 0x02, 0x04, 0x04, 0x08],
    '~': [0x00, 0x00, 0x08, 0x15, 0x02, 0x00, 0x00],
  });

  /**
   * Measure pixel bounding box of text rendered with the 5x7 bitmap font.
   */
  function measureTextOnGrid(text, options = {}) {
    const str = String(text ?? '');
    const scale = Math.max(1, Math.min(4, Math.round(Number(options.scale) || 1)));
    const letterSpacing = options.letterSpacing !== undefined ? Number(options.letterSpacing) : 1;
    const lineSpacing = options.lineSpacing !== undefined ? Number(options.lineSpacing) : 2;
    if (str.length === 0) {
      return { width: 0, height: 0, lines: [] };
    }
    const lines = str.split(/\r?\n/);
    let maxWidth = 0;
    for (const line of lines) {
      if (line.length > 0) {
        const w = line.length * (5 * scale) + Math.max(0, line.length - 1) * (letterSpacing * scale);
        if (w > maxWidth) maxWidth = w;
      }
    }
    const height = lines.length * (7 * scale) + Math.max(0, lines.length - 1) * (lineSpacing * scale);
    return { width: maxWidth, height, lines };
  }

  /**
   * Render crisp 5x7 bitmap text onto a 128x64 pixel grid.
   * Supports color: 1/'on' (draw), 0/'off' (erase), or 'invert'.
   */
  function drawTextOnGrid(grid, x, y, text, options = {}) {
    const dims = measureTextOnGrid(text, options);
    if (dims.lines.length === 0) return dims;

    const scale = Math.max(1, Math.min(4, Math.round(Number(options.scale) || 1)));
    const letterSpacing = options.letterSpacing !== undefined ? Number(options.letterSpacing) : 1;
    const lineSpacing = options.lineSpacing !== undefined ? Number(options.lineSpacing) : 2;
    const rawColor = options.color !== undefined ? options.color : 1;
    const mode = rawColor === 'invert'
      ? 'invert'
      : ((rawColor === 0 || rawColor === '0' || rawColor === 'off' || rawColor === false) ? 0 : 1);
    const align = options.align || 'left';
    const baseX = Math.round(x);
    const baseY = Math.round(y);
    const stepX = (5 + letterSpacing) * scale;
    const stepY = (7 + lineSpacing) * scale;

    for (let li = 0; li < dims.lines.length; li++) {
      const line = dims.lines[li];
      const lineWidth = line.length > 0
        ? line.length * (5 * scale) + Math.max(0, line.length - 1) * (letterSpacing * scale)
        : 0;
      let startX = baseX;
      if (align === 'center') startX = baseX + Math.floor((dims.width - lineWidth) / 2);
      else if (align === 'right') startX = baseX + (dims.width - lineWidth);
      const lineY = baseY + li * stepY;

      for (let ci = 0; ci < line.length; ci++) {
        const ch = line[ci];
        const glyph = BITMAP_FONT_5X7[ch] || BITMAP_FONT_5X7['?'];
        const gx = startX + ci * stepX;

        for (let row = 0; row < 7; row++) {
          const bits = glyph[row];
          for (let col = 0; col < 5; col++) {
            if ((bits & (1 << (4 - col))) === 0) continue;
            for (let sy = 0; sy < scale; sy++) {
              const py = lineY + row * scale + sy;
              if (py < 0 || py >= FRAME_HEIGHT) continue;
              for (let sx = 0; sx < scale; sx++) {
                const px = gx + col * scale + sx;
                if (px < 0 || px >= FRAME_WIDTH) continue;
                if (mode === 'invert') {
                  grid[py][px] = grid[py][px] ? 0 : 1;
                } else {
                  grid[py][px] = mode;
                }
              }
            }
          }
        }
      }
    }
    return dims;
  }

  /**
   * Built-in Preset Generators
   */
  const PRESETS = {
    blank: () => createBlankGrid(0),
    all_on: () => createBlankGrid(1),
    checkerboard: () => {
      const g = createBlankGrid(0);
      for (let y = 0; y < FRAME_HEIGHT; y++) {
        for (let x = 0; x < FRAME_WIDTH; x++) {
          if ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0) g[y][x] = 1;
        }
      }
      return g;
    },
    robot_eyes_neutral: () => {
      const g = createBlankGrid(0);
      drawRectOnGrid(g, 20, 14, 36, 36, true, 1);
      drawRectOnGrid(g, 72, 14, 36, 36, true, 1);
      // Highlights
      drawRectOnGrid(g, 26, 20, 10, 10, true, 0);
      drawRectOnGrid(g, 78, 20, 10, 10, true, 0);
      return g;
    },
    robot_eyes_happy: () => {
      const g = createBlankGrid(0);
      for (let x = 0; x < 36; x++) {
        for (let y = 0; y < 24; y++) {
          if (y < Math.floor((x * (35 - x)) / 35) + 8) {
            g[16 + y][20 + x] = 1;
            g[16 + y][72 + x] = 1;
          }
        }
      }
      return g;
    },
    robot_eyes_wink: () => {
      const g = createBlankGrid(0);
      // Left eye open
      drawRectOnGrid(g, 20, 14, 36, 36, true, 1);
      drawRectOnGrid(g, 26, 20, 10, 10, true, 0);
      // Right eye wink slit
      drawRectOnGrid(g, 72, 30, 36, 6, true, 1);
      return g;
    },
    radar: () => {
      const g = createBlankGrid(0);
      drawCircleOnGrid(g, 64, 32, 28, false, 1);
      drawCircleOnGrid(g, 64, 32, 14, false, 1);
      drawLineOnGrid(g, 64, 32, 88, 16, 1);
      drawCircleOnGrid(g, 76, 22, 2, true, 1); // target blip
      return g;
    },
    battery_gauge: () => {
      const g = createBlankGrid(0);
      // Battery body
      drawRectOnGrid(g, 32, 20, 60, 24, false, 1);
      // Anode tip
      drawRectOnGrid(g, 92, 26, 4, 12, true, 1);
      // Internal power bars
      drawRectOnGrid(g, 36, 24, 10, 16, true, 1);
      drawRectOnGrid(g, 49, 24, 10, 16, true, 1);
      drawRectOnGrid(g, 62, 24, 10, 16, true, 1);
      drawRectOnGrid(g, 75, 24, 10, 16, true, 1);
      return g;
    },
    heart: () => {
      const g = createBlankGrid(0);
      drawCircleOnGrid(g, 54, 26, 14, true, 1);
      drawCircleOnGrid(g, 74, 26, 14, true, 1);
      // Fill lower triangular wedge
      for (let y = 26; y <= 52; y++) {
        const spread = Math.round((52 - y) * 1.3);
        const x0 = Math.max(0, 64 - spread);
        const x1 = Math.min(FRAME_WIDTH - 1, 64 + spread);
        for (let x = x0; x <= x1; x++) g[y][x] = 1;
      }
      return g;
    },
    lion_mascot: () => {
      const g = createBlankGrid(0);
      // Outer mane
      drawCircleOnGrid(g, 64, 32, 26, false, 1);
      // Inner head
      drawCircleOnGrid(g, 64, 32, 18, true, 1);
      // Ears
      drawCircleOnGrid(g, 48, 16, 8, true, 1);
      drawCircleOnGrid(g, 80, 16, 8, true, 1);
      drawCircleOnGrid(g, 48, 16, 4, true, 0);
      drawCircleOnGrid(g, 80, 16, 4, true, 0);
      // Muzzle & nose
      drawCircleOnGrid(g, 64, 38, 7, true, 0);
      drawCircleOnGrid(g, 64, 35, 3, true, 1);
      // Eyes
      drawCircleOnGrid(g, 57, 28, 3, true, 0);
      drawCircleOnGrid(g, 71, 28, 3, true, 0);
      g[28][57] = 1;
      g[28][71] = 1;
      return g;
    }
  };

  const SHAPE_TOOLS = new Set(['line', 'rect', 'rect_fill', 'circle', 'circle_fill']);
  function isShapeTool(tool) {
    return SHAPE_TOOLS.has(tool);
  }

  function renderShapeOnGrid(grid, shape) {
    if (!grid || !shape) return;
    const color = shape.color !== undefined ? shape.color : 1;
    if (shape.kind === 'line') {
      drawLineOnGrid(grid, shape.x0, shape.y0, shape.x1, shape.y1, color);
    } else if (shape.kind === 'rect' || shape.kind === 'rect_fill') {
      drawRectOnGrid(grid, shape.x, shape.y, shape.w, shape.h, shape.kind === 'rect_fill', color);
    } else if (shape.kind === 'circle' || shape.kind === 'circle_fill') {
      drawCircleOnGrid(grid, shape.cx, shape.cy, shape.r, shape.kind === 'circle_fill', color);
    }
  }

  /**
   * KnexImageEditor Class
   */
  class KnexImageEditor {
    constructor(options = {}) {
      this.options = options;
      this.activeFrameIndex = 0;
      this.frames = new Array(MAX_FRAMES);
      for (let i = 0; i < MAX_FRAMES; i++) {
        this.frames[i] = createBlankGrid(0);
      }

      // Initialize frame 0 with neutral robot eyes or options preset
      const initialPreset = options.preset && PRESETS[options.preset] ? options.preset : 'robot_eyes_neutral';
      this.frames[0] = PRESETS[initialPreset]();

      this.currentTool = options.tool || 'pencil'; // 'select', 'pencil', 'eraser', 'line', 'rect', 'rect_fill', 'circle', 'circle_fill', 'text'
      this.brushSize = 1;
      this.textOptions = { text: 'HELLO', scale: 1, color: 1, align: 'left' };
      this.selection = null;
      this.selectionTransparent = true;
      this.clipboard = null;
      this.floatingText = null;
      this.floatingShape = null;
      this._shapeJustCommitted = false;
      this.isDrawing = false;
      this.dragStart = null;
      this.previewGrid = null;

      // History stacks (max 30 snapshots)
      this.undoStack = [];
      this.redoStack = [];
      this.maxHistory = 30;

      // Animation playback
      this.isPlaying = false;
      this.animInterval = null;
      this.fps = 4;
      this.onFrameChanged = options.onFrameChanged || null;
      this.onCanvasUpdated = options.onCanvasUpdated || null;
    }

    getActiveGrid() {
      return this.frames[this.activeFrameIndex];
    }

    setActiveFrame(index) {
      if (index < 0 || index >= MAX_FRAMES) return;
      this.commitFloating();
      this.activeFrameIndex = index;
      this.clearHistory();
      if (this.onFrameChanged) this.onFrameChanged(this.activeFrameIndex);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    pushHistory() {
      this.undoStack.push(cloneGrid(this.getActiveGrid()));
      if (this.undoStack.length > this.maxHistory) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }

    clearHistory() {
      this.undoStack = [];
      this.redoStack = [];
    }

    undo() {
      if (this.hasFloating()) {
        return this.cancelFloating();
      }
      if (this.undoStack.length === 0) return false;
      this.redoStack.push(cloneGrid(this.getActiveGrid()));
      this.frames[this.activeFrameIndex] = this.undoStack.pop();
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    redo() {
      if (this.hasFloating()) {
        this.commitFloating();
      }
      if (this.redoStack.length === 0) return false;
      this.undoStack.push(cloneGrid(this.getActiveGrid()));
      this.frames[this.activeFrameIndex] = this.redoStack.pop();
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    setPixel(x, y, color) {
      if (x < 0 || x >= FRAME_WIDTH || y < 0 || y >= FRAME_HEIGHT) return;
      const grid = this.getActiveGrid();
      grid[y][x] = color ? 1 : 0;
    }

    getPixel(x, y) {
      if (x < 0 || x >= FRAME_WIDTH || y < 0 || y >= FRAME_HEIGHT) return 0;
      return this.getActiveGrid()[y][x];
    }

    clear(fillVal = 0) {
      this.cancelFloating();
      this.pushHistory();
      this.frames[this.activeFrameIndex] = createBlankGrid(fillVal);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    invert() {
      if (this.hasSelection()) {
        return this.invertSelection();
      }
      this.commitFloating();
      this.pushHistory();
      const grid = this.getActiveGrid();
      for (let y = 0; y < FRAME_HEIGHT; y++) {
        for (let x = 0; x < FRAME_WIDTH; x++) {
          grid[y][x] = grid[y][x] ? 0 : 1;
        }
      }
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    shift(dx, dy, wrap = false) {
      if (this.hasFloatingText()) {
        this.moveFloatingText(dx, dy);
        return;
      }
      if (this.hasFloatingShape()) {
        this.moveFloatingShape(dx, dy);
        return;
      }
      if (this.hasSelection()) {
        this.moveSelection(dx, dy);
        return;
      }
      this.pushHistory();
      const src = cloneGrid(this.getActiveGrid());
      const dst = this.getActiveGrid();

      for (let y = 0; y < FRAME_HEIGHT; y++) {
        for (let x = 0; x < FRAME_WIDTH; x++) {
          let sx = x - dx;
          let sy = y - dy;

          if (wrap) {
            sx = (sx % FRAME_WIDTH + FRAME_WIDTH) % FRAME_WIDTH;
            sy = (sy % FRAME_HEIGHT + FRAME_HEIGHT) % FRAME_HEIGHT;
            dst[y][x] = src[sy][sx];
          } else {
            if (sx >= 0 && sx < FRAME_WIDTH && sy >= 0 && sy < FRAME_HEIGHT) {
              dst[y][x] = src[sy][sx];
            } else {
              dst[y][x] = 0;
            }
          }
        }
      }
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    loadPreset(presetName) {
      if (!PRESETS[presetName]) return false;
      this.cancelFloating();
      this.pushHistory();
      this.frames[this.activeFrameIndex] = PRESETS[presetName]();
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    copyFrame(sourceIdx, targetIdx) {
      if (sourceIdx < 0 || sourceIdx >= MAX_FRAMES) return;
      if (targetIdx < 0 || targetIdx >= MAX_FRAMES) return;
      if (sourceIdx === this.activeFrameIndex && this.hasFloating()) {
        this.commitFloating();
      }
      this.frames[targetIdx] = cloneGrid(this.frames[sourceIdx]);
      if (targetIdx === this.activeFrameIndex && this.onCanvasUpdated) {
        this.onCanvasUpdated(this.getActiveGrid());
      }
    }

    hasSelection() {
      return Boolean(this.selection && this.selection.w > 0 && this.selection.h > 0);
    }

    hasFloatingText() {
      return Boolean(this.floatingText);
    }

    hasFloatingShape() {
      return Boolean(this.floatingShape);
    }

    hasFloating() {
      return this.hasSelection() || this.hasFloatingText() || this.hasFloatingShape();
    }

    getCompositeGrid() {
      if (!this.hasFloating()) {
        return this.getActiveGrid();
      }
      const composite = cloneGrid(this.getActiveGrid());
      if (this.selection && this.selection.lifted && this.selection.buffer) {
        const { x, y, w, h, buffer, transparent } = this.selection;
        for (let row = 0; row < h; row++) {
          const gy = y + row;
          if (gy < 0 || gy >= FRAME_HEIGHT) continue;
          const srcRow = buffer[row];
          for (let col = 0; col < w; col++) {
            const gx = x + col;
            if (gx < 0 || gx >= FRAME_WIDTH) continue;
            const val = srcRow[col];
            if (!transparent || val) {
              composite[gy][gx] = val ? 1 : 0;
            }
          }
        }
      }
      if (this.floatingShape) {
        renderShapeOnGrid(composite, this.floatingShape);
      }
      if (this.floatingText && this.floatingText.text) {
        drawTextOnGrid(composite, this.floatingText.x, this.floatingText.y, this.floatingText.text, this.floatingText);
      }
      return composite;
    }

    commitFloating() {
      const committedText = this.commitFloatingText();
      const committedShape = this.commitFloatingShape();
      const committedSel = this.commitSelection();
      return committedText || committedShape || committedSel;
    }

    cancelFloating() {
      const cancelledText = this.cancelFloatingText();
      const cancelledShape = this.cancelFloatingShape();
      const cancelledSel = this.cancelSelection();
      return cancelledText || cancelledShape || cancelledSel;
    }

    setSelectionRect(x, y, w, h) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
      const x0 = Math.max(0, Math.min(FRAME_WIDTH - 1, Math.round(x)));
      const y0 = Math.max(0, Math.min(FRAME_HEIGHT - 1, Math.round(y)));
      const x1 = Math.max(0, Math.min(FRAME_WIDTH - 1, Math.round(x + w - 1)));
      const y1 = Math.max(0, Math.min(FRAME_HEIGHT - 1, Math.round(y + h - 1)));
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0) + 1;
      const rh = Math.abs(y1 - y0) + 1;
      this.selection = {
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        lifted: false,
        buffer: null,
        preLiftGrid: null,
        transparent: this.selectionTransparent,
        dragMode: null,
        dragOffsetX: 0,
        dragOffsetY: 0,
      };
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return this.selection;
    }

    isPointInSelection(x, y) {
      if (!this.hasSelection() || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      const s = this.selection;
      return x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h;
    }

    liftSelection() {
      if (!this.hasSelection()) return false;
      const s = this.selection;
      if (s.lifted && s.buffer) return true;
      const grid = this.getActiveGrid();
      s.preLiftGrid = cloneGrid(grid);
      this.pushHistory();
      const buf = new Array(s.h);
      for (let row = 0; row < s.h; row++) {
        buf[row] = new Uint8Array(s.w);
        const gy = s.y + row;
        if (gy < 0 || gy >= FRAME_HEIGHT) continue;
        for (let col = 0; col < s.w; col++) {
          const gx = s.x + col;
          if (gx < 0 || gx >= FRAME_WIDTH) continue;
          buf[row][col] = grid[gy][gx];
          grid[gy][gx] = 0;
        }
      }
      s.buffer = buf;
      s.lifted = true;
      return true;
    }

    moveSelection(dx, dy) {
      if (!this.hasSelection() || !Number.isFinite(dx) || !Number.isFinite(dy)) return false;
      this.liftSelection();
      this.selection.x += Math.round(dx);
      this.selection.y += Math.round(dy);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    moveSelectionTo(nx, ny) {
      if (!this.hasSelection() || !Number.isFinite(nx) || !Number.isFinite(ny)) return false;
      this.liftSelection();
      this.selection.x = Math.round(nx);
      this.selection.y = Math.round(ny);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    commitSelection() {
      if (!this.selection) return false;
      const s = this.selection;
      if (s.lifted && s.buffer) {
        const grid = this.getActiveGrid();
        for (let row = 0; row < s.h; row++) {
          const gy = s.y + row;
          if (gy < 0 || gy >= FRAME_HEIGHT) continue;
          const srcRow = s.buffer[row];
          for (let col = 0; col < s.w; col++) {
            const gx = s.x + col;
            if (gx < 0 || gx >= FRAME_WIDTH) continue;
            const val = srcRow[col];
            if (!s.transparent || val) {
              grid[gy][gx] = val ? 1 : 0;
            }
          }
        }
      }
      this.selection = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    cancelSelection() {
      if (!this.selection) return false;
      const s = this.selection;
      if (s.lifted && s.preLiftGrid) {
        this.frames[this.activeFrameIndex] = s.preLiftGrid;
        if (this.undoStack.length > 0) {
          this.undoStack.pop();
        }
      }
      this.selection = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    copySelection() {
      if (!this.hasSelection()) return false;
      const s = this.selection;
      const buf = new Array(s.h);
      if (s.lifted && s.buffer) {
        for (let row = 0; row < s.h; row++) {
          buf[row] = new Uint8Array(s.buffer[row]);
        }
      } else {
        const grid = this.getActiveGrid();
        for (let row = 0; row < s.h; row++) {
          buf[row] = new Uint8Array(s.w);
          const gy = s.y + row;
          if (gy < 0 || gy >= FRAME_HEIGHT) continue;
          for (let col = 0; col < s.w; col++) {
            const gx = s.x + col;
            if (gx >= 0 && gx < FRAME_WIDTH) {
              buf[row][col] = grid[gy][gx];
            }
          }
        }
      }
      this.clipboard = { w: s.w, h: s.h, buffer: buf };
      return true;
    }

    deleteSelection() {
      if (!this.hasSelection()) return false;
      const s = this.selection;
      if (!s.lifted) {
        this.pushHistory();
        const grid = this.getActiveGrid();
        for (let row = 0; row < s.h; row++) {
          const gy = s.y + row;
          if (gy < 0 || gy >= FRAME_HEIGHT) continue;
          for (let col = 0; col < s.w; col++) {
            const gx = s.x + col;
            if (gx >= 0 && gx < FRAME_WIDTH) {
              grid[gy][gx] = 0;
            }
          }
        }
      }
      this.selection = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    cutSelection() {
      if (!this.copySelection()) return false;
      return this.deleteSelection();
    }

    pasteClipboard(x = null, y = null) {
      if (!this.clipboard || !this.clipboard.buffer) return false;
      this.commitFloating();
      const { w, h, buffer } = this.clipboard;
      const copyBuf = new Array(h);
      for (let row = 0; row < h; row++) {
        copyBuf[row] = new Uint8Array(buffer[row]);
      }
      const px = Number.isFinite(x) ? Math.round(x) : Math.floor((FRAME_WIDTH - w) / 2);
      const py = Number.isFinite(y) ? Math.round(y) : Math.floor((FRAME_HEIGHT - h) / 2);
      const preLiftGrid = cloneGrid(this.getActiveGrid());
      this.pushHistory();
      this.currentTool = 'select';
      this.selection = {
        x: px,
        y: py,
        w,
        h,
        lifted: true,
        buffer: copyBuf,
        preLiftGrid,
        transparent: this.selectionTransparent,
        dragMode: null,
        dragOffsetX: 0,
        dragOffsetY: 0,
      };
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    flipSelectionHorizontal() {
      if (!this.hasSelection()) return false;
      this.liftSelection();
      const { w, h, buffer } = this.selection;
      for (let row = 0; row < h; row++) {
        const r = buffer[row];
        for (let col = 0; col < Math.floor(w / 2); col++) {
          const tmp = r[col];
          r[col] = r[w - 1 - col];
          r[w - 1 - col] = tmp;
        }
      }
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    flipSelectionVertical() {
      if (!this.hasSelection()) return false;
      this.liftSelection();
      const { h, buffer } = this.selection;
      for (let row = 0; row < Math.floor(h / 2); row++) {
        const tmp = buffer[row];
        buffer[row] = buffer[h - 1 - row];
        buffer[h - 1 - row] = tmp;
      }
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    invertSelection() {
      if (!this.hasSelection()) return false;
      this.liftSelection();
      const { w, h, buffer } = this.selection;
      for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
          buffer[row][col] = buffer[row][col] ? 0 : 1;
        }
      }
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    setSelectionTransparent(val) {
      this.selectionTransparent = Boolean(val);
      if (this.selection) {
        this.selection.transparent = this.selectionTransparent;
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      }
    }

    isPointInFloatingText(x, y, pad = 2) {
      if (!this.floatingText || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      const ft = this.floatingText;
      const w = Math.max(6 * (ft.scale || 1), ft.width || 0);
      const h = Math.max(7 * (ft.scale || 1), ft.height || 0);
      return x >= ft.x - pad && x < ft.x + w + pad && y >= ft.y - pad && y < ft.y + h + pad;
    }

    createFloatingText(x, y, options = {}) {
      this.commitFloating();
      const merged = { ...this.textOptions, ...(options || {}) };
      const scale = Math.max(1, Math.min(4, Math.round(Number(merged.scale) || 1)));
      const text = String(merged.text ?? '');
      const measured = measureTextOnGrid(text, { scale });
      const w = Math.max(6 * scale, measured.width);
      const h = Math.max(7 * scale, measured.height);
      const cx = Number.isFinite(x) ? Math.round(x) : Math.floor((FRAME_WIDTH - w) / 2);
      const cy = Number.isFinite(y) ? Math.round(y) : Math.floor((FRAME_HEIGHT - h) / 2);
      this.floatingText = {
        x: Math.max(-w + 4, Math.min(FRAME_WIDTH - 4, cx)),
        y: Math.max(-h + 4, Math.min(FRAME_HEIGHT - 4, cy)),
        text,
        scale,
        color: merged.color !== undefined ? merged.color : 1,
        align: merged.align || 'left',
        width: w,
        height: h,
        dragOffsetX: 0,
        dragOffsetY: 0,
      };
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return this.floatingText;
    }

    updateFloatingText(partial = {}) {
      if (!this.floatingText || !partial || typeof partial !== 'object') return null;
      const ft = this.floatingText;
      if (partial.text !== undefined) {
        ft.text = String(partial.text);
        this.textOptions.text = ft.text;
      }
      if (partial.scale !== undefined) {
        ft.scale = Math.max(1, Math.min(4, Math.round(Number(partial.scale) || 1)));
        this.textOptions.scale = ft.scale;
      }
      if (partial.color !== undefined) {
        ft.color = partial.color;
        this.textOptions.color = ft.color;
      }
      if (partial.align !== undefined) {
        ft.align = partial.align;
        this.textOptions.align = ft.align;
      }
      const measured = measureTextOnGrid(ft.text, { scale: ft.scale });
      ft.width = Math.max(6 * ft.scale, measured.width);
      ft.height = Math.max(7 * ft.scale, measured.height);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return ft;
    }

    moveFloatingText(dx, dy) {
      if (!this.floatingText || !Number.isFinite(dx) || !Number.isFinite(dy)) return false;
      this.floatingText.x += Math.round(dx);
      this.floatingText.y += Math.round(dy);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    moveFloatingTextTo(nx, ny) {
      if (!this.floatingText || !Number.isFinite(nx) || !Number.isFinite(ny)) return false;
      const ft = this.floatingText;
      ft.x = Math.max(-ft.width + 4, Math.min(FRAME_WIDTH - 4, Math.round(nx)));
      ft.y = Math.max(-ft.height + 4, Math.min(FRAME_HEIGHT - 4, Math.round(ny)));
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    centerFloatingText() {
      if (!this.floatingText) {
        return this.createFloatingText(null, null, this.textOptions);
      }
      const ft = this.floatingText;
      ft.x = Math.floor((FRAME_WIDTH - ft.width) / 2);
      ft.y = Math.floor((FRAME_HEIGHT - ft.height) / 2);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return ft;
    }

    commitFloatingText() {
      if (!this.floatingText) return false;
      const ft = this.floatingText;
      if (ft.text) {
        this.pushHistory();
        drawTextOnGrid(this.getActiveGrid(), ft.x, ft.y, ft.text, ft);
      }
      this.floatingText = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    cancelFloatingText() {
      if (!this.floatingText) return false;
      this.floatingText = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    isPointInFloatingShape(x, y, pad = 2) {
      if (!this.floatingShape || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      const fs = this.floatingShape;
      return x >= fs.x - pad && x < fs.x + fs.w + pad && y >= fs.y - pad && y < fs.y + fs.h + pad;
    }

    createFloatingShape(kind, x0, y0, x1, y1, color = 1) {
      if (!isShapeTool(kind)) return null;
      this.commitFloating();
      const rx0 = Math.round(x0);
      const ry0 = Math.round(y0);
      const rx1 = Math.round(x1);
      const ry1 = Math.round(y1);
      let shape;
      if (kind === 'line') {
        const bx = Math.min(rx0, rx1);
        const by = Math.min(ry0, ry1);
        const bw = Math.abs(rx1 - rx0) + 1;
        const bh = Math.abs(ry1 - ry0) + 1;
        shape = { kind, x: bx, y: by, w: bw, h: bh, x0: rx0, y0: ry0, x1: rx1, y1: ry1, cx: 0, cy: 0, r: 0, color };
      } else if (kind === 'rect' || kind === 'rect_fill') {
        const bx = Math.min(rx0, rx1);
        const by = Math.min(ry0, ry1);
        const bw = Math.max(1, Math.abs(rx1 - rx0));
        const bh = Math.max(1, Math.abs(ry1 - ry0));
        shape = { kind, x: bx, y: by, w: bw, h: bh, x0: bx, y0: by, x1: bx + bw, y1: by + bh, cx: 0, cy: 0, r: 0, color };
      } else {
        const r = Math.round(Math.hypot(rx1 - rx0, ry1 - ry0));
        const bx = rx0 - r;
        const by = ry0 - r;
        const size = r * 2 + 1;
        shape = { kind, x: bx, y: by, w: size, h: size, x0: bx, y0: by, x1: bx + size, y1: by + size, cx: rx0, cy: ry0, r, color };
      }
      shape.dragMode = null;
      shape.dragOffsetX = 0;
      shape.dragOffsetY = 0;
      this.floatingShape = shape;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return this.floatingShape;
    }

    moveFloatingShape(dx, dy) {
      if (!this.floatingShape || !Number.isFinite(dx) || !Number.isFinite(dy)) return false;
      const ix = Math.round(dx);
      const iy = Math.round(dy);
      const fs = this.floatingShape;
      fs.x += ix;
      fs.y += iy;
      fs.x0 += ix;
      fs.y0 += iy;
      fs.x1 += ix;
      fs.y1 += iy;
      fs.cx += ix;
      fs.cy += iy;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
      return true;
    }

    moveFloatingShapeTo(nx, ny) {
      if (!this.floatingShape || !Number.isFinite(nx) || !Number.isFinite(ny)) return false;
      const fs = this.floatingShape;
      const cx = Math.max(-fs.w + 4, Math.min(FRAME_WIDTH - 4, Math.round(nx)));
      const cy = Math.max(-fs.h + 4, Math.min(FRAME_HEIGHT - 4, Math.round(ny)));
      return this.moveFloatingShape(cx - fs.x, cy - fs.y);
    }

    centerFloatingShape() {
      if (!this.floatingShape) return null;
      const fs = this.floatingShape;
      const tx = Math.floor((FRAME_WIDTH - fs.w) / 2);
      const ty = Math.floor((FRAME_HEIGHT - fs.h) / 2);
      this.moveFloatingShape(tx - fs.x, ty - fs.y);
      return fs;
    }

    commitFloatingShape() {
      if (!this.floatingShape) return false;
      const fs = this.floatingShape;
      this.pushHistory();
      renderShapeOnGrid(this.getActiveGrid(), fs);
      this.floatingShape = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    cancelFloatingShape() {
      if (!this.floatingShape) return false;
      this.floatingShape = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    setTextOptions(partial = {}) {
      if (!partial || typeof partial !== 'object') return;
      if (partial.text !== undefined) this.textOptions.text = String(partial.text);
      if (partial.scale !== undefined) {
        this.textOptions.scale = Math.max(1, Math.min(4, Math.round(Number(partial.scale) || 1)));
      }
      if (partial.color !== undefined) this.textOptions.color = partial.color;
      if (partial.align !== undefined) this.textOptions.align = partial.align;
      if (this.floatingText) {
        this.updateFloatingText(partial);
      }
    }

    drawText(x, y, text, options = {}) {
      const str = String(text ?? '');
      if (!str) return { width: 0, height: 0, lines: [] };
      const merged = { ...this.textOptions, ...options };
      this.pushHistory();
      const dims = drawTextOnGrid(this.getActiveGrid(), x, y, str, merged);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return dims;
    }

    previewText(x, y) {
      const base = this.previewGrid || this.getActiveGrid();
      const temp = cloneGrid(base);
      if (this.textOptions && this.textOptions.text) {
        drawTextOnGrid(temp, x, y, this.textOptions.text, this.textOptions);
      }
      return temp;
    }

    // Pointer events on editor canvas
    startPointerDraw(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < 0 || x >= FRAME_WIDTH || y < 0 || y >= FRAME_HEIGHT) return;
      x = Math.round(x);
      y = Math.round(y);

      if (this.currentTool === 'select') {
        this.commitFloatingText();
        this.commitFloatingShape();
        if (this.isPointInSelection(x, y)) {
          this.liftSelection();
          this.selection.dragMode = 'move';
          this.selection.dragOffsetX = x - this.selection.x;
          this.selection.dragOffsetY = y - this.selection.y;
          this.isDrawing = true;
          this.dragStart = { x, y };
          if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
          return;
        }
        this.commitSelection();
        this.isDrawing = true;
        this.dragStart = { x, y };
        this.selection = {
          x,
          y,
          w: 1,
          h: 1,
          lifted: false,
          buffer: null,
          preLiftGrid: null,
          transparent: this.selectionTransparent,
          dragMode: 'marquee',
          dragOffsetX: 0,
          dragOffsetY: 0,
        };
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        return;
      }

      if (this.currentTool === 'text') {
        this.commitSelection();
        this.commitFloatingShape();
        if (this.hasFloatingText()) {
          if (this.isPointInFloatingText(x, y, 2)) {
            this.isDrawing = true;
            this.dragStart = { x, y };
            this.floatingText.dragOffsetX = x - this.floatingText.x;
            this.floatingText.dragOffsetY = y - this.floatingText.y;
            return;
          }
          // PowerPoint/Word behavior: clicking outside commits the active floating text box
          this.commitFloatingText();
          return;
        }
        this.createFloatingText(x, y, this.textOptions);
        this.isDrawing = true;
        this.dragStart = { x, y };
        this.floatingText.dragOffsetX = 0;
        this.floatingText.dragOffsetY = 0;
        return;
      }

      if (isShapeTool(this.currentTool)) {
        this.commitSelection();
        this.commitFloatingText();
        if (this.hasFloatingShape()) {
          if (this.isPointInFloatingShape(x, y, 2)) {
            this.floatingShape.dragMode = 'move';
            this.floatingShape.dragOffsetX = x - this.floatingShape.x;
            this.floatingShape.dragOffsetY = y - this.floatingShape.y;
            this.isDrawing = true;
            this.dragStart = { x, y };
            return;
          }
          this.commitFloatingShape();
          this._shapeJustCommitted = true;
        } else {
          this._shapeJustCommitted = false;
        }
        this.previewGrid = cloneGrid(this.getActiveGrid());
        this.isDrawing = true;
        this.dragStart = { x, y };
        return;
      }

      this.commitFloating();
      this.pushHistory();
      this.isDrawing = true;
      this.dragStart = { x, y };

      if (this.currentTool === 'pencil' || this.currentTool === 'eraser') {
        const color = this.currentTool === 'pencil' ? 1 : 0;
        this.setPixel(x, y, color);
        if (this.brushSize > 1) {
          drawCircleOnGrid(this.getActiveGrid(), x, y, this.brushSize - 1, true, color);
        }
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      } else {
        // Shape tools: make preview grid
        this.previewGrid = cloneGrid(this.getActiveGrid());
      }
    }

    movePointerDraw(x, y) {
      if (!this.isDrawing || !Number.isFinite(x) || !Number.isFinite(y)) return;
      x = Math.max(0, Math.min(FRAME_WIDTH - 1, Math.round(x)));
      y = Math.max(0, Math.min(FRAME_HEIGHT - 1, Math.round(y)));

      if (this.currentTool === 'select' && this.selection) {
        if (this.selection.dragMode === 'move') {
          this.moveSelectionTo(x - this.selection.dragOffsetX, y - this.selection.dragOffsetY);
        } else if (this.selection.dragMode === 'marquee' && this.dragStart) {
          const rx = Math.min(this.dragStart.x, x);
          const ry = Math.min(this.dragStart.y, y);
          const rw = Math.abs(x - this.dragStart.x) + 1;
          const rh = Math.abs(y - this.dragStart.y) + 1;
          this.selection.x = rx;
          this.selection.y = ry;
          this.selection.w = rw;
          this.selection.h = rh;
          if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        }
        return;
      }

      if (this.currentTool === 'text' && this.floatingText) {
        this.moveFloatingTextTo(x - this.floatingText.dragOffsetX, y - this.floatingText.dragOffsetY);
        return;
      }

      if (isShapeTool(this.currentTool) && this.floatingShape && this.floatingShape.dragMode === 'move') {
        this.moveFloatingShapeTo(x - this.floatingShape.dragOffsetX, y - this.floatingShape.dragOffsetY);
        return;
      }

      if (this.currentTool === 'pencil' || this.currentTool === 'eraser') {
        const color = this.currentTool === 'pencil' ? 1 : 0;
        if (this.dragStart) {
          drawLineOnGrid(this.getActiveGrid(), this.dragStart.x, this.dragStart.y, x, y, color);
          if (this.brushSize > 1) {
            drawCircleOnGrid(this.getActiveGrid(), x, y, this.brushSize - 1, true, color);
          }
        }
        this.dragStart = { x, y };
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      } else if (this.previewGrid && this.dragStart) {
        // Render shape onto a copy for live drag preview
        const temp = cloneGrid(this.previewGrid);
        const color = 1;
        if (this.currentTool === 'line') {
          drawLineOnGrid(temp, this.dragStart.x, this.dragStart.y, x, y, color);
        } else if (this.currentTool === 'rect') {
          drawRectOnGrid(temp, this.dragStart.x, this.dragStart.y, x - this.dragStart.x, y - this.dragStart.y, false, color);
        } else if (this.currentTool === 'rect_fill') {
          drawRectOnGrid(temp, this.dragStart.x, this.dragStart.y, x - this.dragStart.x, y - this.dragStart.y, true, color);
        } else if (this.currentTool === 'circle' || this.currentTool === 'circle_fill') {
          const r = Math.round(Math.hypot(x - this.dragStart.x, y - this.dragStart.y));
          drawCircleOnGrid(temp, this.dragStart.x, this.dragStart.y, r, this.currentTool === 'circle_fill', color);
        }
        if (this.onCanvasUpdated) this.onCanvasUpdated(temp);
      }
    }

    endPointerDraw(x, y) {
      if (!this.isDrawing) return;
      this.isDrawing = false;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        this.previewGrid = null;
        this.dragStart = null;
        if (this.selection) this.selection.dragMode = null;
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        return;
      }
      x = Math.max(0, Math.min(FRAME_WIDTH - 1, Math.round(x)));
      y = Math.max(0, Math.min(FRAME_HEIGHT - 1, Math.round(y)));

      if (this.currentTool === 'select' && this.selection) {
        const mode = this.selection.dragMode;
        this.selection.dragMode = null;
        this.dragStart = null;
        if (mode === 'marquee' && this.selection.w <= 1 && this.selection.h <= 1) {
          this.selection = null;
        }
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        return;
      }

      if (this.currentTool === 'text' && this.floatingText) {
        this.dragStart = null;
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        return;
      }

      if (isShapeTool(this.currentTool) && this.floatingShape && this.floatingShape.dragMode === 'move') {
        this.floatingShape.dragMode = null;
        this.dragStart = null;
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getCompositeGrid());
        return;
      }

      if (isShapeTool(this.currentTool) && this.previewGrid && this.dragStart) {
        const wasJustCommitted = this._shapeJustCommitted;
        this._shapeJustCommitted = false;
        if (wasJustCommitted && x === this.dragStart.x && y === this.dragStart.y) {
          this.previewGrid = null;
          this.dragStart = null;
          if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
          return;
        }
        this.createFloatingShape(this.currentTool, this.dragStart.x, this.dragStart.y, x, y, 1);
        this.previewGrid = null;
        this.dragStart = null;
        return;
      }

      if (this.previewGrid && this.dragStart) {
        const grid = this.getActiveGrid();
        const color = 1;
        if (this.currentTool === 'line') {
          drawLineOnGrid(grid, this.dragStart.x, this.dragStart.y, x, y, color);
        } else if (this.currentTool === 'rect') {
          drawRectOnGrid(grid, this.dragStart.x, this.dragStart.y, x - this.dragStart.x, y - this.dragStart.y, false, color);
        } else if (this.currentTool === 'rect_fill') {
          drawRectOnGrid(grid, this.dragStart.x, this.dragStart.y, x - this.dragStart.x, y - this.dragStart.y, true, color);
        } else if (this.currentTool === 'circle' || this.currentTool === 'circle_fill') {
          const r = Math.round(Math.hypot(x - this.dragStart.x, y - this.dragStart.y));
          drawCircleOnGrid(grid, this.dragStart.x, this.dragStart.y, r, this.currentTool === 'circle_fill', color);
        }
        this.previewGrid = null;
      }
      this.dragStart = null;
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    // Export formats
    encodeActiveFrame() {
      return encodeBitmapFrame(this.getCompositeGrid());
    }

    loadActiveFrameFromBytes(bytes) {
      this.pushHistory();
      this.frames[this.activeFrameIndex] = decodeBitmapFrame(bytes);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    toHex() {
      const bytes = this.encodeActiveFrame();
      return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    loadFromHex(hexStr) {
      const clean = hexStr.replace(/[^0-9a-fA-F]/g, '');
      if (clean.length < FRAME_BYTES * 2) {
        throw new Error(`Hex string must have at least ${FRAME_BYTES * 2} characters.`);
      }
      const bytes = new Uint8Array(FRAME_BYTES);
      for (let i = 0; i < FRAME_BYTES; i++) {
        bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
      }
      this.loadActiveFrameFromBytes(bytes);
    }

    toKinexBasic() {
      return `display image ${this.activeFrameIndex}`;
    }

    buildImageArea() {
      const area = new Uint8Array(MAX_FRAMES * FRAME_BYTES);
      let maxFrameWithData = -1;
      for (let i = 0; i < MAX_FRAMES; i++) {
        const grid = (i === this.activeFrameIndex) ? this.getCompositeGrid() : this.frames[i];
        if (grid && grid.some(row => row && row.some(p => p !== 0))) {
          maxFrameWithData = i;
        }
        const frameBytes = encodeBitmapFrame(grid || createBlankGrid(0));
        area.set(frameBytes, i * FRAME_BYTES);
      }
      const usableLength = (maxFrameWithData >= 0) ? (maxFrameWithData + 1) * FRAME_BYTES : 0;
      return { area, usableLength };
    }

    toPython() {
      return `# K'NEX Flow LCD Frame ${this.activeFrameIndex}\n` +
             `from knexflow_library.image import decode_bitmap_frame\n` +
             `frame_bytes = bytes.fromhex("${this.toHex()}")\n` +
             `grid = decode_bitmap_frame(frame_bytes)\n`;
    }

    /**
     * Dither or decode an ImageData object (RGBA) into 128x64 binary grid.
     * When method === 'auto', detects LCD Studio theme exports for lossless
     * bit-exact re-import, bimodal pixel art for crisp auto-polarity thresholding,
     * and falls back to Floyd-Steinberg dithering for continuous-tone photos.
     */
    loadFromImageData(imageData, threshold = 128, method = 'floyd-steinberg') {
      const w = imageData.width;
      const h = imageData.height;
      const data = imageData.data;

      this.cancelFloating();

      if (method === 'auto') {
        const LCD_EXPORT_THEMES = [
          { bg: [4, 16, 7], off: [10, 34, 17], on: [34, 197, 94] },
          { bg: [24, 10, 1], off: [46, 20, 3], on: [245, 158, 11] },
          { bg: [11, 17, 32], off: [30, 41, 59], on: [248, 250, 252] },
        ];
        const rgbDist = (r, g, b, c) => Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]);
        const pixelCount = w * h;
        let opaqueCount = 0;
        for (let i = 0; i < pixelCount; i++) {
          if (data[i * 4 + 3] >= 128) opaqueCount++;
        }

        if (opaqueCount > 0) {
          let matchedTheme = null;
          for (const theme of LCD_EXPORT_THEMES) {
            let matches = 0;
            for (let i = 0; i < pixelCount; i++) {
              if (data[i * 4 + 3] < 128) continue;
              const r = data[i * 4];
              const g = data[i * 4 + 1];
              const b = data[i * 4 + 2];
              const minD = Math.min(
                rgbDist(r, g, b, theme.bg),
                rgbDist(r, g, b, theme.off),
                rgbDist(r, g, b, theme.on)
              );
              if (minD <= 12) matches++;
            }
            if (matches / opaqueCount >= 0.98) {
              matchedTheme = theme;
              break;
            }
          }

          if (matchedTheme) {
            this.pushHistory();
            const grid = this.getActiveGrid();
            for (let y = 0; y < Math.min(h, FRAME_HEIGHT); y++) {
              for (let x = 0; x < Math.min(w, FRAME_WIDTH); x++) {
                const i = y * w + x;
                if (data[i * 4 + 3] < 128) {
                  grid[y][x] = 0;
                  continue;
                }
                const r = data[i * 4];
                const g = data[i * 4 + 1];
                const b = data[i * 4 + 2];
                const dOn = rgbDist(r, g, b, matchedTheme.on);
                const dOff = Math.min(rgbDist(r, g, b, matchedTheme.off), rgbDist(r, g, b, matchedTheme.bg));
                grid[y][x] = dOn < dOff ? 1 : 0;
              }
            }
            if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
            return { mode: 'lcd-exact' };
          }
        }
      }

      // Extract luminance
      const lum = new Float32Array(w * h);
      let minL = 255;
      let maxL = 0;
      let opaqueCount = 0;
      for (let i = 0; i < w * h; i++) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        const a = data[i * 4 + 3];
        if (a < 128) {
          lum[i] = 255; // transparent -> background
        } else {
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          lum[i] = l;
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
          opaqueCount++;
        }
      }

      let effectiveMethod = method;
      let invertPolarity = false;

      if (method === 'auto') {
        const mid = (minL + maxL) / 2;
        let bimodalMatches = 0;
        let borderOpaque = 0;
        let borderDark = 0;
        let borderVeryDark = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            if (data[idx * 4 + 3] < 128) continue;
            const l = lum[idx];
            if (Math.abs(l - minL) <= 24 || Math.abs(l - maxL) <= 24) {
              bimodalMatches++;
            }
            if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
              borderOpaque++;
              if (l < mid) borderDark++;
              if (l < 60) borderVeryDark++;
            }
          }
        }

        if (opaqueCount > 0 && (maxL - minL) >= 40 && (bimodalMatches / opaqueCount) >= 0.92) {
          effectiveMethod = 'threshold';
          threshold = mid;
          invertPolarity = borderOpaque > 0 && (borderDark / borderOpaque) > 0.55;
        } else {
          effectiveMethod = 'floyd-steinberg';
          invertPolarity = borderOpaque > 0 && (borderVeryDark / borderOpaque) > 0.65;
        }
      }

      this.pushHistory();
      const grid = this.getActiveGrid();

      if (effectiveMethod === 'floyd-steinberg') {
        for (let y = 0; y < Math.min(h, FRAME_HEIGHT); y++) {
          for (let x = 0; x < Math.min(w, FRAME_WIDTH); x++) {
            const idx = y * w + x;
            const oldVal = lum[idx];
            const newVal = oldVal < threshold ? 0 : 255;
            grid[y][x] = invertPolarity ? (newVal === 255 ? 1 : 0) : (newVal === 0 ? 1 : 0);
            const err = oldVal - newVal;

            if (x + 1 < w) lum[idx + 1] += err * (7 / 16);
            if (y + 1 < h) {
              if (x - 1 >= 0) lum[(y + 1) * w + (x - 1)] += err * (3 / 16);
              lum[(y + 1) * w + x] += err * (5 / 16);
              if (x + 1 < w) lum[(y + 1) * w + (x + 1)] += err * (1 / 16);
            }
          }
        }
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
        return { mode: 'floyd-steinberg' };
      }

      // Simple threshold
      for (let y = 0; y < Math.min(h, FRAME_HEIGHT); y++) {
        for (let x = 0; x < Math.min(w, FRAME_WIDTH); x++) {
          const isDark = lum[y * w + x] < threshold;
          grid[y][x] = invertPolarity ? (isDark ? 0 : 1) : (isDark ? 1 : 0);
        }
      }

      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return { mode: method === 'auto' ? 'bimodal-threshold' : 'threshold' };
    }

    // Animation playback controls
    startAnimation(callback) {
      if (this.isPlaying) return;
      this.commitFloating();
      this.isPlaying = true;
      const intervalMs = Math.max(50, Math.round(1000 / this.fps));
      this.animInterval = setInterval(() => {
        let next = (this.activeFrameIndex + 1) % MAX_FRAMES;
        this.activeFrameIndex = next;
        if (callback) callback(this.activeFrameIndex, this.getActiveGrid());
        if (this.onFrameChanged) this.onFrameChanged(this.activeFrameIndex);
        if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      }, intervalMs);
    }

    stopAnimation() {
      if (!this.isPlaying) return;
      this.isPlaying = false;
      if (this.animInterval) {
        clearInterval(this.animInterval);
        this.animInterval = null;
      }
    }
  }

  // Export static helpers alongside class
  KnexImageEditor.FRAME_WIDTH = FRAME_WIDTH;
  KnexImageEditor.FRAME_HEIGHT = FRAME_HEIGHT;
  KnexImageEditor.FRAME_BYTES = FRAME_BYTES;
  KnexImageEditor.MAX_FRAMES = MAX_FRAMES;
  KnexImageEditor.createBlankGrid = createBlankGrid;
  KnexImageEditor.cloneGrid = cloneGrid;
  KnexImageEditor.encodeBitmapFrame = encodeBitmapFrame;
  KnexImageEditor.decodeBitmapFrame = decodeBitmapFrame;
  KnexImageEditor.drawLine = drawLineOnGrid;
  KnexImageEditor.drawRect = drawRectOnGrid;
  KnexImageEditor.drawCircle = drawCircleOnGrid;
  KnexImageEditor.BITMAP_FONT_5X7 = BITMAP_FONT_5X7;
  KnexImageEditor.measureText = measureTextOnGrid;
  KnexImageEditor.drawText = drawTextOnGrid;
  KnexImageEditor.PRESETS = PRESETS;
  KnexImageEditor.buildImageArea = (frames) => {
    const area = new Uint8Array(MAX_FRAMES * FRAME_BYTES);
    if (!Array.isArray(frames)) return { area, usableLength: 0 };
    let maxIndex = -1;
    for (let i = 0; i < Math.min(frames.length, MAX_FRAMES); i++) {
      const item = frames[i];
      let bytes = null;
      if (item instanceof Uint8Array && item.length === FRAME_BYTES) {
        bytes = item;
      } else if (Array.isArray(item)) {
        bytes = encodeBitmapFrame(item);
      }
      if (bytes) {
        area.set(bytes, i * FRAME_BYTES);
        if (bytes.some(b => b !== 0)) maxIndex = i;
      }
    }
    return { area, usableLength: maxIndex >= 0 ? (maxIndex + 1) * FRAME_BYTES : 0 };
  };

  return KnexImageEditor;
});
