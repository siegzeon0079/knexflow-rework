/**
 * K'NEX Flow - Multi-Transport ESP32-S3 Bridge Client (Milestone 49 / Task 49.1)
 *
 * Bridges 64-byte K'NEX Control Box HID reports over:
 *   1. Web Serial API (CH343 / Native UART USB-C, e.g. COM3)
 *   2. WebSocket (Wi-Fi TCP/WS bridge)
 *
 * Hardware Constraints Enforced:
 *   - Serial Signal Policy: Sets `{ dataTerminalReady: false, requestToSend: false }`
 *     immediately on open to prevent ESP32 auto-program transistor reset loops.
 *   - Boot Holdoff: Enforces >= 2500 ms connection holdoff (`bootHoldoffMs`) before
 *     dispatching STATUS or HID handshake packets.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const exported = factory();
    root.KnexEsp32Client = exported.KnexEsp32Client;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const REPORT_SIZE = 64;
  const DEFAULT_BOOT_HOLDOFF_MS = 2500;
  const DEFAULT_BAUD_RATE = 115200;

  function bytesToHex(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += (bytes[i] & 0xff).toString(16).padStart(2, '0');
    }
    return out;
  }

  function hexToBytes(hex) {
    const clean = String(hex || '').trim();
    if (clean.length !== REPORT_SIZE * 2) return null;
    const out = new Uint8Array(REPORT_SIZE);
    for (let i = 0; i < REPORT_SIZE; i++) {
      const byteVal = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      if (Number.isNaN(byteVal)) return null;
      out[i] = byteVal;
    }
    return out;
  }

  function waitMs(ms) {
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      if (t && typeof t.unref === 'function') t.unref();
    });
  }

  class KnexEsp32Client {
    constructor(options = {}) {
      this.navigator = options.navigator !== undefined
        ? options.navigator
        : (typeof navigator !== 'undefined' ? navigator : null);
      this.WebSocketCtor = options.WebSocket !== undefined
        ? options.WebSocket
        : (typeof WebSocket !== 'undefined' ? WebSocket : null);
      this.bootHoldoffMs = options.bootHoldoffMs !== undefined
        ? Number(options.bootHoldoffMs)
        : DEFAULT_BOOT_HOLDOFF_MS;

      this.mode = null; // 'serial' | 'websocket'
      this.isConnected = false;
      this.hidReady = false;
      this.port = null;
      this.writer = null;
      this.reader = null;
      this.ws = null;
      this._readLoopActive = false;
      this._lineBuffer = '';
      this._pendingCtrlResolvers = [];
      this._hidInputListeners = new Set();

      this.onReport = null;
      this.onStateChange = null;
      this.onLog = null;
    }

    static isWebSerialSupported(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
      return Boolean(nav && 'serial' in nav && nav.serial && typeof nav.serial.requestPort === 'function');
    }

    log(msg, type = 'info') {
      if (typeof this.onLog === 'function') this.onLog(msg, type);
    }

    async connectSerial({ baudRate = DEFAULT_BAUD_RATE, port = null } = {}) {
      if (this.isConnected) return true;
      if (!port) {
        if (!KnexEsp32Client.isWebSerialSupported(this.navigator)) {
          throw new Error('Web Serial API is not supported in this browser.');
        }
        port = await this.navigator.serial.requestPort({
          filters: [
            { usbVendorId: 0x1A86 }, // WCH CH343 / CH340
            { usbVendorId: 0x303A }, // Espressif Native USB
            { usbVendorId: 0x10C4 }, // Silicon Labs CP210x
          ],
        });
      }

      await port.open({ baudRate });
      // Serial Signal Policy: never assert DTR/RTS together (prevents auto-reset)
      if (typeof port.setSignals === 'function') {
        await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      }

      this.port = port;
      this.mode = 'serial';
      this.writer = port.writable ? port.writable.getWriter() : null;
      this.reader = port.readable ? port.readable.getReader() : null;
      this._readLoopActive = true;
      this._startSerialReadLoop();

      if (this.bootHoldoffMs > 0) {
        this.log(`Waiting ${this.bootHoldoffMs} ms for ESP32-S3 boot & USB Host holdoff...`, 'sys');
        await waitMs(this.bootHoldoffMs);
      }

      this.isConnected = true;
      if (typeof this.onStateChange === 'function') {
        this.onStateChange({ connected: true, mode: 'serial', hidReady: this.hidReady });
      }
      return true;
    }

    async connectWebSocket(url) {
      if (this.isConnected) return true;
      const WsCtor = this.WebSocketCtor;
      if (!WsCtor) {
        throw new Error('WebSocket is not available in this environment.');
      }

      await new Promise((resolve, reject) => {
        const ws = new WsCtor(url);
        this.ws = ws;
        ws.onopen = () => resolve(true);
        ws.onerror = (err) => reject(new Error(`ESP32 WebSocket error: ${err && err.message ? err.message : 'connection failed'}`));
        ws.onmessage = (evt) => {
          const text = typeof evt.data === 'string' ? evt.data : String(evt.data || '');
          this._consumeChunk(text + '\n');
        };
        ws.onclose = () => {
          const wasConnected = this.isConnected;
          this.isConnected = false;
          this.hidReady = false;
          this.mode = null;
          if (wasConnected && typeof this.onStateChange === 'function') {
            this.onStateChange({ connected: false, mode: 'websocket', hidReady: false });
          }
        };
      });

      this.mode = 'websocket';
      if (this.bootHoldoffMs > 0) {
        await waitMs(this.bootHoldoffMs);
      }
      this.isConnected = true;
      if (typeof this.onStateChange === 'function') {
        this.onStateChange({ connected: true, mode: 'websocket', hidReady: this.hidReady });
      }
      return true;
    }

    _startSerialReadLoop() {
      if (!this.reader) return;
      const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
      (async () => {
        while (this._readLoopActive && this.reader) {
          try {
            const { value, done } = await this.reader.read();
            if (done) break;
            if (value) {
              const text = decoder
                ? decoder.decode(value, { stream: true })
                : String.fromCharCode(...value);
              this._consumeChunk(text);
            }
          } catch (_) {
            break;
          }
        }
      })();
    }

    _consumeChunk(text) {
      this._lineBuffer += text;
      let idx;
      while ((idx = this._lineBuffer.indexOf('\n')) !== -1) {
        const line = this._lineBuffer.slice(0, idx).replace(/\r$/, '').trim();
        this._lineBuffer = this._lineBuffer.slice(idx + 1);
        if (line) this._handleLine(line);
      }
    }

    _handleLine(line) {
      if (line.startsWith('RX ') || line.startsWith('rx ')) {
        const bytes = hexToBytes(line.slice(3));
        if (bytes) {
          if (typeof this.onReport === 'function') {
            this.onReport(bytes);
          }
          this._emitHidInputReport(bytes);
        }
        return;
      }
      if (line.startsWith('HID READY')) {
        this.hidReady = true;
        this.log('K\'NEX Control Box attached on ESP32-S3 USB-OTG Host port.', 'success');
        if (typeof this.onStateChange === 'function') {
          this.onStateChange({ connected: this.isConnected, mode: this.mode, hidReady: true });
        }
        return;
      }
      if (line.startsWith('HID DISCONNECTED')) {
        this.hidReady = false;
        this.log('K\'NEX Control Box detached from ESP32-S3 USB-OTG port.', 'warn');
        if (typeof this.onStateChange === 'function') {
          this.onStateChange({ connected: this.isConnected, mode: this.mode, hidReady: false });
        }
        return;
      }
      if (line === 'KNEXFLOW_BRIDGE READY') {
        this.log('ESP32-S3 bridge firmware online.', 'sys');
        return;
      }
      if (this._pendingCtrlResolvers.length > 0) {
        const resolve = this._pendingCtrlResolvers.shift();
        resolve(line);
      }
    }

    async _writeLine(line) {
      const payload = line.endsWith('\n') ? line : `${line}\n`;
      if (this.mode === 'websocket' && this.ws) {
        this.ws.send(payload);
        return;
      }
      if (this.mode === 'serial' && this.writer) {
        const encoded = typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(payload)
          : Uint8Array.from(payload.split('').map((c) => c.charCodeAt(0)));
        await this.writer.write(encoded);
        return;
      }
      throw new Error('ESP32 bridge is not connected.');
    }

    async _sendCommand(line, timeoutMs = 1500) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const pos = this._pendingCtrlResolvers.indexOf(onReply);
          if (pos !== -1) this._pendingCtrlResolvers.splice(pos, 1);
          reject(new Error(`ESP32 bridge command '${line.trim()}' timed out.`));
        }, timeoutMs);
        if (timer && typeof timer.unref === 'function') timer.unref();

        const onReply = (reply) => {
          clearTimeout(timer);
          resolve(reply);
        };
        this._pendingCtrlResolvers.push(onReply);
        this._writeLine(line).catch((err) => {
          clearTimeout(timer);
          const pos = this._pendingCtrlResolvers.indexOf(onReply);
          if (pos !== -1) this._pendingCtrlResolvers.splice(pos, 1);
          reject(err);
        });
      });
    }

    async ping() {
      const reply = await this._sendCommand('PING');
      return reply === 'PONG';
    }

    async getStatus() {
      const reply = await this._sendCommand('STATUS');
      if (!reply.startsWith('STATUS ')) {
        throw new Error(`Unexpected STATUS reply: ${reply}`);
      }
      const parsed = JSON.parse(reply.slice(7));
      this.hidReady = Boolean(parsed.hid_ready);
      return parsed;
    }

    async sendReport(report) {
      const bytes = report instanceof Uint8Array ? report : Uint8Array.from(report || []);
      if (bytes.length !== REPORT_SIZE) {
        throw new Error(`Expected ${REPORT_SIZE}-byte HID report, got ${bytes.length}.`);
      }
      const reply = await this._sendCommand(`TX ${bytesToHex(bytes)}`);
      if (reply.startsWith('ERR ')) {
        throw new Error(`ESP32 HID transmit failed: ${reply.slice(4)}`);
      }
      return true;
    }

    _emitHidInputReport(bytes) {
      if (!this._hidInputListeners || this._hidInputListeners.size === 0) return;
      for (const entry of this._hidInputListeners) {
        const event = {
          device: entry.device,
          reportId: 0x00,
          data: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        };
        if (typeof entry.device.oninputreport === 'function') {
          try { entry.device.oninputreport(event); } catch (_) {}
        }
        for (const fn of entry.listeners) {
          try { fn(event); } catch (_) {}
        }
      }
    }

    asHidDevice() {
      const client = this;
      const listeners = new Set();
      const adapter = {
        get opened() {
          return Boolean(client.isConnected);
        },
        vendorId: 0x2A3A,
        productId: 0x03E8,
        productName: "K'NEX Control Box (ESP32 Bridge)",
        oninputreport: null,
        async open() {
          return true;
        },
        async close() {
          return client.disconnect();
        },
        async sendReport(_reportId, data) {
          let bytes;
          if (data instanceof Uint8Array) {
            bytes = data;
          } else if (ArrayBuffer.isView(data)) {
            bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          } else if (data instanceof ArrayBuffer) {
            bytes = new Uint8Array(data);
          } else {
            bytes = Uint8Array.from(data || []);
          }
          if (bytes.length < REPORT_SIZE) {
            const padded = new Uint8Array(REPORT_SIZE);
            padded.set(bytes);
            bytes = padded;
          } else if (bytes.length > REPORT_SIZE) {
            bytes = bytes.slice(0, REPORT_SIZE);
          }
          return client.sendReport(bytes);
        },
        addEventListener(type, fn) {
          if (type === 'inputreport' && typeof fn === 'function') {
            listeners.add(fn);
          }
        },
        removeEventListener(type, fn) {
          if (type === 'inputreport') {
            listeners.delete(fn);
          }
        },
      };
      this._hidInputListeners.add({ device: adapter, listeners });
      return adapter;
    }

    async disconnect() {
      this._readLoopActive = false;
      this.isConnected = false;
      this.hidReady = false;
      const prevMode = this.mode;
      this.mode = null;

      if (this.reader) {
        try { await this.reader.cancel(); } catch (_) {}
        try { this.reader.releaseLock(); } catch (_) {}
        this.reader = null;
      }
      if (this.writer) {
        try { this.writer.releaseLock(); } catch (_) {}
        this.writer = null;
      }
      if (this.port) {
        try { await this.port.close(); } catch (_) {}
        this.port = null;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      if (typeof this.onStateChange === 'function') {
        this.onStateChange({ connected: false, mode: prevMode, hidReady: false });
      }
    }
  }

  return {
    KnexEsp32Client,
    DEFAULT_BOOT_HOLDOFF_MS,
    DEFAULT_BAUD_RATE,
    bytesToHex,
    hexToBytes,
  };
});
