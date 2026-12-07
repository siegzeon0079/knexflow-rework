const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const webcrypto = require('node:crypto').webcrypto;

const telemetryDecoderSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'hid-telemetry-decoder.js'), 'utf8');
const uploaderSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'hid-uploader.js'), 'utf8');
const hidSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'hid-engine.js'), 'utf8');
const hidContext = { window: { crypto: webcrypto }, KnexProtocolEngine: class {}, setTimeout, clearTimeout };
vm.runInNewContext(telemetryDecoderSource, hidContext);
vm.runInNewContext(uploaderSource, hidContext);
vm.runInNewContext(hidSource, hidContext);
const KnexHidEngine = hidContext.window.KnexHidEngine;

const serialSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'serial-engine.js'), 'utf8');
const serialContext = { window: {}, setTimeout, clearTimeout };
vm.runInNewContext(serialSource, serialContext);
const KnexSerialEngine = serialContext.window.KnexSerialEngine;

test('browser API checks survive environments without navigator', () => {
  assert.equal(KnexHidEngine.isSupported(), false);
  assert.doesNotThrow(() => new KnexHidEngine());
  assert.equal(KnexSerialEngine.isSupported(), false);
  assert.doesNotThrow(() => new KnexSerialEngine());
});

test('rounds calibrated distances using the controller midpoint-to-even rule', () => {
  assert.equal(KnexHidEngine.roundToEven(40.4), 40);
  assert.equal(KnexHidEngine.roundToEven(40.5), 40);
  assert.equal(KnexHidEngine.roundToEven(41.5), 42);
  assert.equal(KnexHidEngine.roundToEven(41.6), 42);
});

test('only the exact approved A/B fixture bytecode receives the fixture start profile', async () => {
  const controlProgram = new Uint8Array(32768);
  const executableBytes = '01-00-00-09-00-04-01-07-00-00-00-00-10-00-02-00-01-07-42-20-00-00-10-01-01-07-42-20-00-00-10-0C-00-03-07-3F-80-00-00-10-09-00-02-01-07-00-00-00-00-10-00-04-00-00-07-00-00-00-00-10-01-00-07-00-00-00-00-10-02-00-07-00-00-00-00-10-03-00-07-00-00-00-00-10-03-00-01'
    .split('-')
    .map(byte => Number.parseInt(byte, 16));
  controlProgram.set(executableBytes, 136);
  assert.equal(executableBytes.length, 87);

  const profile = await KnexHidEngine.getDevelopmentProgramStartProfile({
    programName: 'AB Coordinated Pulse 1s',
    controlProgram,
    controlProgramLength: 223,
    imageLength: 0,
    soundLength: 0
  });
  assert.equal(profile, 'ab-fixture-diagnostic');
  await assert.rejects(
    KnexHidEngine.getDevelopmentProgramStartProfile({
      programName: 'AB Coordinated Pulse 1s',
      controlProgram: new Uint8Array(32768),
      controlProgramLength: 223,
      imageLength: 0,
      soundLength: 0
    }),
    /does not match the approved diagnostic bytecode/
  );
  await assert.rejects(
    KnexHidEngine.getDevelopmentProgramStartProfile({
      programName: 'AB Coordinated Pulse 1s',
      controlProgram,
      controlProgramLength: 223,
      imageLength: 1,
      soundLength: 0
    }),
    /requires the exact motor-only diagnostic package/
  );
});

test('emergency stop sends program-stop then zero-speed commands for all motors', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (reportId, report) => calls.push([reportId, Array.from(report)])
  };
  engine.protocol = {
    buildEmergencyStop: () => Uint8Array.of(0x43, 0x42),
    buildSingleMotorPacket: (motorIndex, action, parameter, speed) =>
      Uint8Array.of(0x49, 0x49, motorIndex, action, parameter, speed)
  };
  engine.log = () => {};

  await engine.emergencyStop();

  assert.deepEqual(calls, [
    [0, [0x43, 0x42]],
    [0, [0x49, 0x49, 0, 1, 0, 0]],
    [0, [0x49, 0x49, 1, 1, 0, 0]],
    [0, [0x49, 0x49, 2, 1, 0, 0]],
    [0, [0x49, 0x49, 3, 1, 0, 0]]
  ]);
});

test('emergency stop attempts remaining motor stops and reports individual send failures', async () => {
  const attemptedMotors = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (_reportId, report) => {
      if (report[0] === 0x49) {
        attemptedMotors.push(report[2]);
        if (report[2] === 1) throw new Error('device rejected report');
      }
    }
  };
  engine.protocol = {
    buildEmergencyStop: () => Uint8Array.of(0x43, 0x42),
    buildSingleMotorPacket: (motorIndex) => Uint8Array.of(0x49, 0x49, motorIndex)
  };
  engine.log = () => {};

  await assert.rejects(engine.emergencyStop(), /motor B stop failed: device rejected report/);
  assert.deepEqual(attemptedMotors, [0, 1, 2, 3]);
});

test('emergency stop still attempts each motor when the program-stop report fails', async () => {
  const attemptedMotors = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (_reportId, report) => {
      if (report[0] === 0x43) throw new Error('device rejected program stop');
      attemptedMotors.push(report[2]);
    }
  };
  engine.protocol = {
    buildEmergencyStop: () => Uint8Array.of(0x43, 0x42),
    buildSingleMotorPacket: (motorIndex) => Uint8Array.of(0x49, 0x49, motorIndex)
  };
  engine.log = () => {};

  await assert.rejects(engine.emergencyStop(), /control-program stop failed: device rejected program stop/);
  assert.deepEqual(attemptedMotors, [0, 1, 2, 3]);
});

