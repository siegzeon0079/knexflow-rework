import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MjpegStreamParser,
  DEFAULT_BOUNDARY,
} from '../src/mjpeg-stream-parser.js';
import { parseMjpegStatusLine } from '../src/edge-bridge-protocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MJPEG_HEADER_PATH = path.resolve(
  __dirname,
  '../firmware/include/edge_mjpeg_server.h',
);
const headerSource = fs.readFileSync(MJPEG_HEADER_PATH, 'utf8');

function extractFunctionBody(source, fnName) {
  const idx = source.indexOf(fnName);
  assert.notEqual(idx, -1, `Expected ${fnName} in edge_mjpeg_server.h`);
  const braceStart = source.indexOf('{', idx);
  assert.notEqual(braceStart, -1, `Expected opening brace for ${fnName}`);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(braceStart + 1, i);
      }
    }
  }
  assert.fail(`Unclosed braces in ${fnName}`);
}

function makeSyntheticJpeg(tagByte = 0x24, bodyLen = 48) {
  const buf = new Uint8Array(2 + bodyLen + 2);
  buf[0] = 0xFF;
  buf[1] = 0xD8;
  for (let i = 0; i < bodyLen; i++) {
    buf[2 + i] = (tagByte + i) & 0xFE;
  }
  buf[buf.length - 2] = 0xFF;
  buf[buf.length - 1] = 0xD9;
  return buf;
}

test('edge_mjpeg_server.h port and boundary match mjpeg-stream-parser.js', () => {
  const portMatch = headerSource.match(/EDGE_MJPEG_PORT\s*=\s*(\d+)/);
  assert.ok(portMatch, 'Expected EDGE_MJPEG_PORT in edge_mjpeg_server.h');
  assert.equal(Number.parseInt(portMatch[1], 10), 82);

  const boundaryMatch = headerSource.match(/EDGE_MJPEG_BOUNDARY\s*=\s*"([^"]+)"/);
  assert.ok(boundaryMatch, 'Expected EDGE_MJPEG_BOUNDARY in edge_mjpeg_server.h');
  assert.equal(boundaryMatch[1], DEFAULT_BOUNDARY);
});

test('edge_mjpeg_server.h includes Access-Control-Allow-Origin: * in stream and CORS preflight headers', () => {
  const responseBody = extractFunctionBody(headerSource, 'format_mjpeg_response_headers');
  assert.match(responseBody, /Access-Control-Allow-Origin:\s*\*/);

  const preflightBody = extractFunctionBody(headerSource, 'format_mjpeg_cors_preflight');
  assert.match(preflightBody, /Access-Control-Allow-Origin:\s*\*/);
});

test('edge_mjpeg_server.h configures non-blocking LwIP options, PSRAM slot, and safe task priority', () => {
  for (const token of ['SO_SNDTIMEO', 'SO_SNDBUF', 'TCP_NODELAY', 'MALLOC_CAP_SPIRAM']) {
    assert.ok(
      headerSource.includes(token),
      `Expected ${token} in edge_mjpeg_server.h`,
    );
  }

  const prioMatch = headerSource.match(/MJPEG_SERVER_TASK_PRIORITY\s*=\s*(\d+)/);
  assert.ok(prioMatch, 'Expected MJPEG_SERVER_TASK_PRIORITY in edge_mjpeg_server.h');
  const mjpegPrio = Number.parseInt(prioMatch[1], 10);

  const visionWorkerTaskPriority = 3;
  const usbBridgeTaskPriority = 5;
  assert.equal(mjpegPrio, 2);
  assert.ok(
    mjpegPrio < visionWorkerTaskPriority && mjpegPrio < usbBridgeTaskPriority,
    `Expected MJPEG_SERVER_TASK_PRIORITY (${mjpegPrio}) < vision_worker (${visionWorkerTaskPriority}) and usb_bridge (${usbBridgeTaskPriority})`,
  );
});

