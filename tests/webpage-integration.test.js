'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockElement(tagName = 'div', id = '') {
  const listeners = new Map();
  const classes = new Set();
  const attributes = new Map();
  const children = [];
  const dataset = {};

  const el = {
    tagName: tagName.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    innerHTML: '',
    textContent: '',
    dataset,
    children,
    style: {},
    selectedOptions: [{ text: 'Default demo' }],
    files: [],
    selectionStart: 0,
    selectionEnd: 0,
    scrollTop: 0,
    scrollHeight: 100,
    width: 320,
    height: 120,
    firstChild: null,
    firstElementChild: null,
    lastElementChild: null,
    classList: {
      add: (...names) => names.forEach(n => classes.add(n)),
      remove: (...names) => names.forEach(n => classes.delete(n)),
      toggle: (name, force) => {
        const shouldHave = force !== undefined ? Boolean(force) : !classes.has(name);
        if (shouldHave) classes.add(name);
        else classes.delete(name);
        return shouldHave;
      },
      replace: (oldClass, newClass) => {
        classes.delete(oldClass);
        classes.add(newClass);
      },
      contains: (name) => classes.has(name)
    },
    get className() {
      return Array.from(classes).join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter(f => f !== fn));
    },
    async dispatchEvent(evt) {
      const type = typeof evt === 'string' ? evt : evt.type;
      const eventObj = typeof evt === 'string' ? { type, target: el, preventDefault() {}, stopPropagation() {} } : Object.assign({ target: el, preventDefault() {}, stopPropagation() {} }, evt);
      const handlers = listeners.get(type) || [];
      for (const h of handlers) {
        await h(eventObj);
      }
    },
    async click() {
      await el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} });
    },
    focus() {},
    remove() {},
    append(...nodes) {
      children.push(...nodes);
      el.firstChild = children[0] || null;
    },
    appendChild(node) {
      children.push(node);
      el.firstChild = children[0] || null;
      return node;
    },
    removeChild(node) {
      const idx = children.indexOf(node);
      if (idx >= 0) children.splice(idx, 1);
      el.firstChild = children[0] || null;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      children.push(...nodes);
      el.firstChild = children[0] || null;
    },
    add(option) {
      children.push(option);
    },
    setAttribute(k, v) {
      attributes.set(k, String(v));
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      return attributes.get(k) ?? null;
    },
    removeAttribute(k) {
      attributes.delete(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete dataset[camel];
      }
    },
    querySelector(sel) {
      if (!el._subElements) el._subElements = new Map();
      if (!el._subElements.has(sel)) {
        el._subElements.set(sel, createMockElement('span'));
      }
      return el._subElements.get(sel);
    },
    querySelectorAll(sel) {
      if (sel === '.dir-btn') {
        if (!el._dirBtns) {
          el._dirBtns = ['rev', 'stop', 'fwd', 'coast'].map(dir => {
            const b = createMockElement('button');
            b.setAttribute('data-dir', dir);
            return b;
          });
        }
        return el._dirBtns;
      }
      return [];
    },
    closest() {
      return null;
    },
    contains(node) {
      return node === el || children.includes(node);
    },
    getBoundingClientRect() {
      return { left: 0, right: 260, top: 0, bottom: 200, width: 260, height: 200 };
    },
    cloneNode() {
      return createMockElement(tagName);
    },
    insertAdjacentElement() {},
    getContext() {
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        fillRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fill() {},
        arc() {},
        closePath() {},
        fillText() {},
        strokeRect() {},
        createLinearGradient() {
          return { addColorStop() {} };
        }
      };
    }
  };

  return el;
}

