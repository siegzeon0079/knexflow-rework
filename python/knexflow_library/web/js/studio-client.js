/**
 * K'NEX Education Robotics - Local Python Studio Proxy Client
 * Provides seamless dual-mode integration with the local Python Studio backend
 * (/api/telemetry SSE stream, /api/upload, /api/emergency-stop, /api/drive).
 *
 * Used as automatic transparent fallback for non-WebHID browsers (Firefox, Safari,
 * iPadOS, Android) or when running in local Python Studio proxy mode.
 */

function getStudioPlatformBridge() {
  if (typeof KnexPlatformBridge !== 'undefined') return KnexPlatformBridge;
  if (typeof require === 'function') {
    try { return require('./platform-bridge.js'); } catch (_) {}
  }
  return null;
}

class KnexStudioClient {
  constructor(baseUrl = '') {
    if (!baseUrl && typeof window !== 'undefined' && window.location) {
      const bridge = getStudioPlatformBridge();
      const isStandalone = bridge && typeof bridge.isStandalone === 'function'
        ? bridge.isStandalone()
        : (
          Boolean(window.__TAURI__) ||
          Boolean(window.__TAURI_INTERNALS__) ||
          window.location.protocol === 'tauri:' ||
          window.location.hostname === 'tauri.localhost' ||
          window.location.protocol === 'file:'
        );
      if (!isStandalone) {
        baseUrl = '';
      }
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.eventSource = null;
    this.isConnected = false;
    this.latestTelemetry = null;
    this.onStateChange = null;
    this.onTelemetry = null;
    this.onLog = null;
  }

  static isWebHidSupported(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
    return Boolean(nav && 'hid' in nav);
  }

  log(msg, type = 'info') {
    if (this.onLog) this.onLog(msg, type);
    console.log(`[Studio Proxy] [${type}]`, msg);
  }

  /**
   * Check if local Python Studio server is reachable
   */
  async checkServer(timeoutMs = 1500) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      const res = await fetch(`${this.baseUrl}/api/info`, {
        signal: controller ? controller.signal : undefined
      });
      if (timer) clearTimeout(timer);
      if (!res.ok) return false;
      const data = await res.json();
      return !!(data && data.name && data.name.includes('K\'NEX'));
    } catch {
      return false;
    }
  }

  /**
   * Connect to local Python Studio SSE telemetry stream
   */
  async connect() {
    if (this.isConnected) return true;

    this.log("Connecting to Local Studio telemetry stream (/api/telemetry)...");
    
    // Test server status first
    try {
      const statusRes = await fetch(`${this.baseUrl}/api/status?timeout=0.3`);
      if (!statusRes.ok) {
        throw new Error(`Studio server returned HTTP ${statusRes.status}`);
      }
    } catch (err) {
      throw new Error(`Local Python Studio server is not responding at ${this.baseUrl || 'current origin'}: ${err.message}`);
    }

    return new Promise((resolve, reject) => {
      let resolved = false;
      const sseUrl = `${this.baseUrl}/api/telemetry`;
      
      try {
        this.eventSource = new EventSource(sseUrl);
      } catch (err) {
        return reject(new Error(`EventSource failed to initialize for ${sseUrl}: ${err.message}`));
      }

      // Guard timeout for initial connection
      const connectGuardTimer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          this.isConnected = true; // EventSource might still connect asynchronously
          resolve(true);
        }
      }, 2000);

      this.eventSource.onopen = () => {
        clearTimeout(connectGuardTimer);
        this.isConnected = true;
        this.log("Local Studio SSE telemetry stream connected.", "info");
        if (this.onStateChange) this.onStateChange({ connected: true, mode: 'studio' });
        if (!resolved) {
          resolved = true;
          resolve(true);
        }
      };

      this.eventSource.onmessage = (evt) => {
        try {
          const raw = JSON.parse(evt.data);
          const normalized = KnexStudioClient.normalizeTelemetry(raw);
          this.latestTelemetry = normalized;
          if (this.onTelemetry) this.onTelemetry(normalized);
        } catch (err) {
          console.warn("[Studio Client] Failed to parse SSE telemetry packet:", err);
        }
      };

      this.eventSource.onerror = (err) => {
        clearTimeout(connectGuardTimer);
        if (!resolved) {
          resolved = true;
          this.disconnect();
          reject(new Error("Failed to connect to Studio telemetry SSE feed."));
        } else {
          this.log("Studio telemetry stream interrupted. Reconnecting...", "warning");
        }
      };
    });
  }

  /**
   * Disconnect the SSE stream
   */
  disconnect() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.isConnected = false;
    this.log("Studio Proxy disconnected.", "warning");
    if (this.onStateChange) this.onStateChange({ connected: false, mode: 'studio' });
  }

  /**
   * Immediate motor halt via local Studio proxy
   */
  async emergencyStop() {
    this.log("Dispatching emergency stop via Studio proxy...", "danger");
    const res = await fetch(`${this.baseUrl}/api/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Emergency stop failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Command motor speeds via local Studio proxy for teleop
   */
  async drive(motorSpeeds) {
    const res = await fetch(`${this.baseUrl}/api/drive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(motorSpeeds)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Drive command failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Compile workspace or source text using Studio compiler (Native Tauri IPC or HTTP fallback)
   */
  async compile({ workspaceXml, sourceText, programName = 'Studio Program', imageArea, imageLength }) {
    const payload = { programName };
    if (workspaceXml) payload.workspaceXml = workspaceXml;
    if (sourceText) payload.sourceText = sourceText;
    if (imageArea) payload.imageArea = imageArea;
    if (imageLength) payload.imageLength = imageLength;

    const bridge = getStudioPlatformBridge();
    const tauriInvoke = bridge && typeof bridge.getTauriInvoke === 'function'
      ? bridge.getTauriInvoke()
      : (typeof window !== 'undefined'
        ? (window.__TAURI__?.core?.invoke || window.__TAURI__?.invoke || window.__TAURI_INTERNALS__?.invoke)
        : null);

    const compileOffline = () => {
      const compiler = (typeof window !== 'undefined') ? window.KnexBytecodeCompiler : null;
      if (!compiler || typeof compiler.compileWorkspace !== 'function') {
        return null;
      }
      let xml = payload?.workspaceXml || '';
      if (!xml && payload?.sourceText) {
        const textProg = (typeof window !== 'undefined') ? window.KnexTextProgramming : null;
        if (!textProg || typeof textProg.parse !== 'function' || typeof textProg.toBlocklyXml !== 'function') {
          throw new Error('Offline compiler cannot parse KinexBasic text: KnexTextProgramming is unavailable.');
        }
        const parsed = textProg.parse(payload.sourceText);
        xml = textProg.toBlocklyXml(parsed);
      }
      if (!xml) {
        throw new Error('Nothing to compile: workspaceXml and sourceText are both empty.');
      }
      return compiler.compileWorkspace(
        xml,
        payload?.programName || 'Blockly Program',
        { slot: payload?.slot ?? 0 }
      );
    };

    const isStandalone = bridge && typeof bridge.isStandalone === 'function'
      ? bridge.isStandalone()
      : Boolean(typeof window !== 'undefined' && (
        window.__TAURI__ ||
        window.__TAURI_INTERNALS__ ||
        (window.location && (
          window.location.protocol === 'tauri:' ||
          window.location.hostname === 'tauri.localhost' ||
          window.location.protocol === 'file:'
        ))
      ));

    const isAndroidWebView = bridge && typeof bridge.isAndroidWebView === 'function'
      ? bridge.isAndroidWebView()
      : ((typeof document !== 'undefined')
        && document.documentElement?.getAttribute('data-env') === 'android-webview');

    if (isStandalone || isAndroidWebView || !this.baseUrl) {
      const offlineResult = compileOffline();
      if (offlineResult) {
        return offlineResult;
      }
    }

    if (typeof tauriInvoke === 'function') {
      try {
        return await tauriInvoke('compile_program', { payload });
      } catch (err) {
        const offlineResult = compileOffline();
        if (offlineResult) {
          return offlineResult;
        }
        const message = (err && typeof err === 'object') ? (err.message || JSON.stringify(err)) : String(err);
        throw new Error(`Compiler error: ${message}`);
      }
    }

    if (isAndroidWebView || !this.baseUrl) {
      throw new Error("Compiler service unreachable: no backend URL configured and native desktop compiler is unavailable.");
    }

    const res = await fetch(`${this.baseUrl}/api/compile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Compile failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Upload compiled package to a controller slot (0-9) via Studio
   */
  async upload(slotOrPayload, packageData) {
    let slot = slotOrPayload;
    let pkg = packageData;
    if (slotOrPayload && typeof slotOrPayload === 'object' && !Array.isArray(slotOrPayload)) {
      slot = slotOrPayload.slot;
      pkg = slotOrPayload.package || slotOrPayload.manifest;
    }
    const res = await fetch(`${this.baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot, package: pkg })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
    }
    return data;
  }

  static encodeUint8Base64(value) {
    if (typeof value === 'string') return value;
    let bytes;
    if (value instanceof Uint8Array) {
      bytes = value;
    } else if (ArrayBuffer.isView(value)) {
      bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value);
    } else {
      return '';
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }
    if (typeof btoa === 'function') {
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    return '';
  }

  static serializePackageManifest(pkg) {
    if (!pkg || typeof pkg !== 'object') return pkg;
    if (typeof pkg.controlProgram === 'string') return pkg;
    const hasBinaryControl = pkg.controlProgram instanceof Uint8Array
      || ArrayBuffer.isView(pkg.controlProgram)
      || pkg.controlProgram instanceof ArrayBuffer;
    if (!hasBinaryControl) return pkg;

    const soundLength = Number(pkg.soundLength || 0);
    const imageLength = Number(pkg.imageLength || 0);
    const manifest = {
      name: pkg.programName || pkg.name || 'Studio Program',
      controlProgram: KnexStudioClient.encodeUint8Base64(pkg.controlProgram),
      controlProgramLength: pkg.controlProgramLength,
      imageLength,
      soundLength,
      soundChecksum: soundLength > 0 ? (pkg.soundChecksum || 0) : 0,
    };
    if (pkg.imageArea && pkg.imageArea.byteLength === 32768) {
      manifest.imageArea = KnexStudioClient.encodeUint8Base64(pkg.imageArea);
    }
    if (soundLength > 0 && pkg.soundArea && pkg.soundArea.byteLength === 131072) {
      manifest.soundArea = KnexStudioClient.encodeUint8Base64(pkg.soundArea);
    }
    if (Array.isArray(pkg.soundDescriptors) && pkg.soundDescriptors.length > 0) {
      manifest.soundDescriptors = pkg.soundDescriptors;
    }
    if (Number.isFinite(Number(pkg.soundSampleRate))) {
      manifest.soundSampleRate = Number(pkg.soundSampleRate);
    }
    return manifest;
  }

  /**
   * Run compiled package or workspace directly on physical brick via Development Slot 255
   */
  async runDev(packageOrSource, options = {}) {
    let payload = {};
    if (typeof packageOrSource === 'string') {
      if (packageOrSource.trim().startsWith('<xml') || packageOrSource.includes('<block')) {
        payload.workspaceXml = packageOrSource;
      } else {
        payload.sourceText = packageOrSource;
      }
    } else if (packageOrSource && (packageOrSource.package || packageOrSource.manifest)) {
      payload.package = KnexStudioClient.serializePackageManifest(packageOrSource.package || packageOrSource.manifest);
    } else if (packageOrSource && packageOrSource.controlProgram) {
      payload.package = KnexStudioClient.serializePackageManifest(packageOrSource);
    } else {
      payload = { ...packageOrSource };
    }
    if (options.singleStep) payload.singleStep = true;
    if (options.forceSoundReload) payload.forceSoundReload = true;
    if (options.name) payload.programName = options.name;

    const res = await fetch(`${this.baseUrl}/api/run-dev`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Remote run failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Ping physical controller via Studio
   */
  async ping(timeoutSec = 1.5) {
    const res = await fetch(`${this.baseUrl}/api/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeout: timeoutSec })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Ping failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Normalize SSE telemetry payload into standard Knex dashboard format
   */
  static normalizeTelemetry(raw) {
    const batteryVoltage = typeof raw.battery === 'number' ? raw.battery : 0.0;
    const isHighPower = !!raw.isHighPower;
    const connected = !!raw.connected;

    // Normalize Motors A, B, C, D
    const detectedList = Array.isArray(raw.motors) ? raw.motors : [];
    const details = raw.motorsDetail || {};
    const motorKeys = ['A', 'B', 'C', 'D'];
    const motors = motorKeys.map((port) => {
      const isPresent = detectedList.includes(port) || (details[port] && details[port].present);
      const det = details[port] || {};
      return {
        port,
        present: !!isPresent,
        speed: typeof det.speed === 'number' ? det.speed : 0,
        appliedPower: typeof det.applied_power === 'number' ? det.applied_power : 0,
        error: false
      };
    });

    // Normalize Sensors 1 to 6 + 7 (onboard sound)
    const rawSensors = raw.sensors || {};
    const sensors = [];
    for (let p = 1; p <= 6; p++) {
      const s = rawSensors[p] || rawSensors[String(p)] || {};
      const typeStr = (s.type || 'none').toLowerCase();
      let sensorId = 0;
      let name = 'No Sensor';
      let isConnected = !!s.connected && typeStr !== 'none';

      if (typeStr.includes('distance') || typeStr.includes('ultrasonic')) {
        sensorId = 1;
        name = 'Ultrasonic distance';
      } else if (typeStr.includes('color') || typeStr.includes('light') || typeStr.includes('colour')) {
        sensorId = 2;
        name = 'Colour / light';
      } else if (typeStr.includes('button')) {
        sensorId = 3;
        name = 'Push button';
      } else if (typeStr.includes('sound')) {
        sensorId = 4;
        name = 'Sound level';
      }

      const val = typeof s.value === 'number' ? s.value : 0;
      const rawVal = typeof s.raw === 'number' ? s.raw : 0;
      let displayVal = s.display || (isConnected ? `${val}` : 'NO SENSOR');

      const sensorObj = {
        port: p,
        id: sensorId,
        detectedId: sensorId,
        reportedId: sensorId,
        connected: isConnected,
        name,
        value: val,
        raw: [rawVal, 0, 0, 0, 0, 0, 0, 0],
        rawBase: rawVal,
        displayVal,
        unit: sensorId === 1 ? 'cm' : '',
        pct: sensorId === 1 ? Math.min(100, Math.round((val / 250) * 100)) : (val > 1 ? Math.min(100, Math.round(val)) : Math.round(val * 100))
      };

      if (sensorId === 1) {
        sensorObj.mm = val * 10;
      } else if (sensorId === 3) {
        sensorObj.pressed = val >= 1 ? 1 : 0;
      }

      sensors.push(sensorObj);
    }

    // Port 7 onboard sound
    sensors.push({
      port: 7,
      id: 4,
      connected: true,
      name: 'Sound level',
      value: 0,
      raw: [26048, 0, 0, 0, 0, 0, 0, 0],
      rawBase: 26048,
      displayVal: '0% SOUND',
      unit: '%',
      pct: 0
    });

    // Normalize Interpreter
    const interpreterStateStr = raw.state || 'Stopped';
    let stateCode = 0;
    if (interpreterStateStr === 'Running') stateCode = 1;
    else if (interpreterStateStr === 'Paused') stateCode = 2;

    const interpreter = {
      state: stateCode,
      stateName: interpreterStateStr,
      programNumber: 0,
      errorCode: raw.errorCode || 0,
      errorParameter: 0,
      errorIndex: 0,
      errorDescription: raw.errorDescription || 'No error',
      readyForUpload: !!raw.readyForUpload,
      stateReceivedAt: Date.now(),
      threadIndices: new Array(16).fill(0),
      variables: []
    };

    return {
      connected,
      batteryVoltage,
      isHighPower,
      motors,
      sensors,
      interpreter,
      warning: raw.warning || null,
      timestamp: raw.timestamp || (Date.now() / 1000)
    };
  }
}

// Global and CommonJS Export
if (typeof window !== 'undefined') {
  window.KnexStudioClient = KnexStudioClient;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = KnexStudioClient;
}
