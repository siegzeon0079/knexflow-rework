const test = require('node:test');
const assert = require('node:assert/strict');

const KnexPlatformBridge = require('../js/platform-bridge.js');

test('KnexPlatformBridge detects Tauri v2, v1, internals, and tauri protocol', () => {
  const invokeFn = async () => ({});
  const listenFn = async () => () => {};

  const winV2 = { __TAURI__: { core: { invoke: invokeFn }, event: { listen: listenFn } } };
  assert.equal(KnexPlatformBridge.getTauriInvoke(winV2), invokeFn);
  assert.equal(KnexPlatformBridge.getTauriListen(winV2), listenFn);
  assert.equal(KnexPlatformBridge.isTauri(winV2), true);
  assert.equal(KnexPlatformBridge.isStandalone(winV2, null), true);

  const winInternals = { __TAURI_INTERNALS__: { invoke: invokeFn } };
  assert.equal(KnexPlatformBridge.getTauriInvoke(winInternals), invokeFn);
  assert.equal(KnexPlatformBridge.isTauri(winInternals), true);

  const winProto = { location: { protocol: 'tauri:', hostname: 'localhost' } };
  assert.equal(KnexPlatformBridge.getTauriInvoke(winProto), null);
  assert.equal(KnexPlatformBridge.isTauri(winProto), true);
});

test('KnexPlatformBridge detects Android WebView via data-env or KnexAndroidNative', () => {
  const androidDoc = {
    documentElement: {
      getAttribute: (attr) => (attr === 'data-env' ? 'android-webview' : null),
    },
  };
  assert.equal(KnexPlatformBridge.isAndroidWebView({}, androidDoc), true);
  assert.equal(KnexPlatformBridge.isStandalone({}, androidDoc), true);

  const nativeWin = { KnexAndroidNative: {} };
  assert.equal(KnexPlatformBridge.isAndroidWebView(nativeWin, null), true);

  const webWin = { location: { protocol: 'http:', hostname: 'localhost' } };
  const webDoc = { documentElement: { getAttribute: () => null } };
  assert.equal(KnexPlatformBridge.isAndroidWebView(webWin, webDoc), false);
  assert.equal(KnexPlatformBridge.isTauri(webWin), false);
  assert.equal(KnexPlatformBridge.isStandalone(webWin, webDoc), false);
});

test('KnexPlatformBridge.saveExportFile routes through Android SAF when available', () => {
  let saved = null;
  const mockWin = {
    KnexAndroidDownloads: {
      saveBase64: (name, b64) => {
        saved = { name, b64 };
      },
    },
  };

  const res = KnexPlatformBridge.saveExportFile('demo.kbas', 'wait 1', 'text/plain', { win: mockWin, doc: null });
  assert.equal(res.method, 'android-saf');
  assert.equal(res.fileName, 'demo.kbas');
  assert.equal(Buffer.from(saved.b64, 'base64').toString('utf8'), 'wait 1');
});

test('KnexPlatformBridge.saveExportFile uses browser Blob download fallback', () => {
  let clicked = false;
  let revoked = null;
  const createdLinks = [];
  const mockDoc = {
    body: {
      appendChild: () => {},
      removeChild: () => {},
    },
    createElement: (tag) => {
      assert.equal(tag, 'a');
      const el = {
        href: '',
        download: '',
        click: () => { clicked = true; },
      };
      createdLinks.push(el);
      return el;
    },
  };
  const mockWin = {
    URL: {
      createObjectURL: () => 'blob:mock-123',
      revokeObjectURL: (u) => { revoked = u; },
    },
  };

  const res = KnexPlatformBridge.saveExportFile('prog.xml', '<xml/>', 'application/xml', { win: mockWin, doc: mockDoc });
  assert.equal(res.method, 'browser-blob');
  assert.equal(clicked, true);
  assert.equal(createdLinks[0].download, 'prog.xml');
  assert.equal(revoked, 'blob:mock-123');
});

