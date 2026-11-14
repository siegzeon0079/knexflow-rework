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