test('edge_mjpeg_server.h WS P95 RTT target matches Task E3.4 benchmark gate (< 25 ms)', () => {
  const rttMatch = headerSource.match(/EDGE_MJPEG_WS_TARGET_P95_RTT_MS\s*=\s*(\d+)/);
  assert.ok(rttMatch, 'Expected EDGE_MJPEG_WS_TARGET_P95_RTT_MS in edge_mjpeg_server.h');
  assert.equal(Number.parseInt(rttMatch[1], 10), 25);
});

test('format_mjpeg_part_header wire format parses cleanly in MjpegStreamParser with 0 corrupt frames', () => {
  const partFn = extractFunctionBody(headerSource, 'format_mjpeg_part_header');
  assert.match(partFn, /--%s\\r\\n/);
  assert.match(partFn, /Content-Type: image\/jpeg\\r\\n/);
  assert.match(partFn, /Content-Length: %u\\r\\n/);

  const encoder = new TextEncoder();
  const jpeg1 = makeSyntheticJpeg(0x12, 64);
  const jpeg2 = makeSyntheticJpeg(0x5A, 96);

  const buildPart = (jpeg) => {
    const hdr = encoder.encode(
      `--${DEFAULT_BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`,
    );
    const tail = encoder.encode('\r\n');
    const out = new Uint8Array(hdr.length + jpeg.length + tail.length);
    out.set(hdr, 0);
    out.set(jpeg, hdr.length);
    out.set(tail, hdr.length + jpeg.length);
    return out;
  };

  const p1 = buildPart(jpeg1);
  const p2 = buildPart(jpeg2);
  const wire = new Uint8Array(p1.length + p2.length);
  wire.set(p1, 0);
  wire.set(p2, p1.length);

  const parser = new MjpegStreamParser({ boundary: DEFAULT_BOUNDARY });
  const frames = parser.push(wire, 1000);

  assert.equal(frames.length, 2);
  assert.deepEqual(frames[0].jpegBytes, jpeg1);
  assert.equal(frames[0].contentLength, jpeg1.length);
  assert.deepEqual(frames[1].jpegBytes, jpeg2);
  assert.equal(frames[1].contentLength, jpeg2.length);
  assert.equal(parser.corruptFrames, 0);
  assert.equal(parser.emittedFrames, 2);
});

test('parseMjpegStatusLine parses valid MJPEGSTAT lines (active=1, active=0, trailing CRLF)', () => {
  const active1 = parseMjpegStatusLine(
    'MJPEGSTAT active=1 frames=142 drops=7 timeouts=0 clients=1 port=82\r\n',
  );
  assert.deepEqual(active1, {
    valid: true,
    active: true,
    frames: 142,
    drops: 7,
    timeouts: 0,
    clients: 1,
    port: 82,
  });

  const active0 = parseMjpegStatusLine(
    '  MJPEGSTAT active=0 frames=0 drops=0 timeouts=3 clients=0 port=8082  ',
  );
  assert.deepEqual(active0, {
    valid: true,
    active: false,
    frames: 0,
    drops: 0,
    timeouts: 3,
    clients: 0,
    port: 8082,
  });
});

test('parseMjpegStatusLine rejects invalid active, missing/duplicate fields, wrong prefix, and out-of-range ports', () => {
  assert.equal(parseMjpegStatusLine('').valid, false);
  assert.equal(
    parseMjpegStatusLine('STATUS arm=1 mode=BLOB color=red sram_free_kb=100 fps=20 usb_ok=1').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=2 frames=1 drops=0 timeouts=0 clients=1 port=82').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=1 frames=1 drops=0 timeouts=0 clients=1').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=1 frames=1 frames=2 drops=0 timeouts=0 clients=1 port=82').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=1 frames=-1 drops=0 timeouts=0 clients=1 port=82').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=1 frames=1 drops=0 timeouts=0 clients=1 port=0').valid,
    false,
  );
  assert.equal(
    parseMjpegStatusLine('MJPEGSTAT active=1 frames=1 drops=0 timeouts=0 clients=1 port=70000').valid,
    false,
  );
});
