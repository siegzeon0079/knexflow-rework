import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MjpegStreamParser,
  DEFAULT_BOUNDARY,
} from '../src/mjpeg-stream-parser.js';
import {
  parseEdgeAsciiCommand,
  parseMjpegStatusLine,
  parseWifiStatusLine,
} from '../src/edge-bridge-protocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MJPEG_HEADER_PATH = path.resolve(
  __dirname,
  '../firmware/include/edge_mjpeg_server.h',
);
const WS_HEADER_PATH = path.resolve(
  __dirname,
  '../firmware/include/edge_ws_server.h',
);
const BRIDGE_CMDS_HEADER_PATH = path.resolve(
  __dirname,
  '../firmware/include/edge_bridge_cmds.h',
);
const MAIN_CPP_PATH = path.resolve(
  __dirname,
  '../firmware/src/main.cpp',
);
const headerSource = fs.readFileSync(MJPEG_HEADER_PATH, 'utf8');
const wsHeaderSource = fs.readFileSync(WS_HEADER_PATH, 'utf8');
const bridgeCmdsSource = fs.readFileSync(BRIDGE_CMDS_HEADER_PATH, 'utf8');
const mainCppSource = fs.readFileSync(MAIN_CPP_PATH, 'utf8');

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

test('edge_mjpeg_server.h dead-client eviction constants and serve_client timeout break match E5.3 spec', () => {
  const maxFailsMatch = headerSource.match(/EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS\s*=\s*(\d+)/);
  assert.ok(maxFailsMatch, 'Expected EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS in edge_mjpeg_server.h');
  assert.equal(Number.parseInt(maxFailsMatch[1], 10), 3);

  const sndTimeoMatch = headerSource.match(/EDGE_MJPEG_SNDTIMEO_MS\s*=\s*(\d+)/);
  assert.ok(sndTimeoMatch, 'Expected EDGE_MJPEG_SNDTIMEO_MS in edge_mjpeg_server.h');
  assert.equal(Number.parseInt(sndTimeoMatch[1], 10), 120);

  const serveBody = extractFunctionBody(headerSource, 'serve_client');
  assert.match(serveBody, /consecutive_timeouts/);
  assert.match(serveBody, /\+\+consecutive_timeouts\s*>=\s*EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS/);
  assert.match(serveBody, /telemetry_\.send_timeouts\.fetch_add\(1/);
});

test('edge_bridge_cmds.h and main.cpp expose E5.3 Wi-Fi/AP commands, WIFISTAT, 2 KB RX buffer, and EDGE_ENABLE_WIFI_MJPEG gating', () => {
  for (const token of ['WifiSta', 'ApOff', 'ApOn']) {
    assert.ok(
      bridgeCmdsSource.includes(token),
      `Expected ${token} in edge_bridge_cmds.h`,
    );
  }

  for (const token of [
    'KNEXFlow-Edge-',
    'WIFISTAT ap=%d ssid=%s ap_ip=%s sta=%d sta_ip=%s',
    'Serial.setRxBufferSize(2048)',
    '#if EDGE_ENABLE_WIFI_MJPEG',
    'AsciiCmdType::WifiSta',
    'AsciiCmdType::ApOff',
    'AsciiCmdType::ApOn',
  ]) {
    assert.ok(
      mainCppSource.includes(token),
      `Expected ${token} in main.cpp`,
    );
  }
});

test('parseEdgeAsciiCommand parses WIFI and AP ON/OFF commands and rejects malformed args', () => {
  assert.deepEqual(parseEdgeAsciiCommand('WIFI MyNet Secret123'), {
    valid: true,
    type: 'WIFI',
    ssid: 'MyNet',
    password: 'Secret123',
  });
  assert.deepEqual(parseEdgeAsciiCommand('  wifi LabAP pass_42  '), {
    valid: true,
    type: 'WIFI',
    ssid: 'LabAP',
    password: 'pass_42',
  });
  assert.equal(parseEdgeAsciiCommand('WIFI').valid, false);
  assert.equal(parseEdgeAsciiCommand('WIFI OnlySsid').valid, false);
  assert.equal(parseEdgeAsciiCommand('WIFI Ssid Pass Extra').valid, false);

  assert.deepEqual(parseEdgeAsciiCommand('AP OFF'), {
    valid: true,
    type: 'AP',
    enabled: false,
  });
  assert.deepEqual(parseEdgeAsciiCommand('ap on'), {
    valid: true,
    type: 'AP',
    enabled: true,
  });
  assert.equal(parseEdgeAsciiCommand('AP').valid, false);
  assert.equal(parseEdgeAsciiCommand('AP TOGGLE').valid, false);
  assert.equal(parseEdgeAsciiCommand('AP ON EXTRA').valid, false);
});

test('parseWifiStatusLine parses valid WIFISTAT lines and rejects malformed telemetry', () => {
  assert.deepEqual(
    parseWifiStatusLine('WIFISTAT ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=0 sta_ip=-\r\n'),
    {
      valid: true,
      ap: true,
      ssid: 'KNEXFlow-Edge-643D',
      apIp: '192.168.4.1',
      sta: false,
      staIp: '-',
    },
  );
  assert.deepEqual(
    parseWifiStatusLine('WIFISTAT ap=0 ssid=KNEXFlow-Edge-643D ap_ip=- sta=1 sta_ip=192.168.1.42'),
    {
      valid: true,
      ap: false,
      ssid: 'KNEXFlow-Edge-643D',
      apIp: '-',
      sta: true,
      staIp: '192.168.1.42',
    },
  );

  assert.equal(parseWifiStatusLine('').valid, false);
  assert.equal(parseWifiStatusLine('STATUS arm=0 mode=OFF color=red sram_free_kb=158 fps=27.8 usb_ok=1').valid, false);
  assert.equal(parseWifiStatusLine('WIFISTAT ap=2 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=0 sta_ip=-').valid, false);
  assert.equal(parseWifiStatusLine('WIFISTAT ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=x sta_ip=-').valid, false);
  assert.equal(parseWifiStatusLine('WIFISTAT ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=0').valid, false);
  assert.equal(parseWifiStatusLine('WIFISTAT ap=1 ap=0 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=0 sta_ip=-').valid, false);
  assert.equal(parseWifiStatusLine('WIFISTAT ap=1 ssid= ap_ip=192.168.4.1 sta=0 sta_ip=-').valid, false);
});

test('edge_ws_server.h defines :81 WebSocket constants matching RFC 6455 bridge limits', () => {
  const portMatch = wsHeaderSource.match(/EDGE_WS_PORT\s*=\s*(\d+)/);
  assert.ok(portMatch, 'Expected EDGE_WS_PORT in edge_ws_server.h');
  assert.equal(Number.parseInt(portMatch[1], 10), 81);

  const maxClientsMatch = wsHeaderSource.match(/EDGE_WS_MAX_CLIENTS\s*=\s*(\d+)/);
  assert.ok(maxClientsMatch, 'Expected EDGE_WS_MAX_CLIENTS in edge_ws_server.h');
  assert.equal(Number.parseInt(maxClientsMatch[1], 10), 2);

  const maxPayloadMatch = wsHeaderSource.match(/EDGE_WS_MAX_PAYLOAD_BYTES\s*=\s*(\d+)/);
  assert.ok(maxPayloadMatch, 'Expected EDGE_WS_MAX_PAYLOAD_BYTES in edge_ws_server.h');
  assert.equal(Number.parseInt(maxPayloadMatch[1], 10), 512);

  const sndTimeoMatch = wsHeaderSource.match(/EDGE_WS_SNDTIMEO_MS\s*=\s*(\d+)/);
  assert.ok(sndTimeoMatch, 'Expected EDGE_WS_SNDTIMEO_MS in edge_ws_server.h');
  assert.equal(Number.parseInt(sndTimeoMatch[1], 10), 25);

  const guidMatch = wsHeaderSource.match(/EDGE_WS_GUID\s*=\s*"([^"]+)"/);
  assert.ok(guidMatch, 'Expected EDGE_WS_GUID in edge_ws_server.h');
  assert.equal(guidMatch[1], '258EAFA5-E914-47DA-95CA-C5AB0DC85B11');
});

