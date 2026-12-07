/**
 * K'NEX Flow — Unified Platform Detection & Standalone Host Bridge
 * Centralizes Tauri v2 IPC discovery, Android WebView detection, standalone
 * host classification, and cross-platform file export (Browser Blob + Android SAF).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexPlatformBridge = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function defaultWin(win) {
    if (win !== undefined) return win;
    return typeof window !== 'undefined' ? window : null;
  }

  function defaultDoc(doc) {
    if (doc !== undefined) return doc;
    return typeof document !== 'undefined' ? document : null;
  }

  function getTauriInvoke(win) {
    const w = defaultWin(win);
    if (!w) return null;
    const fn = w.__TAURI__?.core?.invoke
      || w.__TAURI__?.invoke
      || w.__TAURI_INTERNALS__?.invoke;
    return typeof fn === 'function' ? fn : null;
  }

  function getTauriListen(win) {
    const w = defaultWin(win);
    if (!w) return null;
    const fn = w.__TAURI__?.event?.listen;
    return typeof fn === 'function' ? fn : null;
  }

  function isTauri(win) {
    const w = defaultWin(win);
    if (!w) return false;
    if (getTauriInvoke(w) || w.__TAURI__ || w.__TAURI_INTERNALS__) {
      return true;
    }
    const loc = w.location;
    if (!loc) return false;
    return loc.protocol === 'tauri:' || loc.hostname === 'tauri.localhost';
  }

  function isAndroidWebView(win, doc) {
    const w = defaultWin(win);
    const d = defaultDoc(doc);
    if (d && d.documentElement && typeof d.documentElement.getAttribute === 'function') {
      if (d.documentElement.getAttribute('data-env') === 'android-webview') {
        return true;
      }
    }
    return Boolean(w && w.KnexAndroidNative);
  }

  function isStandalone(win, doc) {
    const w = defaultWin(win);
    if (isTauri(w) || isAndroidWebView(w, doc)) {
      return true;
    }
    return Boolean(w && w.location && w.location.protocol === 'file:');
  }

  function isEsp32SoftApHost(win) {
    const w = defaultWin(win);
    if (!w) return false;
    if (w.__KNEX_ESP32_ONCHIP__ === true) return true;
    return Boolean(w.location && w.location.hostname === '192.168.4.1');
  }

  function defaultNav(nav, win) {
    if (nav !== undefined) return nav;
    if (win && win.navigator) return win.navigator;
    return typeof navigator !== 'undefined' ? navigator : null;
  }

  function detectBrowserCapabilities(win, nav) {
    const w = defaultWin(win);
    const n = defaultNav(nav, w);
    const ua = String((n && n.userAgent) || '');

    let browserFamily = 'unknown';
    if (/Firefox\//i.test(ua)) {
      browserFamily = 'firefox';
    } else if (/(?:Chrome|Edg|Chromium)\//i.test(ua)) {
      browserFamily = 'chromium';
    } else if (/Safari\//i.test(ua)) {
      browserFamily = 'webkit';
    }

    const hasWebHid = Boolean(n && 'hid' in n);
    const hasWebSerial = Boolean(n && 'serial' in n);
    const hasWebBluetooth = Boolean(n && 'bluetooth' in n);
    const hasAudioContext = Boolean(w && (w.AudioContext || w.webkitAudioContext));
    const usesWebkitAudioPrefix = Boolean(w && !w.AudioContext && w.webkitAudioContext);
    const recommendedTransport = hasWebHid ? 'hid' : 'studio';

    return {
      browserFamily,
      hasWebHid,
      hasWebSerial,
      hasWebBluetooth,
      hasAudioContext,
      usesWebkitAudioPrefix,
      recommendedTransport,
    };
  }

  function encodeBase64Bytes(bytes) {
    if (typeof btoa === 'function') {
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      return btoa(binary);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    throw new Error('Base64 encoder unavailable in this runtime.');
  }

  function toUint8Array(contentOrBytes) {
    if (contentOrBytes instanceof Uint8Array) return contentOrBytes;
    if (ArrayBuffer.isView(contentOrBytes)) {
      return new Uint8Array(contentOrBytes.buffer, contentOrBytes.byteOffset, contentOrBytes.byteLength);
    }
    if (contentOrBytes instanceof ArrayBuffer) return new Uint8Array(contentOrBytes);
    if (typeof contentOrBytes === 'string') {
      if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(contentOrBytes);
      }
      return Uint8Array.from(contentOrBytes, ch => ch.charCodeAt(0) & 0xFF);
    }
    throw new TypeError('Export payload must be a string, ArrayBuffer, or TypedArray.');
  }

  function saveExportFile(fileName, contentOrBytes, mimeType = 'application/octet-stream', options = {}) {
    const w = defaultWin(options.win);
    const d = defaultDoc(options.doc);
    const name = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : 'knexflow-export.dat';

    if (w && w.KnexAndroidDownloads && typeof w.KnexAndroidDownloads.saveBase64 === 'function') {
      const bytes = toUint8Array(contentOrBytes);
      w.KnexAndroidDownloads.saveBase64(name, encodeBase64Bytes(bytes));
      return { method: 'android-saf', fileName: name };
    }

    const saveViaBrowserBlob = () => {
      if (!d || typeof d.createElement !== 'function' || typeof Blob === 'undefined' || !w || !w.URL || typeof w.URL.createObjectURL !== 'function') {
        throw new Error('File export APIs are unavailable in this runtime.');
      }

      const blobPart = typeof contentOrBytes === 'string' ? contentOrBytes : toUint8Array(contentOrBytes);
      const blob = new Blob([blobPart], { type: mimeType });
      const url = w.URL.createObjectURL(blob);
      const link = d.createElement('a');
      link.href = url;
      link.download = name;
      if (d.body && typeof d.body.appendChild === 'function') {
        d.body.appendChild(link);
        link.click();
        if (typeof d.body.removeChild === 'function') {
          d.body.removeChild(link);
        }
      } else {
        link.click();
      }
      if (typeof w.URL.revokeObjectURL === 'function') {
        if (typeof w.setTimeout === 'function') {
          w.setTimeout(() => {
            try { w.URL.revokeObjectURL(url); } catch (_) {}
          }, 60000);
        } else {
          w.URL.revokeObjectURL(url);
        }
      }
      return { saved: true, method: 'browser-blob', fileName: name };
    };

    const tauriInvoke = options.disableTauriFs ? null : getTauriInvoke(w);
    if (tauriInvoke) {
      const contentBase64 = encodeBase64Bytes(toUint8Array(contentOrBytes));
      return Promise.resolve(tauriInvoke('save_export_file', {
        fileName: name,
        contentBase64,
      })).then((savedPath) => ({
        saved: true,
        method: 'tauri-fs',
        fileName: name,
        path: typeof savedPath === 'string' ? savedPath : undefined,
      })).catch((err) => {
        try {
          return saveViaBrowserBlob();
        } catch (_) {
          throw err;
        }
      });
    }

    return saveViaBrowserBlob();
  }

  return {
    getTauriInvoke,
    getTauriListen,
    isTauri,
    isAndroidWebView,
    isStandalone,
    isEsp32SoftApHost,
    detectBrowserCapabilities,
    saveExportFile,
  };
}));
