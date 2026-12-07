const test = require('node:test');
const assert = require('node:assert/strict');

const KnexHidUploader = require('../js/hid-uploader.js');

function createMockEngine() {
  const sentReports = [];
  const ackedCommands = [];
  const logs = [];
  return {
    sentReports,
    ackedCommands,
    logs,
    isConnected: true,
    device: {
      sendReport: async (reportId, packet) => {
        sentReports.push({ reportId, packet: new Uint8Array(packet) });
      }
    },
    protocol: {
      buildDataTransferPacket: (area, slot, cmd, offset) => new Uint8Array([area, slot, cmd, offset & 0xFF]),
      buildTelemetryStreamPacket: (enabled) => new Uint8Array([0x54, enabled ? 1 : 0]),
      buildDownloadPreflightPacket: (slot) => new Uint8Array([0x50, slot]),
      buildDownloadFinalizePacket: (slot) => new Uint8Array([0x46, slot]),
      buildSlotMetadataQueryPacket: (slot) => new Uint8Array([0x4D, slot]),
      buildDevelopmentSoundStartPacket: () => new Uint8Array([0x4D, 0x45, 1]),
      buildDevelopmentSoundChunkPacket: (offset) => new Uint8Array([0x4D, 0x45, 2, offset & 0xFF]),
      buildDevelopmentSoundFinalizePacket: (len) => new Uint8Array([0x4D, 0x45, 3, len & 0xFF]),
      buildControlProgramStartPacket: (step) => new Uint8Array([0x43, step ? 0x43 : 0x41])
    },
    interpreter: {
      state: 0,
      stateReceivedAt: Date.now()
    },
    motors: [
      { present: false, speed: 0 },
      { present: false, speed: 0 },
      { present: false, speed: 0 },
      { present: false, speed: 0 }
    ],
    motorPortsReceivedAt: Date.now(),
    unverifiedProgramSlots: new Set(),
    stagedDevelopmentProgram: null,
    stagedSoundChecksum: null,
    stagedSoundLength: null,
    async sendCommandAndWaitForAck(packet, label) {
      ackedCommands.push({ label, packet: new Uint8Array(packet) });
      if (label.includes('verification')) {
        const name = 'TestProg';
        const meta = new Uint8Array(10 + name.length * 2);
        meta[2] = 1;
        meta[9] = name.length;
        for (let i = 0; i < name.length; i++) {
          meta[10 + i * 2 + 1] = name.charCodeAt(i);
        }
        return meta;
      }
      return new Uint8Array([0x41, 0x43]);
    },
    async startControlProgram(opts) {
      this.startedWith = opts;
    },
    log(message, tone) {
      logs.push({ message, tone });
    }
  };
}

test('KnexHidUploader.fixedArea validates capacity and usableLength', () => {
  const area = KnexHidUploader.fixedArea([1, 2, 3, 4], 16, 'Control program', 4);
  assert.equal(area.bytes.length, 16);
  assert.equal(area.usableLength, 4);
  assert.equal(area.bytes[0], 1);
  assert.equal(area.bytes[15], 0);

  assert.throws(() => KnexHidUploader.fixedArea(new Uint8Array(20), 16, 'Control program', 4), RangeError);
  assert.throws(() => KnexHidUploader.fixedArea(new Uint8Array(8), 16, 'Control program', 10), RangeError);
});

test('KnexHidUploader.uploadCompiledProgram transfers areas, emits progress, and verifies slot', async () => {
  const engine = createMockEngine();
  const progressEvents = [];
  const cp = new Uint8Array(256).fill(0x11);

  const result = await KnexHidUploader.uploadCompiledProgram(engine, 2, {
    controlProgram: cp,
    controlProgramLength: 100,
    soundArea: new Uint8Array(0),
    soundLength: 0,
    programName: 'TestProg',
    onProgress: (pct, phase) => progressEvents.push({ pct, phase })
  });

  assert.equal(result.slot, 2);
  assert.equal(result.name, 'TestProg');
  assert.equal(result.nameVerified, true);
  assert.equal(engine.unverifiedProgramSlots.has(2), false);
  assert.equal(progressEvents[0].phase, 'preflight');
  assert.equal(progressEvents.at(-1).pct, 100);
});

