'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexImageEditor = require('../js/image-editor.js');

test('KnexImageEditor grid creation, dimensions, and blank state', () => {
  const editor = new KnexImageEditor();
  const grid = editor.getActiveGrid();

  assert.equal(grid.length, 64, 'Grid must have 64 rows');
  assert.equal(grid[0].length, 128, 'Each row must have 128 columns');
  assert.equal(KnexImageEditor.FRAME_WIDTH, 128);
  assert.equal(KnexImageEditor.FRAME_HEIGHT, 64);
  assert.equal(KnexImageEditor.FRAME_BYTES, 1024);
  assert.equal(KnexImageEditor.MAX_FRAMES, 32);
});

test('KnexImageEditor encoding and decoding roundtrip with bit-exact parity', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);

  // Draw some test marks
  editor.setPixel(10, 10, 1);
  editor.setPixel(20, 20, 1);
  KnexImageEditor.drawLine(editor.getActiveGrid(), 0, 0, 127, 63, 1);
  KnexImageEditor.drawRect(editor.getActiveGrid(), 40, 20, 15, 10, true, 1);
  KnexImageEditor.drawCircle(editor.getActiveGrid(), 80, 32, 12, false, 1);

  const encoded = editor.encodeActiveFrame();
  assert.equal(encoded.length, 1024, 'Encoded frame must be exactly 1024 bytes');

  const decoded = KnexImageEditor.decodeBitmapFrame(encoded);
  assert.equal(decoded.length, 64);
  assert.equal(decoded[0].length, 128);

  const orig = editor.getActiveGrid();
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      assert.equal(decoded[y][x], orig[y][x], `Pixel mismatch at (${x}, ${y})`);
    }
  }
});

test('KnexImageEditor native hardware band bit ordering matches controller layout', () => {
  const grid = KnexImageEditor.createBlankGrid(0);

  // Top row of band 0 (y=0) at column x=0 must set bit 7 (0x80) of byte 0
  grid[0][0] = 1;
  let bytes = KnexImageEditor.encodeBitmapFrame(grid);
  assert.equal(bytes[0], 0x80);

  // Bottom row of band 0 (y=7) at column x=0 must set bit 0 (0x01) of byte 0
  grid[0][0] = 0;
  grid[7][0] = 1;
  bytes = KnexImageEditor.encodeBitmapFrame(grid);
  assert.equal(bytes[0], 0x01);

  // Row 8 is band 1 (y=8), column 5 must be byte 128 + 5 = 133 with bit 7 set
  grid[7][0] = 0;
  grid[8][5] = 1;
  bytes = KnexImageEditor.encodeBitmapFrame(grid);
  assert.equal(bytes[128 + 5], 0x80);
});

test('KnexImageEditor drawing tools: line, rect, circle, invert, shift', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);

  // Rectangle
  KnexImageEditor.drawRect(editor.getActiveGrid(), 10, 10, 8, 8, false, 1);
  assert.equal(editor.getPixel(10, 10), 1);
  assert.equal(editor.getPixel(17, 17), 1);
  assert.equal(editor.getPixel(12, 12), 0); // unfilled inside

  // Invert
  editor.invert();
  assert.equal(editor.getPixel(12, 12), 1);
  assert.equal(editor.getPixel(10, 10), 0);

  // Shift right 5 px
  editor.clear(0);
  editor.setPixel(10, 10, 1);
  editor.shift(5, 0, false);
  assert.equal(editor.getPixel(10, 10), 0);
  assert.equal(editor.getPixel(15, 10), 1);
});

test('KnexImageEditor undo and redo stack behavior', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);

  editor.pushHistory();
  editor.setPixel(50, 25, 1);
  assert.equal(editor.getPixel(50, 25), 1);

  const undid = editor.undo();
  assert.ok(undid);
  assert.equal(editor.getPixel(50, 25), 0);

  const redid = editor.redo();
  assert.ok(redid);
  assert.equal(editor.getPixel(50, 25), 1);
});