test('stored sound upload helper does not start the stored slot', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.uploadCompiledProgram = async (slot, program) => {
    calls.push(['upload', slot, program]);
    return { slot };
  };
  engine.startControlProgram = async () => calls.push(['start']);
  engine.log = (...args) => calls.push(['log', ...args]);
  const program = { controlProgram: Uint8Array.of(1), soundArea: Uint8Array.of(2) };

  const result = await engine.uploadSoundProgram(0, program);

  assert.deepEqual(result, { slot: 0 });
  assert.deepEqual(calls, [
    ['upload', 0, program],
    ['log', 'Uploaded compiled sound program to slot 0; it was not started.', 'success']
  ]);
});

test('stages a development program with ME sound transfer and restores telemetry without starting', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (_reportId, report) => calls.push(['send', Array.from(report)])
  };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.unverifiedProgramSlots = new Set();
  engine.protocol = {
    buildTelemetryStreamPacket: enabled => Uint8Array.of(0x49, 0x42, enabled ? 1 : 0),
    buildDownloadPreflightPacket: slot => Uint8Array.of(0x4D, 0x43, slot),
    buildDataTransferPacket: (area, slot, phase, offset) =>
      Uint8Array.of(0x4D, 0x44, area, slot, phase, offset & 0xFF),
    buildDevelopmentSoundStartPacket: () => Uint8Array.of(0x4D, 0x45, 0),
    buildDevelopmentSoundChunkPacket: offset => Uint8Array.of(0x4D, 0x45, 1, offset & 0xFF),
    buildDevelopmentSoundFinalizePacket: (length, checksum) =>
      Uint8Array.of(0x4D, 0x45, 2, length, checksum),
    buildDownloadFinalizePacket: slot => Uint8Array.of(0x4D, 0x44, 3, slot)
  };
  engine.sendCommandAndWaitForAck = async (report, name) => {
    calls.push(['ack', Array.from(report), name]);
    return Uint8Array.of(0xFF, 0x4F);
  };
  engine.log = (...args) => calls.push(['log', ...args]);

  const result = await engine.stageDevelopmentProgram({
    controlProgram: Uint8Array.of(0xA1, 0xA2),
    controlProgramLength: 2,
    soundArea: Uint8Array.of(0x10, 0x20),
    soundLength: 2,
    soundChecksum: 0x30,
    programName: 'Safe development test'
  });

  assert.equal(result.slot, 0xFF);
  assert.equal(result.developmentProgram, true);
  assert.equal(result.staged, true);
  assert.equal(result.soundLength, 2);
  assert.equal(engine.unverifiedProgramSlots.has(0xFF), false);
  assert.equal(engine.stagedDevelopmentProgram.name, 'Safe development test');
  assert.deepEqual(calls[0], ['send', [0x49, 0x42, 0]]);
  assert.deepEqual(calls.find(call => call[0] === 'ack' && call[1][1] === 0x43).slice(0, 2), [
    'ack', [0x4D, 0x43, 0xFF]
  ]);
  assert.deepEqual(calls.find(call => call[0] === 'ack' && call[1][1] === 0x45 && call[1][2] === 0), [
    'ack', [0x4D, 0x45, 0], 'Development sound upload setup'
  ]);
  assert.deepEqual(calls.find(call => call[0] === 'send' && call[1][0] === 0x4D && call[1][1] === 0x45 && call[1][2] === 1), [
    'send', [0x4D, 0x45, 1, 0]
  ]);
  assert.equal(calls.some(call => call[0] === 'ack' && call[1][1] === 0x45 && call[1][2] === 1), false);
  assert.deepEqual(calls.find(call => call[0] === 'ack' && call[1][1] === 0x45 && call[1][2] === 2), [
    'ack', [0x4D, 0x45, 2, 2, 48], 'Development sound upload finalize'
  ]);
  assert.deepEqual(calls.filter(call => call[0] === 'send').at(-1), ['send', [0x49, 0x42, 1]]);
  assert.equal(calls.some(call => call[1] && call[1][0] === 0x43 && call[1][1] === 0x41), false);
});

test('development staging requires fresh stopped telemetry before sending reports', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  const sent = [];
  engine.isConnected = true;
  engine.device = { sendReport: async (_id, report) => sent.push(report) };
  engine.interpreter = { state: 1, stateReceivedAt: Date.now() };
  engine.protocol = {};

  await assert.rejects(engine.stageDevelopmentProgram({
    controlProgram: Uint8Array.of(1),
    controlProgramLength: 1
  }), /fresh controller status must confirm the interpreter is stopped/);
  assert.equal(sent.length, 0);

  engine.interpreter = { state: 0, stateReceivedAt: Date.now() - 6000 };
  await assert.rejects(engine.stageDevelopmentProgram({
    controlProgram: Uint8Array.of(1),
    controlProgramLength: 1
  }), /fresh controller status must confirm the interpreter is stopped/);
  assert.equal(sent.length, 0);
});

