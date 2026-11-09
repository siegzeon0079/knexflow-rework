const assert = require('node:assert/strict');
const test = require('node:test');
const KnexProtocolEngine = require('../js/protocol-knex.js');

function assertCommandPacket(report, command) {
  assert.ok(report instanceof Uint8Array);
  assert.equal(report.length, 64);
  assert.deepEqual(Array.from(report.slice(0, command.length)), command);
}

test('builds fixed handshake and controller command packets', () => {
  const protocol = new KnexProtocolEngine();

  assertCommandPacket(protocol.buildHandshakeInit(), [0x49, 0x41]);
  assertCommandPacket(protocol.buildHandshakeQuery(), [0x41, 0x41]);
  assertCommandPacket(protocol.buildStatusQuery(), [0x41, 0x43]);
  assertCommandPacket(protocol.buildEmergencyStop(), [0x43, 0x42]);
  assertCommandPacket(protocol.buildControlProgramStartPacket(false), [0x43, 0x41, 0]);
  assertCommandPacket(protocol.buildControlProgramStartPacket(true), [0x43, 0x41, 1]);
  assertCommandPacket(protocol.buildControlProgramBreakpointPacket([0x1234, 0xABCD]), [
    0x43, 0x46, 2, 0x12, 0x34, 0xAB, 0xCD
  ]);
  assertCommandPacket(protocol.buildControlProgramBreakpointPacket(), [0x43, 0x46, 0]);
  assertCommandPacket(protocol.buildControlProgramStopPacket(), [0x43, 0x42]);
  assertCommandPacket(protocol.buildControlProgramPausePacket(), [0x43, 0x44]);
  assertCommandPacket(protocol.buildTelemetryStreamPacket(), [0x49, 0x42, 1]);
  assertCommandPacket(protocol.buildTelemetryStreamPacket(false), [0x49, 0x42, 0]);
  assertCommandPacket(protocol.buildOutputValuePacket(1, 'green'), [0x49, 0x4A, 0, 0, 1, 1]);
  assertCommandPacket(protocol.buildColorSensorGainPacket(5, 2), [0x49, 0x4C, 5, 2]);
  assertCommandPacket(protocol.buildColorSensorLedPacket(0, true), [0x49, 0x4B, 0, 1]);
});

test('validates breakpoint count and 16-bit addresses', () => {
  const protocol = new KnexProtocolEngine();
  const thirtyBreakpoints = protocol.buildControlProgramBreakpointPacket(
    Array.from({ length: 30 }, (_, index) => index)
  );
  assert.equal(thirtyBreakpoints[2], 30);
  assert.equal(thirtyBreakpoints[62], 29);
  assert.equal(thirtyBreakpoints[63], 0);

  assert.throws(
    () => protocol.buildControlProgramBreakpointPacket(new Array(31).fill(0)),
    /at most 30 breakpoints/
  );
  assert.throws(
    () => protocol.buildControlProgramBreakpointPacket([-1]),
    /Breakpoint 0 must be between 0 and 65535/
  );
  assert.throws(
    () => protocol.buildControlProgramBreakpointPacket([0x10000]),
    /Breakpoint 0 must be between 0 and 65535/
  );
});

test('names controller interpreter states and stop codes, including unknown values', () => {
  assert.equal(KnexProtocolEngine.interpreterStateName(0), 'Stopped');
  assert.equal(KnexProtocolEngine.interpreterStateName(1), 'Running');
  assert.equal(KnexProtocolEngine.interpreterStateName(2), 'Paused');
  assert.equal(KnexProtocolEngine.interpreterStateName(9), 'Unknown (9)');

  assert.equal(KnexProtocolEngine.interpreterStopCodeName(0), 'No error');
  assert.equal(KnexProtocolEngine.interpreterStopCodeName(1), 'Finished normally');
  assert.equal(KnexProtocolEngine.interpreterStopCodeName(14), 'Motor speed out of range');
  assert.equal(KnexProtocolEngine.interpreterStopCodeName(15), 'Communication disconnect');
  assert.equal(KnexProtocolEngine.interpreterStopCodeName(99), 'Unknown (99)');
});

test('returns calibrated ultrasonic distance only for a connected sensor on a valid input', () => {
  const sensor = { connected: true, id: 1, name: 'Ultrasonic Distance', mm: 40 };
  assert.equal(KnexProtocolEngine.distanceMillimeters(sensor, 1), 40);
  assert.throws(() => KnexProtocolEngine.distanceMillimeters(null, 1), /No ultrasonic distance sensor is connected/);
  assert.throws(() => KnexProtocolEngine.distanceMillimeters({ ...sensor, connected: false }, 1), /No ultrasonic distance sensor is connected/);
  assert.throws(() => KnexProtocolEngine.distanceMillimeters({ ...sensor, id: 2, name: 'Colour Sensor' }, 1), /an ultrasonic distance sensor is required/);
  assert.throws(() => KnexProtocolEngine.distanceMillimeters({ ...sensor, mm: NaN }, 1), /No calibrated distance reading is available/);
  assert.throws(() => KnexProtocolEngine.distanceMillimeters(sensor, 7), /port must be from 1 to 6/);
});