function buildAppDomEnvironment(options = {}) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const elementsById = new Map();
  const idRegex = /\bid="([^"]+)"/g;
  let match;
  while ((match = idRegex.exec(html)) !== null) {
    const id = match[1];
    if (!elementsById.has(id)) {
      const el = createMockElement('div', id);
      if (id === 'transportSelect') el.value = 'hid';
      if (id === 'rotationMotorSelect') el.value = 'A';
      if (id === 'rotationDirectionSelect') el.value = 'fwd';
      if (id === 'rotationCountInput') el.value = '1';
      if (id === 'rotationPowerInput') el.value = '40';
      if (id === 'headerFlashSlotSelect' || id === 'programUploadSlot') el.value = '0';
      if (id === 'powerBandBadge') el.textContent = 'OFFLINE';
      elementsById.set(id, el);
    }
  }

  const motorCards = ['A', 'B', 'C', 'D'].map(m => {
    const card = createMockElement('div');
    card.setAttribute('data-motor', m);
    return card;
  });

  const dockMotorItems = ['A', 'B', 'C', 'D'].map(m => {
    const item = createMockElement('div');
    item.setAttribute('data-motor', m);
    return item;
  });

  const sensorRows = [1, 2, 3, 4, 5, 6, 7].map(p => {
    const row = createMockElement('div');
    row.setAttribute('data-port', String(p));
    return row;
  });

  const sensorSelects = [1, 2, 3, 4, 5, 6].map(p => {
    const sel = createMockElement('select');
    sel.setAttribute('data-port', String(p));
    return sel;
  });

  const kbasExampleButtons = [];
  const kbasRegex = /\bdata-kbas-example="([^"]+)"/g;
  while ((match = kbasRegex.exec(html)) !== null) {
    const btn = createMockElement('button');
    btn.setAttribute('data-kbas-example', match[1]);
    kbasExampleButtons.push(btn);
  }

  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();

  const documentElement = createMockElement('html');
  documentElement.classList.add('dark');
  const body = createMockElement('body');
  body.setAttribute('data-house', 'wis');

  const document = {
    documentElement,
    body,
    getElementById(id) {
      if (!elementsById.has(id)) {
        elementsById.set(id, createMockElement('div', id));
      }
      return elementsById.get(id);
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    querySelector(sel) {
      const dockMotorMatch = sel.match(/\.dock-motor-item\[data-motor="([A-D])"\]/);
      if (dockMotorMatch) return dockMotorItems['ABCD'.indexOf(dockMotorMatch[1])];
      const motorMatch = sel.match(/\.motor-card\[data-motor="([A-D])"\]/);
      if (motorMatch) return motorCards['ABCD'.indexOf(motorMatch[1])];
      const sensorMatch = sel.match(/(?:\.sensor-row|div)\[data-port="([1-7])"\]/);
      if (sensorMatch) return sensorRows[Number(sensorMatch[1]) - 1];
      const selectMatch = sel.match(/\.sensor-assignment-select\[data-port="([1-6])"\]/);
      if (selectMatch) return sensorSelects[Number(selectMatch[1]) - 1];
      return createMockElement('div');
    },
    querySelectorAll(sel) {
      if (sel === '.motor-card') return motorCards;
      if (sel === '.sensor-assignment-select') return sensorSelects;
      if (sel === '[data-kbas-example]') return kbasExampleButtons;
      if (sel === '.synth-preset-pill') return [];
      return [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    async fireDOMContentLoaded() {
      const fns = docListeners.get('DOMContentLoaded') || [];
      for (const fn of fns) {
        await fn();
      }
    }
  };

  const sentReports = [];
  const mockHidDevice = {
    productName: "K'NEX Robotics Control Box",
    vendorId: 0x2A3A,
    productId: 0x03E8,
    opened: false,
    oninputreport: null,
    _listeners: [],
    async open() {
      this.opened = true;
    },
    async close() {
      this.opened = false;
    },
    addEventListener(type, fn) {
      if (type === 'inputreport') this._listeners.push(fn);
    },
    removeEventListener(type, fn) {
      this._listeners = this._listeners.filter(f => f !== fn);
    },
    async sendReport(reportId, data) {
      sentReports.push({ reportId, data: new Uint8Array(data) });
    },
    emitInputReport(bytes) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const evt = { data: view, device: this };
      if (this.oninputreport) this.oninputreport(evt);
    }
  };

  let requestDeviceBehavior = options.requestDeviceBehavior || (async () => [mockHidDevice]);

  const navigator = {
    hid: {
      async requestDevice(opts) {
        return requestDeviceBehavior(opts);
      },
      async getDevices() {
        return [];
      }
    },
    getGamepads: () => []
  };

  const window = {
    document,
    navigator,
    console,
    Date,
    Math,
    Uint8Array,
    DataView,
    ArrayBuffer,
    Blob: typeof Blob !== 'undefined' ? Blob : class {},
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    Event: class Event {
      constructor(type, init = {}) {
        this.type = type;
        this.bubbles = Boolean(init.bubbles);
      }
    },
    Option: function Option(text, value) {
      const opt = createMockElement('option');
      opt.textContent = text;
      opt.value = value;
      return opt;
    },
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    confirm: () => true,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { fn(); return 1; },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const type = typeof evt === 'string' ? evt : evt.type;
      const handlers = winListeners.get(type) || [];
      handlers.forEach(h => h(evt));
    }
  };
  window.window = window;
  window.self = window;

  const context = vm.createContext(Object.assign(window, {
    window,
    self: window,
    document,
    navigator,
    console,
    setTimeout: window.setTimeout,
    clearTimeout: window.clearTimeout,
    setInterval: window.setInterval,
    clearInterval: window.clearInterval,
    requestAnimationFrame: window.requestAnimationFrame,
    Event: window.Event,
    Option: window.Option,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64')
  }));

  const scripts = [
    'js/protocol-knex.js',
    'js/hid-telemetry-decoder.js',
    'js/hid-uploader.js',
    'js/hid-engine.js',
    'js/studio-client.js',
    'js/teleop-controller.js',
    'js/audio-synth.js',
    'js/serial-engine.js',
    'js/mock-controller.js',
    'js/browser-tone.js',
    'js/text-lexer.js',
    'js/text-xml-compiler.js',
    'js/text-runtime.js',
    'js/text-parser-commands.js',
    'js/text-programming.js',
    'js/text-editor-helpers.js',
    'js/program-library-backup.js',
    'js/text-draft-recovery.js',
    'js/controller-diagnostics.js',
    'js/program-package-inspector.js',
    'js/audio-cues.js',
    'js/web-audio-runtime.js',
    'js/sound-audition.js',
    'js/debugger-ui.js',
    'js/telemetry-ui.js',
    'js/direct-control-ui.js',
    'js/firmware-ui.js',
    'js/simulator-ui.js',
    'js/synth-studio-ui.js',
    'js/arena-controller.js',
    'js/app.js'
  ];

  for (const rel of scripts) {
    const code = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    vm.runInContext(code, context, { filename: rel });
  }

  return {
    context,
    window,
    document,
    elementsById,
    sentReports,
    dockMotorItems,
    kbasExampleButtons,
    mockHidDevice,
    setRequestDeviceBehavior(fn) {
      requestDeviceBehavior = fn;
    }
  };
}