test('development staging restores telemetry and retains the partial-transfer warning on failure', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (_id, report) => calls.push(['send', Array.from(report)])
  };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.unverifiedProgramSlots = new Set();
  engine.protocol = {
    buildTelemetryStreamPacket: enabled => Uint8Array.of(0x49, 0x42, enabled ? 1 : 0),
    buildDownloadPreflightPacket: slot => Uint8Array.of(0x4D, 0x43, slot)
  };
  engine.sendCommandAndWaitForAck = async () => {
    throw new Error('preflight rejected');
  };
  engine.log = () => {};

  await assert.rejects(engine.stageDevelopmentProgram({
    controlProgram: Uint8Array.of(1),
    controlProgramLength: 1,
    soundArea: new Uint8Array(),
    soundLength: 0
  }), /preflight rejected/);
  assert.deepEqual(calls, [
    ['send', [0x49, 0x42, 0]],
    ['send', [0x49, 0x42, 1]]
  ]);
  assert.equal(engine.unverifiedProgramSlots.has(0xFF), true);
});

test('one-time staged start requires fresh stopped telemetry and consumes authorization before CP_Start', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = { sendReport: async (_id, report) => calls.push(['send', Array.from(report)]) };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.stagedDevelopmentProgram = { name: 'Safe development test', stagedAt: Date.now() };
  engine.protocol = {
    buildControlProgramStartPacket: singleStep => Uint8Array.of(0x43, 0x41, singleStep ? 1 : 0)
  };
  engine.sendCommandAndWaitForAck = async (report, name) => {
    calls.push(['ack', Array.from(report), name]);
    return Uint8Array.of(0xFF, 0x4F);
  };
  engine.log = (...args) => calls.push(['log', ...args]);

  const result = await engine.startStagedDevelopmentProgramOnce();
  assert.equal(result.started, true);
  assert.equal(result.name, 'Safe development test');
  assert.equal(result.acknowledged, true);
  assert.deepEqual(calls[0], [
    'ack',
    [0x43, 0x41, 0],
    'One-time staged development-program start'
  ]);
  assert.equal(engine.stagedDevelopmentProgram, null);
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /No development program was staged successfully/
  );
  assert.equal(calls.filter(call => call[0] === 'ack').length, 1);
});

test('A/B fixture start requires fresh matching motor presence and zero speed telemetry', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.preflightTimeoutMs = 20;
  engine.preflightPollMs = 5;
  engine.device = { sendReport: async (_id, report) => calls.push(['send', Array.from(report)]) };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.motorPortsReceivedAt = Date.now();
  engine.motors = [
    { present: true, speed: 0 },
    { present: true, speed: 0 },
    { present: false, speed: 0 },
    { present: false, speed: 0 }
  ];
  engine.stagedDevelopmentProgram = {
    name: 'AB Coordinated Pulse 1s',
    startProfile: 'ab-fixture-diagnostic',
    stagedAt: Date.now()
  };
  engine.protocol = {
    buildControlProgramStartPacket: singleStep => Uint8Array.of(0x43, 0x41, singleStep ? 1 : 0)
  };
  engine.sendCommandAndWaitForAck = async report => {
    calls.push(['ack', Array.from(report)]);
    return Uint8Array.of(0xFF, 0x4F);
  };
  engine.log = () => {};

  engine.motors[1].present = false;
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /does not show motors on A and B only/
  );
  assert.equal(calls.length, 0);

  engine.motors[1].present = true;
  engine.motorPortsReceivedAt = Date.now() - 6000;
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /Fresh stopped controller and motor telemetry is unavailable/
  );
  assert.equal(calls.length, 0);

  engine.motorPortsReceivedAt = Date.now();
  engine.motors[0].speed = 1;
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /does not report A and B stopped/
  );
  assert.equal(calls.length, 0);

  engine.motors[0].speed = 0;
  const result = await engine.startStagedDevelopmentProgramOnce();
  assert.equal(result.startProfile, 'ab-fixture-diagnostic');
  assert.equal(calls.filter(call => call[0] === 'ack').length, 1);
});

test('one-time staged start does not send if status is stale or interpreter is running', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.preflightTimeoutMs = 20;
  engine.preflightPollMs = 5;
  engine.device = { sendReport: async (_id, report) => calls.push(report) };
  engine.stagedDevelopmentProgram = { name: 'Safe development test', stagedAt: Date.now() };
  engine.protocol = {
    buildControlProgramStartPacket: () => assert.fail('Must not build a start packet.')
  };

  engine.interpreter = { state: 1, stateReceivedAt: Date.now() };
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /interpreter is not stopped; no start command was sent/
  );
  assert.ok(engine.stagedDevelopmentProgram);

  engine.interpreter = { state: 0, stateReceivedAt: Date.now() - 6000 };
  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /Fresh stopped controller and motor telemetry is unavailable/
  );
  assert.ok(engine.stagedDevelopmentProgram);
  assert.equal(calls.length, 0);
});

test('one-time staged start waits for fresh stopped telemetry after a blocking confirmation', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  const calls = [];
  engine.isConnected = true;
  engine.device = {};
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() - 6000 };
  engine.stagedDevelopmentProgram = { name: 'Motor-free test', stagedAt: Date.now() };
  engine.protocol = {
    buildControlProgramStartPacket: () => Uint8Array.of(0x43, 0x41, 0)
  };
  engine.sendCommandAndWaitForAck = async report => {
    calls.push(Array.from(report));
    return Uint8Array.of(0xFF, 0x4F);
  };
  engine.log = () => {};
  setTimeout(() => { engine.interpreter.stateReceivedAt = Date.now(); }, 25);

  const result = await engine.startStagedDevelopmentProgramOnce();
  assert.equal(result.acknowledged, true);
  assert.deepEqual(calls, [[0x43, 0x41, 0]]);
});

