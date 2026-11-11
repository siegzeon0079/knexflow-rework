'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexSimulatorUi = require('../js/simulator-ui.js');
const MockKnexController = require('../js/mock-controller.js');
const { createMockElement } = require('./helpers/mock-dom.js');

test('KnexSimulatorUi builds synthetic telemetry across ultrasonic, button, optical, and sound ports', () => {
  const mockBrick = new MockKnexController();
  mockBrick.setUltrasonicPort(4);
  mockBrick.setUltrasonicDistance(42.5);
  mockBrick.setButtonState(1, true);
  mockBrick.setButtonState(2, false);

  const virtualArena = {
    motorCount: 2,
    sensors: {
      light1: 512,
      light2: 256,
      lightDiff: 256,
      color: 'red'
    }
  };

  const state = { simulated: false, connected: false };
  const simUi = new KnexSimulatorUi({
    state,
    mockBrick,
    virtualArena,
    elements: {
      simulatorToggle: null,
      simulatorSensorScenario: null,
      simulatorUltrasonicPort: null,
      simulatorUltrasonicDistance: null,
      simulatorUltrasonicMotion: null,
      simulatorButton1: null,
      simulatorButton1Pulse: null,
      simulatorButton2: null,
      membraneKeys: []
    }
  });

  const telemetry = simUi.buildSimulatedTelemetry();
  assert.equal(telemetry.sensors.length, 7);
  assert.equal(telemetry.batteryVoltage, 9.0);
  assert.equal(telemetry.isHighPower, true);

  // Port 1: Button 1 PRESSED
  const p1 = telemetry.sensors.find(s => s.port === 1);
  assert.equal(p1.id, 3);
  assert.equal(p1.pressed, 1);
  assert.equal(p1.displayVal, 'PRESSED');

  // Port 3: Virtual Arena Colour / Light Sensor
  const p3 = telemetry.sensors.find(s => s.port === 3);
  assert.equal(p3.id, 2);
  assert.equal(p3.color.name, 'RED');
  assert.equal(p3.color.hex, '#ef4444');
  assert.equal(p3.light1, 50);

  // Port 4: Ultrasonic Distance (42.5 cm -> 425 mm)
  const p4 = telemetry.sensors.find(s => s.port === 4);
  assert.equal(p4.id, 1);
  assert.equal(p4.mm, 425);
  assert.equal(p4.displayVal, '42.5 cm');

  // Port 7: Onboard Microphone Sound Level
  const p7 = telemetry.sensors.find(s => s.port === 7);
  assert.equal(p7.id, 4);
  assert.equal(p7.value, 12);
});

test('KnexSimulatorUi manages simulator toggle lifecycle, scenarios, and membrane keys', () => {
  const mockBrick = new MockKnexController();
  const state = { simulated: false, connected: false };
  const logs = [];
  const statusChanges = [];
  const scheduled = [];

  const simulatorToggle = createMockElement('input');
  const simulatorSensorScenario = createMockElement('select');
  simulatorSensorScenario.selectedOptions = [{ text: 'Obstacle Ahead' }];
  const simulatorUltrasonicPort = createMockElement('select');
  const simulatorUltrasonicDistance = createMockElement('input');
  const simulatorUltrasonicMotion = createMockElement('input');
  const simulatorButton1 = createMockElement('input');
  const simulatorButton1Pulse = createMockElement('input');
  const simulatorButton2 = createMockElement('input');
  const key1 = createMockElement('button');
  const key2 = createMockElement('button');

  let physicalConnected = true;

  const simUi = new KnexSimulatorUi({
    state,
    mockBrick,
    callbacks: {
      onLog: (type, text) => logs.push({ type, text }),
      onScheduleTelemetry: (data) => scheduled.push(data),
      onConnectionStatusChange: (connected, label) => {
        state.connected = connected;
        statusChanges.push({ connected, label });
      },
      isPhysicalConnected: () => physicalConnected
    },
    elements: {
      simulatorToggle,
      simulatorSensorScenario,
      simulatorUltrasonicPort,
      simulatorUltrasonicDistance,
      simulatorUltrasonicMotion,
      simulatorButton1,
      simulatorButton1Pulse,
      simulatorButton2,
      membraneKeys: [key1, key2]
    }
  });

  // Controls disabled while simulator is off
  assert.equal(simulatorSensorScenario.disabled, true);

  // Attempting to enable simulator while physical device is connected is blocked
  simulatorToggle.checked = true;
  simulatorToggle.dispatchEvent({ type: 'change' });
  assert.equal(state.simulated, false);
  assert.equal(simulatorToggle.checked, false);

  // Disconnect physical and enable simulator
  physicalConnected = false;
  simulatorToggle.checked = true;
  simulatorToggle.dispatchEvent({ type: 'change' });
  assert.equal(state.simulated, true);
  assert.equal(state.connected, true);
  assert.equal(simulatorSensorScenario.disabled, false);
  assert.ok(scheduled.length >= 1);

  // Clicking membrane key 1 toggles simulatorButton1 and updates mockBrick.sensors.btn1
  assert.equal(mockBrick.sensors.btn1, false);
  key1.dispatchEvent({ type: 'click' });
  assert.equal(simulatorButton1.checked, true);
  assert.equal(mockBrick.sensors.btn1, true);

  // Stop simulator cleans up timer and resets state
  simUi.stopSimulator(true);
  assert.equal(state.simulated, false);
  assert.equal(state.connected, false);
  assert.equal(simulatorSensorScenario.disabled, true);
});
