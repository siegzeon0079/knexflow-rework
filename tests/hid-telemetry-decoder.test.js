const test = require('node:test');
const assert = require('node:assert/strict');

const KnexHidTelemetryDecoder = require('../js/hid-telemetry-decoder.js');

function createMockEngine() {
  return {
    sensors: Array.from({ length: 7 }, (_, i) => ({
      port: i + 1,
      id: 0,
      reportedId: 0,
      detectedId: 0,
      name: 'No Sensor',
      connected: false,
      raw: new Array(8).fill(0),
      value: 0
    })),
    motors: Array.from({ length: 4 }, () => ({
      present: false,
      id: 0,
      speed: 0,
      appliedPower: 0,
      error: false
    })),
    outputs: Array.from({ length: 2 }, () => ({
      present: false,
      value: 0
    })),
    interpreter: {
      state: 0,
      programNumber: 0,
      errorCode: 0,
      errorParameter: 0,
      errorIndex: 0,
      threadIndices: new Array(16).fill(0),
      variables: []
    },
    batteryVoltage: 0,
    isHighPower: false,
    keyboardState: 0,
    wifiFitted: false
  };
}

test('KnexHidTelemetryDecoder roundToEven and getKnexColorInfo map expected buckets', () => {
  assert.equal(KnexHidTelemetryDecoder.roundToEven(40.5), 40);
  assert.equal(KnexHidTelemetryDecoder.roundToEven(41.5), 42);
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(343).name, 'Blue');
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(350).name, 'Red');
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(12).name, 'Yellow');
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(120).name, 'Green');
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(270).name, 'Orange');
  assert.equal(KnexHidTelemetryDecoder.getKnexColorInfo(0).name, 'Violet');
});

test('KnexHidTelemetryDecoder parsePacket0 calibrates Ultrasonic, Push Button, and Motor presence', () => {
  const engine = createMockEngine();
  const pkt0 = new Uint8Array(64);
  pkt0[2] = 1;  // Port 1: Ultrasonic
  pkt0[3] = 3;  // Port 2: Push button
  pkt0[9] = 16; // Motor A present
  pkt0[13] = 32; // Output 1 TriLED present

  // Port 1 raw[0] = 173 (minimum -> 30.0 mm / 3.0 cm)
  pkt0[15] = 0x00;
  pkt0[16] = 173;

  // Port 2 raw[0] = 100 (< 32768 -> pressed)
  pkt0[31] = 0x00;
  pkt0[32] = 100;

  KnexHidTelemetryDecoder.parsePacket0(engine, pkt0);

  assert.equal(engine.sensors[0].id, 1);
  assert.equal(engine.sensors[0].mm, 30);
  assert.equal(engine.sensors[0].value, 3);
  assert.equal(engine.sensors[1].pressed, true);
  assert.equal(engine.sensors[1].value, 1);
  assert.equal(engine.motors[0].present, true);
  assert.equal(engine.motors[1].present, false);
  assert.equal(engine.outputs[0].present, true);
});

test('KnexHidTelemetryDecoder parsePacket1 decodes outputs, keyboard mask, and onboard sound', () => {
  const engine = createMockEngine();
  const pkt1 = new Uint8Array(64);
  // Port 7 sound raw = 26500
  pkt1[50] = (26500 >> 8) & 0xFF;
  pkt1[51] = 26500 & 0xFF;
  pkt1[52] = 2; // output 0 -> 1
  pkt1[53] = 4; // output 1 -> 5
  pkt1[54] = 0x0E; // inverted with 0x0F -> 0x01
  pkt1[55] = 1; // wifi fitted

  KnexHidTelemetryDecoder.parsePacket1(engine, pkt1);

  assert.equal(engine.sensors[6].id, 4);
  assert.equal(engine.sensors[6].raw[0], 26500);
  assert.equal(engine.outputs[0].value, 1);
  assert.equal(engine.outputs[1].value, 5);
  assert.equal(engine.keyboardState, 1);
  assert.equal(engine.wifiFitted, true);
});

test('KnexHidTelemetryDecoder parsePacket2 and parsePacket3 decode signed speeds, battery, and IEEE-754 variables', () => {
  const engine = createMockEngine();
  const pkt2 = new Uint8Array(64);
  pkt2[2] = 0xCE; // -50
  pkt2[6] = 0xD8; // -40
  pkt2[14] = 0x02; // motor B error
  pkt2[15] = 144; // 9.00V
  pkt2[16] = 1;   // high power
  pkt2[17] = 3;   // interpreter state
  pkt2[21] = 0x01;
  pkt2[22] = 0x05; // errorIndex = 261

  KnexHidTelemetryDecoder.parsePacket2(engine, pkt2);

  assert.equal(engine.motors[0].speed, -50);
  assert.equal(engine.motors[0].appliedPower, -40);
  assert.equal(engine.motors[1].error, true);
  assert.equal(engine.batteryVoltage, 9);
  assert.equal(engine.isHighPower, true);
  assert.equal(engine.interpreter.errorIndex, 261);

  const pkt3 = new Uint8Array(64);
  pkt3.fill(0xFF, 34, 59);
  pkt3[2] = 0x00;
  pkt3[3] = 0x2A; // thread 0 = 42
  // Variable index 2 = 3.5 (big-endian IEEE-754: 0x40 0x60 0x00 0x00)
  pkt3[34] = 2;
  pkt3[35] = 0x40;
  pkt3[36] = 0x60;
  pkt3[37] = 0x00;
  pkt3[38] = 0x00;

  KnexHidTelemetryDecoder.parsePacket3(engine, pkt3);
  assert.equal(engine.interpreter.threadIndices[0], 42);
  assert.deepEqual(engine.interpreter.variables, [{ index: 2, value: 3.5 }]);
  assert.throws(() => KnexHidTelemetryDecoder.parsePacket3(engine, new Uint8Array(10)), RangeError);
});