test('one-time staged start consumes authorization when the start acknowledgment fails', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = { sendReport: async () => assert.fail('Start is sent through the acknowledgment helper.') };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.stagedDevelopmentProgram = { name: 'Safe development test', stagedAt: Date.now() };
  engine.protocol = { buildControlProgramStartPacket: () => Uint8Array.of(0x43, 0x41, 0) };
  engine.sendCommandAndWaitForAck = async () => {
    throw new Error('acknowledgement timed out');
  };

  await assert.rejects(
    engine.startStagedDevelopmentProgramOnce(),
    /acknowledgement timed out/
  );
  assert.equal(engine.stagedDevelopmentProgram, null);
});

test('calibrates ultrasonic raw endpoints to the official millimetre range', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.sensors = [{ id: 1, raw: [173, 0, 0, 0, 0, 0, 0, 0] }];
  engine.calibrateSensor(0);
  assert.equal(engine.sensors[0].mm, 30);
  engine.sensors[0].raw[0] = 14251;
  engine.calibrateSensor(0);
  assert.equal(engine.sensors[0].mm, 2500);
});

test('decodes push-button input as active-low with pressed represented by 1', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.sensors = [{ id: 3, raw: [0, 0, 0, 0, 0, 0, 0, 0] }];

  engine.calibrateSensor(0);
  assert.equal(engine.sensors[0].value, 1);
  assert.equal(engine.sensors[0].pressed, true);

  engine.sensors[0].raw[0] = 32767;
  engine.calibrateSensor(0);
  assert.equal(engine.sensors[0].value, 1);
  assert.equal(engine.sensors[0].pressed, true);

  engine.sensors[0].raw[0] = 32768;
  engine.calibrateSensor(0);
  assert.equal(engine.sensors[0].value, 0);
  assert.equal(engine.sensors[0].pressed, false);
});

test('classifies the four empirically validated object hues', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  assert.equal(engine.getKnexColorInfo(356).name, 'Red');
  assert.equal(engine.getKnexColorInfo(34).name, 'Green');
  assert.equal(engine.getKnexColorInfo(344).name, 'Blue');
  assert.equal(engine.getKnexColorInfo(8).name, 'Yellow');
});

test('initializes port 7 as onboard microphone sound sensor and normalizes acoustic readings', () => {
  const engine = new KnexHidEngine();
  assert.equal(engine.sensors[6].port, 7);
  assert.equal(engine.sensors[6].id, 4);
  assert.equal(engine.sensors[6].connected, true);
  assert.equal(engine.sensors[6].name, 'Sound Level');

  // Initial quiet DC bias reading (~1.31V quiescent point)
  engine.sensors[6].raw[0] = 26080;
  engine.calibrateSensor(6);
  assert.equal(engine.sensors[6].value, 0);
  assert.equal(engine.sensors[6].pct, 0);
  assert.match(engine.sensors[6].displayVal, /0% SOUND/);

  // Small electrical/acoustic jitter within 40-count noise gate
  engine.sensors[6].raw[0] = 26110;
  engine.calibrateSensor(6);
  assert.equal(engine.sensors[6].value, 0);
  assert.equal(engine.sensors[6].pct, 0);

  // Sharp clap burst (swings raw ADC to ~26500)
  engine.sensors[6].raw[0] = 26500;
  engine.calibrateSensor(6);
  assert.ok(engine.sensors[6].value >= 70 && engine.sensors[6].value <= 80, `Expected ~74%, got ${engine.sensors[6].value}%`);
  assert.equal(engine.sensors[6].pct, engine.sensors[6].value);
  assert.match(engine.sensors[6].displayVal, /% SOUND \(ADC: 26500\)/);

  // Smooth decay on return to quiet ambient
  const peakVal = engine.sensors[6].value;
  engine.sensors[6].raw[0] = 26080;
  engine.calibrateSensor(6);
  assert.equal(engine.sensors[6].value, Math.round(peakVal * 0.88));
});

test('detects color sensors on any input port when the controller omits their sensor ID', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.sensors = new Array(7).fill(null).map((_, index) => ({
    port: index + 1,
    reportedId: 0,
    id: 0,
    detectedId: 0,
    connected: false,
    raw: new Array(8).fill(0)
  }));
  engine.motors = new Array(4).fill(null).map(() => ({}));
  engine.outputs = new Array(2).fill(null).map(() => ({}));
  engine.batteryVoltage = 0;
  engine.isHighPower = false;
  engine.firmwareVersion = null;
  engine.interpreter = {};
  engine.keyboardState = 0;
  engine.wifiFitted = false;
  engine.copyRawSensorValues = KnexHidEngine.prototype.copyRawSensorValues;
  engine.calibrateSensor = () => {};

  const packet = new Uint8Array(63);
  packet[2 + 1] = 0;
  packet[31 + 2] = 500;
  packet[31 + 4] = 400;
  packet[31 + 6] = 300;
  engine.parsePacket0(packet);

  assert.equal(engine.sensors[1].id, 2);
  assert.equal(engine.sensors[1].connected, true);
  assert.equal(engine.sensors[1].name, 'Colour / Light Sensor');
});