test('KnexImageEditor multi-frame management and copyFrame', () => {
  const editor = new KnexImageEditor();
  editor.setActiveFrame(0);
  editor.clear(0);
  editor.setPixel(5, 5, 1);

  editor.copyFrame(0, 3);
  editor.setActiveFrame(3);
  assert.equal(editor.activeFrameIndex, 3);
  assert.equal(editor.getPixel(5, 5), 1);

  // Editing frame 3 should not alter frame 0
  editor.setPixel(6, 6, 1);
  editor.setActiveFrame(0);
  assert.equal(editor.getPixel(6, 6), 0);
});

test('KnexImageEditor built-in presets load correctly', () => {
  const editor = new KnexImageEditor();

  assert.ok(editor.loadPreset('robot_eyes_neutral'));
  assert.equal(editor.getPixel(20, 14), 1);

  assert.ok(editor.loadPreset('radar'));
  assert.equal(editor.getPixel(64, 32), 1);

  assert.ok(editor.loadPreset('battery_gauge'));
  assert.equal(editor.getPixel(32, 20), 1);

  assert.ok(editor.loadPreset('lion_mascot'));
  assert.equal(editor.getPixel(64, 32), 1);

  assert.equal(editor.loadPreset('non_existent_preset'), false);
});

test('KnexImageEditor hex serialization and code generation', () => {
  const editor = new KnexImageEditor();
  editor.setActiveFrame(2);
  editor.clear(0);
  editor.setPixel(0, 0, 1);

  const hex = editor.toHex();
  assert.equal(hex.length, 2048); // 1024 bytes * 2 hex chars
  assert.equal(hex.substring(0, 2), '80');

  editor.loadFromHex(hex);
  assert.equal(editor.getPixel(0, 0), 1);

  const kbas = editor.toKinexBasic();
  assert.equal(kbas, 'display image 2');

  const py = editor.toPython();
  assert.ok(py.includes('from knexflow_library.image import decode_bitmap_frame'));
  assert.ok(py.includes('frame_bytes = bytes.fromhex('));
});

test('KnexImageEditor pointer drawing lifecycle', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);
  editor.currentTool = 'pencil';

  editor.startPointerDraw(10, 10);
  assert.equal(editor.getPixel(10, 10), 1);

  editor.movePointerDraw(12, 10);
  assert.equal(editor.getPixel(11, 10), 1);
  assert.equal(editor.getPixel(12, 10), 1);

  editor.endPointerDraw(12, 10);
  assert.equal(editor.isDrawing, false);
});

test('KnexImageEditor Floyd-Steinberg and threshold dithering from ImageData', () => {
  const editor = new KnexImageEditor();

  // Create mock 128x64 RGBA buffer: left half black (0), right half white (255)
  const data = new Uint8ClampedArray(128 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      const idx = (y * 128 + x) * 4;
      const val = x < 64 ? 0 : 255;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const mockImageData = { width: 128, height: 64, data };

  editor.loadFromImageData(mockImageData, 128, 'threshold');
  // Dark side should be pixel on (1), white side should be pixel off (0)
  assert.equal(editor.getPixel(10, 10), 1);
  assert.equal(editor.getPixel(80, 10), 0);
});

test('KnexImageEditor buildImageArea assembles 32 KB partition correctly', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);
  editor.setPixel(0, 0, 1);

  const { area, usableLength } = editor.buildImageArea();
  assert.equal(area.length, 32768, 'imageArea must be exactly 32768 bytes (32 KB)');
  assert.equal(usableLength, 1024, '1 frame with pixels gives 1024 bytes usableLength');
  assert.equal(area[0], 0x80, 'Top-left pixel sets bit 7 of byte 0');

  // Multi-frame test
  editor.setActiveFrame(2);
  editor.setPixel(1, 0, 1);
  const multi = editor.buildImageArea();
  assert.equal(multi.area.length, 32768);
  assert.equal(multi.usableLength, 3 * 1024, 'Up to frame 2 with data gives 3072 bytes usableLength');
});