test('Webpage DOMContentLoaded initializes cleanly and connects to K\'NEX Control Box over WebHID', async () => {
  const env = buildAppDomEnvironment();

  // 1. Fire DOMContentLoaded — must not throw any ReferenceError or TypeError
  await env.document.fireDOMContentLoaded();

  assert.ok(env.window.knexRobot, 'window.knexRobot must be registered on DOMContentLoaded');
  assert.equal(env.window.knexRobot.isReady(), false);

  // 2. Click CONNECT CONTROLLER (#connectBtn)
  const connectBtn = env.document.getElementById('connectBtn');
  await connectBtn.click();

  assert.equal(env.mockHidDevice.opened, true, 'HID device should be opened');
  assert.equal(env.window.knexRobot.isReady(), true, 'window.knexRobot.isReady() should be true after connecting');
  assert.equal(env.document.getElementById('connectBtnText').textContent, 'DISCONNECT');
  assert.match(env.document.getElementById('comStatusText').innerHTML, /K'NEX/);

  // Handshake sends 4 reports: 'IA', 'AA', 'AC', 'IB 1'
  assert.ok(env.sentReports.length >= 4, 'Should send 4-step handshake packets');
  assert.equal(env.sentReports[0].data[0], 0x49); // 'I'
  assert.equal(env.sentReports[0].data[1], 0x41); // 'A'

  // 3. Emit live Packet 0 (sensor/motor detection) and Packet 2 (battery/power/motor speed) telemetry frames
  const pkt0 = new Uint8Array(64);
  pkt0[0] = 0xFF;
  pkt0[1] = 0x00;
  pkt0[6] = 1;  // Port 5 = Ultrasonic (1)
  pkt0[9] = 16; // Motor A = present (16)
  pkt0[10] = 16; // Motor B = present (16)
  env.mockHidDevice.emitInputReport(pkt0);

  const pkt2 = new Uint8Array(64);
  pkt2[0] = 0xFF;
  pkt2[1] = 0x02;
  pkt2[2] = 40;     // Motor A speed = +40% (forward)
  pkt2[3] = 0xD8;   // Motor B speed = -40% (signed int8 = reverse)
  pkt2[15] = 146;   // 146 / 16.0 = 9.125V
  pkt2[16] = 1;     // High power = true
  env.mockHidDevice.emitInputReport(pkt2);

  assert.match(env.document.getElementById('powerBandBadge').textContent, /HIGH POWER/);
  assert.equal(env.document.getElementById('batteryVoltageVal').textContent, '9.13 V');

  // Verify Live Hardware Dock center-zero bidirectional gauges for Motor A (FWD) and Motor B (REV)
  const motorABar = env.dockMotorItems[0].querySelector('.dock-motor-bar');
  const motorBBar = env.dockMotorItems[1].querySelector('.dock-motor-bar');
  const motorAStatus = env.dockMotorItems[0].querySelector('.dock-motor-status');
  const motorBStatus = env.dockMotorItems[1].querySelector('.dock-motor-status');
  assert.equal(motorABar.style.left, '50%');
  assert.equal(motorABar.style.width, '20%');
  assert.equal(motorAStatus.textContent, 'FWD 40% ►');

  assert.equal(motorBBar.style.left, '30%');
  assert.equal(motorBBar.style.width, '20%');
  assert.equal(motorBStatus.textContent, '◄ REV 40%');

  // 4. Click E-STOP (#eStopBtn) and verify no duplicate emergency-stop execution
  const reportsBeforeStop = env.sentReports.length;
  await env.document.getElementById('eStopBtn').click();
  const stopReports = env.sentReports.slice(reportsBeforeStop);
  // 4 motors stopped + emergencyStop (CP_Stop + 4 motor stops) = 9 reports (not 18)
  assert.equal(stopReports.length, 9, 'E-Stop should run once, not twice');
});

test('Cancelling WebHID device picker keeps transportMode on hid so user can retry connecting', async () => {
  let attempts = 0;
  const env = buildAppDomEnvironment();
  env.setRequestDeviceBehavior(async () => {
    attempts++;
    if (attempts === 1) return []; // User cancelled picker on 1st click
    return [env.mockHidDevice];    // User selected device on 2nd click
  });

  await env.document.fireDOMContentLoaded();
  const connectBtn = env.document.getElementById('connectBtn');
  const transportSelect = env.document.getElementById('transportSelect');

  // First click: user cancels WebHID picker
  await connectBtn.click();
  assert.equal(env.window.knexRobot.isReady(), false);
  assert.equal(transportSelect.value, 'hid', 'transportSelect must remain on hid after picker cancel');

  // Second click: opens WebHID picker again and succeeds
  await connectBtn.click();
  assert.equal(attempts, 2);
  assert.equal(env.window.knexRobot.isReady(), true);
  assert.equal(env.document.getElementById('connectBtnText').textContent, 'DISCONNECT');
});

test('Non-blocking live browser execution operates rotations, navigation, and LCD without freezing', async () => {
  const env = buildAppDomEnvironment();
  await env.document.fireDOMContentLoaded();

  // Connect mock HID device
  const connectBtn = env.document.getElementById('connectBtn');
  await connectBtn.click();

  const robot = env.window.knexRobot;
  assert.ok(robot.isReady(), 'Robot should be ready after connecting');

  // Test LCD display and clear
  await robot.displayText(0, 'Target: {x}', { x: 50 });
  await robot.displayText(1, 'Speed: {spd}%', { spd: 40 });
  await robot.clearDisplay();

  // Test single-motor rotation
  await robot.rotateMotor('A', 'fwd', 0.25, 60);

  // Test dual-motor pair rotation
  await robot.rotateMotorPair('A', 'fwd', 40, 'B', 'fwd', 40, 0.25);

  // Test waypoint navigation
  await robot.navigateToWaypoint(50, 30, 40);

  // Test E-STOP abort signal during rotation
  const controller = new AbortController();
  controller.abort(); // already aborted
  await assert.rejects(
    async () => {
      await robot.rotateMotor('A', 'fwd', 2.0, 50, controller.signal);
    },
    /Program stopped/
  );
});

test('Resource profiler gauge, step-by-step trace highlighting, and USB Tethered RPC mode operate cleanly', async () => {
  const env = buildAppDomEnvironment();
  await env.document.fireDOMContentLoaded();
  const robot = env.window.knexRobot;

  // 1. Update resource profile gauge bar (#resourceProfileBar pills)
  robot.updateResourceProfile({
    registersUsed: 15,
    registersMax: 16,
    threadsUsed: 3,
    threadsMax: 16,
    bytecodeBytes: 512,
    bytecodeMax: 16384,
    soundBytesUsed: 4096,
    soundBytesMax: 131072,
    warnings: ['High register pressure: 15/16 float registers in use.']
  });

  assert.equal(env.document.getElementById('resourceRamPill').textContent, 'RAM: 15/16');
  assert.equal(env.document.getElementById('resourceThreadsPill').textContent, 'Threads: 3/16');
  assert.match(env.document.getElementById('resourceFlashPill').textContent, /Flash: 512\/16384 B/);
  assert.equal(env.document.getElementById('resourceAudioPill').textContent, 'Audio: 4.0/128.0 KB');
  assert.match(env.document.getElementById('resourceProfileWarning').textContent, /High register pressure/);

  // 2. Step-by-step execution trace highlighting on gutter & workspace
  const gutter = env.document.getElementById('textCodeGutter');
  const line1 = createMockElement('div');
  line1.setAttribute('data-line', '1');
  const line2 = createMockElement('div');
  line2.setAttribute('data-line', '2');
  gutter.replaceChildren(line1, line2);

  let highlightedBlock = null;
  env.window.__knexWorkspace = {
    highlightBlock(id) {
      highlightedBlock = id;
    }
  };

  await robot.traceStep({ blockId: 'block_step_2', line: 2 });
  assert.equal(highlightedBlock, 'block_step_2');
  assert.equal(line1.classList.contains('active-exec-line'), false);
  assert.equal(line2.classList.contains('active-exec-line'), true);
  assert.equal(robot.lastTraceStep.line, 2);

  robot.clearTrace();
  assert.equal(highlightedBlock, null);
  assert.equal(line2.classList.contains('active-exec-line'), false);

  // 3. USB Tethered RPC Mode toggle
  assert.equal(robot.isTetheredMode(), false);
  robot.setTetheredMode(true);
  assert.equal(robot.isTetheredMode(), true);
  assert.equal(env.document.getElementById('tetheredModeToggle').checked, true);
});

test('webpage integration: ESP32 wireless bridge UI controls are present and wired', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const token of [
    'value="esp32-ble"',
    'value="esp32-ws"',
    'value="esp32-serial"',
    'id="esp32WsUrlInput"',
    'id="esp32BleConnectBtn"',
    'id="esp32WsConnectBtn"',
    'id="esp32SerialConnectBtn"',
    'id="esp32WifiSsidInput"',
    'id="esp32WifiPassInput"',
    'id="esp32WifiApplyBtn"',
  ]) {
    assert.ok(html.includes(token), `index.html missing ${token}`);
  }

  const env = buildAppDomEnvironment();
  await env.document.fireDOMContentLoaded();

  const bleCalls = [];
  const wsCalls = [];
  const serialCalls = [];
  const wifiCalls = [];

  env.window.KnexEsp32Client = class MockKnexEsp32Client {
    constructor() {
      this.isConnected = false;
      this.onLog = null;
      this.onStateChange = null;
    }
    async connectBle() {
      bleCalls.push(true);
      this.isConnected = true;
    }
    async connectWebSocket(url) {
      wsCalls.push(url);
      this.isConnected = true;
    }
    async connectSerial() {
      serialCalls.push(true);
      this.isConnected = true;
    }
    async configureWifi(ssid, pass) {
      wifiCalls.push({ ssid, pass });
      return { ok: true, ip: '192.168.1.99' };
    }
    async disconnect() {
      this.isConnected = false;
    }
    asHidDevice() {
      return Object.assign({}, env.mockHidDevice, { _esp32Client: this });
    }
  };

  const offloadToggle = env.document.getElementById('esp32AudioOffloadToggle');
  const offloadHint = env.document.getElementById('esp32AudioOffloadHint');
  assert.ok(offloadToggle, 'Expected #esp32AudioOffloadToggle in Serial & Protocol Settings');
  assert.equal(offloadToggle.disabled, true);
  assert.equal(offloadToggle.checked, false);

  // Direct wired WebHID keeps ESP32 audio offload disabled/greyed out
  await env.document.getElementById('connectBtn').click();
  assert.equal(offloadToggle.disabled, true);
  assert.equal(offloadToggle.checked, false);
  assert.match(offloadHint.textContent, /direct WebHID/i);
  await env.document.getElementById('connectBtn').click(); // disconnect wired WebHID

  env.document.getElementById('esp32WsUrlInput').value = 'ws://192.168.4.1:81';
  await env.document.getElementById('esp32WsConnectBtn').click();
  assert.equal(env.document.getElementById('transportSelect').value, 'esp32-ws');
  assert.deepEqual(wsCalls, ['ws://192.168.4.1:81']);
  assert.equal(offloadToggle.disabled, false);
  assert.equal(offloadToggle.checked, true);
  assert.match(offloadHint.textContent, /Active/i);

  // Toggling off pauses offload while staying enabled for user control
  offloadToggle.checked = false;
  offloadToggle.dispatchEvent(new env.window.Event('change'));
  assert.match(offloadHint.textContent, /paused/i);
  offloadToggle.checked = true;
  offloadToggle.dispatchEvent(new env.window.Event('change'));
  assert.match(offloadHint.textContent, /Active/i);

  await env.document.getElementById('esp32BleConnectBtn').click();
  assert.equal(env.document.getElementById('transportSelect').value, 'esp32-ble');
  assert.equal(bleCalls.length, 1);

  await env.document.getElementById('esp32SerialConnectBtn').click();
  assert.equal(env.document.getElementById('transportSelect').value, 'esp32-serial');
  assert.equal(serialCalls.length, 1);

  env.document.getElementById('esp32WifiSsidInput').value = 'ClassroomWiFi';
  env.document.getElementById('esp32WifiPassInput').value = 'robotics2026';
  await env.document.getElementById('esp32WifiApplyBtn').click();
  assert.deepEqual(wifiCalls, [{ ssid: 'ClassroomWiFi', pass: 'robotics2026' }]);
  assert.equal(env.document.getElementById('esp32WsUrlInput').value, 'ws://192.168.1.99:81');
});