test('detects color on port 5 and does not assume fixed types for ports 5 or 6', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.sensors = new Array(7).fill(null).map((_, index) => ({
    port: index + 1,
    reportedId: 0,
    id: 0,
    detectedId: 0,
    connected: false,
    raw: new Array(8).fill(0)
  }));
  engine.motors = new Array(4).fill(null).map(() => ({}));
  engine.outputs = new Array(2).fill(null).map(() => ({}));
  engine.batteryVoltage = 0;
  engine.isHighPower = false;
  engine.firmwareVersion = null;
  engine.interpreter = {};
  engine.keyboardState = 0;
  engine.wifiFitted = false;
  engine.copyRawSensorValues = KnexHidEngine.prototype.copyRawSensorValues;
  engine.calibrateSensor = () => {};

  const packet = new Uint8Array(56);
  packet[18] = 0x03;
  packet[19] = 0xE8;
  packet[20] = 0x01;
  packet[21] = 0xF4;
  packet[22] = 0x01;
  packet[23] = 0x90;
  packet[24] = 0x01;
  packet[25] = 0x2C;
  engine.parsePacket1(packet);

  assert.equal(engine.sensors[4].id, 2);
  assert.equal(engine.sensors[4].connected, true);
  assert.equal(engine.sensors[5].id, 0);
  assert.equal(engine.sensors[5].connected, false);
});

test('records local receipt times for interpreter state and thread telemetry', () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.interpreter = {
    state: 0,
    programNumber: 0,
    errorCode: 0,
    errorParameter: 0,
    errorIndex: 0,
    threadIndices: new Array(16).fill(0),
    variables: []
  };
  engine.motors = new Array(4).fill(null).map(() => ({
    speed: 0,
    appliedPower: 0,
    error: false
  }));
  engine.sensors = new Array(7).fill(null).map(() => ({
    raw: new Array(8).fill(0),
    reportedId: 0
  }));
  engine.outputs = new Array(2).fill(null).map(() => ({ value: 0 }));

  engine.parsePacket0(new Uint8Array(63));
  engine.parsePacket1(new Uint8Array(56));
  const stateReport = new Uint8Array(23);
  stateReport[17] = 1;
  stateReport[18] = 3;
  engine.parsePacket2(stateReport);

  const threadReport = new Uint8Array(59);
  threadReport[2] = 0x12;
  threadReport[3] = 0x34;
  engine.parsePacket3(threadReport);

  assert.equal(engine.interpreter.state, 1);
  assert.equal(engine.interpreter.programNumber, 3);
  assert.equal(engine.interpreter.threadIndices[0], 0x1234);
  assert.equal(Number.isFinite(engine.interpreter.stateReceivedAt), true);
  assert.equal(Number.isFinite(engine.interpreter.threadIndicesReceivedAt), true);
  assert.equal(Number.isFinite(engine.sensorPortsReceivedAt), true);
  assert.equal(Number.isFinite(engine.sensorReadingsReceivedAt), true);
  assert.equal(Number.isFinite(engine.motorPortsReceivedAt), true);
  assert.equal(Number.isFinite(engine.motorTelemetryReceivedAt), true);
});

test('waits for area and chunk acknowledgements while transferring program data', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.protocol = {
    buildDataTransferPacket: (area, slot, phase, offset) => Uint8Array.of(area, slot, phase, offset / 256)
  };
  engine.device = {
    sendReport: async (reportId, report) => calls.push(['send', reportId, Array.from(report)])
  };
  engine.sendCommandAndWaitForAck = async (report, commandName) => {
    calls.push(['ack', Array.from(report), commandName]);
  };

  await engine.transferProgramArea(0, 3, new Uint8Array(32768), 191);

  assert.equal(calls.length, 6);
  assert.deepEqual(calls[0], ['ack', [0, 3, 0, 0], 'Area 0 transfer for slot 3 at 0']);
  assert.deepEqual(calls[1], ['send', 0, [0, 3, 2, 0]]);
  assert.deepEqual(calls.slice(2).map((call) => call[0]), ['send', 'send', 'send', 'ack']);
  assert.deepEqual(calls[5], ['ack', new Array(64).fill(0), 'Area 0 chunk for slot 3 at 0']);
  assert.equal(calls.slice(2).every((call) => (call[0] === 'ack' ? call[1].length : call[2].length) === 64), true);
});

test('includes an unexpected controller response when an acknowledgement times out', async () => {
  const listeners = new Set();
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    addEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.delete(listener);
    },
    sendReport: async () => {
      const data = Uint8Array.of(0x00, 0x41, 0x45, 0x02, 0x10);
      for (const listener of listeners) listener({ data });
    }
  };

  await assert.rejects(
    engine.sendCommandAndWaitForAck(Uint8Array.of(0), 'Area 0 chunk for slot 2 at 0', 5),
    /Area 0 chunk for slot 2 at 0 acknowledgement timed out after 5 ms\. Last controller response: 41 45 02 10\./
  );
});

test('reports the controller non-success response without waiting for an acknowledgement timeout', async () => {
  const listeners = new Set();
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    addEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.delete(listener);
    },
    sendReport: async () => {
      const data = Uint8Array.of(0x01, 0x4E, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF);
      for (const listener of listeners) listener({ data });
    }
  };

  await assert.rejects(
    engine.sendCommandAndWaitForAck(Uint8Array.of(0), 'Area 0 chunk for slot 4 at 0'),
    /Area 0 chunk for slot 4 at 0 received a non-success controller response: 01 4e 00 ff ff ff ff ff\./
  );
  assert.equal(listeners.size, 0);
});

