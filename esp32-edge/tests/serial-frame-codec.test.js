import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ESCAPE_BYTE,
  FRAME_END_BYTE,
  FRAME_START_BYTE,
  SerialStreamDemuxer,
  decodeVisionSerialFrame,
  encodeVisionSerialFrame,
} from '../src/serial-frame-codec.js';
import {
  EDGE_COLORS,
  EDGE_MODES,
  formatEdgeStatusLine,
  parseEdgeAsciiCommand,
} from '../src/edge-bridge-protocol.js';

test('encodeVisionSerialFrame & decodeVisionSerialFrame round-trip embedded 0x02, 0x03, 0x10, 0x0A, 0x0D bytes', () => {
  const boxes = [
    { x: 112, y: 84, width: 44, height: 44, label: 'red_target', confidence: 0.912 },
  ];
  const trickyJpeg = new Uint8Array([
    0xFF, 0xD8, 0x02, 0x03, 0x10, 0x0A, 0x0D, 0x10, 0x02, 0xAA, 0x03, 0xFF, 0xD9,
  ]);

  const framed = encodeVisionSerialFrame(boxes, trickyJpeg);
  assert.equal(framed[0], FRAME_START_BYTE);
  assert.equal(framed[framed.length - 1], FRAME_END_BYTE);

  // Inner payload must not contain unescaped FRAME_START_BYTE or FRAME_END_BYTE
  for (let i = 1; i < framed.length - 1; i++) {
    assert.notEqual(framed[i], FRAME_START_BYTE);
    assert.notEqual(framed[i], FRAME_END_BYTE);
  }

  const decoded = decodeVisionSerialFrame(framed);
  assert.deepEqual(decoded.boxes, boxes);
  assert.deepEqual(Array.from(decoded.jpegBytes), Array.from(trickyJpeg));
});

test('SerialStreamDemuxer separates chunked binary vision frames interleaved with ASCII K\'NEX lines', () => {
  const visionFrames = [];
  const asciiLines = [];
  const errors = [];

  const demuxer = new SerialStreamDemuxer({
    onVisionFrame: (f) => visionFrames.push(f),
    onAsciiLine: (l) => asciiLines.push(l),
    onFrameError: (e) => errors.push(e),
  });

  const enc = new TextEncoder();
  const frame1 = encodeVisionSerialFrame(
    [{ x: 10, y: 20, width: 32, height: 32, label: 'red_target', confidence: 0.85 }],
    new Uint8Array([0xFF, 0xD8, 0x0A, 0x0D, 0x02, 0x03, 0x10, 0xFF, 0xD9])
  );
  const line1 = enc.encode('PONG\n');
  const line2 = enc.encode('RX FF0200000000\r\n');
  const frame2 = encodeVisionSerialFrame([], new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]));

  const combined = new Uint8Array(line1.length + frame1.length + line2.length + frame2.length);
  let offset = 0;
  for (const part of [line1, frame1, line2, frame2]) {
    combined.set(part, offset);
    offset += part.length;
  }

  // Feed in arbitrary odd-sized chunks (e.g. 7 bytes at a time)
  for (let i = 0; i < combined.length; i += 7) {
    demuxer.push(combined.subarray(i, Math.min(combined.length, i + 7)));
  }

  assert.equal(errors.length, 0);
  assert.deepEqual(asciiLines, ['PONG', 'RX FF0200000000']);
  assert.equal(visionFrames.length, 2);
  assert.equal(visionFrames[0].boxes[0].label, 'red_target');
  assert.equal(visionFrames[1].boxes.length, 0);
  assert.equal(ESCAPE_BYTE, 0x10);
});

test('parseEdgeAsciiCommand parses all supported bridge commands', () => {
  assert.deepEqual(EDGE_MODES, ['OFF', 'BLOB', 'LINE', 'BBOX']);
  assert.deepEqual(EDGE_COLORS, ['RED', 'GREEN', 'BLUE', 'YELLOW', 'ORANGE']);

  assert.deepEqual(parseEdgeAsciiCommand('  ping \r\n'), { valid: true, type: 'PING' });
  assert.deepEqual(parseEdgeAsciiCommand('STATUS'), { valid: true, type: 'STATUS' });

  assert.deepEqual(parseEdgeAsciiCommand('edge_arm 0'), {
    valid: true,
    type: 'EDGE_ARM',
    armed: false,
  });
  assert.deepEqual(parseEdgeAsciiCommand('EDGE_ARM 1'), {
    valid: true,
    type: 'EDGE_ARM',
    armed: true,
  });

  for (const mode of EDGE_MODES) {
    assert.deepEqual(parseEdgeAsciiCommand(`edge_mode ${mode.toLowerCase()}`), {
      valid: true,
      type: 'EDGE_MODE',
      mode,
    });
  }

  for (const color of EDGE_COLORS) {
    assert.deepEqual(parseEdgeAsciiCommand(`EDGE_COLOR ${color}`), {
      valid: true,
      type: 'EDGE_COLOR',
      color: color.toLowerCase(),
    });
  }

  assert.deepEqual(parseEdgeAsciiCommand('tx ff0200000000'), {
    valid: true,
    type: 'TX',
    hex: 'FF0200000000',
    byteCount: 6,
  });
  assert.deepEqual(parseEdgeAsciiCommand('TXN 0a1b2c'), {
    valid: true,
    type: 'TXN',
    hex: '0A1B2C',
    byteCount: 3,
  });
});