test('decodes interpreter state and error context from packet 2', () => {
  const protocol = new KnexProtocolEngine();
  const report = new Uint8Array(23);
  report[0] = 0xFF;
  report[1] = 0x02;
  report[17] = 2;
  report[18] = 255;
  report[19] = 14;
  report[20] = 7;
  report[21] = 0x12;
  report[22] = 0x34;

  assert.deepEqual(protocol.processInputReport(report), { type: 'telemetry', subType: 2 });
  assert.deepEqual(protocol.interpreter, {
    state: 2,
    programNumber: 255,
    errorCode: 14,
    errorParameter: 7,
    errorIndex: 0x1234,
    stateReceivedAt: protocol.interpreter.stateReceivedAt,
    threadIndices: new Array(16).fill(0),
    threadIndicesReceivedAt: null,
    variables: []
  });
  assert.equal(Number.isFinite(protocol.interpreter.stateReceivedAt), true);
});

test('decodes raw thread indices and records the local packet receipt time', () => {
  const protocol = new KnexProtocolEngine();
  const report = new Uint8Array(59);
  report[0] = 0xFF;
  report[1] = 0x03;
  report[2] = 0x12;
  report[3] = 0x34;
  report[32] = 0xFF;
  report[33] = 0xFF;
  report.fill(0xFF, 34);

  assert.deepEqual(protocol.processInputReport(report), { type: 'telemetry', subType: 3 });
  assert.equal(protocol.interpreter.threadIndices[0], 0x1234);
  assert.equal(protocol.interpreter.threadIndices[15], 0xFFFF);
  assert.equal(Number.isFinite(protocol.interpreter.threadIndicesReceivedAt), true);
});

test('builds KNEX sound directory around compressed audio payloads', () => {
  const sound = KnexProtocolEngine.buildSoundArea([
    Uint8Array.from([0xA1, 0xB2]),
    Uint8Array.from([0xC3])
  ]);
  const bytes = sound.bytes;
  const directoryOffset = 23;
  const trailerOffset = directoryOffset + 2 * 6;
  const payloadOffset = 34 + 2 * 6;

  assert.equal(bytes.length, 131072);
  assert.equal(sound.usableLength, payloadOffset + 3);
  assert.equal(sound.soundCount, 2);
  assert.deepEqual(Array.from(bytes.slice(0, 5)), [0xCF, 0xFF, 0xFF, 0x00, 0x00]);
  assert.deepEqual(Array.from(bytes.slice(directoryOffset, directoryOffset + 12)), [
    payloadOffset, 0, 0, payloadOffset + 1, 0, 0,
    payloadOffset + 2, 0, 0, payloadOffset + 2, 0, 0
  ]);
  assert.deepEqual(Array.from(bytes.slice(trailerOffset + 6, trailerOffset + 8)), [0, 2]);
  assert.deepEqual(Array.from(bytes.slice(payloadOffset, payloadOffset + 3)), [0xA1, 0xB2, 0xC3]);

  const checksumBytes = Uint8Array.from(bytes);
  checksumBytes.fill(0, trailerOffset + 8, trailerOffset + 11);
  const checksum = checksumBytes.reduce((sum, byte) => (sum + byte) & 0xFFFFFF, 0);
  assert.equal(sound.checksum, checksum);
  assert.deepEqual(Array.from(bytes.slice(trailerOffset + 8, trailerOffset + 11)), [
    (checksum >>> 16) & 0xFF,
    (checksum >>> 8) & 0xFF,
    checksum & 0xFF
  ]);
});

test('validates compiler-produced sound areas and their checksums', () => {
  const built = KnexProtocolEngine.buildSoundArea([
    Uint8Array.from([0xA1, 0xB2]),
    Uint8Array.from([0xC3])
  ]);
  const validated = KnexProtocolEngine.validateCompiledSoundArea(
    built.bytes,
    built.usableLength,
    built.checksum
  );

  assert.equal(validated.soundCount, 2);
  assert.equal(validated.usableLength, built.usableLength);
  assert.equal(validated.checksum, built.checksum);
  assert.equal(validated.bytes, built.bytes);
  assert.throws(
    () => KnexProtocolEngine.validateCompiledSoundArea(built.bytes, built.usableLength, built.checksum + 1),
    /checksum/
  );
  assert.throws(
    () => KnexProtocolEngine.validateCompiledSoundArea(built.bytes.slice(0, -1), built.usableLength, built.checksum),
    /131072 bytes/
  );
});