test('webpage integration: 1-click runnable KinexBasic examples exist, load into Studio UI, and compile cleanly', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const detailsMatch = html.match(/<details[^>]*class="[^"]*text-language-reference[^"]*"[^>]*>([\s\S]*?)<\/details>/i);
  assert.ok(detailsMatch, 'index.html should contain <details class="text-language-reference">');
  const detailsHtml = detailsMatch[1];

  const expectedIds = [
    'obstacle-nav',
    'event-threads',
    'eyes-audio',
    'state-switch',
    'diff-line-tare',
    'button-basics',
    'ultrasonic-basics',
    'color-light-basics',
    'motors-basics',
    'leds-lcd-basics',
    'sound-basics'
  ];
  for (const id of expectedIds) {
    assert.ok(
      detailsHtml.includes(`data-kbas-example="${id}"`),
      `<details class="text-language-reference"> missing button for data-kbas-example="${id}"`
    );
  }

  const KnexBytecodeCompiler = require('../js/bytecode-compiler.js');
  const env = buildAppDomEnvironment();

  const mockWorkspace = {
    getTopBlocks: () => [],
    getAllBlocks: () => [],
    clear: () => {},
    addChangeListener: () => {}
  };
  const mockBlockly = {
    Blocks: {},
    FieldDropdown: function () {},
    FieldTextInput: function () {},
    FieldNumber: function () {},
    Workspace: function () {
      this.dispose = () => {};
      this.getTopBlocks = () => [];
    },
    svgResize: () => {},
    JavaScript: {
      ORDER_NONE: 99,
      ORDER_ATOMIC: 0,
      forBlock: {},
      valueToCode: () => '',
      statementToCode: () => '',
      workspaceToCode: () => ''
    },
    inject: () => mockWorkspace,
    Xml: {
      domToWorkspace: () => {},
      workspaceToDom: () => createMockElement('xml'),
      domToText: () => '<xml></xml>'
    },
    utils: {
      xml: {
        textToDom: () => createMockElement('xml')
      }
    }
  };

  env.context.Blockly = mockBlockly;
  env.window.Blockly = mockBlockly;

  const extraScripts = [
    'js/text-formatter.js',
    'js/text-editor-ui.js',
    'js/program-repository.js',
    'js/blocks.js',
    'js/generators.js',
    'js/sfc-model.js',
    'js/sfc-view.js',
    'js/programming.js'
  ];
  for (const rel of extraScripts) {
    const code = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    vm.runInContext(code, env.context, { filename: rel });
  }

  await env.document.fireDOMContentLoaded();

  const examples = env.window.BUILTIN_KBAS_EXAMPLES;
  assert.ok(examples, 'window.BUILTIN_KBAS_EXAMPLES should be registered by js/programming.js');
  assert.deepEqual(Object.keys(examples), expectedIds);
  assert.ok(env.window.__knexSoundAudition, 'window.__knexSoundAudition should be registered by js/programming.js');
  assert.ok(html.includes('id="auditionLineBtn"'), 'index.html should include #auditionLineBtn');

  for (const id of expectedIds) {
    const ex = examples[id];
    assert.ok(ex.name && ex.title && ex.code, `Example ${id} must define name, title, and code`);

    // Verify clean parsing, linting, XML compilation, and native offline bytecode compilation
    const xml = env.window.KnexTextProgramming.compileToXml(ex.code);
    assert.ok(xml.includes('<block type="knex_start"'), `Example ${id} should compile to Blockly XML`);
    const lints = env.window.KnexTextFormatter.lintKinexBasic(ex.code);
    assert.equal(lints.length, 0, `Example ${id} should produce zero lint diagnostics: ${JSON.stringify(lints)}`);
    const compiled = KnexBytecodeCompiler.compileWorkspace(xml, { programName: ex.name });
    assert.ok(compiled.controlProgramLength > 0, `Example ${id} should compile to native bytecode`);

    // Switch to blocks mode first, then click the example button to verify automatic switch back to text mode
    await env.document.getElementById('blocksModeBtn').click();
    assert.equal(env.document.getElementById('textEditorPanel').classList.contains('hidden'), true);

    const btn = env.kbasExampleButtons.find(b => b.getAttribute('data-kbas-example') === id);
    assert.ok(btn, `Mock DOM should include [data-kbas-example="${id}"] button`);
    await btn.click();

    assert.equal(env.document.getElementById('textEditorPanel').classList.contains('hidden'), false);
    assert.equal(env.document.getElementById('textProgramEditor').value, ex.code);
    assert.equal(env.document.getElementById('programNameInput').value, ex.name);
    assert.match(env.document.getElementById('programStatus').textContent, new RegExp(ex.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.ok(env.document.getElementById('textCodeGutter').innerHTML.includes('gutter-line'));
    assert.ok(env.document.getElementById('textCodeHighlightInner').innerHTML.length > 0);
  }
});

test('Material Design 3 and WIS Casas de Valores markup and CSS tokens are present', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'custom.css'), 'utf8');

  assert.match(html, /<body[^>]*\bdata-house="blue"/);
  assert.match(html, /css\/custom\.css\?v=20261122c/);
  assert.match(html, /\bid="themeModeBtn"/);
  assert.equal(html.includes('id="houseSelectorBar"'), false, 'index.html should not render unneeded houseSelectorBar');

  assert.ok(css.includes('--md-sys-color-surface-container'), 'css/custom.css should define M3 surface container tokens');
  assert.ok(css.includes('--wis-royal-blue'), 'css/custom.css should define WIS Royal Blue token');
  assert.ok(css.includes('.m3-panel-red'), 'css/custom.css should define .m3-panel-red');
  assert.ok(css.includes('.m3-panel-gold'), 'css/custom.css should define .m3-panel-gold');
  assert.ok(css.includes('.m3-panel-green'), 'css/custom.css should define .m3-panel-green');
  assert.ok(css.includes('.m3-panel-blue'), 'css/custom.css should define .m3-panel-blue');
  assert.ok(css.includes('html[data-theme="light"]'), 'css/custom.css should define light theme overrides');
  for (const house of ['wis', 'red', 'green', 'blue', 'yellow']) {
    assert.ok(css.includes(`body[data-house="${house}"]`), `css/custom.css should define body[data-house="${house}"]`);
  }
});

