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



