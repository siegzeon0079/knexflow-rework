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

test('KnexImageEditor pointer lifecycle for text tool previews without mutating and commits on release', () => {
  const editor = new KnexImageEditor({ tool: 'text' });
  editor.clear(0);
  editor.setTextOptions({ text: 'OK', scale: 1, color: 1 });

  const preview = editor.previewText(20, 20);
  assert.equal(preview[20][21], 1); // 'O' top row bit
  assert.equal(editor.getPixel(21, 20), 0, 'previewText must not mutate active grid');

  editor.startPointerDraw(10, 10);
  assert.equal(editor.isDrawing, true);
  assert.equal(editor.getPixel(11, 10), 0, 'startPointerDraw must not commit text yet');

  editor.movePointerDraw(30, 25);
  assert.equal(editor.getPixel(31, 25), 0, 'movePointerDraw must not commit text yet');

  editor.endPointerDraw(30, 25);
  assert.equal(editor.isDrawing, false);
  assert.equal(editor.getPixel(31, 25), 1, 'endPointerDraw commits text at release coordinates');

  assert.ok(editor.undo());
  assert.equal(editor.getPixel(31, 25), 0);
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
