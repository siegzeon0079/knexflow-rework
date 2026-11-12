/**
 * K'NEX Education Robotics - Android USB-OTG Native Bridge
 * Bridges WebHID operations with the native Android Kotlin UsbManager shell
 * (org.knexflow.app.KnexBridge) running over USB-C OTG cables.
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexAndroidBridge = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class AndroidHidDevice {
    constructor(bridge) {
      this._bridge = bridge;
      this.vendorId = 0x2A3A; // 10810
      this.productId = 0x03E8; // 1000
      this.productName = "K'NEX Education Controller (Android USB-OTG)";
      this.opened = false;
      this.collections = [
        {
          usagePage: 0xff00,
          usage: 0x0001,
          inputReports: [{ reportId: 0, items: [] }],
          outputReports: [{ reportId: 0, items: [] }]
        }
      ];
      this._listeners = new Map();
    }

    async open() {
      this.opened = true;
      return true;
    }

    async close() {
      this.opened = false;
      if (this._bridge) {
        this._bridge.disconnect();
      }
    }

    async sendReport(reportId, data) {
      if (!this._bridge) {
        throw new Error('Android USB Bridge is not initialized.');
      }
      return this._bridge.sendReport(data);
    }

    addEventListener(type, listener) {
      if (!this._listeners.has(type)) {
        this._listeners.set(type, new Set());
      }
      this._listeners.get(type).add(listener);
    }

    removeEventListener(type, listener) {
      if (this._listeners.has(type)) {
        this._listeners.get(type).delete(listener);
      }
    }

    dispatchEvent(event) {
      const set = this._listeners.get(event.type);
      if (set) {
        for (const listener of set) {
          try {
            listener.call(this, event);
          } catch (err) {
            console.error('[Android HID] Error in report event listener:', err);
          }
        }
      }
    }
  }

  class AndroidBridgeController {
    constructor() {
      this._listeners = new Set();
      this._stateListeners = new Set();
      this._mockDevice = new AndroidHidDevice(this);
      this._isPolyfilled = false;

      // Auto-install polyfill if native Android interface exists
      if (this.isAvailable()) {
        this.installWebHidPolyfill();
      }
    }

    /**
     * Check if Android native Kotlin interface is bound to the window
     */
    isAvailable() {
      return typeof window !== 'undefined' && Boolean(window.KnexAndroidNative);
    }

    /**
     * Check if physical USB device is connected via OTG
     */
    isConnected() {
      if (!this.isAvailable()) return false;
      try {
        return Boolean(window.KnexAndroidNative.isConnected());
      } catch (_) {
        return false;
      }
    }

    /**
     * Request connection to K'NEX Control Box
     */
    connect() {
      if (!this.isAvailable()) {
        console.warn('[Android Bridge] KnexAndroidNative interface is not available.');
        return false;
      }
      try {
        return Boolean(window.KnexAndroidNative.connect());
      } catch (err) {
        console.error('[Android Bridge] connect failed:', err);
        return false;
      }
    }

    /**
     * Disconnect USB OTG connection
     */
    disconnect() {
      if (!this.isAvailable()) return false;
      try {
        return Boolean(window.KnexAndroidNative.disconnect());
      } catch (_) {
        return false;
      }
    }

    /**
     * Send a 64-byte output report
     * @param {ArrayBuffer|ArrayBufferView|Array<number>} data
     */
    sendReport(data) {
      if (!this.isAvailable()) {
        throw new Error('Android native USB bridge is not available');
      }

      let bytes;
      if (data instanceof Uint8Array) {
        bytes = data;
      } else if (ArrayBuffer.isView(data)) {
        bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      } else if (data instanceof ArrayBuffer) {
        bytes = new Uint8Array(data);
      } else if (Array.isArray(data)) {
        bytes = new Uint8Array(data);
      } else {
        throw new TypeError('Report data must be ArrayBuffer, TypedArray, or Array');
      }

      let hex = '';
      for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }

      return Boolean(window.KnexAndroidNative.sendReportHex(hex));
    }

    /**
     * Called by Kotlin when a 64-byte report arrives
     * @param {string} hex
     */
    onReport(hex) {
      if (typeof hex !== 'string' || !hex.length) return;
      const cleanHex = hex.trim();
      const length = cleanHex.length / 2;
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        bytes[i] = parseInt(cleanHex.substr(i * 2, 2), 16);
      }

      // Notify raw listeners
      for (const listener of this._listeners) {
        try {
          listener(bytes);
        } catch (err) {
          console.error('[Android Bridge] Raw report listener error:', err);
        }
      }

      // Dispatch WebHID-compatible InputReport event
      if (this._mockDevice) {
        const event = {
          type: 'inputreport',
          reportId: 0,
          data: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
          device: this._mockDevice
        };
        this._mockDevice.dispatchEvent(event);
      }
    }

    /**
     * Called by Kotlin when USB connection state changes
     */
    onStateChange(connected, deviceName) {
      this._mockDevice.opened = Boolean(connected);
      for (const listener of this._stateListeners) {
        try {
          listener(Boolean(connected), deviceName);
        } catch (err) {
          console.error('[Android Bridge] State change listener error:', err);
        }
      }
    }

    addReportListener(fn) {
      if (typeof fn === 'function') this._listeners.add(fn);
    }

    removeReportListener(fn) {
      this._listeners.delete(fn);
    }

    addStateListener(fn) {
      if (typeof fn === 'function') this._stateListeners.add(fn);
    }

    removeStateListener(fn) {
      this._stateListeners.delete(fn);
    }

    /**
     * Install navigator.hid polyfill for WebHID-less Android WebView
     */
    installWebHidPolyfill() {
      if (typeof navigator === 'undefined') return;
      if (typeof navigator.hid !== 'undefined' && !this._isPolyfilled) {
        return; // Native WebHID already supported
      }

      const self = this;
      const polyfillHid = {
        async getDevices() {
          if (self.isConnected()) {
            return [self._mockDevice];
          }
          return [];
        },
        async requestDevice(options) {
          self.connect();
          self._mockDevice.opened = true;
          return [self._mockDevice];
        },
        addEventListener() {},
        removeEventListener() {}
      };

      try {
        Object.defineProperty(navigator, 'hid', {
          value: polyfillHid,
          configurable: true,
          writable: true
        });
        this._isPolyfilled = true;
        console.log('[Android Bridge] WebHID polyfill installed successfully via KnexAndroidBridge.');
      } catch (err) {
        console.warn('[Android Bridge] Could not define navigator.hid polyfill:', err);
      }
    }
  }

  return new AndroidBridgeController();
});
