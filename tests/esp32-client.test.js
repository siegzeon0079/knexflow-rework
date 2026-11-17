const test = require('node:test');
const assert = require('node:assert/strict');
const {
  KnexEsp32Client,
  DEFAULT_BOOT_HOLDOFF_MS,
  KNEX_BLE_SERVICE_UUID,
  KNEX_BLE_CHAR_TX_UUID,
  KNEX_BLE_CHAR_RX_UUID,
  DEFAULT_BLE_CHUNK_SIZE,
  bytesToHex,
  hexToBytes,
} = require('../js/esp32-client.js');

function createMockSerialPort(replyLines = []) {
  const signals = [];
  const writes = [];
  let closed = false;
  const queue = replyLines.map((l) => Uint8Array.from(Buffer.from(l + '\n', 'utf8')));
  let waitResolver = null;

  const port = {
    async open() {},
    async setSignals(s) { signals.push(s); },
    writable: {
      getWriter() {
        return {
          async write(chunk) {
            const text = Buffer.from(chunk).toString('utf8').trim();
            writes.push(text);
            if (text === 'PING') {
              queue.push(Uint8Array.from(Buffer.from('PONG\n', 'utf8')));
            } else if (text === 'STATUS') {
              queue.push(Uint8Array.from(Buffer.from('STATUS {"board":"ESP32-S3-N16R8","hid_ready":true}\n', 'utf8')));
            } else if (text.startsWith('TX ')) {
              queue.push(Uint8Array.from(Buffer.from('OK\n', 'utf8')));
            }
            if (waitResolver) {
              const r = waitResolver;
              waitResolver = null;
              r();
            }
          },
          releaseLock() {},
        };
      },
    },
    readable: {
      getReader() {
        return {
          async read() {
            if (closed) return { value: undefined, done: true };
            if (queue.length > 0) return { value: queue.shift(), done: false };
            await new Promise((r) => { waitResolver = r; });
            if (closed) return { value: undefined, done: true };
            return { value: queue.shift(), done: false };
          },
          async cancel() {
            closed = true;
            if (waitResolver) {
              const r = waitResolver;
              waitResolver = null;
              r();
            }
          },
          releaseLock() {},
        };
      },
    },
    async close() { closed = true; },
  };
  return { port, signals, writes };
}

test('KnexEsp32Client defaults bootHoldoffMs to >= 2500ms and encodes/decodes 64-byte reports', () => {
  assert.ok(DEFAULT_BOOT_HOLDOFF_MS >= 2500);
  const client = new KnexEsp32Client();
  assert.ok(client.bootHoldoffMs >= 2500);

  const report = new Uint8Array(64);
  report[0] = 0x49;
  report[1] = 0x41;
  const hex = bytesToHex(report);
  assert.equal(hex.length, 128);
  const decoded = hexToBytes(hex);
  assert.equal(decoded[0], 0x49);
  assert.equal(decoded[1], 0x41);
  assert.equal(hexToBytes('bad'), null);
});

test('KnexEsp32Client Web Serial connects with DTR/RTS disabled, parses RX reports, and sends TX reports', async () => {
  const { port, signals, writes } = createMockSerialPort([
    'KNEXFLOW_BRIDGE READY',
    'HID READY 2A3A:03E8',
  ]);
  const reports = [];
  const client = new KnexEsp32Client({
    navigator: { serial: { requestPort: async () => port } },
    bootHoldoffMs: 0,
  });
  client.onReport = (bytes) => reports.push(bytes);

  await client.connectSerial({ baudRate: 115200 });
  assert.equal(client.isConnected, true);
  assert.equal(signals.length, 1);
  assert.deepEqual(signals[0], { dataTerminalReady: false, requestToSend: false });

  assert.equal(await client.ping(), true);
  const status = await client.getStatus();
  assert.equal(status.board, 'ESP32-S3-N16R8');
  assert.equal(status.hid_ready, true);

  const txReport = new Uint8Array(64);
  txReport[0] = 0x49;
  txReport[1] = 0x42;
  txReport[2] = 0x01;
  assert.equal(await client.sendReport(txReport), true);
  assert.ok(writes.some((w) => w.startsWith('TX 494201')));

  const rxPayload = new Uint8Array(64);
  rxPayload[0] = 0xff;
  rxPayload[1] = 0x02;
  client._consumeChunk(`RX ${bytesToHex(rxPayload)}\n`);
  assert.equal(reports.length, 1);
  assert.equal(reports[0][0], 0xff);
  assert.equal(reports[0][1], 0x02);

  await client.disconnect();
  assert.equal(client.isConnected, false);
});

