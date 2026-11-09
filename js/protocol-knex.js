/**
 * K'NEX Education Robotics - Protocol Engine & Frame Parser
 * Re-engineered from K'NEX_Control.dll (Official K'NEX Robotics Architecture)
 * 
 * Hardware Transport: USB HID (64-byte Reports)
 * VID: 0x2A3A (10810)
 * PID: 0x03E8 (1000)
 */

const KNEX_REPORT_SIZE = 64;
const KNEX_PACKET_MIN_LENGTHS = {
  0x00: 63,
  0x01: 56,
  0x02: 23,
  0x03: 59
};
const KNEX_OUTPUT_VALUE_CODES = new Map([
  ['black', { enumValue: 0, wireValue: 0 }],
  ['off', { enumValue: 0, wireValue: 0 }],
  ['red', { enumValue: 1, wireValue: 2 }],
  ['green', { enumValue: 4, wireValue: 1 }],
  ['yellow', { enumValue: 5, wireValue: 4 }],
  ['notset', { enumValue: 128, wireValue: 0 }],
  ['unset', { enumValue: 128, wireValue: 0 }],
  ['default', { enumValue: 128, wireValue: 0 }]
]);
const KNEX_OUTPUT_ENUM_CODES = new Map([
  [0, { enumValue: 0, wireValue: 0 }],
  [1, { enumValue: 1, wireValue: 2 }],
  [4, { enumValue: 4, wireValue: 1 }],
  [5, { enumValue: 5, wireValue: 4 }],
  [128, { enumValue: 128, wireValue: 0 }]
]);

function createReport(commandFirst, commandSecond) {
  const report = new Uint8Array(KNEX_REPORT_SIZE);
  report[0] = commandFirst;
  report[1] = commandSecond;
  return report;
}

function requireIntegerInRange(value, name, min, max) {
  const number = requireFiniteNumber(value, name, min, max);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return number;
}

