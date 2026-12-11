import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  MjpegStreamParser,
  DEFAULT_BOUNDARY,
  extractBoundaryFromContentType,
  normalizeBoundary,
  sanitizeMjpegUrl,
} from '../src/mjpeg-stream-parser.js';

const encoder = new TextEncoder();

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function makeFakeJpeg(tagByte, bodyLen = 32) {
  const buf = new Uint8Array(2 + bodyLen + 2);
  buf[0] = 0xFF;
  buf[1] = 0xD8;
  for (let i = 0; i < bodyLen; i++) {
    buf[2 + i] = (tagByte + i) & 0xFE; // avoid accidental 0xFF 0xD9 inside synthetic body
  }
  buf[buf.length - 2] = 0xFF;
  buf[buf.length - 1] = 0xD9;
  return buf;
}

function makePart(jpegBytes, { boundary = DEFAULT_BOUNDARY, includeContentLength = true, lfOnly = false } = {}) {
  const nl = lfOnly ? '\n' : '\r\n';
  const lines = [`--${boundary}`, 'Content-Type: image/jpeg'];
  if (includeContentLength) {
    lines.push(`Content-Length: ${jpegBytes.length}`);
  }
  const header = encoder.encode(`${lines.join(nl)}${nl}${nl}`);
  const trailer = encoder.encode(nl);
  return concatBytes(header, jpegBytes, trailer);
}

test('extractBoundaryFromContentType and normalizeBoundary handle common header formats', () => {
  assert.equal(
    extractBoundaryFromContentType('multipart/x-mixed-replace; boundary=knexframe'),
    'knexframe',
  );
  assert.equal(
    extractBoundaryFromContentType('multipart/x-mixed-replace; boundary="--frame123"'),
    'frame123',
  );
  assert.equal(
    extractBoundaryFromContentType("multipart/x-mixed-replace; charset=utf-8; BOUNDARY='--my_bound'"),
    'my_bound',
  );
  assert.equal(extractBoundaryFromContentType('image/jpeg'), null);
  assert.equal(normalizeBoundary('----knexframe'), 'knexframe');
});

test('MjpegStreamParser handles 1-byte and odd chunk splits inside boundary, Content-Length, and JPEG markers', () => {
  const frame1 = makeFakeJpeg(0x10, 40);
  const frame2 = makeFakeJpeg(0x40, 128);
  // Include an embedded 0xFF 0xD9 inside frame2 body to confirm Content-Length mode ignores false EOI
  frame2[12] = 0xFF;
  frame2[13] = 0xD9;
  const frame3 = makeFakeJpeg(0x80, 18);

  const wire = concatBytes(makePart(frame1), makePart(frame2), makePart(frame3));

  // Test 1: feed 1 byte at a time (splits every single boundary char, digit, CRLF, SOI, EOI)
  const received1 = [];
  const parser1 = new MjpegStreamParser({
    boundary: 'knexframe',
    onFrame: (f) => received1.push(f),
  });

  for (let i = 0; i < wire.length; i++) {
    parser1.push(wire.subarray(i, i + 1), 1000 + i);
  }

  assert.equal(received1.length, 3);
  assert.deepEqual(received1[0].jpegBytes, frame1);
  assert.equal(received1[0].contentLength, frame1.length);
  assert.deepEqual(received1[1].jpegBytes, frame2);
  assert.equal(received1[1].contentLength, frame2.length);
  assert.deepEqual(received1[2].jpegBytes, frame3);
  assert.equal(received1[2].contentLength, frame3.length);
  assert.equal(parser1.corruptFrames, 0);
  assert.equal(parser1.droppedFrames, 0);
  assert.equal(parser1.emittedFrames, 3);

  // Test 2: feed irregular prime-sized chunks and verify returned frames match callback frames
  const parser2 = new MjpegStreamParser({ boundary: 'knexframe' });
  const received2 = [];
  const sizes = [3, 5, 7, 11, 2, 13, 17];
  let offset = 0;
  let step = 0;
  while (offset < wire.length) {
    const sz = sizes[step % sizes.length];
    const emitted = parser2.push(wire.subarray(offset, offset + sz), 2000 + step);
    received2.push(...emitted);
    offset += sz;
    step += 1;
  }

  assert.equal(received2.length, 3);
  assert.deepEqual(received2[0].jpegBytes, frame1);
  assert.deepEqual(received2[1].jpegBytes, frame2);
  assert.deepEqual(received2[2].jpegBytes, frame3);
});

