const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

// Load KnexStudioClient
const studioSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'studio-client.js'), 'utf8');
const studioContext = {
  window: {},
  console,
  setTimeout,
  clearTimeout,
  fetch: null,
  EventSource: class {}
};
vm.runInNewContext(studioSource, studioContext);
const KnexStudioClient = studioContext.window.KnexStudioClient;

// Load KnexTeleopController
const teleopSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'teleop-controller.js'), 'utf8');
const teleopContext = {
  window: {
    addEventListener: () => {}
  },
  document: {
    getElementById: () => null
  },
  console,
  setInterval,
  clearInterval,
  setTimeout,
  clearTimeout
};
vm.runInNewContext(teleopSource, teleopContext);
const KnexTeleopController = teleopContext.window.KnexTeleopController;

test('KnexStudioClient detects browser WebHID support', () => {
  assert.equal(typeof KnexStudioClient.isWebHidSupported, 'function');
  // In Node environment, WebHID is false
  assert.equal(KnexStudioClient.isWebHidSupported(), false);
});

test('KnexStudioClient normalizes live SSE telemetry payload into standard dashboard format', () => {
  const rawSsePacket = {
    type: 'telemetry',
    timestamp: 1730840000.5,
    connected: true,
    battery: 8.42,
    isHighPower: true,
    state: 'Stopped',
    errorCode: 0,
    errorDescription: 'No error',
    readyForUpload: true,
    motors: ['A', 'B'],
    motorsDetail: {
      A: { present: true, speed: 60, applied_power: 58 },
      B: { present: true, speed: -60, applied_power: 58 },
      C: { present: false, speed: 0, applied_power: 0 },
      D: { present: false, speed: 0, applied_power: 0 }
    },
    sensors: {
      1: { type: 'button', raw: 0, value: 1, display: 'PRESSED', connected: true },
      5: { type: 'ultrasonic distance', raw: 350, value: 35.0, display: '35.0 cm', connected: true },
      6: { type: 'colour / light', raw: 120, value: 0.85, display: 'RED', connected: true }
    },
    outputs: [0, 1]
  };

  const norm = KnexStudioClient.normalizeTelemetry(rawSsePacket);
  assert.equal(norm.connected, true);
  assert.equal(norm.batteryVoltage, 8.42);
  assert.equal(norm.isHighPower, true);
  assert.equal(norm.motors.length, 4);

  // Motor A & B
  assert.equal(norm.motors[0].port, 'A');
  assert.equal(norm.motors[0].present, true);
  assert.equal(norm.motors[0].speed, 60);
  assert.equal(norm.motors[1].port, 'B');
  assert.equal(norm.motors[1].present, true);
  assert.equal(norm.motors[1].speed, -60);
  assert.equal(norm.motors[2].present, false);

  // Sensors
  assert.equal(norm.sensors.length, 7);
  // Port 1 Button
  const s1 = norm.sensors[0];
  assert.equal(s1.port, 1);
  assert.equal(s1.id, 3); // Push button ID
  assert.equal(s1.connected, true);
  assert.equal(s1.pressed, 1);

  // Port 5 Distance
  const s5 = norm.sensors[4];
  assert.equal(s5.port, 5);
  assert.equal(s5.id, 1); // Ultrasonic Distance ID
  assert.equal(s5.connected, true);
  assert.equal(s5.value, 35.0);
  assert.equal(s5.mm, 350);

  // Interpreter status
  assert.equal(norm.interpreter.state, 0); // Stopped
  assert.equal(norm.interpreter.stateName, 'Stopped');
  assert.equal(norm.interpreter.readyForUpload, true);
});

test('KnexStudioClient REST endpoints issue expected requests', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, url, method: options.method || 'GET' })
    };
  };

  const client = new KnexStudioClient('http://localhost:8080');
  studioContext.fetch = mockFetch;

  // Emergency stop
  const eStopRes = await client.emergencyStop();
  assert.equal(eStopRes.success, true);
  assert.equal(calls[calls.length - 1].url, 'http://localhost:8080/api/emergency-stop');
  assert.equal(calls[calls.length - 1].options.method, 'POST');

  // Drive
  const driveRes = await client.drive({ motorA: 40, motorB: -40 });
  assert.equal(driveRes.success, true);
  assert.equal(calls[calls.length - 1].url, 'http://localhost:8080/api/drive');
  assert.equal(calls[calls.length - 1].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[calls.length - 1].options.body), { motorA: 40, motorB: -40 });

  // Compile
  const compileRes = await client.compile({ sourceText: 'stop all', programName: 'Test' });
  assert.equal(compileRes.success, true);
  assert.equal(calls[calls.length - 1].url, 'http://localhost:8080/api/compile');

  // Upload
  const uploadRes = await client.upload(3, { name: 'Test', controlProgram: 'AA==' });
  assert.equal(uploadRes.success, true);
  assert.equal(calls[calls.length - 1].url, 'http://localhost:8080/api/upload');
});