function requireFiniteNumber(value, name, min, max) {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) {
    throw new TypeError(`${name} must be a number.`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}.`);
  }
  return number;
}

function requireTransferSlot(value) {
  const slot = requireIntegerInRange(value, 'Program slot', 0, 0xFF);
  if (slot > 9 && slot !== 0xFF) {
    throw new RangeError('Program slot must be between 0 and 9, or 255 for the development program.');
  }
  return slot;
}

class KnexProtocolEngine {
  static distanceMillimeters(sensor, port) {
    if (!Number.isInteger(port) || port < 1 || port > 6) {
      throw new RangeError('Distance sensor port must be from 1 to 6.');
    }
    if (!sensor || !sensor.connected) {
      throw new Error(`No ultrasonic distance sensor is connected on input port ${port}.`);
    }
    if (Number(sensor.id) !== 1) {
      const sensorName = sensor.name || 'a different sensor';
      throw new Error(`Input port ${port} has ${sensorName}; an ultrasonic distance sensor is required.`);
    }
    const distance = Number(sensor.mm);
    if (!Number.isFinite(distance) || distance < 30 || distance > 2500) {
      throw new Error(`No calibrated distance reading is available on input port ${port}.`);
    }
    return distance;
  }

  static interpreterStateName(state) {
    return ['Stopped', 'Running', 'Paused'][state] || `Unknown (${state})`;
  }

  static interpreterStopCodeName(code) {
    const stopCodes = [
      'No error',
      'Finished normally',
      'No program to run',
      'Invalid thread',
      'Stopped by GO',
      'Stopped by menu',
      'Invalid program',
      'Motor error',
      'Subroutine stack full',
      'Invalid expression',
      'Subroutine stack underflow',
      'Repeat count is zero',
      'Variable not set',
      'Division by zero',
      'Motor speed out of range',
      'Communication disconnect'
    ];
    return stopCodes[code] || `Unknown (${code})`;
  }

  constructor() {
    this.mode = 'hid'; // Native HID protocol
    this.firmwareVersion = null;
    this.batteryVoltage = 0.0;
    this.isHighPower = false;
    this.outputs = new Array(2).fill(null).map(() => ({ present: false, value: 0 }));
    this.interpreter = {
      state: 0,
      programNumber: 0,
      errorCode: 0,
      errorParameter: 0,
      errorIndex: 0,
      stateReceivedAt: null,
      threadIndices: new Array(16).fill(0),
      threadIndicesReceivedAt: null,
      variables: []
    };
    this.keyboardState = 0;
    this.wifiFitted = false;
    
    // Connected hardware map
    this.sensors = new Array(7).fill(null).map((_, i) => ({
      port: i + 1,
      id: 0,
      name: 'No Sensor',
      value: 0,
      raw: 0,
      connected: false
    }));

    this.motors = new Array(4).fill(null).map((_, i) => ({
      port: String.fromCharCode(65 + i),
      present: false,
      speed: 0,
      appliedPower: 0,
      error: false
    }));

    // Callbacks
    this.onTelemetry = null;
    this.onLog = null;
  }

  /* =========================================================================
     COMMAND PACKET BUILDERS (Host -> K'NEX Controller)
     ========================================================================= */

  /**
   * Handshake Step 1: Initialize Acquisition ('IA')
   * Report ID 0, 64 bytes
   */
  buildHandshakeInit() {
    return createReport(0x49, 0x41); // 'IA'
  }

  /**
   * Handshake Step 2: Query Device Status & Firmware ('AA')
   * Report ID 0, 64 bytes
   */
  buildHandshakeQuery() {
    return createReport(0x41, 0x41); // 'AA'
  }

  /**
   * Emergency Stop: CP_Stop ('CB')
   * Report ID 0, 64 bytes
   */
  buildEmergencyStop() {
    return createReport(0x43, 0x42); // 'CB'
  }

  buildStatusQuery() {
    return createReport(0x41, 0x43); // 'AC'
  }

  buildCommandPacket(prefixA, prefixB, payload = []) {
    const report = createReport(prefixA, prefixB);
    for (let i = 0; i < payload.length; i++) {
      report[2 + i] = Number(payload[i]) & 0xFF;
    }
    return report;
  }

  buildControlProgramStartPacket(singleStep = false) {
    if (typeof singleStep !== 'boolean') {
      throw new TypeError('Single-step flag must be a boolean.');
    }
    return this.buildCommandPacket(0x43, 0x41, [singleStep ? 1 : 0]); // 'CA'
  }

  buildControlProgramStopPacket() {
    return this.buildCommandPacket(0x43, 0x42); // 'CB'
  }

  buildControlProgramSingleStepPacket() {
    return this.buildCommandPacket(0x43, 0x43); // 'CC'
  }

  buildControlProgramPausePacket() {
    return this.buildCommandPacket(0x43, 0x44); // 'CD'
  }

  buildControlProgramResumePacket() {
    return this.buildCommandPacket(0x43, 0x45); // 'CE'
  }

  buildControlProgramBreakpointPacket(breakpoints = []) {
    if (!Array.isArray(breakpoints)) {
      throw new TypeError('Breakpoints must be provided as an array.');
    }
    if (breakpoints.length > 30) {
      throw new RangeError('The controller supports at most 30 breakpoints.');
    }
    const payload = new Uint8Array(1 + breakpoints.length * 2);
    payload[0] = breakpoints.length;
    for (let i = 0; i < breakpoints.length; i++) {
      const address = requireIntegerInRange(breakpoints[i], `Breakpoint ${i}`, 0, 0xFFFF);
      payload[1 + i * 2] = (address >>> 8) & 0xFF;
      payload[2 + i * 2] = address & 0xFF;
    }
    return this.buildCommandPacket(0x43, 0x46, Array.from(payload)); // 'CF'
  }

  buildSetVariablePacket(variableIndex, value) {
    const index = requireIntegerInRange(variableIndex, 'Variable index', 0, 255);
    const number = requireFiniteNumber(value, 'Variable value', -3.4028234663852886e38, 3.4028234663852886e38);
    const report = this.buildCommandPacket(0x43, 0x47, [index]); // 'CG'
    new DataView(report.buffer).setFloat32(3, number, false);
    return report;
  }

  buildThreadStatePacket(threadFlags = []) {
    const flags = Array.isArray(threadFlags) ? threadFlags : Array.from(threadFlags || []);
    if (flags.length > 16) {
      throw new RangeError('Thread state requires at most 16 flags.');
    }
    while (flags.length < 16) flags.push(0);
    return this.buildCommandPacket(0x43, 0x48, flags.map((flag) => Number(flag) ? 1 : 0)); // 'CH'
  }

  buildSlotMetadataQueryPacket(slot) {
    const slotIndex = requireIntegerInRange(slot, 'Program slot', 0, 9);
    return this.buildCommandPacket(0x4D, 0x41, [slotIndex]); // 'MA'
  }

  buildDeleteSlotPacket(slot) {
    const slotIndex = requireIntegerInRange(slot, 'Program slot', 0, 9);
    return this.buildCommandPacket(0x4D, 0x42, [slotIndex]); // 'MB'
  }

  buildDownloadPreflightPacket(slot) {
    const slotIndex = requireTransferSlot(slot);
    return this.buildCommandPacket(0x4D, 0x43, [slotIndex]); // 'MC'
  }

  buildDataTransferPacket(area, slot, phase, chunkOffset) {
    const areaIndex = requireIntegerInRange(area, 'Transfer area', 0, 2);
    const slotIndex = requireTransferSlot(slot);
    const phaseValue = requireIntegerInRange(phase, 'Transfer phase', 0, 3);
    const offset = requireIntegerInRange(chunkOffset, 'Chunk offset', 0, 0xFFFFFF);
    return this.buildCommandPacket(0x4D, 0x44, [
      phaseValue,
      slotIndex,
      areaIndex,
      (offset >>> 16) & 0xFF,
      (offset >>> 8) & 0xFF,
      offset & 0xFF
    ]); // 'MD'
  }

  buildDownloadFinalizePacket(slot, controlProgramChecksum, imageChecksum, soundChecksum, soundLength) {
    const slotIndex = requireTransferSlot(slot);
    const cpChecksum = requireIntegerInRange(controlProgramChecksum, 'Control-program checksum', 0, 0xFFFFFF);
    const imgChecksum = requireIntegerInRange(imageChecksum, 'Image checksum', 0, 0xFFFFFF);
    const soundChecksumValue = requireIntegerInRange(soundChecksum, 'Sound checksum', 0, 0xFFFFFF);
    const soundBytes = requireIntegerInRange(soundLength, 'Sound length', 0, 0xFFFFFF);

    return this.buildCommandPacket(0x4D, 0x44, [
      3,
      slotIndex,
      (cpChecksum >>> 16) & 0xFF,
      (cpChecksum >>> 8) & 0xFF,
      cpChecksum & 0xFF,
      (imgChecksum >>> 16) & 0xFF,
      (imgChecksum >>> 8) & 0xFF,
      imgChecksum & 0xFF,
      (soundChecksumValue >>> 16) & 0xFF,
      (soundChecksumValue >>> 8) & 0xFF,
      soundChecksumValue & 0xFF,
      (soundBytes >>> 16) & 0xFF,
      (soundBytes >>> 8) & 0xFF,
      soundBytes & 0xFF
    ]); // 'MD', finalize
  }

  buildDevelopmentSoundStartPacket() {
    return this.buildCommandPacket(0x4D, 0x45, [0]); // 'ME', begin development sound upload
  }

  buildDevelopmentSoundChunkPacket(chunkOffset) {
    const offset = requireIntegerInRange(chunkOffset, 'Development sound offset', 0, 0xFFFFFF);
    return this.buildCommandPacket(0x4D, 0x45, [
      1,
      (offset >>> 16) & 0xFF,
      (offset >>> 8) & 0xFF,
      offset & 0xFF
    ]); // 'ME', development sound chunk
  }

  buildDevelopmentSoundFinalizePacket(soundLength, soundChecksum) {
    const length = requireIntegerInRange(soundLength, 'Development sound length', 0, 0xFFFFFF);
    const checksum = requireIntegerInRange(soundChecksum, 'Development sound checksum', 0, 0xFFFFFFFF);
    return this.buildCommandPacket(0x4D, 0x45, [
      2,
      (length >>> 16) & 0xFF,
      (length >>> 8) & 0xFF,
      length & 0xFF,
      Math.floor(checksum / 0x1000000) & 0xFF,
      (checksum >>> 16) & 0xFF,
      (checksum >>> 8) & 0xFF,
      checksum & 0xFF
    ]); // 'ME', finalize development sound upload
  }

  static buildSoundArea(compressedSounds) {
    if (!Array.isArray(compressedSounds) || compressedSounds.length === 0) {
      throw new TypeError('At least one compressed sound asset is required.');
    }
    if (compressedSounds.length > 0xFFFF) {
      throw new RangeError('Sound area supports at most 65535 sound assets.');
    }

    const sounds = compressedSounds.map((sound, index) => {
      if (!(sound instanceof Uint8Array) || sound.length === 0) {
        throw new TypeError(`Compressed sound ${index} must be a non-empty Uint8Array.`);
      }
      return sound;
    });

    const payloadStart = 34 + (sounds.length * 6);
    const payloadLength = sounds.reduce((length, sound) => length + sound.length, 0);
    const usableLength = payloadStart + payloadLength;
    if (usableLength > 0x20000) {
      throw new RangeError("Sound area exceeds the K'NEX 131072-byte capacity.");
    }

    const bytes = new Uint8Array(0x20000);
    bytes.set([0xCF, 0xFF, 0xFF, 0x00, 0x00], 0);
    bytes.fill(0xFF, 5, 23);

    let payloadOffset = payloadStart;
    sounds.forEach((sound, index) => {
      const entryOffset = 23 + index * 6;
      const endOffset = payloadOffset + sound.length - 1;
      const values = [payloadOffset, endOffset];
      values.forEach((value, valueIndex) => {
        const offset = entryOffset + valueIndex * 3;
        bytes[offset] = value & 0xFF;
        bytes[offset + 1] = (value >>> 8) & 0xFF;
        bytes[offset + 2] = (value >>> 16) & 0xFF;
      });
      bytes.set(sound, payloadOffset);
      payloadOffset += sound.length;
    });

    const trailerOffset = 23 + sounds.length * 6;
    bytes.fill(0xFF, trailerOffset, trailerOffset + 6);
    bytes[trailerOffset + 6] = (sounds.length >>> 8) & 0xFF;
    bytes[trailerOffset + 7] = sounds.length & 0xFF;

    let checksum = 0;
    for (const byte of bytes) checksum = (checksum + byte) & 0xFFFFFF;
    bytes[trailerOffset + 8] = (checksum >>> 16) & 0xFF;
    bytes[trailerOffset + 9] = (checksum >>> 8) & 0xFF;
    bytes[trailerOffset + 10] = checksum & 0xFF;

    return { bytes, usableLength, checksum, soundCount: sounds.length };
  }

  static validateCompiledSoundArea(bytes, usableLength, checksum) {
    if (!(bytes instanceof Uint8Array)) {
      throw new TypeError('Compiler sound area must be a Uint8Array.');
    }
    if (bytes.length !== 0x20000) {
      throw new RangeError("Compiler sound area must be exactly 131072 bytes.");
    }

    const length = requireIntegerInRange(usableLength, 'Sound length', 1, bytes.length);
    const expectedChecksum = requireIntegerInRange(checksum, 'Sound checksum', 0, 0xFFFFFF);
    if (bytes[0] !== 0xCF || bytes[1] !== 0xFF || bytes[2] !== 0xFF ||
        bytes[3] !== 0 || bytes[4] !== 0) {
      throw new TypeError('Compiler sound area has an invalid header.');
    }
    for (let offset = 5; offset < 23; offset++) {
      if (bytes[offset] !== 0xFF) {
        throw new TypeError('Compiler sound area has an invalid reserved header.');
      }
    }

    const firstStart = bytes[23] | (bytes[24] << 8) | (bytes[25] << 16);
    if (firstStart < 40 || (firstStart - 34) % 6 !== 0) {
      throw new TypeError('Compiler sound area has an invalid sound directory.');
    }
    const soundCount = (firstStart - 34) / 6;
    const trailerOffset = 23 + soundCount * 6;
    if (soundCount < 1 || trailerOffset + 11 > bytes.length) {
      throw new TypeError('Compiler sound area has an invalid sound count.');
    }

    for (let offset = trailerOffset; offset < trailerOffset + 6; offset++) {
      if (bytes[offset] !== 0xFF) {
        throw new TypeError('Compiler sound area has an invalid directory trailer.');
      }
    }
    const trailerSoundCount = (bytes[trailerOffset + 6] << 8) | bytes[trailerOffset + 7];
    if (trailerSoundCount !== soundCount) {
      throw new TypeError('Compiler sound area directory count does not match its header.');
    }

    let expectedStart = firstStart;
    for (let index = 0; index < soundCount; index++) {
      const entryOffset = 23 + index * 6;
      const start = bytes[entryOffset] |
        (bytes[entryOffset + 1] << 8) |
        (bytes[entryOffset + 2] << 16);
      const end = bytes[entryOffset + 3] |
        (bytes[entryOffset + 4] << 8) |
        (bytes[entryOffset + 5] << 16);
      if (start !== expectedStart || end < start || end >= bytes.length) {
        throw new TypeError(`Compiler sound area has an invalid directory entry ${index}.`);
      }
      expectedStart = end + 1;
    }
    if (length < expectedStart) {
      throw new RangeError('Sound length does not include all compiler sound payloads.');
    }

    let actualChecksum = 0;
    for (let offset = 0; offset < bytes.length; offset++) {
      const byte = offset >= trailerOffset + 8 && offset < trailerOffset + 11
        ? 0
        : bytes[offset];
      actualChecksum = (actualChecksum + byte) & 0xFFFFFF;
    }
    const trailerChecksum = (bytes[trailerOffset + 8] << 16) |
      (bytes[trailerOffset + 9] << 8) |
      bytes[trailerOffset + 10];
    if (expectedChecksum !== actualChecksum || trailerChecksum !== actualChecksum) {
      throw new TypeError('Compiler sound area checksum does not match its contents.');
    }

    return { bytes, usableLength: length, checksum: actualChecksum, soundCount };
  }

  buildOutputSoundInstruction(compileId, soundId, action, volume) {
    const soundIndex = requireIntegerInRange(soundId, 'Sound ID', 0, 255);
    const soundAction = requireIntegerInRange(action, 'Sound action', 0, 3);
    const outputVolume = requireIntegerInRange(volume, 'Sound volume', 0, 100);
    const compile = requireIntegerInRange(compileId, 'Compile ID', 0, 0xFFFF);
    const report = new Uint8Array(6);
    report[0] = 0x0A;
    report[1] = (compile >>> 8) & 0xFF;
    report[2] = compile & 0xFF;
    report[3] = soundIndex;
    report[4] = soundAction;
    report[5] = outputVolume;
    return report;
  }

  buildTelemetryStreamPacket(enabled = true) {
    if (typeof enabled !== 'boolean') {
      throw new TypeError('Telemetry stream state must be a boolean.');
    }
    const report = createReport(0x49, 0x42); // 'IB'
    report[2] = enabled ? 1 : 0;
    return report;
  }

  static minimumInputPacketLength(subType) {
    return KNEX_PACKET_MIN_LENGTHS[subType];
  }

  /**
   * Build colour sensor lighting command ('IK')
   * Port channel: 0 = Port 1, 1 = Port 2, ... 5 = Port 6.
   */
  buildColorSensorLedPacket(portIndex, turnOn) {
    const port = KnexProtocolEngine.normalizeSensorPortIndex(portIndex);
    if (typeof turnOn !== 'boolean') {
      throw new TypeError('Colour sensor LED state must be a boolean.');
    }

    const report = createReport(0x49, 0x4B); // 'IK'
    report[2] = port;
    report[3] = turnOn ? 1 : 0;
    return report;
  }

  setColourSensorLED(portIndex, turnOn) {
    return this.buildColorSensorLedPacket(portIndex, turnOn);
  }

  setOutputValue(outputIndex, outputValue) {
    return this.buildOutputValuePacket(outputIndex, outputValue);
  }

  /**
   * Build controller output packet ('IJ')
   * OutputValue enum values are translated to the controller's wire codes by the DLL.
   */
  buildOutputValuePacket(outputIndex, outputValue) {
    const output = KnexProtocolEngine.normalizeOutputIndex(outputIndex);
    const value = KnexProtocolEngine.normalizeOutputValue(outputValue);
    const report = createReport(0x49, 0x4A); // 'IJ'
    const outputOffset = output * 2 + 2;
    report[outputOffset] = 1;
    report[outputOffset + 1] = value.wireValue;
    return report;
  }

  static normalizeOutputValue(outputValue) {
    const normalized = typeof outputValue === 'string'
      ? KNEX_OUTPUT_VALUE_CODES.get(outputValue.toLowerCase())
        ?? (outputValue.trim() === '' ? undefined : KNEX_OUTPUT_ENUM_CODES.get(Number(outputValue)))
      : typeof outputValue === 'number'
        ? KNEX_OUTPUT_ENUM_CODES.get(outputValue)
        : undefined;
    if (!normalized) {
      throw new RangeError('Output value must be Black, Red, Green, Yellow, or NotSet.');
    }
    return { ...normalized };
  }

  static normalizeOutputIndex(outputIndex) {
    return requireIntegerInRange(outputIndex, 'Output index', 0, 1);
  }

  static normalizeSensorPortIndex(portIndex) {
    return requireIntegerInRange(portIndex, 'Colour sensor port', 0, 5);
  }

  static normalizeColorSensorGain(gain) {
    return requireIntegerInRange(gain, 'Colour sensor gain', 0, 2);
  }

  buildColorSensorGainPacket(portIndex, gain) {
    const port = KnexProtocolEngine.normalizeSensorPortIndex(portIndex);
    const sensitivity = KnexProtocolEngine.normalizeColorSensorGain(gain);

    const report = createReport(0x49, 0x4C); // 'IL'
    report[2] = port;
    report[3] = sensitivity;
    return report;
  }

  /**
   * Build SET_MOTOR packet ('II')
   * Matches ConnectionComms::SetMotorValue
   * 
   * Header: [0x49, 0x49] ('I', 'I')
   * Payload: 4 channels * 6 bytes = 24 bytes
   * Each channel:
   *   Offset 0: Action (0=Stop/NoChange, 1=Indefinite, 2=Time, 3=Rotations)
   *   Offset 1..4: 32-bit Float Big Endian (Duration in seconds or rotations)
   *   Offset 5: Signed Byte (-100 to +100) for Speed/Direction
   * 
   * @param {Object} motors { A: { dir, speed }, B: ..., C: ..., D: ... }
   */
  buildMotorPacket(motors) {
    if (!motors || typeof motors !== 'object' || Array.isArray(motors)) {
      throw new TypeError('Motor commands must be provided as an object keyed by A, B, C, and D.');
    }

    const report = createReport(0x49, 0x49); // 'II'
    const motorKeys = ['A', 'B', 'C', 'D'];
    const view = new DataView(report.buffer);

    for (let i = 0; i < 4; i++) {
      const key = motorKeys[i];
      const m = motors[key] ?? { dir: 'stop', speed: 0 };
      if (!m || typeof m !== 'object') {
        throw new TypeError(`Motor ${key} command must be an object.`);
      }

      const direction = m.dir ?? 'stop';
      if (!['fwd', 'rev', 'stop', 'coast'].includes(direction)) {
        throw new RangeError(`Motor ${key} direction must be fwd, rev, stop, or coast.`);
      }
      const speed = requireFiniteNumber(m.speed ?? 0, `Motor ${key} speed`, 0, 100);
      const offset = 2 + (i * 6);
      const signedSpeed = direction === 'fwd' ? Math.round(speed)
        : direction === 'rev' ? -Math.round(speed)
          : 0;
      report[offset] = 1; // Indefinite; speed zero actively stops the motor.
      view.setFloat32(offset + 1, 0, false);
      report[offset + 5] = signedSpeed & 0xFF;
    }

    return report;
  }

  /**
   * Build Single Motor Command for diagnostics
   */
  buildSingleMotorPacket(motorIndex, action, paramSeconds, signedSpeed) {
    const motor = requireIntegerInRange(motorIndex, 'Motor index', 0, 3);
    const motorAction = requireIntegerInRange(action, 'Motor action', 0, 3);
    const parameter = requireFiniteNumber(paramSeconds, 'Motor parameter', 0, 3.4028234663852886e38);
    const speed = requireIntegerInRange(signedSpeed, 'Motor speed', -100, 100);

    const report = createReport(0x49, 0x49); // 'II'
    const offset = 2 + (motor * 6);
    report[offset] = motorAction;

    new DataView(report.buffer).setFloat32(offset + 1, parameter, false);
    report[offset + 5] = speed & 0xFF;
    return report;
  }

  /* =========================================================================
     INBOUND PACKET DECODER (Controller -> Host)
     ========================================================================= */

  /**
   * Decodes 64-byte input reports streamed from the brick
   */
  processInputReport(data) {
    if (!(data instanceof Uint8Array)) {
      throw new TypeError('Input report must be a Uint8Array.');
    }
    if (data.length < 2) {
      return { type: 'malformed', expectedLength: 2, actualLength: data.length };
    }

    // Check for Command Acknowledgment ('A', 'O' or 'I', 'O')
    if (data[0] < 0xFF) {
      if (data[0] === 0x41 && data[1] === 0x4F) {
        if (data.length < 4) {
          return { type: 'malformed', expectedLength: 4, actualLength: data.length };
        }
        // Firmware response
        const fw = data[3];
        this.firmwareVersion = `${fw / 10 || fw}`;
        return { type: 'ack', cmd: 'AA', firmware: this.firmwareVersion };
      }
      return { type: 'ack', raw: Uint8Array.from(data) };
    }

    // Telemetry packet (data[0] === 0xFF)
    const subType = data[1];
    const minimumLength = KnexProtocolEngine.minimumInputPacketLength(subType);
    if (minimumLength === undefined) {
      return { type: 'unknown', subType };
    }
    if (data.length < minimumLength) {
      return { type: 'malformed', subType, expectedLength: minimumLength, actualLength: data.length };
    }

    switch (subType) {
      case 0x00: // ProcessPacket0: Sensor & Motor detection
        this.decodePacket0(data);
        break;

      case 0x01: // ProcessPacket1: High-channel sensor readings
        this.decodePacket1(data);
        break;

      case 0x02: // ProcessPacket2: Motor telemetry & Battery voltage
        this.decodePacket2(data);
        break;

      case 0x03: // ProcessPacket3: Program variables
        this.decodePacket3(data);
        break;

      default:
        return { type: 'unknown', subType };
    }

    if (this.onTelemetry) {
      this.onTelemetry({
        sensors: this.sensors,
        motors: this.motors,
        batteryVoltage: this.batteryVoltage,
        isHighPower: this.isHighPower,
        firmware: this.firmwareVersion,
        outputs: this.outputs,
        interpreter: this.interpreter,
        keyboardState: this.keyboardState,
        wifiFitted: this.wifiFitted
      });
    }

    return { type: 'telemetry', subType };
  }

  decodePacket0(data) {
    const SENSOR_NAMES = {
      0: 'No Sensor',
      1: 'Ultrasonic Distance',
      2: 'Colour Sensor',
      3: 'Push Button',
      4: 'Sound Level',
      16: 'Motor',
      32: 'TriLED'
    };

    // 7 Sensor ports (Port 1..7)
    for (let i = 0; i < 7; i++) {
      const id = data[2 + i];
      this.sensors[i].id = id;
      this.sensors[i].name = SENSOR_NAMES[id] || `Sensor (${id})`;
      this.sensors[i].connected = id !== 0;
    }

    // 4 Motor ports (Port A..D)
    for (let i = 0; i < 4; i++) {
      const id = data[9 + i];
      this.motors[i].present = (id === 16);
    }

    for (let i = 0; i < 2; i++) {
      this.outputs[i].present = data[13 + i] === 32;
    }

  }

  decodePacket1(data) {
    for (let i = 0; i < 2; i++) {
      const state = data[52 + i];
      this.outputs[i].value = state === 1 ? 4 : state === 2 ? 1 : state === 4 ? 5 : 0;
    }
    this.keyboardState = (data[54] || 0) ^ 0x0F;
    this.wifiFitted = (data[55] || 0) > 0;
  }

  decodePacket2(data) {
    // Commanded speed and power
    for (let i = 0; i < 4; i++) {
      this.motors[i].speed = (data[2 + i] << 24) >> 24; // signed int8
      this.motors[i].appliedPower = (data[6 + i] << 24) >> 24;
      this.motors[i].error = (data[14] & (1 << i)) > 0;
    }

    // Battery voltage: raw byte / 16.0
    const rawV = data[15];
    this.batteryVoltage = Math.round((rawV / 16.0) * 100) / 100;
    this.isHighPower = (data[16] !== 0);
    this.interpreter.state = data[17];
    this.interpreter.programNumber = data[18];
    this.interpreter.errorCode = data[19];
    this.interpreter.errorParameter = data[20];
    this.interpreter.errorIndex = (data[21] << 8) | data[22];
    this.interpreter.stateReceivedAt = Date.now();
  }

  decodePacket3(data) {
    for (let i = 0; i < 16; i++) {
      this.interpreter.threadIndices[i] = (data[2 + i * 2] << 8) | data[3 + i * 2];
    }
    this.interpreter.threadIndicesReceivedAt = Date.now();

    const variables = [];
    for (let i = 0; i < 5; i++) {
      const offset = 34 + i * 5;
      const index = data[offset];
      if (index === 0xFF) continue;

      variables.push({
        index,
        value: new DataView(data.buffer, data.byteOffset + offset + 1, 4).getFloat32(0, false)
      });
    }
    this.interpreter.variables = variables;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = KnexProtocolEngine;
}
if (typeof window !== 'undefined') {
  window.KnexProtocolEngine = KnexProtocolEngine;
}