test('KnexImageEditor BITMAP_FONT_5X7 covers printable ASCII 32..126 and measureText computes dimensions', () => {
  for (let code = 32; code <= 126; code++) {
    const ch = String.fromCharCode(code);
    const glyph = KnexImageEditor.BITMAP_FONT_5X7[ch];
    assert.ok(Array.isArray(glyph) && glyph.length === 7, `Missing 7-row glyph for ASCII ${code} (${ch})`);
  }

  assert.deepEqual(KnexImageEditor.measureText(''), { width: 0, height: 0, lines: [] });
  assert.deepEqual(KnexImageEditor.measureText('HI', { scale: 1 }), { width: 11, height: 7, lines: ['HI'] });
  assert.deepEqual(KnexImageEditor.measureText('HI', { scale: 2 }), { width: 22, height: 14, lines: ['HI'] });
  assert.deepEqual(KnexImageEditor.measureText('A\nBCD', { scale: 1 }), { width: 17, height: 16, lines: ['A', 'BCD'] });
});

test('KnexImageEditor drawText supports draw, erase, invert, edge clipping, and undo/redo', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);

  // Draw 'A' at (0, 0): row 0 of 'A' is 0x0E (01110 -> cols 1,2,3 on)
  editor.drawText(0, 0, 'A', { scale: 1, color: 1 });
  assert.equal(editor.getPixel(0, 0), 0);
  assert.equal(editor.getPixel(1, 0), 1);
  assert.equal(editor.getPixel(2, 0), 1);
  assert.equal(editor.getPixel(3, 0), 1);
  assert.equal(editor.getPixel(4, 0), 0);

  assert.ok(editor.undo());
  assert.equal(editor.getPixel(1, 0), 0);
  assert.ok(editor.redo());
  assert.equal(editor.getPixel(1, 0), 1);

  // Erase mode on filled background
  editor.clear(1);
  editor.drawText(10, 10, 'hi!', { scale: 2, color: 0 });
  assert.equal(editor.getPixel(10, 10), 0); // top-left of 'h' stem is 2x2 block off

  // Invert mode toggles pixels
  editor.clear(0);
  editor.drawText(0, 0, 'T', { color: 'invert' });
  assert.equal(editor.getPixel(0, 0), 1);
  editor.drawText(0, 0, 'T', { color: 'invert' });
  assert.equal(editor.getPixel(0, 0), 0);

  // Clipping beyond 128x64 boundaries does not throw
  const clipped = editor.drawText(125, 60, 'XYZ', { scale: 2 });
  assert.ok(clipped.width > 0);
});