test('KnexTeleopController speed clamping and differential drive calculations', () => {
  const sent = [];
  const teleop = new KnexTeleopController({
    onDrive: (a, b) => sent.push({ a, b })
  });
  teleop.minSendIntervalMs = 0; // Disable rate-limiting throttle for synchronous test assertions

  // Default speed
  assert.equal(teleop.speed, 50);

  // Speed clamping
  teleop.setSpeed(5);
  assert.equal(teleop.speed, 10);
  teleop.setSpeed(120);
  assert.equal(teleop.speed, 100);
  teleop.setSpeed(60);
  assert.equal(teleop.speed, 60);

  // Full forward
  teleop.keys.w = true;
  teleop.processInputs();
  assert.deepEqual(sent[sent.length - 1], { a: 60, b: 60 });

  // Return to neutral produces stop
  teleop.keys.w = false;
  teleop.processInputs();
  assert.deepEqual(sent[sent.length - 1], { a: 0, b: 0 });

  // Full reverse
  teleop.keys.w = false;
  teleop.keys.s = true;
  teleop.processInputs();
  assert.deepEqual(sent[sent.length - 1], { a: -60, b: -60 });

  // In-place spin left
  teleop.keys.s = false;
  teleop.keys.a = true;
  teleop.processInputs();
  assert.deepEqual(sent[sent.length - 1], { a: 60, b: -60 });

  // In-place spin right
  teleop.keys.a = false;
  teleop.keys.d = true;
  teleop.processInputs();
  assert.deepEqual(sent[sent.length - 1], { a: -60, b: 60 });

  // Emergency halt
  teleop.emergencyHalt();
  assert.deepEqual(sent[sent.length - 1], { a: 0, b: 0 });
});

test('KnexStudioClient non-WebHID browser fallback (Firefox & Safari) handles SSE telemetry, disconnect, upload, and runDev', async () => {
  const firefoxNav = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0' };
  const safariNav = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' };
  assert.equal(KnexStudioClient.isWebHidSupported(firefoxNav), false);
  assert.equal(KnexStudioClient.isWebHidSupported(safariNav), false);

  const requests = [];
  const createdEventSources = [];
  class MockEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      createdEventSources.push(this);
      queueMicrotask(() => {
        if (typeof this.onopen === 'function') this.onopen();
      });
    }
    close() {
      this.closed = true;
    }
  }

  studioContext.EventSource = MockEventSource;
  studioContext.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, connected: true, url })
    };
  };

  const client = new KnexStudioClient('http://127.0.0.1:8080');
  const states = [];
  const frames = [];
  client.onStateChange = (s) => states.push(s);
  client.onTelemetry = (t) => frames.push(t);

  const ok = await client.connect();
  assert.equal(ok, true);
  assert.equal(requests[0].url, 'http://127.0.0.1:8080/api/status?timeout=0.3');
  assert.equal(createdEventSources[0].url, 'http://127.0.0.1:8080/api/telemetry');
  assert.equal(states[0].connected, true);
  assert.equal(states[0].mode, 'studio');

  // Simulate SSE telemetry frame
  createdEventSources[0].onmessage({
    data: JSON.stringify({
      type: 'telemetry',
      connected: true,
      battery: 8.6,
      isHighPower: true,
      state: 'Stopped',
      motorsDetail: { A: { present: true, speed: 50 }, B: { present: false, speed: 0 }, C: { present: false, speed: 0 }, D: { present: false, speed: 0 } },
      sensors: {}
    })
  });
  assert.equal(frames.length, 1);
  assert.equal(frames[0].batteryVoltage, 8.6);
  assert.equal(frames[0].motors[0].speed, 50);

  // Verify upload and runDev REST fallback calls
  await client.upload(2, { name: 'FallbackProg', controlProgram: 'AA==' });
  assert.equal(requests[requests.length - 1].url, 'http://127.0.0.1:8080/api/upload');
  assert.equal(JSON.parse(requests[requests.length - 1].options.body).slot, 2);

  await client.runDev({ workspaceXml: '<xml/>', sourceText: 'wait 1', programName: 'DevRun' });
  assert.equal(requests[requests.length - 1].url, 'http://127.0.0.1:8080/api/run-dev');
  assert.equal(JSON.parse(requests[requests.length - 1].options.body).programName, 'DevRun');

  // Verify disconnect closes EventSource and updates state
  client.disconnect();
  assert.equal(createdEventSources[0].closed, true);
  assert.equal(client.isConnected, false);
  assert.equal(states[states.length - 1].connected, false);
  assert.equal(states[states.length - 1].mode, 'studio');
});