test('KnexEsp32Client WebSocket transport connects, sends TX, and decodes RX', async () => {
  const sent = [];
  let wsInstance = null;
  class MockWebSocket {
    constructor(url) {
      this.url = url;
      wsInstance = this;
      setTimeout(() => { if (this.onopen) this.onopen(); }, 0);
    }
    send(msg) {
      sent.push(msg.trim());
      if (msg.trim() === 'PING') {
        this.onmessage({ data: 'PONG' });
      } else if (msg.trim().startsWith('TX ')) {
        this.onmessage({ data: 'OK' });
      }
    }
    close() {
      if (this.onclose) this.onclose();
    }
  }

  const client = new KnexEsp32Client({ WebSocket: MockWebSocket, bootHoldoffMs: 0 });
  const received = [];
  client.onReport = (r) => received.push(r);

  await client.connectWebSocket('ws://192.168.1.50:81');
  assert.equal(client.isConnected, true);
  assert.equal(wsInstance.url, 'ws://192.168.1.50:81');
  assert.equal(await client.ping(), true);

  const pkt = new Uint8Array(64);
  pkt[0] = 0x43;
  pkt[1] = 0x41;
  await client.sendReport(pkt);
  assert.ok(sent.some((s) => s.startsWith('TX 4341')));

  wsInstance.onmessage({ data: `RX ${bytesToHex(pkt)}` });
  assert.equal(received.length, 1);
  assert.equal(received[0][0], 0x43);

  await client.disconnect();
});

test('KnexEsp32Client.asHidDevice() exposes WebHID-compatible HIDDevice adapter', async () => {
  const sent = [];
  let wsInstance = null;
  class MockWebSocket {
    constructor(url) {
      this.url = url;
      wsInstance = this;
      setTimeout(() => { if (this.onopen) this.onopen(); }, 0);
    }
    send(msg) {
      sent.push(msg.trim());
      if (msg.trim().startsWith('TX ')) {
        this.onmessage({ data: 'OK' });
      }
    }
    close() {
      if (this.onclose) this.onclose();
    }
  }

  const client = new KnexEsp32Client({ WebSocket: MockWebSocket, bootHoldoffMs: 0 });
  const hidDevice = client.asHidDevice();
  assert.equal(hidDevice.vendorId, 0x2A3A);
  assert.equal(hidDevice.productId, 0x03E8);
  assert.equal(hidDevice.productName, "K'NEX Control Box (ESP32 Bridge)");
  assert.equal(hidDevice.opened, false);

  await client.connectWebSocket('ws://192.168.4.1:81');
  assert.equal(hidDevice.opened, true);
  assert.equal(await hidDevice.open(), true);

  const listenerEvents = [];
  const onInputReportEvents = [];
  const listener = (evt) => listenerEvents.push(evt);
  hidDevice.addEventListener('inputreport', listener);
  hidDevice.oninputreport = (evt) => onInputReportEvents.push(evt);

  const outBuf = new Uint8Array(64);
  outBuf[0] = 0x49;
  outBuf[1] = 0x49;
  await hidDevice.sendReport(0x00, outBuf);
  assert.ok(sent.some((s) => s.startsWith('TX 4949')));

  const inPkt = new Uint8Array(64);
  inPkt[0] = 0xff;
  inPkt[1] = 0x01;
  inPkt[2] = 0x55;
  wsInstance.onmessage({ data: `RX ${bytesToHex(inPkt)}` });

  assert.equal(listenerEvents.length, 1);
  assert.equal(onInputReportEvents.length, 1);
  assert.equal(listenerEvents[0].device, hidDevice);
  assert.equal(listenerEvents[0].reportId, 0x00);
  assert.ok(listenerEvents[0].data instanceof DataView);
  assert.equal(listenerEvents[0].data.getUint8(0), 0xff);
  assert.equal(listenerEvents[0].data.getUint8(2), 0x55);

  hidDevice.removeEventListener('inputreport', listener);
  wsInstance.onmessage({ data: `RX ${bytesToHex(inPkt)}` });
  assert.equal(listenerEvents.length, 1);
  assert.equal(onInputReportEvents.length, 2);

  await hidDevice.close();
  assert.equal(hidDevice.opened, false);
});