test('edge_ws_server.h implements non-blocking LwIP :81 server, RFC 6455 handshake, masked decode, ping/pong, and close', () => {
  for (const token of ['O_NONBLOCK', 'SO_SNDTIMEO', 'MSG_DONTWAIT']) {
    assert.ok(
      wsHeaderSource.includes(token),
      `Expected ${token} in edge_ws_server.h`,
    );
  }

  const handshakeBody = extractFunctionBody(wsHeaderSource, 'void try_handshake(');
  for (const token of ['sec-websocket-key:', 'Sec-WebSocket-Accept', 'mbedtls_sha1', 'mbedtls_base64_encode']) {
    assert.ok(
      handshakeBody.includes(token),
      `Expected ${token} in try_handshake`,
    );
  }

  const rxBody = extractFunctionBody(wsHeaderSource, 'void process_rx_frames(');
  assert.match(rxBody, /b1\s*&\s*0x80u/);
  assert.match(rxBody, /payload\[j\]\s*\^=\s*mask\[j\s*&\s*3u\]/);
  assert.match(rxBody, /opcode\s*==\s*0x09u/);
  assert.match(rxBody, /build_frame\(0x0A,\s*payload,\s*plen,\s*pong_frame\)/);
  assert.match(rxBody, /opcode\s*==\s*0x08u/);
  assert.match(rxBody, /build_frame\(0x08,\s*nullptr,\s*0,\s*close_frame\)/);
});