test('KnexImageEditor pointer lifecycle for floating text box supports drag, live edit, nudge, cancel, and click-outside commit', () => {
  const editor = new KnexImageEditor({ tool: 'text' });
  editor.clear(0);
  editor.setTextOptions({ text: 'OK', scale: 1, color: 1 });

  const preview = editor.previewText(20, 20);
  assert.equal(preview[20][21], 1); // 'O' top row bit
  assert.equal(editor.getPixel(21, 20), 0, 'previewText must not mutate active grid');

  // Pointer down spawns a floating text box; drag repositions it; release keeps it floating
  editor.startPointerDraw(10, 10);
  assert.equal(editor.isDrawing, true);
  assert.equal(editor.hasFloatingText(), true);
  assert.equal(editor.getPixel(11, 10), 0, 'floating text must not commit on pointerdown');

  editor.movePointerDraw(30, 25);
  assert.equal(editor.floatingText.x, 30);
  assert.equal(editor.floatingText.y, 25);
  assert.equal(editor.getPixel(31, 25), 0, 'movePointerDraw must not commit floating text yet');

  editor.endPointerDraw(30, 25);
  assert.equal(editor.isDrawing, false);
  assert.equal(editor.hasFloatingText(), true, 'floating text stays editable after release');
  assert.equal(editor.getPixel(31, 25), 0, 'underlying grid stays clean while floating');

  // Composite grid includes floating text for display/encoding
  const comp = editor.getCompositeGrid();
  assert.equal(comp[25][31], 1);

  // Live edit text & arrow-key shift nudging while floating
  editor.setTextOptions({ text: 'A' });
  assert.equal(editor.floatingText.text, 'A');
  editor.shift(2, -3);
  assert.equal(editor.floatingText.x, 32);
  assert.equal(editor.floatingText.y, 22);

  // Click outside commits the floating text onto the frame
  editor.startPointerDraw(0, 0);
  assert.equal(editor.hasFloatingText(), false);
  assert.equal(editor.getPixel(33, 22), 1, 'click outside commits floating text to active grid');

  assert.ok(editor.undo());
  assert.equal(editor.getPixel(33, 22), 0);
  assert.ok(editor.redo());
  assert.equal(editor.getPixel(33, 22), 1);

  // Cancel discards floating text without mutating frame
  editor.createFloatingText(5, 5, { text: 'Z' });
  assert.equal(editor.hasFloatingText(), true);
  assert.equal(editor.cancelFloatingText(), true);
  assert.equal(editor.hasFloatingText(), false);
});

test('KnexImageEditor Select & Move tool supports marquee, lift, drag, transparent/opaque, copy/paste across frames, flip, and cancel', () => {
  const editor = new KnexImageEditor({ tool: 'select' });
  editor.clear(0);

  // Draw a 3x3 L-shape at (2, 2)..(4, 4) and a background pixel at (21, 21)
  editor.setPixel(2, 2, 1);
  editor.setPixel(2, 3, 1);
  editor.setPixel(2, 4, 1);
  editor.setPixel(3, 4, 1);
  editor.setPixel(4, 4, 1);
  editor.setPixel(21, 21, 1);

  // Marquee drag from (2, 2) to (4, 4)
  editor.startPointerDraw(2, 2);
  editor.movePointerDraw(4, 4);
  editor.endPointerDraw(4, 4);
  assert.equal(editor.hasSelection(), true);
  assert.deepEqual({ x: editor.selection.x, y: editor.selection.y, w: editor.selection.w, h: editor.selection.h }, { x: 2, y: 2, w: 3, h: 3 });

  // Drag inside selection lifts pixels and moves them over (20, 20)..(22, 22)
  editor.startPointerDraw(2, 2);
  editor.movePointerDraw(20, 20);
  editor.endPointerDraw(20, 20);
  assert.equal(editor.selection.lifted, true);
  assert.equal(editor.getPixel(2, 2), 0, 'original location cleared when lifted');

  // Transparent mode preserves background pixel at (21, 21) where buffer[1][1] is 0
  let comp = editor.getCompositeGrid();
  assert.equal(comp[20][20], 1);
  assert.equal(comp[21][21], 1);

  // Opaque mode overwrites background pixel at (21, 21) with 0
  editor.setSelectionTransparent(false);
  comp = editor.getCompositeGrid();
  assert.equal(comp[21][21], 0);
  editor.setSelectionTransparent(true);

  // Flip horizontal mirrors L-shape horizontally inside buffer
  editor.flipSelectionHorizontal();
  comp = editor.getCompositeGrid();
  assert.equal(comp[20][22], 1);
  assert.equal(comp[20][20], 0);

  // Commit stamps onto frame
  editor.commitSelection();
  assert.equal(editor.hasSelection(), false);
  assert.equal(editor.getPixel(22, 20), 1);

  // Select, copy, and paste onto Frame 1
  editor.setSelectionRect(20, 20, 3, 3);
  assert.equal(editor.copySelection(), true);
  editor.setActiveFrame(1);
  editor.clear(0);
  assert.equal(editor.pasteClipboard(5, 5), true);
  assert.equal(editor.hasSelection(), true);
  editor.commitSelection();
  assert.equal(editor.getPixel(7, 5), 1);

  // Cancel lifted selection restores original pixels cleanly
  editor.setSelectionRect(5, 5, 3, 3);
  editor.moveSelection(10, 10);
  assert.equal(editor.getPixel(7, 5), 0);
  assert.equal(editor.cancelSelection(), true);
  assert.equal(editor.hasSelection(), false);
  assert.equal(editor.getPixel(7, 5), 1);
});