test('KnexEsp32Client Web Bluetooth connects, chunks TX/RX, integrates with asHidDevice(), and cleans up', async () => {
  assert.equal(KNEX_BLE_SERVICE_UUID, '6e400001-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(KNEX_BLE_CHAR_TX_UUID, '6e400002-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(KNEX_BLE_CHAR_RX_UUID, '6e400003-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(DEFAULT_BLE_CHUNK_SIZE, 180);

  assert.equal(KnexEsp32Client.isWebBluetoothSupported({}), false);
  assert.equal(KnexEsp32Client.isWebBluetoothSupported({ bluetooth: { requestDevice: async () => {} } }), true);

  const txChunks = [];
  let rxAssembleBuf = '';
  let rxListeners = new Set();
  let disconnectListeners = new Set();
  let notificationsStarted = false;
  let notificationsStopped = false;
  let gattDisconnectedCalled = false;
  let requestedOptions = null;

  const emitRxText = (text) => {
    const bytes = Uint8Array.from(Buffer.from(text, 'utf8'));
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const fn of rxListeners) {
      fn({ target: { value: dv } });
    }
  };

  const rxChar = {
    addEventListener(type, fn) {
      if (type === 'characteristicvaluechanged') rxListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'characteristicvaluechanged') rxListeners.delete(fn);
    },
    async startNotifications() {
      notificationsStarted = true;
    },
    async stopNotifications() {
      notificationsStopped = true;
    },
  };

  const txChar = {
    async writeValueWithoutResponse(chunk) {
      assert.ok(chunk.byteLength <= 20, `Expected chunk <= 20 bytes, got ${chunk.byteLength}`);
      txChunks.push(Buffer.from(chunk).toString('utf8'));
      rxAssembleBuf += Buffer.from(chunk).toString('utf8');
      if (rxAssembleBuf.includes('\n')) {
        const line = rxAssembleBuf.split('\n')[0].trim();
        rxAssembleBuf = '';
        if (line === 'PING') {
          emitRxText('PONG\n');
        } else if (line.startsWith('TX ')) {
          emitRxText('OK\n');
        }
      }
    },
  };

  const mockDevice = {
    name: 'KNEXFlow-Bridge',
    gatt: {
      connected: true,
      async connect() {
        return {
          async getPrimaryService(uuid) {
            assert.equal(uuid, KNEX_BLE_SERVICE_UUID);
            return {
              async getCharacteristic(charUuid) {
                if (charUuid === KNEX_BLE_CHAR_TX_UUID) return txChar;
                if (charUuid === KNEX_BLE_CHAR_RX_UUID) return rxChar;
                throw new Error(`Unexpected characteristic ${charUuid}`);
              },
            };
          },
        };
      },
      disconnect() {
        this.connected = false;
        gattDisconnectedCalled = true;
      },
    },
    addEventListener(type, fn) {
      if (type === 'gattserverdisconnected') disconnectListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'gattserverdisconnected') disconnectListeners.delete(fn);
    },
  };

  const client = new KnexEsp32Client({
    navigator: {
      bluetooth: {
        async requestDevice(opts) {
          requestedOptions = opts;
          return mockDevice;
        },
      },
    },
    bootHoldoffMs: 0,
  });

  const hidDevice = client.asHidDevice();
  const hidEvents = [];
  hidDevice.addEventListener('inputreport', (evt) => hidEvents.push(evt));

  await client.connectBle({ chunkSize: 20 });
  assert.equal(client.isConnected, true);
  assert.equal(client.mode, 'ble');
  assert.equal(notificationsStarted, true);
  assert.equal(hidDevice.opened, true);
  assert.deepEqual(requestedOptions, {
    filters: [
      { services: [KNEX_BLE_SERVICE_UUID] },
      { namePrefix: 'KNEXFlow' },
    ],
    optionalServices: [KNEX_BLE_SERVICE_UUID],
  });

  assert.equal(await client.ping(), true);

  // Send a 64-byte HID report via asHidDevice(); 132-byte line should split into 7 chunks of <= 20 bytes
  txChunks.length = 0;
  const outPkt = new Uint8Array(64);
  outPkt[0] = 0x49;
  outPkt[1] = 0x49;
  outPkt[2] = 0x7f;
  await hidDevice.sendReport(0x00, outPkt);
  assert.equal(txChunks.length, 7);
  assert.equal(txChunks.join(''), `TX ${bytesToHex(outPkt)}\n`);

  // Receive a 64-byte RX report split across multiple 20-byte BLE notifications
  const inPkt = new Uint8Array(64);
  inPkt[0] = 0xff;
  inPkt[1] = 0x03;
  inPkt[5] = 0x2a;
  const rxLine = `RX ${bytesToHex(inPkt)}\n`;
  for (let i = 0; i < rxLine.length; i += 20) {
    emitRxText(rxLine.slice(i, i + 20));
  }
  assert.equal(hidEvents.length, 1);
  assert.equal(hidEvents[0].data.getUint8(0), 0xff);
  assert.equal(hidEvents[0].data.getUint8(1), 0x03);
  assert.equal(hidEvents[0].data.getUint8(5), 0x2a);

  await client.disconnect();
  assert.equal(client.isConnected, false);
  assert.equal(notificationsStopped, true);
  assert.equal(gattDisconnectedCalled, true);
  assert.equal(rxListeners.size, 0);
  assert.equal(disconnectListeners.size, 0);
});

