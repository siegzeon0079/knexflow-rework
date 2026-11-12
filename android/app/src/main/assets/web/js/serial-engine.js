/**
 * K'NEX Education Robotics - Web Serial Engine
 * Low-level hardware abstraction layer for USB serial communication.
 */

class KnexSerialEngine {
  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readableStreamClosed = null;
    this.writableStreamClosed = null;
    this.isConnected = false;
    this.isReading = false;
    this.writeLock = false;
    this.writeQueue = [];
    
    // Callbacks
    this.onData = null;       // (Uint8Array, stringHex, stringAscii) => void
    this.onStatus = null;     // (statusString, details) => void
    this.onError = null;      // (error) => void
    this.onDisconnect = null; // () => void

    // Common Educational Robotics & USB-Serial Converter VID filters
    this.knownDeviceFilters = [
      { usbVendorId: 0x0403 }, // FTDI (Standard in early K'NEX Computer Control USB boxes)
      { usbVendorId: 0x04b4 }, // Cypress Semiconductor (EZ-USB / FX2)
      { usbVendorId: 0x10c4 }, // Silicon Labs (CP210x USB-to-UART)
      { usbVendorId: 0x04d8 }, // Microchip Technology (PIC / PIC18F / dsPIC)
      { usbVendorId: 0x067b }, // Prolific Technology (PL2303)
      { usbVendorId: 0x1a86 }, // WCH CH340 / CH341
      { usbVendorId: 0x2341 }, // Arduino CDC / Atmel USB
      { usbVendorId: 0x0483 }  // STMicroelectronics (STM32 / ARM9 Virtual COM)
    ];