test('KnexImageEditor guards drawLine, drawRect, drawCircle, and pointer handlers against NaN/Infinity', () => {
  const editor = new KnexImageEditor();
  editor.clear(0);
  const grid = editor.getActiveGrid();

  KnexImageEditor.drawLine(grid, NaN, 0, 10, 10, 1);
  KnexImageEditor.drawLine(grid, 0, 0, Infinity, 10, 1);
  KnexImageEditor.drawRect(grid, NaN, 10, 5, 5, false, 1);
  KnexImageEditor.drawCircle(grid, 10, NaN, 5, false, 1);

  editor.startPointerDraw(NaN, 10);
  assert.equal(editor.isDrawing, false);
  editor.startPointerDraw(5, 5);
  editor.movePointerDraw(NaN, 5);
  editor.endPointerDraw(NaN, NaN);
  assert.equal(editor.isDrawing, false);
});

test('KnexImageEditor floating movable shapes (rect, line, circle) support drag, nudge, center, commit, and cancel', () => {
  const editor = new KnexImageEditor({ tool: 'rect' });
  editor.clear(0);
  const undoBefore = editor.undoStack.length;

  // Draw rect from (10, 10) to (20, 16) -> remains floating, active grid untouched
  editor.startPointerDraw(10, 10);
  editor.movePointerDraw(20, 16);
  editor.endPointerDraw(20, 16);

  assert.equal(editor.hasFloatingShape(), true);
  assert.equal(editor.getPixel(10, 10), 0, 'floating shape must not stamp until committed');
  assert.equal(editor.getCompositeGrid()[10][10], 1);
  assert.equal(editor.undoStack.length, undoBefore, 'drawing a floating shape must not push undo until committed');

  // Drag inside bounding box moves the floating shape
  assert.equal(editor.isPointInFloatingShape(15, 13), true);
  editor.startPointerDraw(12, 12);
  editor.movePointerDraw(32, 22);
  editor.endPointerDraw(32, 22);
  assert.equal(editor.floatingShape.x, 30);
  assert.equal(editor.floatingShape.y, 20);

  // Nudge via shift() moves the floating shape
  editor.shift(3, -2);
  assert.equal(editor.floatingShape.x, 33);
  assert.equal(editor.floatingShape.y, 18);

  // Center floating shape
  editor.centerFloatingShape();
  assert.equal(editor.floatingShape.x, Math.floor((128 - editor.floatingShape.w) / 2));
  assert.equal(editor.floatingShape.y, Math.floor((64 - editor.floatingShape.h) / 2));
  const cx = editor.floatingShape.x;
  const cy = editor.floatingShape.y;

  // Click outside with no drag commits cleanly without leaving a stray dot at (2, 2)
  editor.startPointerDraw(2, 2);
  editor.endPointerDraw(2, 2);
  assert.equal(editor.hasFloatingShape(), false);
  assert.equal(editor.getPixel(cx, cy), 1);
  assert.equal(editor.getPixel(2, 2), 0, 'click-outside commit must not leave a stray pixel');

  // Line and circle tools also float and can be cancelled cleanly without extra undo entry
  editor.currentTool = 'line';
  editor.startPointerDraw(5, 5);
  editor.movePointerDraw(15, 10);
  editor.endPointerDraw(15, 10);
  assert.equal(editor.hasFloatingShape(), true);
  assert.equal(editor.floatingShape.kind, 'line');
  assert.equal(editor.cancelFloatingShape(), true);
  assert.equal(editor.hasFloatingShape(), false);
  assert.equal(editor.getPixel(5, 5), 0);

  editor.currentTool = 'circle';
  editor.startPointerDraw(40, 30);
  editor.movePointerDraw(46, 30);
  editor.endPointerDraw(46, 30);
  assert.equal(editor.hasFloatingShape(), true);
  assert.equal(editor.floatingShape.kind, 'circle');
  editor.shift(4, 2);
  assert.equal(editor.floatingShape.cx, 44);
  assert.equal(editor.floatingShape.cy, 32);
  assert.equal(editor.commitFloatingShape(), true);
  assert.equal(editor.getPixel(44 + 6, 32), 1);
});