test('confirms the uploaded program is present in the selected slot', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.log = () => {};
  engine.protocol = {
    buildTelemetryStreamPacket: () => Uint8Array.of(0x49, 0x42, 0),
    buildDownloadPreflightPacket: (slot) => Uint8Array.of(0x4D, 0x43, slot),
    buildDataTransferPacket: (area, slot, phase, offset) => Uint8Array.of(0x4D, 0x44, phase, area, slot, offset),
    buildDownloadFinalizePacket: (slot) => Uint8Array.of(0x4D, 0x44, 3, slot),
    buildSlotMetadataQueryPacket: (slot) => Uint8Array.of(0x4D, 0x41, slot)
  };
  engine.unverifiedProgramSlots = new Set();
  engine.device = { sendReport: async () => {} };
  engine.sendCommandAndWaitForAck = async (report, commandName) => {
    calls.push(commandName);
    if (commandName === 'Program slot 2 verification') {
      const response = new Uint8Array(64);
      response[0] = 0x01;
      response[1] = 0x4F;
      response[2] = 1;
      response[9] = 4;
      for (const [index, character] of Array.from('Test').entries()) {
        response[10 + index * 2] = 0;
        response[11 + index * 2] = character.charCodeAt(0);
      }
      return response;
    }
    return Uint8Array.of(0x01, 0x4F);
  };

  const result = await engine.uploadCompiledProgram(2, {
    controlProgram: Uint8Array.of(1),
    controlProgramLength: 1,
    soundLength: 0,
    programName: 'Test'
  });

  assert.equal(result.slot, 2);
  assert.equal(result.name, 'Test');
  assert.equal(result.nameVerified, true);
  assert.equal(engine.unverifiedProgramSlots.has(2), false);
  assert.equal(calls.at(-1), 'Program slot 2 verification');
});

test('does not report upload success when slot metadata says the program is absent', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.log = () => {};
  engine.protocol = {
    buildTelemetryStreamPacket: () => Uint8Array.of(0x49, 0x42, 0),
    buildDownloadPreflightPacket: (slot) => Uint8Array.of(0x4D, 0x43, slot),
    buildDataTransferPacket: (area, slot, phase, offset) => Uint8Array.of(0x4D, 0x44, phase, area, slot, offset),
    buildDownloadFinalizePacket: (slot) => Uint8Array.of(0x4D, 0x44, 3, slot),
    buildSlotMetadataQueryPacket: (slot) => Uint8Array.of(0x4D, 0x41, slot)
  };
  engine.unverifiedProgramSlots = new Set();
  engine.device = { sendReport: async () => {} };
  engine.sendCommandAndWaitForAck = async (_report, commandName) => {
    if (commandName === 'Program slot 2 verification') {
      const response = new Uint8Array(64);
      response[0] = 0x01;
      response[1] = 0x4F;
      return response;
    }
    return Uint8Array.of(0x01, 0x4F);
  };

  await assert.rejects(
    engine.uploadCompiledProgram(2, {
      controlProgram: Uint8Array.of(1),
      controlProgramLength: 1,
      soundLength: 0
    }),
    /Controller did not report a program stored in slot 2 after upload\./
  );
  assert.equal(engine.unverifiedProgramSlots.has(2), true);
});

test('blocks hardware start because CP_Start cannot target a verified stored slot', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = { sendReport: async () => assert.fail('Must not send a start command.') };
  engine.protocol = {
    buildControlProgramStartPacket: () => assert.fail('Must not build a start command.')
  };

  await assert.rejects(
    engine.startControlProgram(),
    /Hardware start remains disabled/
  );
});

test('blocks hardware resume while unexpected motor movement is under investigation', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = { sendReport: async () => assert.fail('Must not send a resume command.') };
  engine.protocol = {
    buildControlProgramResumePacket: () => assert.fail('Must not build a resume command.')
  };

  await assert.rejects(
    engine.resumeControlProgram(),
    /Hardware resume is disabled/
  );
});

test('singleStepControlProgram transmits CC packet and awaits ACK', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {};
  const sentReports = [];
  engine.sendCommandAndWaitForAck = async (report, name) => {
    sentReports.push({ report, name });
    return Uint8Array.from([0x01, 0x4F, 0x00]);
  };
  engine.protocol = {
    buildControlProgramSingleStepPacket: () => Uint8Array.from([0x43, 0x43])
  };
  engine.log = () => {};

  await engine.singleStepControlProgram();
  assert.equal(sentReports.length, 1);
  assert.equal(sentReports[0].name, 'Control program single step');
  assert.deepEqual(Array.from(sentReports[0].report), [0x43, 0x43]);
});

test('setVariable transmits CG packet with index and value and awaits ACK', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {};
  const sentReports = [];
  engine.sendCommandAndWaitForAck = async (report, name) => {
    sentReports.push({ report, name });
    return Uint8Array.from([0x01, 0x4F, 0x00]);
  };
  engine.protocol = {
    buildSetVariablePacket: (idx, val) => Uint8Array.from([0x43, 0x47, idx, 0x42, 0x48, 0x00, 0x00])
  };
  engine.log = () => {};

  await engine.setVariable(5, 50.0);
  assert.equal(sentReports.length, 1);
  assert.equal(sentReports[0].name, 'Set variable 5 = 50');
  assert.equal(sentReports[0].report[2], 5);
});

