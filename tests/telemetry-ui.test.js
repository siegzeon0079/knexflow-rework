'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTelemetryUi = require('../js/telemetry-ui.js');

test('KnexTelemetryUi instantiation and oscilloscope buffer', () => {
  const dummyCanvas = {
    width: 320,
    height: 120,
    getContext: () => ({
      fillRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      fill: () => {},
      arc: () => {},
      closePath: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} })
    })
  };

  const dummyScopeVal = { textContent: '' };
  const dummyFps = { textContent: '' };
  const dummyVolt = { textContent: '' };
  const dummyBand = { textContent: '', className: '' };

  const telemetryUi = new KnexTelemetryUi({
    canvas: dummyCanvas,
    elements: {
      batteryVoltageVal: dummyVolt,
      powerBandBadge: dummyBand,
      fpsCounter: dummyFps,
      scopeCurrentValEl: dummyScopeVal
    }
  });

  assert.ok(telemetryUi);
  assert.equal(telemetryUi.scopeBuffer.length, 100);

  // Render an oscilloscope point
  telemetryUi.renderOscilloscope(42.5);
  assert.equal(dummyScopeVal.textContent, '42.5 cm');
  assert.equal(telemetryUi.scopeBuffer[telemetryUi.scopeBuffer.length - 1], 42.5);

  // Render high power telemetry
  telemetryUi.renderTelemetry({
    batteryVoltage: 9.15,
    isHighPower: true,
    motors: [],
    sensors: []
  });

  assert.equal(dummyVolt.textContent, '9.15 V');
  assert.match(dummyBand.textContent, /HIGH POWER/);

  // Render low power telemetry
  telemetryUi.renderTelemetry({
    batteryVoltage: 4.85,
    isHighPower: false,
    motors: [],
    sensors: []
  });
  assert.equal(dummyVolt.textContent, '4.85 V');
  assert.match(dummyBand.textContent, /LOW POWER/);
});

test('KnexTelemetryUi updates live dock motor bars and badges for all motors A..D', () => {
  const motorItems = {};
  ['A', 'B', 'C', 'D'].forEach((port) => {
    const status = { textContent: '', className: '' };
    const classes = new Set();
    const bar = {
      style: { left: '', width: '', backgroundColor: '' },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      }
    };
    motorItems[port] = {
      querySelector: (sel) => {
        if (sel === '.dock-motor-status') return status;
        if (sel === '.dock-motor-bar') return bar;
        return null;
      },
      status,
      bar
    };
  });

  const origDocument = global.document;
  global.document = {
    getElementById: () => null,
    querySelector: (sel) => {
      const match = sel.match(/\.dock-motor-item\[data-motor="([A-D])"\]/);
      if (match) return motorItems[match[1]];
      return null;
    }
  };

  try {
    const telemetryUi = new KnexTelemetryUi();

    telemetryUi.renderTelemetry({
      motors: [
        { port: 'A', present: true, speed: 40, dir: 'fwd' },
        { port: 'B', present: true, speed: 40, dir: 'fwd' },
        { port: 'C', present: false, speed: 0 },
        { port: 'D', present: true, speed: -60 }
      ],
      sensors: []
    });

    // Motor A: 40% forward (center-zero expands from 50% to right by 20%)
    assert.equal(motorItems.A.status.textContent, 'FWD 40% ►');
    assert.equal(motorItems.A.bar.style.left, '50%');
    assert.equal(motorItems.A.bar.style.width, '20%');
    assert.equal(motorItems.A.bar.style.backgroundColor, '#f97316');
    assert.match(motorItems.A.status.className, /bg-orange-950/);

    // Motor B: 40% forward (amber color + center-zero expands to right)
    assert.equal(motorItems.B.status.textContent, 'FWD 40% ►');
    assert.equal(motorItems.B.bar.style.left, '50%');
    assert.equal(motorItems.B.bar.style.width, '20%');
    assert.equal(motorItems.B.bar.style.backgroundColor, '#f59e0b');
    assert.match(motorItems.B.status.className, /bg-amber-950/);

    // Motor C: disconnected (centered at 50% with 0% width)
    assert.equal(motorItems.C.status.textContent, 'DISC');
    assert.equal(motorItems.C.bar.style.left, '50%');
    assert.equal(motorItems.C.bar.style.width, '0%');

    // Motor D: 60% reverse (negative speed center-zero expands from 50% to left by 30%: left = 20%, width = 30%)
    assert.equal(motorItems.D.status.textContent, '◄ REV 60%');
    assert.equal(motorItems.D.bar.style.left, '20%');
    assert.equal(motorItems.D.bar.style.width, '30%');
    assert.equal(motorItems.D.bar.style.backgroundColor, '#06b6d4');
    assert.equal(motorItems.D.bar.classList.contains('is-reverse'), true);
    assert.match(motorItems.D.status.className, /bg-cyan-950/);
  } finally {
    global.document = origDocument;
  }
});