test('KnexImageEditor loadFromImageData(auto) losslessly decodes all 3 LCD export themes and auto-detects dark/light sprite polarity', () => {
  const editor = new KnexImageEditor({ preset: 'robot_eyes_neutral' });
  const expectedBytes = Array.from(editor.encodeActiveFrame());

  const themes = [
    { name: 'green', off: [10, 34, 17], on: [34, 197, 94] },
    { name: 'amber', off: [46, 20, 3], on: [245, 158, 11] },
    { name: 'mono', off: [30, 41, 59], on: [248, 250, 252] },
  ];

  for (const theme of themes) {
    const srcGrid = KnexImageEditor.PRESETS.robot_eyes_neutral();
    const data = new Uint8ClampedArray(128 * 64 * 4);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 128; x++) {
        const idx = (y * 128 + x) * 4;
        const rgb = srcGrid[y][x] ? theme.on : theme.off;
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = 255;
      }
    }
    const target = new KnexImageEditor();
    target.clear(0);
    const res = target.loadFromImageData({ width: 128, height: 64, data }, 128, 'auto');
    assert.equal(res.mode, 'lcd-exact', `Expected lcd-exact decode for ${theme.name}`);
    assert.deepEqual(Array.from(target.encodeActiveFrame()), expectedBytes, `Bit-exact round-trip failed for ${theme.name}`);
  }

  // Dark-background bimodal pixel art (white square on black background) -> bright=ON, dark=OFF, 0 speckles
  const darkBg = new Uint8ClampedArray(128 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      const idx = (y * 128 + x) * 4;
      const isSprite = x >= 20 && x < 40 && y >= 15 && y < 35;
      const v = isSprite ? 255 : 0;
      darkBg[idx] = v;
      darkBg[idx + 1] = v;
      darkBg[idx + 2] = v;
      darkBg[idx + 3] = 255;
    }
  }
  const darkTarget = new KnexImageEditor();
  const darkRes = darkTarget.loadFromImageData({ width: 128, height: 64, data: darkBg }, 128, 'auto');
  assert.equal(darkRes.mode, 'bimodal-threshold');
  assert.equal(darkTarget.getPixel(5, 5), 0);
  assert.equal(darkTarget.getPixel(25, 25), 1);

  // Light-background bimodal line art (black square on white background) -> dark=ON, white=OFF
  const lightBg = new Uint8ClampedArray(128 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++) {
      const idx = (y * 128 + x) * 4;
      const isInk = x >= 20 && x < 40 && y >= 15 && y < 35;
      const v = isInk ? 0 : 255;
      lightBg[idx] = v;
      lightBg[idx + 1] = v;
      lightBg[idx + 2] = v;
      lightBg[idx + 3] = 255;
    }
  }
  const lightTarget = new KnexImageEditor();
  const lightRes = lightTarget.loadFromImageData({ width: 128, height: 64, data: lightBg }, 128, 'auto');
  assert.equal(lightRes.mode, 'bimodal-threshold');
  assert.equal(lightTarget.getPixel(5, 5), 0);
  assert.equal(lightTarget.getPixel(25, 25), 1);
});