test('forced resumeControlProgram transmits CE packet and awaits ACK', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {};
  const sentReports = [];
  engine.sendCommandAndWaitForAck = async (report, name) => {
    sentReports.push({ report, name });
    return Uint8Array.from([0x01, 0x4F, 0x00]);
  };
  engine.protocol = {
    buildControlProgramResumePacket: () => Uint8Array.from([0x43, 0x45])
  };
  engine.log = () => {};

  await engine.resumeControlProgram({ force: true });
  assert.equal(sentReports.length, 1);
  assert.equal(sentReports[0].name, 'Control program resume');
  assert.deepEqual(Array.from(sentReports[0].report), [0x43, 0x45]);
});

test('forced startControlProgram transmits CA packet and awaits ACK', async () => {
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {};
  const sentReports = [];
  engine.sendCommandAndWaitForAck = async (report, name) => {
    sentReports.push({ report, name });
    return Uint8Array.from([0x01, 0x4F, 0x00]);
  };
  engine.protocol = {
    buildControlProgramStartPacket: (singleStep) => Uint8Array.from([0x43, 0x41, singleStep ? 1 : 0])
  };
  engine.log = () => {};

  await engine.startControlProgram({ force: true, singleStep: true });
  assert.equal(sentReports.length, 1);
  assert.equal(sentReports[0].name, 'Control program start');
  assert.deepEqual(Array.from(sentReports[0].report), [0x43, 0x41, 1]);
});

test('skips redundant ME sound transfer on repeat development staging with identical soundChecksum and soundLength', async () => {
  const calls = [];
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    sendReport: async (_reportId, report) => calls.push(['send', Array.from(report)])
  };
  engine.interpreter = { state: 0, stateReceivedAt: Date.now() };
  engine.unverifiedProgramSlots = new Set();
  engine.stagedSoundChecksum = null;
  engine.stagedSoundLength = null;
  engine.protocol = {
    buildTelemetryStreamPacket: enabled => Uint8Array.of(0x49, 0x42, enabled ? 1 : 0),
    buildDownloadPreflightPacket: slot => Uint8Array.of(0x4D, 0x43, slot),
    buildDataTransferPacket: (area, slot, phase, offset) =>
      Uint8Array.of(0x4D, 0x44, area, slot, phase, offset & 0xFF),
    buildDevelopmentSoundStartPacket: () => Uint8Array.of(0x4D, 0x45, 0),
    buildDevelopmentSoundChunkPacket: offset => Uint8Array.of(0x4D, 0x45, 1, offset & 0xFF),
    buildDevelopmentSoundFinalizePacket: (length, checksum) =>
      Uint8Array.of(0x4D, 0x45, 2, length, checksum),
    buildDownloadFinalizePacket: slot => Uint8Array.of(0x4D, 0x44, 3, slot)
  };
  engine.sendCommandAndWaitForAck = async (report, name) => {
    calls.push(['ack', Array.from(report), name]);
    return Uint8Array.of(0xFF, 0x4F);
  };
  engine.log = () => {};

  const pkg1 = {
    controlProgram: Uint8Array.of(0xA1, 0xA2),
    controlProgramLength: 2,
    soundArea: Uint8Array.of(0x10, 0x20),
    soundLength: 2,
    soundChecksum: 0x30,
    programName: 'Dev Iteration 1'
  };

  const res1 = await engine.stageDevelopmentProgram(pkg1);
  assert.equal(res1.soundSkipped, false);
  assert.equal(engine.stagedSoundChecksum, 0x30);
  assert.equal(engine.stagedSoundLength, 2);
  assert.equal(calls.some(c => c[0] === 'ack' && c[1][1] === 0x45 && c[1][2] === 0), true);

  calls.length = 0;
  const pkg2 = {
    ...pkg1,
    controlProgram: Uint8Array.of(0xB1, 0xB2, 0xB3),
    controlProgramLength: 3,
    programName: 'Dev Iteration 2'
  };
  const res2 = await engine.stageDevelopmentProgram(pkg2);
  assert.equal(res2.soundSkipped, true);
  assert.equal(calls.some(c => c[1] && c[1][0] === 0x4D && c[1][1] === 0x45), false);

  // Force sound reload bypasses cache
  calls.length = 0;
  const res3 = await engine.stageDevelopmentProgram({ ...pkg2, forceSoundReload: true });
  assert.equal(res3.soundSkipped, false);
  assert.equal(calls.some(c => c[0] === 'ack' && c[1][1] === 0x45 && c[1][2] === 0), true);
});

test('persistent ACK dispatcher resolves queued commands in FIFO order with single listener attachment', async () => {
  const listeners = new Set();
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine.device = {
    addEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === 'inputreport') listeners.delete(listener);
    },
    sendReport: async () => {
      const data = Uint8Array.of(0x01, 0x4F, 0x00);
      for (const listener of listeners) listener({ data });
    }
  };

  const r1 = await engine.sendCommandAndWaitForAck(Uint8Array.of(0x4D, 0x43), 'Cmd 1', 100);
  const r2 = await engine.sendCommandAndWaitForAck(Uint8Array.of(0x4D, 0x44), 'Cmd 2', 100);
  assert.equal(r1[1], 0x4F);
  assert.equal(r2[1], 0x4F);
  assert.equal(listeners.size, 0);
});