test('KnexTelemetryUi caches DOM elements to eliminate 50 Hz selector thrashing', () => {
  let queryCount = 0;
  let getElemCount = 0;

  const createMockNode = () => ({
    querySelector: () => createMockNode(),
    textContent: '',
    className: '',
    style: {},
    dataset: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    }
  });

  const mockItem = createMockNode();

  const origDoc = global.document;
  global.document = {
    getElementById: (id) => {
      getElemCount++;
      return mockItem;
    },
    querySelector: (sel) => {
      queryCount++;
      return mockItem;
    }
  };

  try {
    const ui = new KnexTelemetryUi();
    const packet = {
      batteryVoltage: 9.2,
      motors: [{ port: 'A', present: true, speed: 50 }],
      sensors: [{ port: 1, id: 1, connected: true, value: 25 }]
    };

    // First render should populate cache
    ui.renderTelemetry(packet);
    const queriesAfterFirst = queryCount;
    const getElemAfterFirst = getElemCount;
    assert.ok(queriesAfterFirst > 0);

    // Second render should use cached nodes, without redundant document queries
    ui.renderTelemetry(packet);
    assert.equal(queryCount, queriesAfterFirst, 'Second render should hit cache and not re-query document');
    assert.equal(getElemCount, getElemAfterFirst, 'Second render should hit cache and not re-call getElementById');

    // clearDomCache should invalidate
    ui.clearDomCache();
    ui.renderTelemetry(packet);
    assert.ok(queryCount > queriesAfterFirst, 'After cache clear, document should be queried again');
  } finally {
    global.document = origDoc;
  }
});

test('KnexTelemetryUi skips redundant LCD, flatline oscilloscope, and hidden panel GPU redraws', () => {
  const fs = require('node:fs');
  const path = require('node:path');

  let mainScopeDraws = 0;
  let lcdDraws = 0;
  let lcdShadowBlurs = 0;

  const mainCanvas = {
    width: 460,
    height: 85,
    getContext: () => ({
      fillRect: () => { mainScopeDraws++; },
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {},
      fill: () => {},
      arc: () => {},
      closePath: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} })
    })
  };

  const lcdCanvas = {
    width: 512,
    height: 256,
    getContext: () => ({
      set shadowBlur(v) {
        if (v > 0) lcdShadowBlurs++;
      },
      fillRect: () => { lcdDraws++; },
      strokeRect: () => {},
      fillText: () => {}
    })
  };

  const directPanelClasses = new Set();
  const directPanel = {
    isConnected: true,
    classList: { contains: (c) => directPanelClasses.has(c) }
  };

  const origDoc = global.document;
  global.document = {
    hidden: false,
    getElementById: (id) => (id === 'directControlPanel' ? directPanel : null),
    querySelector: () => null
  };

  try {
    const ui = new KnexTelemetryUi({
      canvas: mainCanvas,
      virtualLcdCanvas: lcdCanvas
    });

    const lcdAfterInit = lcdDraws;
    assert.equal(lcdAfterInit, 1);
    assert.equal(lcdShadowBlurs, 0, 'Virtual LCD must not invoke GPU shadowBlur shaders');

    // Identical LCD telemetry should skip redundant canvas repaint
    ui.renderVirtualLcd({ batteryVoltage: 9.0, interpreterState: 'STOPPED', motors: [] });
    assert.equal(lcdDraws, lcdAfterInit + 1);
    ui.renderVirtualLcd({ batteryVoltage: 9.0, interpreterState: 'STOPPED', motors: [] });
    ui.renderVirtualLcd({ batteryVoltage: 9.0, interpreterState: 'STOPPED', motors: [] });
    assert.equal(lcdDraws, lcdAfterInit + 1, 'Unchanged LCD lines must not trigger GPU canvas repaints');

    // Changing LCD content triggers immediate repaint
    ui.renderVirtualLcd({ batteryVoltage: 8.4, interpreterState: 'RUNNING', motors: [] });
    assert.equal(lcdDraws, lcdAfterInit + 2);

    // Fill oscilloscope with 100 flat samples of 0 -> once flat, subsequent 0s skip redraws
    for (let i = 0; i < 105; i++) {
      ui.renderOscilloscope(0);
    }
    const drawsWhenFlat = mainScopeDraws;
    ui.renderOscilloscope(0);
    ui.renderOscilloscope(0);
    assert.equal(mainScopeDraws, drawsWhenFlat, 'Flatline oscilloscope must skip redundant 50 Hz GPU redraws');

    // New distance sample immediately wakes oscilloscope canvas drawing
    ui.renderOscilloscope(48.2);
    assert.equal(mainScopeDraws, drawsWhenFlat + 1);

    // Hiding directControlPanel gates main oscilloscope canvas drawing while keeping buffer updated
    directPanelClasses.add('hidden');
    ui.renderOscilloscope(62.5);
    assert.equal(mainScopeDraws, drawsWhenFlat + 1, 'Hidden directControlPanel must skip main scope GPU draw');
    assert.equal(ui.scopeBuffer[ui.scopeBuffer.length - 1], 62.5);

    // Switching back to Direct Control tab (invalidateCanvases) immediately repaints
    directPanelClasses.delete('hidden');
    ui.invalidateCanvases();
    assert.equal(mainScopeDraws, drawsWhenFlat + 2);
  } finally {
    global.document = origDoc;
  }

  // Verify index.html & custom.css are free of continuous idle GPU 3D blur/keyframe triggers
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'custom.css'), 'utf8');
  assert.equal(html.includes('backdrop-blur'), false, 'Sticky header/modals must not use continuous backdrop-blur');
  assert.equal(html.includes('animate-bounce'), false, 'Header E-STOP must not run infinite animate-bounce');
  assert.equal(html.includes('animate-ping'), false, 'Header/Dock beacons must not run infinite animate-ping');
  assert.equal(css.includes('sfc-token-pulse'), false, 'SFC token badge must not run infinite box-shadow pulse');
});