test('KnexEsp32Client falls back to KnexAndroidBle native bridge when Web Bluetooth is absent', async () => {
  const prevAndroidBle = globalThis.KnexAndroidBle;
  const writes = [];
  let disconnected = false;

  globalThis.KnexAndroidBle = {
    isSupported: () => true,
    connect: () => {
      setTimeout(() => {
        globalThis.__knexOnAndroidBleState(true, 'KNEXFlow-Bridge');
      }, 0);
    },
    writeChunkBase64: (b64) => {
      const text = Buffer.from(b64, 'base64').toString('utf8');
      writes.push(text);
      if (text.trim() === 'PING') {
        globalThis.__knexOnAndroidBleChunk(Buffer.from('PONG\n', 'utf8').toString('base64'));
      }
      return true;
    },
    disconnect: () => {
      disconnected = true;
    },
  };

  try {
    assert.equal(KnexEsp32Client.isWebBluetoothSupported({}), true);
    const client = new KnexEsp32Client({ navigator: {}, bootHoldoffMs: 0 });
    await client.connectBle();
    assert.equal(client.isConnected, true);
    assert.equal(client.mode, 'ble');
    assert.equal(await client.ping(), true);
    assert.deepEqual(writes, ['PING\n']);

    const rxPkt = new Uint8Array(64);
    rxPkt[0] = 0xff;
    rxPkt[1] = 0x01;
    const reports = [];
    client.onReport = (r) => reports.push(r);
    globalThis.__knexOnAndroidBleChunk(Buffer.from(`RX ${bytesToHex(rxPkt)}\n`, 'utf8').toString('base64'));
    assert.equal(reports.length, 1);
    assert.equal(reports[0][0], 0xff);

    await client.disconnect();
    assert.equal(disconnected, true);
  } finally {
    globalThis.KnexAndroidBle = prevAndroidBle;
    delete globalThis.__knexOnAndroidBleChunk;
    delete globalThis.__knexOnAndroidBleState;
  }
});