test('KnexPlatformBridge.detectBrowserCapabilities classifies Chrome, Edge, Firefox, and Safari/WebKit', () => {
  const chromeCaps = KnexPlatformBridge.detectBrowserCapabilities(
    { AudioContext: function () {} },
    { userAgent: 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36', hid: {}, serial: {}, bluetooth: {} }
  );
  assert.deepEqual(chromeCaps, {
    browserFamily: 'chromium',
    hasWebHid: true,
    hasWebSerial: true,
    hasWebBluetooth: true,
    hasAudioContext: true,
    usesWebkitAudioPrefix: false,
    recommendedTransport: 'hid',
  });

  const edgeCaps = KnexPlatformBridge.detectBrowserCapabilities(
    { AudioContext: function () {} },
    { userAgent: 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', hid: {} }
  );
  assert.equal(edgeCaps.browserFamily, 'chromium');
  assert.equal(edgeCaps.hasWebHid, true);
  assert.equal(edgeCaps.hasWebBluetooth, false);
  assert.equal(edgeCaps.recommendedTransport, 'hid');

  const firefoxCaps = KnexPlatformBridge.detectBrowserCapabilities(
    { AudioContext: function () {} },
    { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0' }
  );
  assert.deepEqual(firefoxCaps, {
    browserFamily: 'firefox',
    hasWebHid: false,
    hasWebSerial: false,
    hasWebBluetooth: false,
    hasAudioContext: true,
    usesWebkitAudioPrefix: false,
    recommendedTransport: 'studio',
  });

  const safariCaps = KnexPlatformBridge.detectBrowserCapabilities(
    { webkitAudioContext: function () {} },
    { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }
  );
  assert.deepEqual(safariCaps, {
    browserFamily: 'webkit',
    hasWebHid: false,
    hasWebSerial: false,
    hasWebBluetooth: false,
    hasAudioContext: true,
    usesWebkitAudioPrefix: true,
    recommendedTransport: 'studio',
  });
});

test('KnexPlatformBridge.isEsp32SoftApHost detects 192.168.4.1 and __KNEX_ESP32_ONCHIP__', () => {
  assert.equal(KnexPlatformBridge.isEsp32SoftApHost({ location: { hostname: '192.168.4.1' } }), true);
  assert.equal(KnexPlatformBridge.isEsp32SoftApHost({ __KNEX_ESP32_ONCHIP__: true, location: { hostname: 'example.com' } }), true);
  assert.equal(KnexPlatformBridge.isEsp32SoftApHost({ location: { hostname: '127.0.0.1' } }), false);
  assert.equal(KnexPlatformBridge.isEsp32SoftApHost(null), false);
});

test('KnexPlatformBridge.saveExportFile routes through Tauri save_export_file IPC and defers blob revokeObjectURL', async () => {
  const calls = [];
  const tauriWin = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push({ cmd, args });
          return 'C:\\Users\\Test\\Downloads\\frame.png';
        },
      },
    },
  };
  const tauriRes = await KnexPlatformBridge.saveExportFile('frame.png', new Uint8Array([1, 2, 3]), 'image/png', { win: tauriWin, doc: null });
  assert.equal(tauriRes.method, 'tauri-fs');
  assert.equal(tauriRes.path, 'C:\\Users\\Test\\Downloads\\frame.png');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'save_export_file');
  assert.equal(calls[0].args.fileName, 'frame.png');
  assert.equal(Buffer.from(calls[0].args.contentBase64, 'base64').length, 3);

  // When setTimeout is present on window, revokeObjectURL is deferred rather than synchronous
  let revoked = false;
  let scheduledDelay = null;
  let scheduledFn = null;
  const mockDoc = {
    body: { appendChild: () => {}, removeChild: () => {} },
    createElement: () => ({ href: '', download: '', click: () => {} }),
  };
  const mockWin = {
    setTimeout: (fn, ms) => { scheduledFn = fn; scheduledDelay = ms; },
    URL: {
      createObjectURL: () => 'blob:deferred-1',
      revokeObjectURL: () => { revoked = true; },
    },
  };
  const blobRes = KnexPlatformBridge.saveExportFile('deferred.txt', 'hi', 'text/plain', { win: mockWin, doc: mockDoc });
  assert.equal(blobRes.method, 'browser-blob');
  assert.equal(revoked, false, 'revokeObjectURL should be deferred when setTimeout is available');
  assert.equal(scheduledDelay, 60000);
  scheduledFn();
  assert.equal(revoked, true);
});