test('MjpegStreamParser supports Content-Length-less multipart streams via SOI/EOI markers and LF-only headers', () => {
  const frameA = makeFakeJpeg(0x22, 24);
  const frameB = makeFakeJpeg(0x66, 52);
  const wire = concatBytes(
    makePart(frameA, { includeContentLength: false, lfOnly: true }),
    makePart(frameB, { includeContentLength: false, lfOnly: false }),
  );

  const parser = new MjpegStreamParser({ boundary: 'knexframe' });
  const emitted = [];
  for (let i = 0; i < wire.length; i += 7) {
    emitted.push(...parser.push(wire.subarray(i, i + 7), 5000 + i));
  }

  assert.equal(emitted.length, 2);
  assert.deepEqual(emitted[0].jpegBytes, frameA);
  assert.deepEqual(emitted[1].jpegBytes, frameB);
  assert.equal(parser.corruptFrames, 0);
});

test('MjpegStreamParser resynchronizes cleanly after corrupted Wi-Fi packets, truncated frames, and bogus headers', () => {
  const errors = [];
  const parser = new MjpegStreamParser({
    boundary: 'knexframe',
    maxBufferBytes: 8192,
    maxFrameBytes: 4096,
    onError: (err) => errors.push(err),
  });

  const good1 = makeFakeJpeg(0x12, 30);
  const good2 = makeFakeJpeg(0x34, 36);
  const good3 = makeFakeJpeg(0x56, 28);

  // 1. Leading Wi-Fi garbage before good1
  const leadingGarbage = encoder.encode('GARBAGE_PREAMBLE_NOISE_12345');

  // 2. Truncated frame: advertises Content-Length: 200, but only sends 20 bytes before next boundary
  const truncatedHeader = encoder.encode('--knexframe\r\nContent-Type: image/jpeg\r\nContent-Length: 200\r\n\r\n');
  const truncatedBody = makeFakeJpeg(0x70, 40).subarray(0, 20);

  // 3. Bogus Content-Length header
  const bogusHeader = encoder.encode('--knexframe\r\nContent-Type: image/jpeg\r\nContent-Length: 9999999\r\n\r\nBADDATA\r\n');

  const stream = concatBytes(
    leadingGarbage,
    makePart(good1),
    truncatedHeader,
    truncatedBody,
    makePart(good2),
    bogusHeader,
    makePart(good3),
  );

  const emitted = [];
  for (let i = 0; i < stream.length; i += 19) {
    emitted.push(...parser.push(stream.subarray(i, i + 19), 9000 + i));
  }

  assert.equal(emitted.length, 3);
  assert.deepEqual(emitted[0].jpegBytes, good1);
  assert.deepEqual(emitted[1].jpegBytes, good2);
  assert.deepEqual(emitted[2].jpegBytes, good3);
  assert.ok(parser.corruptFrames >= 2, `Expected >= 2 corruptFrames, got ${parser.corruptFrames}`);
  assert.equal(errors.length, parser.corruptFrames);

  // 4. Flood with > maxBufferBytes of non-boundary noise and verify zero unbounded growth
  const noiseFlood = new Uint8Array(12000).fill(0x55);
  parser.push(noiseFlood, 10000);
  assert.ok(
    parser.bufferedBytes <= 64,
    `Expected bounded buffer after noise flood, got ${parser.bufferedBytes}`,
  );

  // Parser still recovers a valid frame right after the noise flood
  const good4 = makeFakeJpeg(0x90, 20);
  const afterFlood = parser.push(makePart(good4), 10050);
  assert.equal(afterFlood.length, 1);
  assert.deepEqual(afterFlood[0].jpegBytes, good4);
});

