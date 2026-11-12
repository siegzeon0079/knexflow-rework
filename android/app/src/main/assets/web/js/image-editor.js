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
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);

    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;

    while (true) {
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

      this.currentTool = options.tool || 'pencil'; // 'pencil', 'eraser', 'line', 'rect', 'rect_fill', 'circle', 'circle_fill'
      this.brushSize = 1;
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
      if (this.undoStack.length === 0) return false;
      this.redoStack.push(cloneGrid(this.getActiveGrid()));
      this.frames[this.activeFrameIndex] = this.undoStack.pop();
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    redo() {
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
      this.pushHistory();
      this.frames[this.activeFrameIndex] = createBlankGrid(fillVal);
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    invert() {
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
      this.pushHistory();
      this.frames[this.activeFrameIndex] = PRESETS[presetName]();
      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
      return true;
    }

    copyFrame(sourceIdx, targetIdx) {
      if (sourceIdx < 0 || sourceIdx >= MAX_FRAMES) return;
      if (targetIdx < 0 || targetIdx >= MAX_FRAMES) return;
      this.frames[targetIdx] = cloneGrid(this.frames[sourceIdx]);
      if (targetIdx === this.activeFrameIndex && this.onCanvasUpdated) {
        this.onCanvasUpdated(this.getActiveGrid());
      }
    }

    // Pointer events on editor canvas
    startPointerDraw(x, y) {
      if (x < 0 || x >= FRAME_WIDTH || y < 0 || y >= FRAME_HEIGHT) return;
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
      if (!this.isDrawing) return;
      x = Math.max(0, Math.min(FRAME_WIDTH - 1, x));
      y = Math.max(0, Math.min(FRAME_HEIGHT - 1, y));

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
      x = Math.max(0, Math.min(FRAME_WIDTH - 1, x));
      y = Math.max(0, Math.min(FRAME_HEIGHT - 1, y));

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
      return encodeBitmapFrame(this.getActiveGrid());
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
        const grid = this.frames[i];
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
     * Dither an ImageData object (RGBA) into 128x64 binary grid.
     */
    loadFromImageData(imageData, threshold = 128, method = 'floyd-steinberg') {
      const w = imageData.width;
      const h = imageData.height;
      const data = imageData.data;

      // Extract luminance
      const lum = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        const a = data[i * 4 + 3];
        if (a < 128) {
          lum[i] = 255; // transparent -> background
        } else {
          lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        }
      }

      this.pushHistory();
      const grid = this.getActiveGrid();

      if (method === 'floyd-steinberg') {
        for (let y = 0; y < Math.min(h, FRAME_HEIGHT); y++) {
          for (let x = 0; x < Math.min(w, FRAME_WIDTH); x++) {
            const idx = y * w + x;
            const oldVal = lum[idx];
            // LCD inverted: dark pixel is 1 (on), light is 0 (off)
            const newVal = oldVal < threshold ? 0 : 255;
            grid[y][x] = newVal === 0 ? 1 : 0;
            const err = oldVal - newVal;

            if (x + 1 < w) lum[idx + 1] += err * (7 / 16);
            if (y + 1 < h) {
              if (x - 1 >= 0) lum[(y + 1) * w + (x - 1)] += err * (3 / 16);
              lum[(y + 1) * w + x] += err * (5 / 16);
              if (x + 1 < w) lum[(y + 1) * w + (x + 1)] += err * (1 / 16);
            }
          }
        }
      } else {
        // Simple threshold
        for (let y = 0; y < Math.min(h, FRAME_HEIGHT); y++) {
          for (let x = 0; x < Math.min(w, FRAME_WIDTH); x++) {
            grid[y][x] = lum[y * w + x] < threshold ? 1 : 0;
          }
        }
      }

      if (this.onCanvasUpdated) this.onCanvasUpdated(this.getActiveGrid());
    }

    // Animation playback controls
    startAnimation(callback) {
      if (this.isPlaying) return;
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