test('KnexTelemetryUi updates essential battery and motor power warning when voltage is low', () => {
  const origDoc = global.document;
  const mockElements = new Map();
  const getMock = (id) => {
    if (!mockElements.has(id)) {
      mockElements.set(id, {
        textContent: '',
        classList: {
          classes: new Set(['hidden']),
          contains(c) { return this.classes.has(c); },
          toggle(c, force) {
            if (force !== undefined) {
              if (force) this.classes.add(c);
              else this.classes.delete(c);
            } else {
              if (this.classes.has(c)) this.classes.delete(c);
              else this.classes.add(c);
            }
          }
        }
      });
    }
    return mockElements.get(id);
  };

  global.document = {
    getElementById: (id) => getMock(id),
    querySelector: () => null
  };

  try {
    const ui = new KnexTelemetryUi();
    
    // Normal 9V power -> warning pill hidden
    ui.renderTelemetry({ batteryVoltage: 9.2 });
    assert.equal(getMock('dockEssentialBatteryVal').textContent, '9.2V');
    assert.equal(getMock('dockMotorPowerWarning').classList.contains('hidden'), true);

    // Low voltage (< 6.5V) -> warning pill visible (hidden class removed)
    ui.renderTelemetry({ batteryVoltage: 5.1 });
    assert.equal(getMock('dockEssentialBatteryVal').textContent, '5.1V');
    assert.equal(getMock('dockMotorPowerWarning').classList.contains('hidden'), false);
  } finally {
    global.document = origDoc;
  }
});

test('KnexTelemetryUi syncScopeCanvasDpi scales oscilloscope canvases for Retina (dpr=2) and High-DPI (dpr=1.5)', () => {
  const createCtx = () => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    arc() {},
    createLinearGradient: () => ({ addColorStop() {} })
  });

  const mainCanvas = {
    width: 300,
    height: 120,
    getContext: () => createCtx(),
    getBoundingClientRect: () => ({ width: 300, height: 120 })
  };
  const dockMiniCanvas = {
    width: 160,
    height: 40,
    getContext: () => createCtx(),
    getBoundingClientRect: () => ({ width: 160, height: 40 })
  };

  const origDoc = global.document;
  const origWindow = global.window;
  global.document = {
    getElementById: () => null,
    querySelector: () => null
  };

  try {
    const ui = new KnexTelemetryUi({ canvas: mainCanvas, dockMiniCanvas });

    // macOS Retina (dpr = 2)
    assert.equal(ui.syncScopeCanvasDpi(mainCanvas, 2), true);
    assert.equal(mainCanvas.width, 600);
    assert.equal(mainCanvas.height, 240);

    // Windows High-DPI (dpr = 1.5)
    assert.equal(ui.syncScopeCanvasDpi(mainCanvas, 1.5), true);
    assert.equal(mainCanvas.width, 450);
    assert.equal(mainCanvas.height, 180);

    // Automatic window.devicePixelRatio sync on renderOscilloscope()
    global.window = { devicePixelRatio: 2 };
    ui._scopeSizeDirty = true;
    ui._dockScopeSizeDirty = true;
    ui.renderOscilloscope(42);
    assert.equal(mainCanvas.width, 600);
    assert.equal(mainCanvas.height, 240);
    assert.equal(dockMiniCanvas.width, 320);
    assert.equal(dockMiniCanvas.height, 80);
    assert.equal(ui._scopeSizeDirty, false);
    assert.equal(ui._dockScopeSizeDirty, false);
  } finally {
    global.document = origDoc;
    global.window = origWindow;
  }
});