test('edge_ws_server.h guards slot reuse on reconnect and yields via vTaskDelay(1) on EAGAIN', () => {
  const resetBody = extractFunctionBody(wsHeaderSource, 'void reset_slot(');
  assert.match(resetBody, /slot\.handshake_buf\[0\]\s*=\s*'\\0'/);
  assert.match(resetBody, /slot\.text_buf\[0\]\s*=\s*'\\0'/);

  const handshakeBody = extractFunctionBody(wsHeaderSource, 'void try_handshake(');
  assert.match(handshakeBody, /if\s*\(slot\.handshake_len\s*==\s*0\)/);

  const sendAllBody = extractFunctionBody(wsHeaderSource, 'int send_all(');
  assert.match(sendAllBody, /EAGAIN/);
  assert.match(sendAllBody, /EWOULDBLOCK/);
  assert.match(sendAllBody, /vTaskDelay\(1\)/);
});

test('edge_mjpeg_server.h serve_client retains timeout eviction and 10 ms post-frame pacing', () => {
  const serveBody = extractFunctionBody(headerSource, 'serve_client');
  assert.match(serveBody, /\+\+consecutive_timeouts\s*>=\s*EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS/);
  assert.match(serveBody, /vTaskDelay\(pdMS_TO_TICKS\(10\)\)/);
});

test('main.cpp wires EdgeWsServer (:81) across emit_serial_ascii, setup, and 2 ms usb_bridge_task with 20 ms control gating', () => {
  assert.ok(mainCppSource.includes('#include "edge_ws_server.h"'));
  assert.ok(mainCppSource.includes('static knex_edge::EdgeWsServer g_ws_server;'));

  const emitBody = extractFunctionBody(mainCppSource, 'emit_serial_ascii(');
  assert.ok(emitBody.includes('g_ws_server.broadcast_text(data, len);'));

  const setupBody = extractFunctionBody(mainCppSource, 'void setup()');
  assert.ok(setupBody.includes('g_ws_server.begin(knex_edge::EDGE_WS_PORT);'));

  const periodMatch = mainCppSource.match(/USB_BRIDGE_PERIOD_TICKS\s*=\s*pdMS_TO_TICKS\((\d+)\)/);
  assert.ok(periodMatch, 'Expected USB_BRIDGE_PERIOD_TICKS in main.cpp');
  assert.equal(Number.parseInt(periodMatch[1], 10), 2);

  const usbTaskBody = extractFunctionBody(mainCppSource, 'usb_bridge_task(void *)');
  assert.ok(usbTaskBody.includes('g_ws_server.poll('));
  assert.match(usbTaskBody, /now_ms\s*-\s*last_control_tick_ms\s*>=\s*20u/);
  assert.ok(usbTaskBody.includes('vTaskDelayUntil(&last_wake, USB_BRIDGE_PERIOD_TICKS);'));
});

test('main.cpp stream_staged_vision_frame_locked enforces MAX_PREVIEW_TX_BACKLOG_BYTES = 1024u against avail_tx / tx_backlog', () => {
  const streamBody = extractFunctionBody(mainCppSource, 'stream_staged_vision_frame_locked(');
  const maxBacklogMatch = streamBody.match(/MAX_PREVIEW_TX_BACKLOG_BYTES\s*=\s*(\d+)u/);
  assert.ok(maxBacklogMatch, 'Expected MAX_PREVIEW_TX_BACKLOG_BYTES in stream_staged_vision_frame_locked');
  assert.equal(Number.parseInt(maxBacklogMatch[1], 10), 1024);

  assert.match(streamBody, /avail_tx\s*=\s*Serial\.availableForWrite\(\)/);
  assert.match(streamBody, /tx_backlog\s*=/);
  assert.match(streamBody, /tx_backlog\s*>\s*MAX_PREVIEW_TX_BACKLOG_BYTES/);
});

