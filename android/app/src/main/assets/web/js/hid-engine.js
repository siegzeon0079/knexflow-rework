/**
 * K'NEX Education Robotics - WebHID Communication Engine
 * Implements the native 64-byte USB HID protocol reverse-engineered from K'NEX_Control.dll
 * 
 * Hardware USB Identifiers:
 * Vendor ID:  0x2A3A (10810)
 * Product ID: 0x03E8 (1000)
 * Report Size: 64 bytes
 */

class KnexHidEngine {
  static async getDevelopmentProgramStartProfile({
    programName,
    controlProgram,
    controlProgramLength,
    imageLength,
    soundLength
  }) {
    if (programName !== 'AB Coordinated Pulse 1s') return 'motors-disconnected';
    if (controlProgramLength !== 223 || imageLength !== 0 || soundLength !== 0) {
      throw new Error('The A/B fixture start profile requires the exact motor-only diagnostic package.');
    }
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto is required to verify the approved A/B fixture diagnostic.');
    }

    const digest = await window.crypto.subtle.digest(
      'SHA-256',
      controlProgram.subarray(136, controlProgramLength)
    );
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (hash !== 'f43ce72515080588906e4c6f291d4660bc30f72c1d626a08ac98feb29a47fbd9') {
      throw new Error('The staged A/B fixture program does not match the approved diagnostic bytecode.');
    }
    return 'ab-fixture-diagnostic';
  }

  static roundToEven(value) {
    const lower = Math.floor(value);
    const fraction = value - lower;
    if (fraction < 0.5) return lower;
    if (fraction > 0.5) return lower + 1;
    return lower % 2 === 0 ? lower : lower + 1;
  }

  constructor() {
    this.protocol = new KnexProtocolEngine();
    this.device = null;
    this.isConnected = false;
    this.firmwareVersion = null;
    this.batteryVoltage = 0.0;
    this.isHighPower = false;
    this.stagedDevelopmentProgram = null;
    this.stagedSoundChecksum = null;
    this.stagedSoundLength = null;
    this._ackQueue = null;
    this._ackListenerAttached = false;
    this._ackDispatcherBound = null;
    
    this.colorSensorLEDs = new Array(6).fill(false);
    this.colorSensorGains = new Array(6).fill(0);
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
    this.motorPortsReceivedAt = null;
    this.sensorPortsReceivedAt = null;
    this.sensorReadingsReceivedAt = null;
    this.motorTelemetryReceivedAt = null;
    this.unverifiedProgramSlots = new Set();
    this.keyboardState = 0;
    this.wifiFitted = false;

    // Hardware state
    this.sensors = new Array(7).fill(null).map((_, i) => ({
      port: i + 1,
      id: i === 6 ? 4 : 0,
      detectedId: i === 6 ? 4 : 0,
      reportedId: i === 6 ? 4 : 0,
      name: i === 6 ? 'Sound Level' : 'No Sensor',
      connected: i === 6,
      raw: new Array(8).fill(0),
      value: 0,
      rawBase: 0,
      displayVal: i === 6 ? '0% SOUND' : 'NO SENSOR',
      unit: i === 6 ? '%' : '',
      pct: 0
    }));
    this.soundBaseline = null;
    this.soundEnvelope = 0;
    this.motors = new Array(4).fill(null).map((_, i) => ({
      port: String.fromCharCode(65 + i), // A, B, C, D
      present: false,
      speed: 0,
      appliedPower: 0,
      error: false
    }));

    // Callbacks
    this.onStateChange = null;
    this.onTelemetry = null;
    this.onLog = null;

    // Hotplug & sleep/wake watchdog state
    this._hotplugAttached = false;
    this._reportListener = null;
    this._lastReportAt = 0;
    this._wakeupTimer = null;
    this._autoReconnecting = false;
    this._onHidConnect = null;
    this._onHidDisconnect = null;
    this._onVisibilityWake = null;

    this.initHotplugListeners();
  }

  static isKnexDevice(device) {
    return Boolean(device && Number(device.vendorId) === 0x2A3A && Number(device.productId) === 0x03E8);
  }

  initHotplugListeners() {
    if (this._hotplugAttached || !KnexHidEngine.isSupported()) return;
    if (!navigator.hid || typeof navigator.hid.addEventListener !== 'function') return;

    this._onHidConnect = async (event) => {
      const device = event && event.device ? event.device : null;
      if (!KnexHidEngine.isKnexDevice(device)) return;
      if (this.isConnected || this._autoReconnecting) return;

      this._autoReconnecting = true;
      try {
        this.log("USB Control Box detected. Auto-reconnecting without prompt...", 'sys');
        await this.attachDevice(device);
      } catch (err) {
        this.log(`USB hotplug auto-reconnect failed: ${err && err.message ? err.message : err}`, 'warning');
      } finally {
        this._autoReconnecting = false;
      }
    };

    this._onHidDisconnect = (event) => {
      const device = event && event.device ? event.device : null;
      if (!this.isConnected && !this.device) return;
      if (device && this.device && device !== this.device && !KnexHidEngine.isKnexDevice(device)) return;
      this.handlePhysicalDisconnect(device || this.device);
    };

    navigator.hid.addEventListener('connect', this._onHidConnect);
    navigator.hid.addEventListener('disconnect', this._onHidDisconnect);

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._onVisibilityWake = () => {
        if (document.visibilityState === 'visible' && this.isConnected && this.device) {
          if (Date.now() - this._lastReportAt > 2000) {
            this.probeWakeup().catch(() => {});
          }
        }
      };
      document.addEventListener('visibilitychange', this._onVisibilityWake);
    }

    this._hotplugAttached = true;
  }

  destroyHotplugListeners() {
    if (!this._hotplugAttached) return;
    if (KnexHidEngine.isSupported() && navigator.hid && typeof navigator.hid.removeEventListener === 'function') {
      if (this._onHidConnect) navigator.hid.removeEventListener('connect', this._onHidConnect);
      if (this._onHidDisconnect) navigator.hid.removeEventListener('disconnect', this._onHidDisconnect);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function' && this._onVisibilityWake) {
      document.removeEventListener('visibilitychange', this._onVisibilityWake);
    }
    this._stopWakeupWatchdog();
    this._hotplugAttached = false;
  }

  _startWakeupWatchdog() {
    this._stopWakeupWatchdog();
    this._lastReportAt = Date.now();
    this._wakeupTimer = setInterval(() => {
      if (!this.isConnected || !this.device) return;
      if (Date.now() - this._lastReportAt > 2500) {
        this.probeWakeup().catch(() => {});
      }
    }, 2000);
    if (this._wakeupTimer && typeof this._wakeupTimer.unref === 'function') {
      this._wakeupTimer.unref();
    }
  }

  _stopWakeupWatchdog() {
    if (this._wakeupTimer) {
      clearInterval(this._wakeupTimer);
      this._wakeupTimer = null;
    }
  }

  async probeWakeup() {
    if (!this.isConnected || !this.device) return false;
    try {
      await this.device.sendReport(0x00, this.protocol.buildStatusQuery());
      await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket(true));
      this._lastReportAt = Date.now();
      return true;
    } catch (err) {
      this.log(`Controller wake-up probe failed (${err && err.message ? err.message : err}); marking disconnected.`, 'warning');
      this.handlePhysicalDisconnect(this.device);
      return false;
    }
  }

  handlePhysicalDisconnect(device) {
    const targetDevice = device || this.device;
    this._stopWakeupWatchdog();

    if (targetDevice) {
      if (this._reportListener && typeof targetDevice.removeEventListener === 'function') {
        try { targetDevice.removeEventListener('inputreport', this._reportListener); } catch (_) {}
      }
      try { targetDevice.oninputreport = null; } catch (_) {}
      this._teardownAckDispatcherIfIdle(targetDevice);
    }

    if (Array.isArray(this._ackQueue) && this._ackQueue.length > 0) {
      const pending = this._ackQueue.splice(0, this._ackQueue.length);
      for (const entry of pending) {
        if (entry && entry.timer) clearTimeout(entry.timer);
        if (entry && typeof entry.reject === 'function') {
          try { entry.reject(new Error('USB controller was unplugged.')); } catch (_) {}
        }
      }
    }

    this._reportListener = null;
    this.device = null;
    this.isConnected = false;
    this.stagedDevelopmentProgram = null;
    this.stagedSoundChecksum = null;
    this.stagedSoundLength = null;
    this.interpreter.stateReceivedAt = null;
    this.motorTelemetryReceivedAt = null;
    this.log("USB Control Box unplugged. Telemetry unbound.", "warning");
    if (this.onStateChange) this.onStateChange({ connected: false, reason: 'unplugged' });
  }

  log(msg, type = 'info') {
    if (this.onLog) this.onLog(msg, type);
    console.log(`[K'NEX HID] [${type}]`, msg);
  }

  /**
   * Check if WebHID is supported in the current browser
   */
  static isSupported() {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  /**
   * Request user permission and connect to the K'NEX Robotics Control Box
   */
  async connect() {
    if (!KnexHidEngine.isSupported()) {
      throw new Error('WebHID API is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
    }

    this.log("Requesting K'NEX Controller (VID: 0x2A3A, PID: 0x03E8)...");
    
    const devices = await navigator.hid.requestDevice({
      filters: [{ vendorId: 0x2A3A, productId: 0x03E8 }]
    });

    if (!devices || devices.length === 0) {
      throw new Error('No K\'NEX Robotics Control Box was selected.');
    }

    const device = devices[0];
    await this.attachDevice(device);
    return true;
  }

  /**
   * Auto-reconnect to an already-paired device without prompting
   */
  async autoConnect() {
    if (!KnexHidEngine.isSupported()) return false;
    const devices = await navigator.hid.getDevices();
    const knexDevice = devices.find(d => d.vendorId === 0x2A3A && d.productId === 0x03E8);
    if (knexDevice) {
      this.log("Auto-connecting to previously paired K'NEX Controller...");
      await this.attachDevice(knexDevice);
      return true;
    }
    return false;
  }

  /**
   * Open HID device and perform hardware handshake
   */
  async attachDevice(device) {
    this.device = device;
    this.stagedDevelopmentProgram = null;
    this.stagedSoundChecksum = null;
    this.stagedSoundLength = null;
    this._ackQueue = [];
    this._ackListenerAttached = false;

    if (!this.device.opened) {
      await this.device.open();
    }

    this.isConnected = true;
    this.log(`USB HID Device Opened: ${device.productName || 'K\'NEX Robotics Control Box'} (VID: 0x${device.vendorId.toString(16)}, PID: 0x${device.productId.toString(16)})`, 'success');

    // Register incoming input reports listener (using both standard addEventListener and oninputreport)
    const reportListener = (e) => this.handleInputReport(e);
    this._reportListener = reportListener;
    this.device.addEventListener('inputreport', reportListener);
    this.device.oninputreport = reportListener;

    // Perform the reverse-engineered initialization handshake
    await this.performHandshake();
    this._startWakeupWatchdog();

    if (this.onStateChange) this.onStateChange({ connected: true, device: this.device });
  }

  /**
   * Executes the exact initialization sequence from ConnectionComms::Connect:
   * 1. Send [0x49, 0x41] ('I', 'A')
   * 2. Wait 150ms
   * 3. Send [0x41, 0x41] ('A', 'A') to query firmware
   */
  async performHandshake() {
    this.log("Executing K'NEX brick handshake ('IA' -> 150ms -> 'AA')...");

    // Step 1: Send 'IA' (Initialize Acquisition)
    await this.device.sendReport(0x00, this.protocol.buildHandshakeInit());

    await new Promise(r => setTimeout(r, 150));

    // Step 2: Send 'AA' (Handshake Query)
    await this.device.sendReport(0x00, this.protocol.buildHandshakeQuery());

    await new Promise(r => setTimeout(r, 60));

    // Step 3: Send 'AC' (Status Query)
    await this.device.sendReport(0x00, this.protocol.buildStatusQuery());

    await new Promise(r => setTimeout(r, 60));

    // Step 4: Send 'IB 1' (ENABLE CONTINUOUS TELEMETRY STREAMING)
    // Matches ConnectionComms::Connect: m_abBuf[0]=73('I'), m_abBuf[1]=66('B'), m_abBuf[2]=1
    await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket());

    this.log("Controller Handshake Complete ('IA' -> 'AA' -> 'AC' -> 'IB 1'). Live telemetry active!", "success");
  }

  /**
   * Handles 64-byte input reports from the K'NEX controller
   * Corresponds to ConnectionComms::ProcessPacket0..3
   */
  handleInputReport(event) {
    this._lastReportAt = Date.now();
    let data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);

    // In some browser/OS WebHID implementations, reportId 0x00 is prepended
    if (data[0] === 0x00 && data.length > 1 && (data[1] === 0xFF || data[1] === 0x41)) {
      data = data.subarray(1);
    }
    if (data.length < 2) {
      this.log(`Ignoring malformed HID input report (${data.length} bytes; expected at least 2).`, 'warning');
      return;
    }

    // Check if this is a response to handshake/command
    if (data[0] < 0xFF) {
      // Direct command response (e.g. 'A', 'O', firmware version)
      if (data[0] === 0x41 && data[1] === 0x4F) { // 'A', 'O'
        if (data.length < 4) {
          this.log(`Ignoring malformed firmware response (${data.length} bytes; expected at least 4).`, 'warning');
          return;
        }
        this.firmwareVersion = `${data[3] / 10 || data[3]}`;
        this.log(`Controller Firmware Verified: v${this.firmwareVersion}`, 'success');
      }
      return;
    }

    // Streaming telemetry packets: header is 0xFF followed by packet index
    const packetType = data[1];
    const minimumLength = KnexProtocolEngine.minimumInputPacketLength(packetType);
    if (minimumLength === undefined) return;
    if (data.length < minimumLength) {
      this.log(
        `Ignoring malformed telemetry packet ${packetType} (${data.length} bytes; expected at least ${minimumLength}).`,
        'warning'
      );
      return;
    }

    switch (packetType) {
      case 0x00: // ProcessPacket0: Sensor & Motor detection
        this.parsePacket0(data);
        break;

      case 0x01: // ProcessPacket1: High-channel raw sensor values
        this.parsePacket1(data);
        break;

      case 0x02: // ProcessPacket2: Motor speeds, power, error flags, and Battery Voltage
        this.parsePacket2(data);
        break;

      case 0x03: // ProcessPacket3: Program & variable telemetry
        this.parsePacket3(data);
        // Optional program tracking
        break;

      default:
        break;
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
  }

  /**
   * ProcessPacket0:
   * Bytes 2-8: Port 1-7 Sensor IDs (0=NoSensor, 1=Distance, 2=Colour, 3=PushButton, 4=SoundLevel)
   * Bytes 9-12: Motor IDs (16=Motor, 0=None)
   */
  parsePacket0(data) {
    const SENSOR_NAMES = {
      0: 'No Sensor',
      1: 'Ultrasonic Distance',
      2: 'Colour Sensor',
      3: 'Push Button',
      4: 'Sound Level',
      16: 'Motor',
      32: 'TriLED'
    };

    // Sensor IDs are reported per port; sensor types are not tied to a specific port.
    for (let i = 0; i < 7; i++) {
      const id = data[2 + i];
      const sensor = this.sensors[i];
      sensor.reportedId = id;
      sensor.port = i + 1;
      this.updateDetectedSensor(i, SENSOR_NAMES);
    }
    this.sensorPortsReceivedAt = Date.now();

    // 4 Motor ports
    for (let i = 0; i < 4; i++) {
      const id = data[9 + i];
      this.motors[i].present = id === 16;
      this.motors[i].id = id;
    }
    this.motorPortsReceivedAt = Date.now();

    for (let i = 0; i < 2; i++) {
      this.outputs[i].present = data[13 + i] === 32;
    }

    // Copy raw sensor values for Ports 1, 2, 3 (Sensors 0, 1, 2)
    // Sensor 0 (Port 1): offset 15
    this.copyRawSensorValues(0, data, 15);
    // Sensor 1 (Port 2): offset 31
    this.copyRawSensorValues(1, data, 31);
    // Sensor 2 (Port 3): offset 47
    this.copyRawSensorValues(2, data, 47);

    for (let i = 0; i < 3; i++) {
      this.updateDetectedSensor(i, SENSOR_NAMES);
      this.calibrateSensor(i);
    }
  }

  /**
   * ProcessPacket1:
   * Bytes 2-17: Port 4 raw ADC values (8 x uint16)
   * Bytes 18-33: Port 5 raw ADC values (8 x uint16)
   * Bytes 34-49: Port 6 raw ADC values (8 x uint16)
   * Bytes 50-51: Port 7 (Onboard Sound Level uint16)
   */
  parsePacket1(data) {
    const SENSOR_NAMES = {
      0: 'No Sensor',
      1: 'Ultrasonic Distance',
      2: 'Colour Sensor',
      3: 'Push Button',
      4: 'Sound Level',
      16: 'Motor',
      32: 'TriLED'
    };

    // Port 4 (Sensor 3): Offset 2
    this.copyRawSensorValues(3, data, 2);
    // Port 5 (Sensor 4): Offset 18
    this.copyRawSensorValues(4, data, 18);
    // Port 6 (Sensor 5): Offset 34
    this.copyRawSensorValues(5, data, 34);

    // Port 7 (Sensor 6 - Onboard Sound Sensor): Offset 50
    const soundRaw = (data[50] << 8) | data[51];
    if (!this.sensors[6].raw) this.sensors[6].raw = new Array(8).fill(0);
    this.sensors[6].raw[0] = soundRaw;
    this.calibrateSensor(6);

    for (let i = 0; i < 7; i++) {
      this.updateDetectedSensor(i, SENSOR_NAMES);
      this.calibrateSensor(i);
    }

    for (let i = 0; i < 2; i++) {
      const state = data[52 + i];
      this.outputs[i].value = state === 1 ? 4 : state === 2 ? 1 : state === 4 ? 5 : 0;
    }
    this.keyboardState = (data[54] || 0) ^ 0x0F;
    this.wifiFitted = (data[55] || 0) > 0;
    this.sensorReadingsReceivedAt = Date.now();

  }

  updateDetectedSensor(sensorIndex, sensorNames) {
    const sensor = this.sensors[sensorIndex];
    if (!sensor || sensorIndex > 6) return;
    const hasColorSignals = sensorIndex < 6 && sensor.raw[1] > 100 && sensor.raw[2] > 100 && sensor.raw[3] > 100;
    const detectedId = sensor.reportedId === 0 && hasColorSignals
      ? 2
      : (sensorIndex === 6 && sensor.reportedId === 0 ? 4 : sensor.reportedId);
    sensor.id = detectedId;
    sensor.detectedId = detectedId;
    sensor.name = detectedId === 2 ? 'Colour / Light Sensor' : sensorNames[detectedId] || `Unknown (${detectedId})`;
    sensor.connected = detectedId !== 0;
  }

  /**
   * Helper to copy 8 16-bit Big-Endian integers into sensor.raw
   * Matches ConnectionComms::CopyRawSensorValues
   */
  copyRawSensorValues(sensorIndex, data, offset) {
    const s = this.sensors[sensorIndex];
    if (!s.raw) s.raw = new Array(8).fill(0);
    for (let j = 0; j < 8; j++) {
      s.raw[j] = (data[offset + j * 2] << 8) | data[offset + j * 2 + 1];
    }
  }

  /**
   * Maps 0-360 degree Hue to K'NEX 6 standard identified colors
   * Reverse-engineered from ConnectionComms::g_acColourLookup
   */
  getKnexColorInfo(hue) {
    // Empirical browser calibration for the validated red, green, blue, and yellow
    // objects under the tested sensor/illumination setup; see the guide for DLL buckets.
    const normalizedHue = ((Number(hue) % 360) + 360) % 360;

    if (normalizedHue >= 340 && normalizedHue <= 346) {
      return { id: 5, name: 'Blue', hex: '#3b82f6', textClass: 'text-blue-400', bgClass: 'bg-blue-500', badgeClass: 'bg-blue-950 text-blue-300 border-blue-700' };
    } else if (normalizedHue >= 347 && normalizedHue <= 358) {
      return { id: 1, name: 'Red', hex: '#ef4444', textClass: 'text-red-400', bgClass: 'bg-red-500', badgeClass: 'bg-red-950 text-red-300 border-red-700' };
    } else if (normalizedHue >= 4 && normalizedHue <= 20) {
      return { id: 3, name: 'Yellow', hex: '#eab308', textClass: 'text-yellow-400', bgClass: 'bg-yellow-500', badgeClass: 'bg-yellow-950 text-yellow-300 border-yellow-700' };
    } else if (normalizedHue >= 21 && normalizedHue <= 203) {
      return { id: 4, name: 'Green', hex: '#22c55e', textClass: 'text-green-400', bgClass: 'bg-green-500', badgeClass: 'bg-green-950 text-green-300 border-green-700' };
    } else if (normalizedHue >= 204 && normalizedHue <= 339) {
      return { id: 2, name: 'Orange', hex: '#f97316', textClass: 'text-orange-400', bgClass: 'bg-orange-500', badgeClass: 'bg-orange-950 text-orange-300 border-orange-700' };
    } else {
      return { id: 6, name: 'Violet', hex: '#a855f7', textClass: 'text-purple-400', bgClass: 'bg-purple-500', badgeClass: 'bg-purple-950 text-purple-300 border-purple-700' };
    }
  }

  /**
   * Calibrate raw ADC readings to physical engineering units
   * Matches ConnectionComms::Calibrate_Standard and related calibration logic
   */
  calibrateSensor(sensorIndex) {
    const s = this.sensors[sensorIndex];
    if (!s || !s.raw) return;
    const raw0 = s.raw[0];

    switch (s.id) {
      case 1: { // Ultrasonic Distance
        // Calibration formula reverse-engineered from K'NEX_Control.dll (Calibrate_Standard):
        // ADC_Min = 173, ADC_Max = 14251, Dist_Min = 30.0 mm, Dist_Max = 2500.0 mm
        const clamped = Math.max(173, Math.min(14251, raw0));
        const mm = ((clamped - 173) * (2500.0 - 30.0)) / (14251 - 173) + 30.0;
        const cm = mm / 10.0;
        s.value = Math.round(cm * 10) / 10;
        s.mm = KnexHidEngine.roundToEven(mm);
        s.rawBase = raw0;
        s.displayVal = `${s.value.toFixed(1)} cm (${s.mm} mm)`;
        s.unit = 'cm';
        s.pct = Math.min(100, Math.max(0, Math.round((cm / 250) * 100)));
        s.proximity = cm < 15 ? 'danger' : cm < 30 ? 'warning' : 'safe';
        break;
      }
      case 2: { // Dual-Use Colour / Light Sensor
        // Chip 1 Light intensity: raw[0] (0 to 19456 = 0% to 100%)
        const light1 = Math.min(100, Math.max(0, Math.round((raw0 / 19456) * 100)));
        // Chip 2 Light intensity: raw[4]
        const raw4 = s.raw[4] || 0;
        const light2 = Math.min(100, Math.max(0, Math.round((raw4 / 19456) * 100)));
        // Absolute Light difference between Chip 1 and Chip 2
        const lightDiff = Math.abs(light1 - light2);

        // Color measurement using Sensor Chip 1 (raw[1]=R, raw[2]=G, raw[3]=B)
        const r = s.raw[1] || 0;
        const g = s.raw[2] || 0;
        const b = s.raw[3] || 0;

        let hue = 0;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        if (delta > 0) {
          if (max === r) {
            hue = 60 * (((g - b) / delta) % 6);
          } else if (max === g) {
            hue = 60 * (((b - r) / delta) + 2);
          } else {
            hue = 60 * (((r - g) / delta) + 4);
          }
          if (hue < 0) hue += 360;
        }
        hue = Math.round(hue);

        const colorInfo = this.getKnexColorInfo(hue);

        s.value = light1;
        s.light1 = light1;
        s.light2 = light2;
        s.lightDiff = lightDiff;
        s.rawBase = raw0;
        s.rgb = { r, g, b };
        s.hue = hue;
        s.color = colorInfo;
        s.displayVal = `${colorInfo.name.toUpperCase()} (Hue: ${hue}°) | L1: ${light1}% L2: ${light2}%`;
        s.unit = '%';
        s.pct = light1;
        break;
      }
      case 3: { // Push Button
        const pressed = raw0 < 32768;
        s.value = pressed ? 1 : 0;
        s.pressed = pressed;
        s.rawBase = raw0;
        s.displayVal = pressed ? 'PRESSED (ACTIVE)' : 'RELEASED (OFF)';
        s.unit = 'bool';
        s.pct = pressed ? 100 : 0;
        break;
      }
      case 4: { // Sound Level / Onboard Microphone
        // Physical electret op-amp quiescent DC bias is ~26080 (~1.31V).
        // Acoustic waves produce AC swings (+/-300 to +/-600 counts).
        // Dynamic baseline tracking (EWMA alpha=0.02) compensates for thermal/supply drift.
        if (s.soundBaseline === undefined || s.soundBaseline === null) {
          s.soundBaseline = raw0;
          s.soundEnvelope = 0;
        } else {
          s.soundBaseline = (0.98 * s.soundBaseline) + (0.02 * raw0);
        }
        if (sensorIndex === 6) {
          this.soundBaseline = s.soundBaseline;
        }

        const delta = Math.abs(raw0 - s.soundBaseline);
        const noiseGate = 40; // Ambient electrical/acoustic noise rejection
        const signal = Math.max(0, delta - noiseGate);
        const instantPct = Math.min(100, Math.max(0, Math.round((signal / 500) * 100)));

        // Peak hold and smooth envelope decay (~0.88 decay factor per report)
        s.soundEnvelope = instantPct >= (s.soundEnvelope || 0)
          ? instantPct
          : Math.max(0, Math.round((s.soundEnvelope || 0) * 0.88));

        if (sensorIndex === 6) {
          this.soundEnvelope = s.soundEnvelope;
        }

        s.value = s.soundEnvelope;
        s.rawBase = raw0;
        s.displayVal = `${s.soundEnvelope}% SOUND (ADC: ${raw0})`;
        s.unit = '%';
        s.pct = s.soundEnvelope;
        break;
      }
      default: {
        s.value = 0;
        s.rawBase = raw0;
        s.displayVal = s.connected ? `RAW: ${raw0}` : 'NO SENSOR';
        s.unit = '';
        s.pct = 0;
        break;
      }
    }
  }

  /**
   * ProcessPacket2:
   * Bytes 2-5: Commanded speed (-100 to 100)
   * Bytes 6-9: Applied power
   * Bytes 10-13: Error term
   * Byte 14: Error bitmask
   * Byte 15: Battery voltage (divide by 16.0)
   * Byte 16: High power band boolean
   */
  parsePacket2(data) {
    for (let i = 0; i < 4; i++) {
      this.motors[i].speed = (data[2 + i] << 24) >> 24; // signed int8
      this.motors[i].appliedPower = (data[6 + i] << 24) >> 24;
      this.motors[i].error = (data[14] & (1 << i)) > 0;
    }

    // Battery voltage: raw byte / 16.0
    const rawV = data[15];
    this.batteryVoltage = Math.round((rawV / 16.0) * 100) / 100;
    this.isHighPower = data[16] !== 0;
    this.motorTelemetryReceivedAt = Date.now();
    this.interpreter.state = data[17];
    this.interpreter.programNumber = data[18];
    this.interpreter.errorCode = data[19];
    this.interpreter.errorParameter = data[20];
    this.interpreter.errorIndex = (data[21] << 8) | data[22];
    this.interpreter.stateReceivedAt = Date.now();
  }

  /**
   * ProcessPacket3 carries 16 thread indices followed by up to five variable updates.
   * Each update is a byte index and a big-endian IEEE-754 float; index 0xFF is unused.
   */
  parsePacket3(data) {
    if (data.length < 59) {
      throw new RangeError('ProcessPacket3 must contain at least 59 bytes.');
    }

    for (let i = 0; i < 16; i++) {
      this.interpreter.threadIndices[i] = (data[2 + i * 2] << 8) | data[3 + i * 2];
    }
    this.interpreter.threadIndicesReceivedAt = Date.now();

    const variables = [];
    for (let i = 0; i < 5; i++) {
      const offset = 34 + i * 5;
      const index = data[offset];
      if (index === 0xFF) continue;

      const bytes = new Uint8Array([
        data[offset + 4],
        data[offset + 3],
        data[offset + 2],
        data[offset + 1]
      ]);
      variables.push({
        index,
        value: new DataView(bytes.buffer).getFloat32(0, true)
      });
    }
    this.interpreter.variables = variables;
  }

  /**
   * Send SET_MOTOR command
   * Matches ConnectionComms::SetMotorValue
   * @param {number} motorIndex 0=A, 1=B, 2=C, 3=D
   * @param {number} action 0=Stop, 1=Indefinite, 2=Time, 3=Rotations
   * @param {number} param Seconds for Time, or Rotations
   * @param {number} speed -100 to +100
   */
  async setMotor(motorIndex, action, param = 0.0, speed = 100) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildSingleMotorPacket(motorIndex, action, param, speed);

    await this.device.sendReport(0x00, report);
    this.log(`Set Motor ${String.fromCharCode(65 + motorIndex)}: Action=${action}, Param=${param}, Speed=${speed}%`, 'info');
  }

  /**
   * Convenience helper to run motor continuously
   */
  async runMotor(motorIndex, speed = 100) {
    await this.setMotor(motorIndex, 1 /* Indefinite */, 0.0, speed);
  }

  /**
   * Convenience helper to run motor for a duration in seconds
   */
  async runMotorForTime(motorIndex, seconds, speed = 100) {
    await this.setMotor(motorIndex, 2 /* Time */, seconds, speed);
  }

  /**
   * Stop a specific motor (Action=1 Indefinite with Speed=0 commands active stop/brake)
   */
  async stopMotor(motorIndex) {
    await this.setMotor(motorIndex, 1 /* Indefinite */, 0.0, 0);
  }

  /**
   * Set the illumination White LED on the Color Sensor
   * Matches ConnectionComms::ColourSensor_LED: sends 'IK' [channel, bTurnOn]
   * @param {number} portIndex 0-indexed port (0=Port 1 ... 5=Port 6)
   * @param {boolean} turnOn True to turn on white LED, false to turn off
   */
  async setColourSensorLED(portIndex, turnOn) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildColorSensorLedPacket(portIndex, Boolean(turnOn));
    const port = Number(portIndex);
    const enabled = Boolean(turnOn);

    await this.device.sendReport(0x00, report);
    this.colorSensorLEDs[port] = enabled;
    this.log(`Color Sensor White LED on Port ${port + 1}: ${enabled ? 'ON' : 'OFF'} ('IK')`, 'info');
  }

  /**
   * Set the controller output / TriLED state
   * Compatible with KNexInterface.SetOutputValue(nOutputIndex, OutputValue nValue)
   */
  async setOutputValue(outputIndex, outputValue) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildOutputValuePacket(outputIndex, outputValue);
    const output = Number(outputIndex);

    await this.device.sendReport(0x00, report);
    this.log(`Set output ${output}: value=${outputValue} ('IJ')`, 'info');
  }

  async setColourSensorGain(portIndex, gain) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildColorSensorGainPacket(portIndex, gain);
    const port = Number(portIndex);
    const sensitivity = Number(gain);
    await this.device.sendReport(0x00, report);
    this.colorSensorGains[port] = sensitivity;
    this.log(`Colour sensor gain on Port ${port + 1}: ${sensitivity} ('IL')`, 'info');
  }

  static toUint8Array(data) {
    if (data instanceof Uint8Array) return data;
    if (Array.isArray(data)) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data == null) return new Uint8Array();
    return new Uint8Array(data);
  }

  static checksum24(data) {
    let sum = 0;
    for (const byte of KnexHidEngine.toUint8Array(data)) {
      sum = (sum + (byte & 0xFF)) & 0xFFFFFF;
    }
    return sum;
  }

  _ensureAckDispatcher(device) {
    if (!Array.isArray(this._ackQueue)) {
      this._ackQueue = [];
    }
    if (this._ackListenerAttached && this._ackDevice === device) {
      return;
    }
    if (!this._ackDispatcherBound) {
      this._ackDispatcherBound = (event) => this._dispatchAckInputReport(event);
    }
    if (typeof device.addEventListener === 'function') {
      device.addEventListener('inputreport', this._ackDispatcherBound);
      this._ackListenerAttached = true;
      this._ackDevice = device;
    }
  }

  _teardownAckDispatcherIfIdle(device) {
    if (!this._ackQueue || this._ackQueue.length > 0) return;
    if (this._ackListenerAttached && device && typeof device.removeEventListener === 'function') {
      device.removeEventListener('inputreport', this._ackDispatcherBound);
      this._ackListenerAttached = false;
      this._ackDevice = null;
    }
  }

  _dispatchAckInputReport(event) {
    if (!this._ackQueue || this._ackQueue.length === 0) return;
    const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    const response = data[0] === 0 && data.length > 1 ? data.subarray(1) : data;
    const active = this._ackQueue[0];
    if (response[0] !== 0xFF) {
      active.lastResponse = response;
    }
    if (response.length >= 2 && response[1] === 0x4E) {
      this._ackQueue.shift();
      clearTimeout(active.timeout);
      this._teardownAckDispatcherIfIdle(this.device);
      const responseHex = Array.from(response.subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join(' ');
      active.reject(new Error(`${active.commandName} received a non-success controller response: ${responseHex}.`));
      return;
    }
    if (response.length < 2 || response[1] !== 0x4F) return;
    this._ackQueue.shift();
    clearTimeout(active.timeout);
    this._teardownAckDispatcherIfIdle(this.device);
    active.resolve(response);
  }

  async sendCommandAndWaitForAck(report, commandName, timeoutMs = 2000) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const device = this.device;
    this._ensureAckDispatcher(device);

    return new Promise((resolve, reject) => {
      const entry = {
        commandName,
        lastResponse: null,
        timeout: null,
        resolve,
        reject
      };
      const removeEntry = () => {
        if (this._ackQueue) {
          const idx = this._ackQueue.indexOf(entry);
          if (idx !== -1) this._ackQueue.splice(idx, 1);
        }
        clearTimeout(entry.timeout);
        this._teardownAckDispatcherIfIdle(device);
      };

      entry.timeout = setTimeout(() => {
        const lastResponse = entry.lastResponse;
        removeEntry();
        const responseDetails = lastResponse
          ? ` Last controller response: ${Array.from(lastResponse.subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join(' ')}.`
          : '';
        reject(new Error(`${commandName} acknowledgement timed out after ${timeoutMs} ms.${responseDetails}`));
      }, timeoutMs);

      this._ackQueue.push(entry);
      device.sendReport(0x00, report).catch((error) => {
        removeEntry();
        reject(error);
      });
    });
  }

  static fixedArea(data, capacity, name, usableLength) {
    const source = KnexHidEngine.toUint8Array(data);
    if (source.length > capacity) {
      throw new RangeError(`${name} exceeds its ${capacity}-byte area capacity.`);
    }
    if (!Number.isInteger(usableLength) || usableLength < 0 || usableLength > source.length) {
      throw new RangeError(`${name} usable length must be between 0 and ${source.length}.`);
    }
    const bytes = new Uint8Array(capacity);
    bytes.set(source);
    return { bytes, usableLength };
  }

  async transferProgramArea(area, slot, bytes, usableLength, onChunkProgress = null) {
    const chunkSize = 256;
    const paddedLength = Math.ceil(usableLength / chunkSize) * chunkSize;
    if (paddedLength > bytes.length) {
      throw new RangeError(`Area ${area} does not contain the padding required for its final 256-byte transfer.`);
    }

    for (let offset = 0; offset < paddedLength; offset += chunkSize) {
      if (offset % 4096 === 0) {
        await this.sendCommandAndWaitForAck(
          this.protocol.buildDataTransferPacket(area, slot, 0, offset),
          `Area ${area} transfer for slot ${slot} at ${offset}`
        );
      }
      await this.device.sendReport(0x00, this.protocol.buildDataTransferPacket(area, slot, 2, offset));
      await Promise.all([
        this.device.sendReport(0x00, bytes.subarray(offset, offset + 64)),
        this.device.sendReport(0x00, bytes.subarray(offset + 64, offset + 128)),
        this.device.sendReport(0x00, bytes.subarray(offset + 128, offset + 192))
      ]);
      await this.sendCommandAndWaitForAck(
        bytes.subarray(offset + 192, offset + 256),
        `Area ${area} chunk for slot ${slot} at ${offset}`
      );
      if (typeof onChunkProgress === 'function') {
        onChunkProgress(Math.min(offset + chunkSize, paddedLength), paddedLength);
      }
    }
  }

  async uploadCompiledProgram(slot, {
    controlProgram,
    controlProgramLength,
    imageArea = new Uint8Array(),
    imageLength = 0,
    soundArea,
    soundLength,
    soundChecksum,
    programName,
    onProgress = null
  }, options = {}) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }
    const slotValue = Number(slot);
    if (!Number.isInteger(slotValue) || slotValue < 0 || slotValue > 9) {
      throw new RangeError('Program slot must be between 0 and 9.');
    }

    const progressCb = typeof onProgress === 'function'
      ? onProgress
      : (options && typeof options.onProgress === 'function' ? options.onProgress : null);
    const emitProgress = (percent, phase) => {
      if (progressCb) {
        try {
          progressCb(Math.max(0, Math.min(100, Math.round(percent))), phase);
        } catch (_) {}
      }
    };

    const cp = KnexHidEngine.fixedArea(controlProgram, 32768, 'Control program', controlProgramLength);
    const image = KnexHidEngine.fixedArea(imageArea, 32768, 'Image area', imageLength);
    const sound = KnexHidEngine.fixedArea(soundArea, 131072, 'Sound area', soundLength);
    if (cp.usableLength === 0) {
      throw new RangeError('A compiled control-program area is required.');
    }

    const cpPadded = Math.ceil(cp.usableLength / 256) * 256;
    const imagePadded = Math.ceil(image.usableLength / 256) * 256;
    const soundPadded = Math.ceil(sound.usableLength / 256) * 256;
    const totalPaddedBytes = Math.max(1, cpPadded + imagePadded + soundPadded);
    let completedBytes = 0;

    const checksums = {
      controlProgram: KnexHidEngine.checksum24(cp.bytes),
      image: KnexHidEngine.checksum24(image.bytes),
      sound: soundChecksum === undefined ? KnexHidEngine.checksum24(sound.bytes) : soundChecksum
    };
    if (!Number.isInteger(checksums.sound) || checksums.sound < 0 || checksums.sound > 0xFFFFFF) {
      throw new RangeError('Sound checksum must be a 24-bit unsigned integer.');
    }
    this.unverifiedProgramSlots.add(slotValue);
    let result;
    try {
      emitProgress(2, 'preflight');
      await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket(false));
      if (this.device && this.device._bridge) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await this.sendCommandAndWaitForAck(
        this.protocol.buildDownloadPreflightPacket(slotValue),
        `Program download preflight for slot ${slotValue}`
      );
      emitProgress(5, 'program');

      if (cp.usableLength > 0) {
        await this.transferProgramArea(0, slotValue, cp.bytes, cp.usableLength, (doneBytes) => {
          emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'program');
        });
        completedBytes += cpPadded;
      }
      if (image.usableLength > 0) {
        await this.transferProgramArea(1, slotValue, image.bytes, image.usableLength, (doneBytes) => {
          emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'image');
        });
        completedBytes += imagePadded;
      }
      if (sound.usableLength > 0) {
        await this.transferProgramArea(2, slotValue, sound.bytes, sound.usableLength, (doneBytes) => {
          emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'sound');
        });
        completedBytes += soundPadded;
      }

      emitProgress(96, 'finalize');
      await this.sendCommandAndWaitForAck(
        this.protocol.buildDownloadFinalizePacket(
          slotValue,
          checksums.controlProgram,
          checksums.image,
          checksums.sound,
          sound.usableLength
        ),
        `Program download finalize for slot ${slotValue}`
      );
      if (this.device && this.device._bridge) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      const slotMetadata = await this.sendCommandAndWaitForAck(
        this.protocol.buildSlotMetadataQueryPacket(slotValue),
        `Program slot ${slotValue} verification`
      );
      if (slotMetadata.length < 3) {
        throw new Error(`Controller returned incomplete metadata for slot ${slotValue} after upload.`);
      }
      if (slotMetadata[2] === 0) {
        throw new Error(`Controller did not report a program stored in slot ${slotValue} after upload.`);
      }
      let nameLength = 0;
      let availableNameLength = 0;
      let storedName = '';
      if (slotMetadata.length >= 10) {
        nameLength = slotMetadata[9];
        availableNameLength = Math.min(nameLength, Math.floor((slotMetadata.length - 10) / 2));
        for (let index = 0; index < availableNameLength; index += 1) {
          storedName += String.fromCharCode((slotMetadata[10 + index * 2] << 8) | slotMetadata[11 + index * 2]);
        }
      }
      if (typeof programName === 'string' && programName.length > 0
        && storedName.length > 0
        && (!programName.startsWith(storedName)
          || (availableNameLength === nameLength && storedName !== programName))) {
        throw new Error(
          `Controller reports "${storedName}" in slot ${slotValue}, not the uploaded program "${programName}".`
        );
      }
      const resolvedName = storedName || (typeof programName === 'string' ? programName : '');
      this.log(`Uploaded compiled program and assets to slot ${slotValue}.`, 'success');
      emitProgress(100, 'complete');
      result = {
        slot: slotValue,
        name: resolvedName,
        nameVerified: storedName.length > 0 && availableNameLength === nameLength && storedName === programName,
        ...checksums,
        soundLength: sound.usableLength
      };
    } finally {
      await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket(true));
    }
    this.unverifiedProgramSlots.delete(slotValue);
    return result;
  }

  clearDevelopmentSoundCache() {
    this.stagedSoundChecksum = null;
    this.stagedSoundLength = null;
  }

  async stageDevelopmentProgram({
    controlProgram,
    controlProgramLength,
    imageArea = new Uint8Array(),
    imageLength = 0,
    soundArea,
    soundLength,
    soundChecksum,
    programName,
    forceSoundReload = false
  }) {
    if (!this.isConnected || !this.device) {
      throw new Error('Controller is not connected.');
    }
    if (this.interpreter.state !== 0
      || !Number.isFinite(this.interpreter.stateReceivedAt)
      || Date.now() - this.interpreter.stateReceivedAt > 5000) {
      throw new Error('A fresh controller status must confirm the interpreter is stopped before staging a development program.');
    }

    const developmentSlot = 0xFF;
    const cp = KnexHidEngine.fixedArea(controlProgram, 32768, 'Control program', controlProgramLength);
    const image = KnexHidEngine.fixedArea(imageArea, 32768, 'Image area', imageLength);
    const sound = KnexHidEngine.fixedArea(soundArea, 131072, 'Sound area', soundLength);
    if (cp.usableLength === 0) {
      throw new RangeError('A compiled control-program area is required.');
    }
    const checksums = {
      controlProgram: KnexHidEngine.checksum24(cp.bytes),
      image: KnexHidEngine.checksum24(image.bytes),
      sound: soundChecksum === undefined ? KnexHidEngine.checksum24(sound.bytes) : soundChecksum
    };
    if (!Number.isInteger(checksums.sound) || checksums.sound < 0 || checksums.sound > 0xFFFFFF) {
      throw new RangeError('Sound checksum must be a 24-bit unsigned integer.');
    }
    const startProfile = await KnexHidEngine.getDevelopmentProgramStartProfile({
      programName,
      controlProgram: cp.bytes,
      controlProgramLength: cp.usableLength,
      imageLength: image.usableLength,
      soundLength: sound.usableLength
    });

    this.unverifiedProgramSlots.add(developmentSlot);
    this.stagedDevelopmentProgram = null;
    let soundSkipped = false;
    let result;
    try {
      await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket(false));
      await this.sendCommandAndWaitForAck(
        this.protocol.buildDownloadPreflightPacket(developmentSlot),
        'Development-program download preflight'
      );
      await this.transferProgramArea(0, developmentSlot, cp.bytes, cp.usableLength);
      if (image.usableLength > 0) {
        await this.transferProgramArea(1, developmentSlot, image.bytes, image.usableLength);
      }

      if (sound.usableLength > 0) {
        const canSkipSound = !forceSoundReload
          && this.stagedSoundChecksum === checksums.sound
          && this.stagedSoundLength === sound.usableLength;

        if (canSkipSound) {
          soundSkipped = true;
          this.log(
            `Skipped redundant sound transfer for Slot 255 (cached ${sound.usableLength} bytes, checksum 0x${checksums.sound.toString(16)}).`,
            'info'
          );
        } else {
          this.stagedSoundChecksum = null;
          this.stagedSoundLength = null;
          const paddedLength = Math.ceil(sound.usableLength / 256) * 256;
          if (paddedLength > sound.bytes.length) {
            throw new RangeError('Development sound area does not contain final 256-byte transfer padding.');
          }
          let soundByteSum = 0;
          for (let index = 0; index < sound.usableLength; index += 1) {
            soundByteSum = (soundByteSum + sound.bytes[index]) >>> 0;
          }

          await this.sendCommandAndWaitForAck(
            this.protocol.buildDevelopmentSoundStartPacket(),
            'Development sound upload setup'
          );
          for (let offset = 0; offset < paddedLength; offset += 256) {
            await this.device.sendReport(
              0x00,
              this.protocol.buildDevelopmentSoundChunkPacket(offset)
            );
            await Promise.all([
              this.device.sendReport(0x00, sound.bytes.subarray(offset, offset + 64)),
              this.device.sendReport(0x00, sound.bytes.subarray(offset + 64, offset + 128)),
              this.device.sendReport(0x00, sound.bytes.subarray(offset + 128, offset + 192))
            ]);
            await this.sendCommandAndWaitForAck(
              sound.bytes.subarray(offset + 192, offset + 256),
              `Development sound data at ${offset}`
            );
          }
          await this.sendCommandAndWaitForAck(
            this.protocol.buildDevelopmentSoundFinalizePacket(sound.usableLength, soundByteSum),
            'Development sound upload finalize'
          );
          this.stagedSoundChecksum = checksums.sound;
          this.stagedSoundLength = sound.usableLength;
        }
      }

      await this.sendCommandAndWaitForAck(
        this.protocol.buildDownloadFinalizePacket(
          developmentSlot,
          checksums.controlProgram,
          checksums.image,
          checksums.sound,
          sound.usableLength
        ),
        'Development-program download finalize'
      );
      result = {
        slot: developmentSlot,
        developmentProgram: true,
        staged: true,
        soundSkipped,
        name: typeof programName === 'string' ? programName : '',
        startProfile,
        ...checksums,
        soundLength: sound.usableLength
      };
    } catch (error) {
      this.stagedSoundChecksum = null;
      this.stagedSoundLength = null;
      throw error;
    } finally {
      await this.device.sendReport(0x00, this.protocol.buildTelemetryStreamPacket(true));
    }
    this.unverifiedProgramSlots.delete(developmentSlot);
    this.stagedDevelopmentProgram = {
      name: result.name,
      startProfile: result.startProfile,
      stagedAt: Date.now()
    };
    this.log(
      `Staged ${result.name || 'compiled program'} in the development-program area; it was not started or read back.`,
      'success'
    );
    return result;
  }

  async runDevelopmentProgram(compiledProgram, { singleStep = false, forceSoundReload = false } = {}) {
    if (!this.isConnected || !this.device) {
      throw new Error('Controller is not connected.');
    }
    const staged = await this.stageDevelopmentProgram({ ...compiledProgram, forceSoundReload });
    await this.startControlProgram({ force: true, singleStep });
    this.log(`Started ${staged.name || 'development program'} on Control Box via Slot 255.`, 'success');
    return { ...staged, started: true };
  }

  async startStagedDevelopmentProgramOnce() {
    if (!this.isConnected || !this.device) {
      throw new Error('Controller is not connected.');
    }
    if (!this.stagedDevelopmentProgram) {
      throw new Error('No development program was staged successfully during this connection.');
    }
    const stagedProgram = this.stagedDevelopmentProgram;
    const preflightDeadline = Date.now() + 1000;
    while (true) {
      if (this.interpreter.state !== 0) {
        const error = new Error('The interpreter is not stopped; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }

      const stateIsFresh = Number.isFinite(this.interpreter.stateReceivedAt)
        && Date.now() - this.interpreter.stateReceivedAt <= 5000;
      const motorPortsAreFresh = Number.isFinite(this.motorPortsReceivedAt)
        && Date.now() - this.motorPortsReceivedAt <= 5000;
      if (stateIsFresh && (stagedProgram.startProfile !== 'ab-fixture-diagnostic' || motorPortsAreFresh)) {
        break;
      }
      if (Date.now() >= preflightDeadline) {
        const error = new Error('Fresh stopped controller and motor telemetry is unavailable; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    if (stagedProgram.startProfile === 'ab-fixture-diagnostic') {
      if (!this.motors[0].present
        || !this.motors[1].present
        || this.motors[2].present
        || this.motors[3].present) {
        const error = new Error('Fresh motor telemetry does not show motors on A and B only; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
      if (this.motors[0].speed !== 0 || this.motors[1].speed !== 0) {
        const error = new Error('Fresh motor telemetry does not report A and B stopped; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
    }

    this.stagedDevelopmentProgram = null;
    await this.sendCommandAndWaitForAck(
      this.protocol.buildControlProgramStartPacket(false),
      'One-time staged development-program start'
    );
    this.log(
      `Controller acknowledged one start request for ${stagedProgram.name || 'the staged development program'}; execution was not independently verified.`,
      'warning'
    );
    return {
      started: true,
      name: stagedProgram.name,
      startProfile: stagedProgram.startProfile,
      acknowledged: true
    };
  }

  async uploadSoundProgram(slot, compiledProgram) {
    if (!compiledProgram || !compiledProgram.controlProgram || !compiledProgram.soundArea) {
      throw new TypeError('A complete compiler-generated control program and sound area are required.');
    }
    const result = await this.uploadCompiledProgram(slot, compiledProgram);
    this.log(`Uploaded compiled sound program to slot ${result.slot}; it was not started.`, 'success');
    return result;
  }

  async startControlProgram({ force = false, singleStep = false } = {}) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }
    if (!force) {
      throw new Error(
        'Hardware start remains disabled until the unexpected motor movement is understood. Development staging does not provide program readback or authorize execution.'
      );
    }
    await this.sendCommandAndWaitForAck(this.protocol.buildControlProgramStartPacket(singleStep), 'Control program start');
    this.log(`Control program start command sent ('CA', singleStep=${singleStep})`, 'info');
  }

  async stopControlProgram() {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    await this.sendCommandAndWaitForAck(this.protocol.buildControlProgramStopPacket(), 'Control program stop');
    this.log("Control program stop command sent ('CB')", 'info');
  }

  async pauseControlProgram() {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    await this.sendCommandAndWaitForAck(this.protocol.buildControlProgramPausePacket(), 'Control program pause');
    this.log("Control program pause command sent ('CD')", 'info');
  }

  async resumeControlProgram({ force = false } = {}) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }
    if (!force) {
      throw new Error(
        'Hardware resume is disabled: the controller has no verified program-selection path, and the unexpected motor movement is still under investigation.'
      );
    }
    await this.sendCommandAndWaitForAck(this.protocol.buildControlProgramResumePacket(), 'Control program resume');
    this.log("Control program resume command sent ('CE')", 'info');
  }

  async singleStepControlProgram() {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    await this.sendCommandAndWaitForAck(this.protocol.buildControlProgramSingleStepPacket(), 'Control program single step');
    this.log("Control program single step command sent ('CC')", 'info');
  }

  async setVariable(variableIndex, value) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildSetVariablePacket(variableIndex, value);
    await this.sendCommandAndWaitForAck(report, `Set variable ${variableIndex} = ${value}`);
    this.log(`Set variable ${variableIndex} = ${value} ('CG')`, 'info');
  }

  async setThreadState(threadFlags = []) {
    if (!this.isConnected || !this.device) {
      throw new Error("Controller is not connected.");
    }

    const report = this.protocol.buildThreadStatePacket(threadFlags);
    await this.device.sendReport(0x00, report);
    this.log(`Set thread state (${threadFlags.join(',') || 'none'}) ('CH')`, 'info');
  }

  async playSound(soundId, action = 1, volume = 50, compileId = 0) {
    throw new Error(`Direct sound playback is not supported. Include sound ID ${soundId}, action ${action}, volume ${volume}, and compile ID ${compileId} in a compiler-generated program, then upload and start that program.`);
  }

  /**
   * Stop the control program and explicitly command all motor channels to zero speed.
   */
  async emergencyStop() {
    if (!this.isConnected || !this.device) return;
    const failures = [];
    try {
      await this.device.sendReport(0x00, this.protocol.buildEmergencyStop());
    } catch (error) {
      const detail = error && typeof error.message === 'string' ? error.message : String(error);
      failures.push(`control-program stop failed: ${detail}`);
    }

    for (let motorIndex = 0; motorIndex < 4; motorIndex++) {
      try {
        const report = this.protocol.buildSingleMotorPacket(motorIndex, 1, 0, 0);
        await this.device.sendReport(0x00, report);
      } catch (error) {
        const detail = error && typeof error.message === 'string' ? error.message : String(error);
        failures.push(`motor ${String.fromCharCode(65 + motorIndex)} stop failed: ${detail}`);
      }
    }

    if (failures.length > 0) {
      const message = `Emergency stop sequence incomplete: ${failures.join('; ')}.`;
      this.log(message, 'danger');
      throw new Error(message);
    }
    this.log("Emergency-stop commands sent: 'CB' and zero speed for motors A-D.", "danger");
  }

  /**
   * Disconnect the USB HID device
   */
  async disconnect() {
    this._stopWakeupWatchdog();
    this.stagedDevelopmentProgram = null;
    this.stagedSoundChecksum = null;
    this.stagedSoundLength = null;
    if (this._ackQueue) this._ackQueue = [];
    if (this.device) {
      if (this._reportListener && typeof this.device.removeEventListener === 'function') {
        try { this.device.removeEventListener('inputreport', this._reportListener); } catch (_) {}
      }
      try { this.device.oninputreport = null; } catch (_) {}
      this._reportListener = null;
      this._teardownAckDispatcherIfIdle(this.device);
      await this.emergencyStop();
      await this.device.close();
      this.device = null;
    }
    this.isConnected = false;
    this.log("K'NEX Controller Disconnected.", "warning");
    if (this.onStateChange) this.onStateChange({ connected: false });
  }
}

// Global export
window.KnexHidEngine = KnexHidEngine;