test('builds control-program audio and upload commands', () => {
  const protocol = new KnexProtocolEngine();
  const sound = protocol.buildOutputSoundInstruction(0x1234, 0, 1, 50);
  assert.deepEqual(Array.from(sound), [0x0A, 0x12, 0x34, 0x00, 0x01, 0x32]);

  const setVar = protocol.buildSetVariablePacket(7, 1.5);
  assertCommandPacket(setVar, [0x43, 0x47, 7]);
  const view = new DataView(setVar.buffer);
  assert.equal(view.getFloat32(3, false), 1.5);

  const finalizePacket = protocol.buildDownloadFinalizePacket(2, 0x123456, 0xABCDEF, 0x010203, 0x040506);
  assertCommandPacket(finalizePacket, [0x4D, 0x44, 3, 2]);
  assert.deepEqual(Array.from(finalizePacket.slice(2, 16)), [
    3, 2,
    0x12, 0x34, 0x56,
    0xAB, 0xCD, 0xEF,
    0x01, 0x02, 0x03,
    0x04, 0x05, 0x06
  ]);

  assert.throws(() => KnexProtocolEngine.buildSoundArea([]), TypeError);
  assert.throws(() => KnexProtocolEngine.buildSoundArea([new Uint8Array()]), TypeError);
});

test('encodes slot and area in official USB transfer field order', () => {
  const protocol = new KnexProtocolEngine();

  for (const slot of [0, 1, 7, 9]) {
    assertCommandPacket(protocol.buildDownloadPreflightPacket(slot), [0x4D, 0x43, slot]);
    assertCommandPacket(protocol.buildDataTransferPacket(0, slot, 0, 0), [
      0x4D, 0x44, 0, slot, 0, 0, 0, 0
    ]);
    assertCommandPacket(protocol.buildDataTransferPacket(0, slot, 2, 0), [
      0x4D, 0x44, 2, slot, 0, 0, 0, 0
    ]);
    assertCommandPacket(protocol.buildDownloadFinalizePacket(slot, 0, 0, 0, 0), [
      0x4D, 0x44, 3, slot
    ]);
  }

  assertCommandPacket(protocol.buildDataTransferPacket(1, 7, 0, 0x1234), [
    0x4D, 0x44, 0, 7, 1, 0, 0x12, 0x34
  ]);
  assertCommandPacket(protocol.buildDataTransferPacket(2, 9, 2, 0xABCDEF), [
    0x4D, 0x44, 2, 9, 2, 0xAB, 0xCD, 0xEF
  ]);
});

test('encodes development-program transfer slot and USB sound-area commands', () => {
  const protocol = new KnexProtocolEngine();

  assertCommandPacket(protocol.buildDownloadPreflightPacket(0xFF), [0x4D, 0x43, 0xFF]);
  assertCommandPacket(protocol.buildDataTransferPacket(0, 0xFF, 0, 0x1234), [
    0x4D, 0x44, 0, 0xFF, 0, 0, 0x12, 0x34
  ]);
  assertCommandPacket(protocol.buildDownloadFinalizePacket(0xFF, 1, 2, 3, 4), [
    0x4D, 0x44, 3, 0xFF
  ]);
  assertCommandPacket(protocol.buildDevelopmentSoundStartPacket(), [0x4D, 0x45, 0]);
  assertCommandPacket(protocol.buildDevelopmentSoundChunkPacket(0x123456), [
    0x4D, 0x45, 1, 0x12, 0x34, 0x56
  ]);
  assertCommandPacket(protocol.buildDevelopmentSoundFinalizePacket(0x123456, 0x89ABCDEF), [
    0x4D, 0x45, 2, 0x12, 0x34, 0x56, 0x89, 0xAB, 0xCD, 0xEF
  ]);

  assert.throws(() => protocol.buildDownloadPreflightPacket(10), RangeError);
  assert.throws(() => protocol.buildDataTransferPacket(0, 254, 0, 0), RangeError);
  assert.throws(() => protocol.buildDownloadFinalizePacket(254, 0, 0, 0, 0), RangeError);
  assert.throws(() => protocol.buildDevelopmentSoundChunkPacket(0x1000000), RangeError);
  assert.throws(() => protocol.buildDevelopmentSoundFinalizePacket(0, -1), RangeError);
});