test('WebHID hotplug connect/disconnect auto-reconnects matching device and cleans up on unplug', async () => {
  const hidListeners = {};
  const mockNavigator = {
    hid: {
      addEventListener: (ev, fn) => { hidListeners[ev] = fn; },
      removeEventListener: (ev, fn) => { if (hidListeners[ev] === fn) delete hidListeners[ev]; },
      getDevices: async () => [],
    },
  };

  const hotplugContext = {
    window: { crypto: webcrypto },
    navigator: mockNavigator,
    KnexProtocolEngine: class {
      buildHandshakeInit() { return Uint8Array.of(0x49, 0x41); }
      buildHandshakeQuery() { return Uint8Array.of(0x41, 0x41); }
      buildStatusQuery() { return Uint8Array.of(0x41, 0x43); }
      buildTelemetryStreamPacket() { return Uint8Array.of(0x49, 0x42, 0x01); }
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(hidSource, hotplugContext);
  const Engine = hotplugContext.window.KnexHidEngine;

  const engine = new Engine();
  const stateEvents = [];
  engine.onStateChange = (ev) => stateEvents.push(ev);

  // Stub performHandshake to avoid 270ms sleep in unit test
  engine.performHandshake = async () => {};

  // Non-K'NEX device should be ignored
  await hidListeners.connect({ device: { vendorId: 0x1234, productId: 0x5678 } });
  assert.equal(engine.isConnected, false);

  // Matching K'NEX device should auto-attach without prompt
  const reportListeners = new Set();
  const knexDevice = {
    vendorId: 0x2A3A,
    productId: 0x03E8,
    productName: "K'NEX Control Box",
    opened: false,
    open: async () => { knexDevice.opened = true; },
    addEventListener: (ev, fn) => { if (ev === 'inputreport') reportListeners.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === 'inputreport') reportListeners.delete(fn); },
    sendReport: async () => {},
  };

  await hidListeners.connect({ device: knexDevice });
  assert.equal(engine.isConnected, true);
  assert.equal(knexDevice.opened, true);
  assert.equal(reportListeners.size, 1);
  assert.equal(stateEvents[0].connected, true);
  assert.equal(stateEvents[0].device, knexDevice);

  // Physical disconnect should unbind telemetry and update state
  hidListeners.disconnect({ device: knexDevice });
  assert.equal(engine.isConnected, false);
  assert.equal(engine.device, null);
  assert.equal(reportListeners.size, 0);
  assert.equal(stateEvents[1].connected, false);
  assert.equal(stateEvents[1].reason, 'unplugged');

  engine.destroyHotplugListeners();
});

test('probeWakeup re-initializes telemetry and handles unreachable device after sleep', async () => {
  const sent = [];
  let shouldFail = false;
  const engine = Object.create(KnexHidEngine.prototype);
  engine.protocol = {
    buildStatusQuery: () => Uint8Array.of(0x41, 0x43),
    buildTelemetryStreamPacket: (enable) => Uint8Array.of(0x49, 0x42, enable ? 1 : 0),
  };
  engine.isConnected = true;
  engine._ackQueue = [];
  engine.interpreter = { stateReceivedAt: Date.now() };
  engine.log = () => {};
  engine.onStateChange = () => {};
  engine.device = {
    sendReport: async (_id, data) => {
      if (shouldFail) throw new Error('Device disconnected during sleep');
      sent.push(Array.from(data));
    },
  };

  const ok = await engine.probeWakeup();
  assert.equal(ok, true);
  assert.deepEqual(sent, [[0x41, 0x43], [0x49, 0x42, 0x01]]);

  shouldFail = true;
  const failed = await engine.probeWakeup();
  assert.equal(failed, false);
  assert.equal(engine.isConnected, false);
  assert.equal(engine.device, null);
});

test('sendCommandAndWaitForAck ignores stray IO ACK while awaiting MC preflight', async () => {
  const listeners = new Map();
  const engine = Object.create(KnexHidEngine.prototype);
  engine.isConnected = true;
  engine._ackQueue = [];
  engine._ackListenerAttached = false;
  engine._ackDevice = null;
  engine.device = {
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev),
    sendReport: async () => {}
  };

  const ackPromise = engine.sendCommandAndWaitForAck(
    Uint8Array.of(0x4D, 0x43, 0xFF),
    'Development-program download preflight',
    500
  );

  const handler = listeners.get('inputreport');
  assert.equal(typeof handler, 'function');

  // Simulate delayed 'IO' (0x49, 0x4F) response from preceding 'IB 00'
  const ioReport = new Uint8Array(64);
  ioReport[0] = 0x49;
  ioReport[1] = 0x4F;
  handler({ data: new DataView(ioReport.buffer) });
  assert.equal(engine._ackQueue.length, 1, 'stray IO ACK must not consume MC preflight waiter');

  // Now send the real 'MO' (0x4D, 0x4F) preflight ACK
  const moReport = new Uint8Array(64);
  moReport[0] = 0x4D;
  moReport[1] = 0x4F;
  handler({ data: new DataView(moReport.buffer) });

  const ack = await ackPromise;
  assert.equal(ack[0], 0x4D);
  assert.equal(ack[1], 0x4F);
});