test('KnexEsp32Client.configureWifi sends WIFI command over BLE and parses LAN IP', async () => {
  let rxListeners = new Set();
  let rxBuf = '';
  const sentLines = [];
  const emitRxText = (text) => {
    const bytes = Uint8Array.from(Buffer.from(text, 'utf8'));
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const fn of rxListeners) fn({ target: { value: dv } });
  };
  const mockDevice = {
    gatt: {
      connected: true,
      async connect() {
        return {
          async getPrimaryService() {
            return {
              async getCharacteristic(uuid) {
                if (uuid.endsWith('0002-b5a3-f393-e0a9-e50e24dcca9e')) {
                  return {
                    async writeValueWithoutResponse(chunk) {
                      rxBuf += Buffer.from(chunk).toString('utf8');
                      if (rxBuf.includes('\n')) {
                        const line = rxBuf.split('\n')[0].trim();
                        rxBuf = '';
                        sentLines.push(line);
                        if (line === 'WIFI LabNet secret123') {
                          emitRxText('OK 192.168.1.42\n');
                        }
                      }
                    },
                  };
                }
                return {
                  addEventListener(_t, fn) { rxListeners.add(fn); },
                  removeEventListener(_t, fn) { rxListeners.delete(fn); },
                  async startNotifications() {},
                  async stopNotifications() {},
                };
              },
            };
          },
        };
      },
      disconnect() { this.connected = false; },
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const client = new KnexEsp32Client({ bootHoldoffMs: 0 });
  await client.connectBle({ device: mockDevice });
  const res = await client.configureWifi('LabNet', 'secret123');
  assert.deepEqual(res, { ok: true, ip: '192.168.1.42' });
  assert.deepEqual(sentLines, ['WIFI LabNet secret123']);
  await client.disconnect();
});

test('Differential sound staging skips redundant ME transfers over KnexEsp32Client.asHidDevice()', async () => {
  const KnexHidUploader = require('../js/hid-uploader.js');

  const txOpcodes = [];
  class MockWs {
    constructor(url) {
      this.url = url;
      setTimeout(() => { if (this.onopen) this.onopen(); }, 0);
    }
    send(msg) {
      const line = msg.trim();
      if (line.startsWith('TX ')) {
        const pkt = hexToBytes(line.slice(3));
        const tag = String.fromCharCode(pkt[0], pkt[1]);
        txOpcodes.push(tag);
        this.onmessage({ data: 'OK' });
      }
    }
    close() { if (this.onclose) this.onclose(); }
  }

  const client = new KnexEsp32Client({ WebSocket: MockWs, bootHoldoffMs: 0 });
  await client.connectWebSocket('ws://192.168.4.1:81');
  const hidDevice = client.asHidDevice();

  const engine = {
    isConnected: true,
    device: hidDevice,
    protocol: {
      buildDataTransferPacket: (area, slot, cmd, offset) => new Uint8Array([0x4D, 0x44, area, slot, cmd, offset & 0xFF]),
      buildTelemetryStreamPacket: (enabled) => new Uint8Array([0x49, 0x42, enabled ? 1 : 0]),
      buildDownloadPreflightPacket: (slot) => new Uint8Array([0x4D, 0x43, slot]),
      buildDownloadFinalizePacket: (slot) => new Uint8Array([0x4D, 0x44, 0x03, slot]),
      buildDevelopmentSoundStartPacket: () => new Uint8Array([0x4D, 0x45, 0x00]),
      buildDevelopmentSoundChunkPacket: (offset) => new Uint8Array([0x4D, 0x45, 0x01, offset & 0xFF]),
      buildDevelopmentSoundFinalizePacket: (len) => new Uint8Array([0x4D, 0x45, 0x02, len & 0xFF]),
    },
    interpreter: { state: 0, stateReceivedAt: Date.now() },
    motors: [{ present: false, speed: 0 }, { present: false, speed: 0 }, { present: false, speed: 0 }, { present: false, speed: 0 }],
    motorPortsReceivedAt: Date.now(),
    unverifiedProgramSlots: new Set(),
    stagedDevelopmentProgram: null,
    stagedSoundChecksum: null,
    stagedSoundLength: null,
    log() {},
    sendCommandAndWaitForAck: async (pkt) => hidDevice.sendReport(0x00, pkt),
  };

  const cp = new Uint8Array(64).fill(0x11);
  const sound = new Uint8Array(512).fill(0x22);

  const first = await KnexHidUploader.stageDevelopmentProgram(engine, {
    controlProgram: cp,
    controlProgramLength: 64,
    soundArea: sound,
    soundLength: 512,
  });
  assert.equal(first.soundSkipped, false);
  const firstMeCount = txOpcodes.filter((t) => t === 'ME').length;
  assert.ok(firstMeCount > 0, 'First upload must transfer ME sound packets');

  txOpcodes.length = 0;
  engine.interpreter.stateReceivedAt = Date.now();
  const second = await KnexHidUploader.stageDevelopmentProgram(engine, {
    controlProgram: cp,
    controlProgramLength: 64,
    soundArea: sound,
    soundLength: 512,
  });
  assert.equal(second.soundSkipped, true);
  assert.equal(txOpcodes.filter((t) => t === 'ME').length, 0, 'Second upload must skip ME sound packets');

  await client.disconnect();
});

test('BLE sendReportNowait coalesces concurrent 256-byte chunk packets using compact TXN framing', async () => {
  const bleWrites = [];
  const mockDevice = {
    gatt: {
      connected: true,
      async connect() {
        return {
          async getPrimaryService() {
            return {
              async getCharacteristic(uuid) {
                if (uuid.endsWith('0002-b5a3-f393-e0a9-e50e24dcca9e')) {
                  return {
                    async writeValueWithoutResponse(chunk) {
                      bleWrites.push(Buffer.from(chunk).toString('utf8'));
                    },
                  };
                }
                return {
                  addEventListener() {},
                  removeEventListener() {},
                  async startNotifications() {},
                  async stopNotifications() {},
                };
              },
            };
          },
        };
      },
      disconnect() { this.connected = false; },
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const client = new KnexEsp32Client({ bootHoldoffMs: 0 });
  await client.connectBle({ device: mockDevice, chunkSize: 180 });
  const hidDevice = client.asHidDevice();

  // Send 4 reports concurrently via sendReportNowait (like a 256-byte chunk header + 3 slices)
  const hdr = new Uint8Array(64);
  hdr.set([0x4d, 0x45, 0x01, 0x00, 0x01, 0x00]); // 6 non-zero bytes -> 12 hex chars
  const slice = new Uint8Array(64).fill(0xaa);

  await Promise.all([
    hidDevice.sendReportNowait(0x00, hdr),
    hidDevice.sendReportNowait(0x00, slice),
    hidDevice.sendReportNowait(0x00, slice),
    hidDevice.sendReportNowait(0x00, slice),
  ]);

  const combined = bleWrites.join('');
  const lines = combined.trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'TXN 4d45010001');
  assert.ok(lines[1].startsWith('TXN aaaaaaaa'));
  // Coalesced 4 lines (~414 bytes) at chunkSize=180 fit into 3 BLE GATT writes instead of 4+
  assert.equal(bleWrites.length, 3);

  await client.disconnect();
});

test('KnexEsp32Client formats and dispatches AUDIO_STAGE offload commands', async () => {
  assert.equal(
    KnexEsp32Client.formatAudioOffloadSpec([
      { type: 'melody', name: 'star_wars', offloadable: true },
      { type: 'note', freq: 261.63, durationMs: 500, offloadable: true },
      { type: 'synth', startFreq: 1400, endFreq: 260, durationMs: 220, waveform: 'sawtooth', offloadable: true },
    ]),
    'M:star_wars|N:26163:500|S:140000:26000:220:w'
  );
  assert.equal(
    KnexEsp32Client.formatAudioOffloadSpec([
      { type: 'melody', name: 'star_wars', offloadable: true },
      { type: 'cue', name: 'ready', offloadable: false },
    ]),
    null
  );
  assert.equal(KnexEsp32Client.canOffloadAudioDescriptors([{ type: 'melody', name: 'tetris' }]), true);

  const sentLines = [];
  const client = new KnexEsp32Client({ bootHoldoffMs: 0 });
  client.mode = 'ble';
  client.isConnected = true;
  client._writeLine = async (line) => {
    sentLines.push(line);
    if (line.startsWith('AUDIO_STAGE ')) {
      queueMicrotask(() => client._consumeChunk('OK 12345 987654\n'));
    }
  };

  const res = await client.stageAudioOffload(
    255,
    [{ type: 'melody', name: 'star_wars', offloadable: true }],
    { sampleRate: 8000 }
  );
  assert.equal(sentLines[0], 'AUDIO_STAGE 255 8000 M:star_wars');
  assert.deepEqual(res, {
    offloaded: true,
    soundLength: 12345,
    soundChecksum: 987654,
    spec: 'M:star_wars',
  });
});

test('KnexHidUploader offloads sound synthesis to ESP32-S3 and caches Slot 255 offload key', async () => {
  const KnexProtocolEngine = require('../js/protocol-knex.js');
  const KnexHidUploader = require('../js/hid-uploader.js');
  const { compileWorkspace } = require('../js/bytecode-compiler.js');

  const compiled = compileWorkspace(`
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_play_melody">
            <field name="MELODY">star_wars</field>
            <field name="VOLUME">80</field>
          </block>
        </statement>
      </block>
    </xml>
  `, 'OffloadTest');

  assert.ok(Array.isArray(compiled.soundDescriptors) && compiled.soundDescriptors.length === 1);
  assert.equal(compiled.soundDescriptors[0].type, 'melody');
  assert.equal(compiled.soundDescriptors[0].name, 'star_wars');
  assert.equal(compiled.soundDescriptors[0].offloadable, true);
  assert.equal(compiled.soundSampleRate, 16000);

  const compiledBinary = {
    ...compiled,
    controlProgram: Uint8Array.from(Buffer.from(compiled.controlProgram, 'base64')),
    imageArea: Uint8Array.from(Buffer.from(compiled.imageArea, 'base64')),
    soundArea: Uint8Array.from(Buffer.from(compiled.soundArea, 'base64')),
  };

  const sentReports = [];
  const offloadCalls = [];
  const client = new KnexEsp32Client({ bootHoldoffMs: 0 });
  client.mode = 'ble';
  client.isConnected = true;
  client._writeLine = async () => {};
  client.stageAudioOffload = async (slot, descriptors, opts) => {
    offloadCalls.push({ slot, descriptors, opts });
    return { offloaded: true, soundLength: 4321, soundChecksum: 0x123456, spec: 'M:star_wars' };
  };
  client.sendReport = async (bytes) => {
    sentReports.push(Uint8Array.from(bytes));
    return true;
  };

  const device = client.asHidDevice();
  const protocol = new KnexProtocolEngine();
  const engine = {
    isConnected: true,
    device,
    protocol,
    audioOffloadEnabled: true,
    interpreter: { state: 0, stateReceivedAt: Date.now() },
    unverifiedProgramSlots: new Set(),
    stagedDevelopmentProgram: null,
    stagedSoundChecksum: null,
    stagedSoundLength: null,
    stagedOffloadKey: null,
    logs: [],
    log(msg, lvl) { this.logs.push({ msg, lvl }); },
    async sendCommandAndWaitForAck(pkt) {
      sentReports.push(Uint8Array.from(pkt));
      if (pkt[0] === 0x4D && (pkt[1] === 0x41 || pkt[1] === 0x42)) {
        return Uint8Array.from([0x01, 0x4F, 1, 0, 0, 0, 0, 0, 0, 0]);
      }
      return Uint8Array.from([0x01, 0x4F]);
    },
  };

  // First Slot 255 stage: should offload instead of sending 'ME' sound chunks
  const stage1 = await KnexHidUploader.stageDevelopmentProgram(engine, compiledBinary);
  assert.equal(stage1.audioOffloaded, true);
  assert.equal(stage1.soundLength, 4321);
  assert.equal(stage1.sound, 0x123456);
  assert.equal(offloadCalls.length, 1);
  assert.equal(offloadCalls[0].slot, 255);
  assert.equal(sentReports.some((r) => r[0] === 0x4D && r[1] === 0x45), false);

  // Finalize packet ('MD' phase 3) must carry ESP32-returned soundChecksum & soundLength
  const finalizePkt = sentReports.find((r) => r[0] === 0x4D && r[1] === 0x44 && r[2] === 3);
  assert.ok(finalizePkt);
  const finSoundSum = (finalizePkt[10] << 16) | (finalizePkt[11] << 8) | finalizePkt[12];
  const finSoundLen = (finalizePkt[13] << 16) | (finalizePkt[14] << 8) | finalizePkt[15];
  assert.equal(finSoundSum, 0x123456);
  assert.equal(finSoundLen, 4321);

  // Second Slot 255 stage: should skip even AUDIO_STAGE
  const stage2 = await KnexHidUploader.stageDevelopmentProgram(engine, compiledBinary);
  assert.equal(stage2.soundSkipped, true);
  assert.equal(offloadCalls.length, 1);

  // Stored Slot 0 upload: should offload to slot 0 instead of sending 'MD' area-2 chunks
  const storedRes = await KnexHidUploader.uploadCompiledProgram(engine, 0, compiledBinary);
  assert.equal(storedRes.audioOffloaded, true);
  assert.equal(storedRes.soundLength, 4321);
  assert.equal(offloadCalls.length, 2);
  assert.equal(offloadCalls[1].slot, 0);

  // Firmware UI package preparation preserves soundDescriptors & soundSampleRate
  const KnexFirmwareUi = require('../js/firmware-ui.js');
  const fwUi = new KnexFirmwareUi({ protocolClass: KnexProtocolEngine });
  const prepared = fwUi.prepareCompiledProgramPackage({ ...compiled, slot: 255 });
  assert.deepEqual(prepared.compiledProgram.soundDescriptors, compiled.soundDescriptors);
  assert.equal(prepared.compiledProgram.soundSampleRate, 16000);

  // Disabling audioOffloadEnabled falls back to normal 'ME' sound transfer
  engine.audioOffloadEnabled = false;
  engine.stagedSoundChecksum = null;
  engine.stagedSoundLength = null;
  engine.stagedOffloadKey = null;
  sentReports.length = 0;
  const fallbackRes = await KnexHidUploader.stageDevelopmentProgram(engine, prepared.compiledProgram);
  assert.equal(fallbackRes.audioOffloaded, false);
  assert.equal(offloadCalls.length, 2);
  assert.equal(sentReports.some((r) => r[0] === 0x4D && r[1] === 0x45), true);
});