test('edge_ws_server.h rate-limits droppable RX broadcasts (EDGE_WS_RX_MIN_INTERVAL_MS = 200) and guards send_all partial frames', () => {
  const rxIntervalMatch = wsHeaderSource.match(/EDGE_WS_RX_MIN_INTERVAL_MS\s*=\s*(\d+)/);
  assert.ok(rxIntervalMatch, 'Expected EDGE_WS_RX_MIN_INTERVAL_MS in edge_ws_server.h');
  assert.equal(Number.parseInt(rxIntervalMatch[1], 10), 200);

  const broadcastBody = extractFunctionBody(wsHeaderSource, 'void broadcast_text(');
  assert.match(broadcastBody, /droppable_rx\s*=\s*\(len\s*>=\s*3u\s*&&\s*data\[0\]\s*==\s*'R'\s*&&\s*data\[1\]\s*==\s*'X'\s*&&\s*data\[2\]\s*==\s*' '\)/);
  assert.match(broadcastBody, /if\s*\(droppable_rx\)/);
  assert.match(broadcastBody, /\(now_ms\s*-\s*last_rx_broadcast_ms_\)\s*<\s*EDGE_WS_RX_MIN_INTERVAL_MS/);
  assert.match(broadcastBody, /last_rx_broadcast_ms_\s*=\s*now_ms/);
  assert.match(broadcastBody, /max_retries\s*=\s*droppable_rx\s*\?\s*0u\s*:\s*20u/);
  assert.match(broadcastBody, /send_all\(slot\.fd,\s*frame,\s*frame_len,\s*max_retries\)/);

  const sendAllBody = extractFunctionBody(wsHeaderSource, 'int send_all(');
  assert.match(sendAllBody, /return\s*\(sent\s*>\s*0\)\s*\?\s*-1\s*:\s*0;/);
});

test('main.cpp USB-OTG disconnect/reconnect handlers enforce disarm failsafe, queue reset, and zero-speed stop (Task E6.2.2)', () => {
  const disconnectBody = extractFunctionBody(mainCppSource, 'on_usb_device_disconnected(');
  assert.match(disconnectBody, /g_edge_armed\.store\(false/);
  assert.match(disconnectBody, /g_pending_usb_disconnect\.store\(true/);

  const drainBody = extractFunctionBody(mainCppSource, 'drain_usb_host_notifications(');
  assert.match(drainBody, /g_edge_armed\.store\(false/);
  assert.match(drainBody, /xQueueReset\(g_hid_rx_queue\)/);
  assert.match(drainBody, /knex_build_cb_report\(\)/);
  assert.match(drainBody, /knex_build_ii_report\(0,\s*0,\s*0,\s*0\)/);
});

test('edge_ws_server.h enforces EDGE_WS_MAX_CLIENTS overflow 503 rejection, handshake timeout, and unclean-EOF slot reclamation (Task E7.2.2)', () => {
  const timeoutMatch = wsHeaderSource.match(/EDGE_WS_HANDSHAKE_TIMEOUT_MS\s*=\s*(\d+)/);
  assert.ok(timeoutMatch, 'Expected EDGE_WS_HANDSHAKE_TIMEOUT_MS in edge_ws_server.h');
  assert.equal(Number.parseInt(timeoutMatch[1], 10), 3000);

  const pollBody = extractFunctionBody(wsHeaderSource, 'void poll(');
  assert.match(pollBody, /503 Service Unavailable/);
  assert.match(pollBody, /lwip_close\(client_fd\)/);
  assert.match(pollBody, /n\s*==\s*0\s*\|\|\s*\(n\s*<\s*0\s*&&\s*errno\s*!=\s*EAGAIN\s*&&\s*errno\s*!=\s*EWOULDBLOCK\)/);
  assert.match(pollBody, /reset_slot\(slot\)/);

  const handshakeBody = extractFunctionBody(wsHeaderSource, 'void try_handshake(');
  assert.match(handshakeBody, /EDGE_WS_HANDSHAKE_TIMEOUT_MS/);
  assert.match(handshakeBody, /reset_slot\(slot\)/);
});