test('KnexHidUploader.stageDevelopmentProgram caches sound checksum and skips redundant sound transfer', async () => {
  const engine = createMockEngine();
  const cp = new Uint8Array(256).fill(0x22);
  const sound = new Uint8Array(256).fill(0x55);

  const first = await KnexHidUploader.stageDevelopmentProgram(engine, {
    controlProgram: cp,
    controlProgramLength: 64,
    soundArea: sound,
    soundLength: 128,
    programName: 'SoundBot'
  });
  assert.equal(first.staged, true);
  assert.equal(first.soundSkipped, false);

  const second = await KnexHidUploader.stageDevelopmentProgram(engine, {
    controlProgram: cp,
    controlProgramLength: 64,
    soundArea: sound,
    soundLength: 128,
    programName: 'SoundBot'
  });
  assert.equal(second.staged, true);
  assert.equal(second.soundSkipped, true);

  const started = await KnexHidUploader.startStagedDevelopmentProgramOnce(engine);
  assert.equal(started.started, true);
  assert.equal(started.acknowledged, true);
  assert.equal(engine.stagedDevelopmentProgram, null);
});

test('KnexHidUploader.runDevelopmentProgram stages and calls startControlProgram', async () => {
  const engine = createMockEngine();
  const res = await KnexHidUploader.runDevelopmentProgram(engine, {
    controlProgram: new Uint8Array(256).fill(0x01),
    controlProgramLength: 32,
    soundArea: new Uint8Array(0),
    soundLength: 0,
    programName: 'Runner'
  }, { singleStep: true });

  assert.equal(res.started, true);
  assert.deepEqual(engine.startedWith, { force: true, singleStep: true });
});

test('KnexHidUploader.stageDevelopmentProgram sends direct WebHID ME sound reports strictly sequentially', async () => {
  const events = [];
  const engine = createMockEngine();
  let inFlightSend = 0;
  engine.device.sendReport = async (_reportId, packet) => {
    inFlightSend += 1;
    assert.equal(inFlightSend, 1, 'direct WebHID sendReport calls must not overlap concurrently');
    events.push({ kind: 'send', firstTwo: [packet[0], packet[1]], len: packet.length });
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlightSend -= 1;
  };
  const origAck = engine.sendCommandAndWaitForAck.bind(engine);
  engine.sendCommandAndWaitForAck = async (packet, label) => {
    assert.equal(inFlightSend, 0, 'ack wait must start only after preceding stream reports complete');
    events.push({ kind: 'ack', label, firstByte: packet[0] });
    return origAck(packet, label);
  };

  const cp = new Uint8Array(256).fill(0x22);
  const sound = new Uint8Array(256).fill(0x77);
  await KnexHidUploader.stageDevelopmentProgram(engine, {
    controlProgram: cp,
    controlProgramLength: 64,
    soundArea: sound,
    soundLength: 128,
    programName: 'SeqSound'
  });

  const meHeaderIdx = events.findIndex((e) => e.kind === 'send' && e.firstTwo[0] === 0x4D && e.firstTwo[1] === 0x45);
  assert.ok(meHeaderIdx >= 0, 'expected ME chunk header sendReport');
  assert.equal(events[meHeaderIdx + 1].kind, 'send');
  assert.equal(events[meHeaderIdx + 2].kind, 'send');
  assert.equal(events[meHeaderIdx + 3].kind, 'send');
  assert.equal(events[meHeaderIdx + 4].kind, 'ack');
  assert.equal(events[meHeaderIdx + 4].label, 'Development sound data at 0');
});