test('encodes signed motor speed and big-endian float command parameters', () => {
  const protocol = new KnexProtocolEngine();
  const report = protocol.buildSingleMotorPacket(2, 2, 1.5, -40);
  const view = new DataView(report.buffer);

  assertCommandPacket(report, [0x49, 0x49]);
  assert.equal(report[14], 2);
  assert.equal(view.getFloat32(15, false), 1.5);
  assert.equal(report[19], 216);

  const rotationRequest = protocol.buildSingleMotorPacket(0, 3, 10, -40);
  const rotationView = new DataView(rotationRequest.buffer);
  assert.equal(rotationRequest[2], 3);
  assert.equal(rotationView.getFloat32(3, false), 10);
  assert.equal(rotationRequest[7], 216);

  const allMotors = protocol.buildMotorPacket({
    A: { dir: 'fwd', speed: 40 },
    B: { dir: 'rev', speed: 55 },
    C: { dir: 'stop', speed: 20 },
    D: { dir: 'coast', speed: 90 }
  });
  assert.equal(allMotors[7], 40);
  assert.equal(allMotors[13], 201);
  assert.equal(allMotors[19], 0);
  assert.equal(allMotors[25], 0);
});

test('rejects invalid command values before constructing packets', () => {
  const protocol = new KnexProtocolEngine();

  assert.throws(() => protocol.buildOutputValuePacket(2, 'red'), RangeError);
  assert.throws(() => protocol.buildOutputValuePacket(null, 'red'), TypeError);
  assert.throws(() => protocol.buildOutputValuePacket(0, 'blue'), RangeError);
  assert.throws(() => protocol.buildColorSensorLedPacket(0, 1), TypeError);
  assert.throws(() => protocol.buildColorSensorGainPacket(0, 3), RangeError);
  assert.throws(() => protocol.buildSingleMotorPacket(4, 1, 0, 50), RangeError);
  assert.throws(() => protocol.buildSingleMotorPacket(0, 4, 0, 50), RangeError);
  assert.throws(() => protocol.buildSingleMotorPacket(0, 1, 0, 101), RangeError);
  assert.throws(() => protocol.buildSingleMotorPacket(0, 1, null, 50), TypeError);
  assert.throws(() => protocol.buildTelemetryStreamPacket(1), TypeError);
  assert.throws(() => protocol.buildMotorPacket({ A: { dir: 'sideways', speed: 20 } }), RangeError);
  assert.throws(() => protocol.buildMotorPacket({ A: { dir: 'fwd', speed: 101 } }), RangeError);
});

test('rejects short packet types without mutating telemetry state', () => {
  const protocol = new KnexProtocolEngine();
  let telemetryCalls = 0;
  protocol.onTelemetry = () => telemetryCalls++;

  const packetLengths = [63, 56, 23, 59];
  for (let subType = 0; subType < packetLengths.length; subType++) {
    const expectedLength = packetLengths[subType];
    assert.equal(KnexProtocolEngine.minimumInputPacketLength(subType), expectedLength);
    const result = protocol.processInputReport(Uint8Array.from([0xFF, subType, ...new Array(expectedLength - 3).fill(0)]));
    assert.deepEqual(result, {
      type: 'malformed',
      subType,
      expectedLength,
      actualLength: expectedLength - 1
    });
  }
  assert.equal(protocol.processInputReport(Uint8Array.from([0xFF])).type, 'malformed');
  assert.deepEqual(protocol.processInputReport(Uint8Array.from([0xFF, 0x04])), {
    type: 'unknown',
    subType: 0x04
  });
  assert.equal(protocol.batteryVoltage, 0);
  assert.equal(telemetryCalls, 0);
});

test('accepts minimum complete packet lengths and reports telemetry', () => {
  const protocol = new KnexProtocolEngine();
  let telemetryCalls = 0;
  protocol.onTelemetry = () => telemetryCalls++;

  for (let subType = 0; subType < 4; subType++) {
    const length = KnexProtocolEngine.minimumInputPacketLength(subType);
    const report = new Uint8Array(length);
    report[0] = 0xFF;
    report[1] = subType;
    assert.deepEqual(protocol.processInputReport(report), { type: 'telemetry', subType });
  }
  assert.equal(telemetryCalls, 4);
});

test('validates short and complete firmware acknowledgements', () => {
  const protocol = new KnexProtocolEngine();
  assert.deepEqual(protocol.processInputReport(Uint8Array.from([0x41, 0x4F, 0])), {
    type: 'malformed',
    expectedLength: 4,
    actualLength: 3
  });
  assert.deepEqual(protocol.processInputReport(Uint8Array.from([0x41, 0x4F, 0, 42])), {
    type: 'ack',
    cmd: 'AA',
    firmware: '4.2'
  });
});

test('decodes packet 3 float variables in wire byte order', () => {
  const protocol = new KnexProtocolEngine();
  const report = new Uint8Array(59);
  report[0] = 0xFF;
  report[1] = 0x03;
  for (let offset = 34; offset < 59; offset += 5) {
    report[offset] = 0xFF;
  }
  report[34] = 7;
  report.set([0x3F, 0xC0, 0x00, 0x00], 35);

  assert.deepEqual(protocol.processInputReport(report), { type: 'telemetry', subType: 3 });
  assert.deepEqual(protocol.interpreter.variables, [{ index: 7, value: 1.5 }]);
});
