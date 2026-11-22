const test = require('node:test');
const assert = require('node:assert/strict');

test('KnexAndroidBridge - fallback when native interface is missing', () => {
  // Ensure clean global environment
  delete global.window;
  delete global.navigator;

  const bridge = require('../js/android-bridge.js');
  assert.strictEqual(bridge.isAvailable(), false);
  assert.strictEqual(bridge.isConnected(), false);
  assert.strictEqual(bridge.connect(), false);
  assert.strictEqual(bridge.disconnect(), false);
  assert.throws(() => {
    bridge.sendReport(new Uint8Array(64));
  }, /Android native USB bridge is not available/);
});

test('KnexAndroidBridge - report sending and hex conversion', () => {
  let sentHex = null;
  global.window = {
    KnexAndroidNative: {
      isConnected: () => true,
      connect: () => true,
      disconnect: () => true,
      sendReportHex: (hex) => {
        sentHex = hex;
        return true;
      }
    }
  };

  const bridge = require('../js/android-bridge.js');
  assert.strictEqual(bridge.isAvailable(), true);
  assert.strictEqual(bridge.isConnected(), true);

  // Test sending 4 bytes: 0x02, 0x41, 0x10, 0xFF
  const data = new Uint8Array([0x02, 0x41, 0x10, 0xFF]);
  const result = bridge.sendReport(data);
  assert.strictEqual(result, true);
  assert.strictEqual(sentHex, '024110ff');

  // Test sending from plain array
  bridge.sendReport([0x00, 0x0A, 0x0B]);
  assert.strictEqual(sentHex, '000a0b');
});

test('KnexAndroidBridge - report reception and WebHID event dispatch', () => {
  global.window = {
    KnexAndroidNative: {
      isConnected: () => true,
      connect: () => true,
      disconnect: () => true,
      sendReportHex: () => true
    }
  };
  global.navigator = {};

  const bridge = require('../js/android-bridge.js');
  bridge.installWebHidPolyfill();

  assert.ok(global.navigator.hid, 'navigator.hid should be polyfilled');

  let rawReportReceived = null;
  const rawListener = (bytes) => {
    rawReportReceived = bytes;
  };
  bridge.addReportListener(rawListener);

  let hidEventReceived = null;
  bridge._mockDevice.addEventListener('inputreport', (event) => {
    hidEventReceived = event;
  });

  // Simulate report from Kotlin: 64 bytes starting with packet type 0x02
  const sampleHex = '02' + '00'.repeat(63);
  bridge.onReport(sampleHex);

  assert.ok(rawReportReceived, 'Raw listener should receive report');
  assert.strictEqual(rawReportReceived.length, 64);
  assert.strictEqual(rawReportReceived[0], 0x02);

  assert.ok(hidEventReceived, 'WebHID inputreport event should be dispatched');
  assert.strictEqual(hidEventReceived.type, 'inputreport');
  assert.strictEqual(hidEventReceived.data.getUint8(0), 0x02);
  assert.strictEqual(hidEventReceived.data.byteLength, 64);

  bridge.removeReportListener(rawListener);
});

test('KnexAndroidBridge - state changes and device status', async () => {
  global.window = {
    KnexAndroidNative: {
      isConnected: () => false,
      connect: () => true,
      disconnect: () => true,
      sendReportHex: () => true
    }
  };
  global.navigator = {};

  const bridge = require('../js/android-bridge.js');
  bridge.installWebHidPolyfill();

  let stateChangeNotified = null;
  const stateListener = (connected, name) => {
    stateChangeNotified = { connected, name };
  };
  bridge.addStateListener(stateListener);

  // Notify connected
  bridge.onStateChange(true, "K'NEX Education Controller");
  assert.deepStrictEqual(stateChangeNotified, { connected: true, name: "K'NEX Education Controller" });
  assert.strictEqual(bridge._mockDevice.opened, true);

  // Check navigator.hid.getDevices
  global.window.KnexAndroidNative.isConnected = () => true;
  const devices = await global.navigator.hid.getDevices();
  assert.strictEqual(devices.length, 1);
  assert.strictEqual(devices[0].vendorId, 0x2A3A);
  assert.strictEqual(devices[0].productId, 0x03E8);

  bridge.removeStateListener(stateListener);
});

test('Android wrapper configures Material Design 3 + WIS 4 Houses theme resources', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const resRoot = path.join(__dirname, '..', 'android', 'app', 'src', 'main');

  const manifest = fs.readFileSync(path.join(resRoot, 'AndroidManifest.xml'), 'utf8');
  const colorsXml = fs.readFileSync(path.join(resRoot, 'res', 'values', 'colors.xml'), 'utf8');
  const dayThemes = fs.readFileSync(path.join(resRoot, 'res', 'values', 'themes.xml'), 'utf8');
  const nightThemes = fs.readFileSync(path.join(resRoot, 'res', 'values-night', 'themes.xml'), 'utf8');

  assert.match(manifest, /android:theme="@style\/Theme\.KnexFlow"/);
  assert.match(dayThemes, /parent="Theme\.Material3\.DayNight\.NoActionBar"/);
  assert.match(nightThemes, /parent="Theme\.Material3\.DayNight\.NoActionBar"/);

  for (const hex of ['#294A99', '#FFDC0E', '#C31D27', '#FF545D', '#096B2B', '#2AD178', '#005FA8', '#4DB3FF', '#8C6200', '#FFC746']) {
    assert.ok(colorsXml.includes(hex), `Expected ${hex} in android colors.xml`);
  }
  for (const name of ['house_amikoob_light', 'house_lita_light', 'house_reveurs_light', 'house_isibindi_light']) {
    assert.ok(colorsXml.includes(name), `Expected ${name} in android colors.xml`);
  }
});