test('Theme toggle button updates DOM state and persists in localStorage', async () => {
  const env = buildAppDomEnvironment();
  await env.document.fireDOMContentLoaded();

  const themeBtn = env.document.getElementById('themeModeBtn');
  assert.equal(env.document.documentElement.getAttribute('data-theme'), null);
  assert.equal(env.document.documentElement.classList.contains('dark'), true);
  assert.equal(themeBtn.textContent, 'Light Theme');
  assert.equal(env.document.body.dataset.house, 'blue');

  // Toggle to light theme
  await themeBtn.click();
  assert.equal(env.document.documentElement.getAttribute('data-theme'), 'light');
  assert.equal(env.document.documentElement.classList.contains('dark'), false);
  assert.equal(themeBtn.textContent, 'Dark Theme');
  assert.equal(env.window.localStorage.getItem('knexflow.theme'), 'light');

  // Toggle back to dark theme
  await themeBtn.click();
  assert.equal(env.document.documentElement.getAttribute('data-theme'), null);
  assert.equal(env.document.documentElement.classList.contains('dark'), true);
  assert.equal(themeBtn.textContent, 'Light Theme');
  assert.equal(env.window.localStorage.getItem('knexflow.theme'), 'dark');
});

test('Blockly workspace configures local offline media sprites and vendor assets exist', () => {
  const programmingJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'programming.js'), 'utf8');
  assert.match(programmingJs, /media:\s*'vendor\/blockly\/media\/'/);

  const rootDir = path.join(__dirname, '..');
  for (const rel of [
    'vendor/blockly/media/sprites.png',
    'vendor/blockly/media/sprites.svg',
    'python/knexflow_library/web/vendor/blockly/media/sprites.png',
    'python/knexflow_library/web/vendor/blockly/media/sprites.svg',
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), true, `Missing bundled Blockly media asset: ${rel}`);
  }
});