test('MjpegStreamParser drops intermediate frames and retains only latest when downstream is busy', () => {
  const emitted = [];
  const drops = [];
  const parser = new MjpegStreamParser({
    boundary: 'knexframe',
    onFrame: (f) => emitted.push(f),
    onDrop: (d) => drops.push(d),
  });

  const f1 = makeFakeJpeg(0x01, 16);
  const f2 = makeFakeJpeg(0x02, 16);
  const f3 = makeFakeJpeg(0x03, 16);
  const f4 = makeFakeJpeg(0x04, 16);

  // Downstream becomes busy
  parser.setBusy(true);
  assert.equal(parser.push(makePart(f1), 100).length, 0);
  assert.equal(parser.push(makePart(f2), 133).length, 0);
  assert.equal(parser.push(makePart(f3), 166).length, 0);
  assert.equal(parser.push(makePart(f4), 200).length, 0);

  assert.equal(emitted.length, 0);
  assert.equal(parser.droppedFrames, 3);
  assert.equal(drops.length, 3);
  assert.deepEqual(drops[0].droppedFrame.jpegBytes, f1);
  assert.deepEqual(drops[1].droppedFrame.jpegBytes, f2);
  assert.deepEqual(drops[2].droppedFrame.jpegBytes, f3);
  assert.equal(parser.hasPendingLatest, true);

  // Downstream finishes: setBusy(false) drains only f4 (the latest frame)
  const drained = parser.setBusy(false);
  assert.ok(drained);
  assert.deepEqual(drained.jpegBytes, f4);
  assert.equal(drained.timestampMs, 200);
  assert.equal(emitted.length, 1);
  assert.deepEqual(emitted[0].jpegBytes, f4);
  assert.equal(parser.hasPendingLatest, false);
});

test('MjpegStreamParser.consumeReadableStream coalesces burst frames while async vision handler is busy', async () => {
  const frames = [1, 2, 3, 4, 5].map((n) => makeFakeJpeg(n * 16, 20));
  const stream = new ReadableStream({
    start(controller) {
      for (const f of frames) {
        controller.enqueue(makePart(f));
      }
      controller.close();
    },
  });

  const processed = [];
  const parser = new MjpegStreamParser({ boundary: 'knexframe' });

  await parser.consumeReadableStream(stream, {
    onFrame: async (frame) => {
      processed.push(frame.jpegBytes[2]); // tagByte
      await new Promise((r) => setTimeout(r, 15));
    },
  });

  // Frame 1 starts immediately; frames 2..4 coalesce/drop while frame 1 awaits; frame 5 (latest) runs last
  assert.equal(processed[0], frames[0][2]);
  assert.equal(processed[processed.length - 1], frames[frames.length - 1][2]);
  assert.ok(processed.length <= 2, `Expected coalescing to <= 2 frames, processed ${processed.length}`);
  assert.ok(parser.droppedFrames >= 3, `Expected >= 3 dropped frames, got ${parser.droppedFrames}`);
});

test('sanitizeMjpegUrl allows only http:// and https:// URLs and workbench.js enforces it', () => {
  assert.equal(sanitizeMjpegUrl('  http://192.168.4.1:82/stream  '), 'http://192.168.4.1:82/stream');
  assert.equal(sanitizeMjpegUrl('https://camera.local/stream?fps=15'), 'https://camera.local/stream?fps=15');

  assert.equal(sanitizeMjpegUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeMjpegUrl('JAVASCRIPT:alert(1)'), null);
  assert.equal(sanitizeMjpegUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeMjpegUrl('file:///etc/passwd'), null);
  assert.equal(sanitizeMjpegUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeMjpegUrl('/stream'), null);
  assert.equal(sanitizeMjpegUrl('   '), null);
  assert.equal(sanitizeMjpegUrl('not a url'), null);

  const testDir = dirname(fileURLToPath(import.meta.url));
  const workbenchSource = readFileSync(join(testDir, '..', 'src', 'workbench.js'), 'utf-8');
  assert.ok(workbenchSource.includes('sanitizeMjpegUrl(els.mjpegUrlInput.value)'), 'workbench.js validates mjpegUrlInput via sanitizeMjpegUrl');
  assert.equal(workbenchSource.includes('els.mjpegImg.src = els.mjpegUrlInput.value.trim()'), false, 'workbench.js no longer assigns raw mjpegUrlInput directly');
});