test('parseEdgeAsciiCommand rejects empty, invalid args, odd-length hex, and unknown commands', () => {
  assert.deepEqual(parseEdgeAsciiCommand(''), { valid: false, reason: 'Empty command.' });
  assert.deepEqual(parseEdgeAsciiCommand('   \t\r\n '), { valid: false, reason: 'Empty command.' });
  assert.deepEqual(parseEdgeAsciiCommand(null), { valid: false, reason: 'Empty command.' });

  const invalidInputs = [
    'PING extra',
    'STATUS 1',
    'EDGE_ARM',
    'EDGE_ARM 2',
    'EDGE_ARM true',
    'EDGE_ARM 1 0',
    'EDGE_MODE',
    'EDGE_MODE TRACK',
    'EDGE_MODE BLOB extra',
    'EDGE_COLOR',
    'EDGE_COLOR PURPLE',
    'EDGE_COLOR RED extra',
    'TX',
    'TX ABC',
    'TXN 12345',
    'TX GG',
    `TX ${'AA'.repeat(65)}`,
    'TX AA BB',
    'REBOOT',
  ];

  for (const input of invalidInputs) {
    const res = parseEdgeAsciiCommand(input);
    assert.equal(res.valid, false, `Expected rejection for "${input}"`);
    assert.equal(typeof res.reason, 'string');
    assert.ok(res.reason.length > 0);
  }
});

test('SerialStreamDemuxer round-trips formatEdgeStatusLine interleaved with encodeVisionSerialFrame', () => {
  const statusLine = formatEdgeStatusLine({
    armed: true,
    mode: 'bbox',
    color: 'GREEN',
    sramFreeKb: 312,
    fps: 24,
    usbOk: true,
  });
  assert.equal(
    statusLine,
    'STATUS arm=1 mode=BBOX color=green sram_free_kb=312 fps=24 usb_ok=1'
  );
  assert.equal(/[\r\n]/.test(statusLine), false);
  assert.equal(
    formatEdgeStatusLine(),
    'STATUS arm=0 mode=OFF color=red sram_free_kb=0 fps=0 usb_ok=0'
  );

  const visionFrames = [];
  const asciiLines = [];
  const errors = [];

  const demuxer = new SerialStreamDemuxer({
    onVisionFrame: (f) => visionFrames.push(f),
    onAsciiLine: (l) => asciiLines.push(l),
    onFrameError: (e) => errors.push(e),
  });

  const enc = new TextEncoder();
  const statusBytes1 = enc.encode(`${statusLine}\n`);
  const frame = encodeVisionSerialFrame(
    [{ x: 16, y: 32, width: 40, height: 28, label: 'green_target', confidence: 0.94 }],
    new Uint8Array([0xFF, 0xD8, 0x02, 0x03, 0x10, 0xFF, 0xD9])
  );
  const statusBytes2 = enc.encode(`${formatEdgeStatusLine({ armed: false, mode: 'OFF', color: 'red', sramFreeKb: 310, fps: 0, usbOk: false })}\r\n`);

  const combined = new Uint8Array(statusBytes1.length + frame.length + statusBytes2.length);
  combined.set(statusBytes1, 0);
  combined.set(frame, statusBytes1.length);
  combined.set(statusBytes2, statusBytes1.length + frame.length);

  for (let i = 0; i < combined.length; i += 5) {
    demuxer.push(combined.subarray(i, Math.min(combined.length, i + 5)));
  }

  assert.equal(errors.length, 0);
  assert.deepEqual(asciiLines, [
    statusLine,
    'STATUS arm=0 mode=OFF color=red sram_free_kb=310 fps=0 usb_ok=0',
  ]);
  assert.equal(visionFrames.length, 1);
  assert.equal(visionFrames[0].boxes[0].label, 'green_target');
});