test('powerWarningBanner is hidden by default and only shown when live connected hardware has < 6.5V rail voltage', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /<div id="powerWarningBanner"[^>]*\bhidden\b/);

  const KnexTelemetryUi = require('../js/telemetry-ui.js');
  const env = buildAppDomEnvironment();
  const banner = env.document.getElementById('powerWarningBanner');
  banner.classList.add('hidden');
  await env.document.fireDOMContentLoaded();

  const origDoc = global.document;
  global.document = env.document;
  try {
    const ui = new KnexTelemetryUi({});
    // Before live connection (e.g. disconnected telemetry), stays hidden
    ui.scheduleTelemetryRender({ connected: false, batteryVoltage: 0, isHighPower: false }, false);
    ui.renderTelemetry({ connected: false, batteryVoltage: 0, isHighPower: false });
    assert.equal(banner.classList.contains('hidden'), true);

    // Live hardware telemetry with 0V motor rail -> shows warning banner
    ui.scheduleTelemetryRender({ connected: true, batteryVoltage: 0, isHighPower: false }, true);
    ui.renderTelemetry({ connected: true, batteryVoltage: 0, isHighPower: false });
    assert.equal(banner.classList.contains('hidden'), false);

    // Clicking DISMISS hides it and remembers data-dismissed="1" across subsequent low-voltage packets
    await env.document.getElementById('dismissPowerBanner').click();
    assert.equal(banner.classList.contains('hidden'), true);
    assert.equal(banner.getAttribute('data-dismissed'), '1');
    ui.renderTelemetry({ connected: true, batteryVoltage: 4.5, isHighPower: false });
    assert.equal(banner.classList.contains('hidden'), true);

    // High power (>= 6.5V) keeps it hidden even without dismissal
    banner.removeAttribute('data-dismissed');
    ui.renderTelemetry({ connected: true, batteryVoltage: 8.4, isHighPower: true });
    assert.equal(banner.classList.contains('hidden'), true);
  } finally {
    global.document = origDoc;
  }
});