    // Handle sudden physical USB unplugging
    if (typeof navigator !== 'undefined' && 'serial' in navigator) {
      navigator.serial.addEventListener('disconnect', (event) => {
        if (event.target === this.port) {
          this._handleDisconnection('Physical USB disconnect detected');
        }
      });
    }
  }

  /**
   * Check if current browser supports Web Serial API
   */
  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  /**
   * Request user permission and connect to COM port
   * @param {Object} options Serial options: baudRate, dataBits, stopBits, parity, flowControl
   */
  async connect(options = {}) {
    if (!KnexSerialEngine.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Chromium v89+.');
    }

    const baudRate = parseInt(options.baudRate, 10) || 9600;
    const serialOptions = {
      baudRate: baudRate,
      dataBits: options.dataBits || 8,
      stopBits: options.stopBits || 1,
      parity: options.parity || 'none',
      bufferSize: options.bufferSize || 4096,
      flowControl: options.flowControl || 'none'
    };

    try {
      if (options.useFilters) {
        this.port = await navigator.serial.requestPort({
          filters: this.knownDeviceFilters
        });
      } else {
        // Unfiltered by default: Shows all available COM ports
        this.port = await navigator.serial.requestPort();
      }
    } catch (cancelErr) {
      throw new Error('Port selection cancelled by user.');
    }

    try {
      await this.port.open(serialOptions);
      this.isConnected = true;

      // Extract device USB info if available
      const info = this.port.getInfo ? this.port.getInfo() : {};
      const vid = info.usbVendorId ? `0x${info.usbVendorId.toString(16).padStart(4, '0').toUpperCase()}` : 'Unknown';
      const pid = info.usbProductId ? `0x${info.usbProductId.toString(16).padStart(4, '0').toUpperCase()}` : 'Unknown';

      // Assert DTR and RTS signals (vital for keeping legacy microcontrollers out of bootloader/reset state)
      try {
        await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
      } catch (sigErr) {
        console.warn('Signal assertion not supported on this adapter:', sigErr);
      }

      // Initialize writer
      this.writer = this.port.writable.getWriter();

      // Launch background reader loop
      this._startReadLoop();

      if (this.onStatus) {
        this.onStatus('CONNECTED', { baudRate, vid, pid, info });
      }

      return { success: true, vid, pid, baudRate };
    } catch (err) {
      await this.disconnect();
      throw new Error(`Failed to open serial port: ${err.message}`);
    }
  }

  /**
   * Continuous non-blocking read loop
   */
  async _startReadLoop() {
    this.isReading = true;
    while (this.port && this.port.readable && this.isReading) {
      try {
        this.reader = this.port.readable.getReader();
        while (true) {
          const { value, done } = await this.reader.read();
          if (done) {
            // Stream closed
            break;
          }
          if (value && value.length > 0) {
            const hexStr = Array.from(value)
              .map(b => b.toString(16).padStart(2, '0').toUpperCase())
              .join(' ');
            
            // Generate clean ASCII representation (replacing unprintable chars)
            let asciiStr = '';
            for (let i = 0; i < value.length; i++) {
              const code = value[i];
              if (code >= 32 && code <= 126) {
                asciiStr += String.fromCharCode(code);
              } else if (code === 10) {
                asciiStr += '\\n';
              } else if (code === 13) {
                asciiStr += '\\r';
              } else {
                asciiStr += '.';
              }
            }

            if (this.onData) {
              this.onData(value, hexStr, asciiStr);
            }
          }
        }
      } catch (error) {
        if (this.isReading) {
          console.warn('Serial read error:', error);
          if (this.onError) this.onError(error);
        }
      } finally {
        if (this.reader) {
          try {
            this.reader.releaseLock();
          } catch (e) {}
          this.reader = null;
        }
      }
    }
  }

  /**
   * Thread-safe asynchronous transmit with FIFO queuing to prevent buffer collision
   * @param {Uint8Array|string} data Raw byte array or ASCII string
   */
  async send(data) {
    if (!this.isConnected || !this.port) {
      throw new Error('Cannot send: USB Serial port is not connected.');
    }

    let buffer;
    if (typeof data === 'string') {
      const encoder = new TextEncoder();
      buffer = encoder.encode(data);
    } else if (data instanceof Uint8Array) {
      buffer = data;
    } else if (Array.isArray(data)) {
      buffer = new Uint8Array(data);
    } else {
      throw new Error('Invalid data type provided to send()');
    }

    return new Promise((resolve, reject) => {
      this.writeQueue.push({ buffer, resolve, reject });
      this._processWriteQueue();
    });
  }

  /**
   * Queue processor with write lock
   */
  async _processWriteQueue() {
    if (this.writeLock || this.writeQueue.length === 0) return;
    this.writeLock = true;

    const item = this.writeQueue.shift();
    try {
      if (this.writer) {
        await this.writer.write(item.buffer);
        item.resolve();
      } else {
        item.reject(new Error('Writer not initialized'));
      }
    } catch (err) {
      item.reject(err);
      if (this.onError) this.onError(err);
    } finally {
      this.writeLock = false;
      if (this.writeQueue.length > 0) {
        setTimeout(() => this._processWriteQueue(), 0);
      }
    }
  }

  /**
   * Safely close readers, writers, and port
   */
  async disconnect() {
    this.isReading = false;
    this.isConnected = false;

    // Discard any remaining queued commands
    while (this.writeQueue.length > 0) {
      const item = this.writeQueue.shift();
      item.reject(new Error('Port disconnected'));
    }

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch (e) {}
      try {
        this.reader.releaseLock();
      } catch (e) {}
      this.reader = null;
    }

    if (this.writer) {
      try {
        await this.writer.close();
      } catch (e) {}
      try {
        this.writer.releaseLock();
      } catch (e) {}
      this.writer = null;
    }

    if (this.port) {
      try {
        await this.port.close();
      } catch (e) {}
      this.port = null;
    }

    this._handleDisconnection('Disconnected cleanly');
  }

  _handleDisconnection(reason) {
    this.isConnected = false;
    if (this.onStatus) {
      this.onStatus('DISCONNECTED', { reason });
    }
    if (this.onDisconnect) {
      this.onDisconnect();
    }
  }
}

// Export to window
if (typeof window !== 'undefined') {
  window.KnexSerialEngine = KnexSerialEngine;
}
