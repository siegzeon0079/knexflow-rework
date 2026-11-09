'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'mock-controller.js'), 'utf8');
const context = { window: {}, console };
vm.runInNewContext(source, context);
const MockKnexController = context.window.MockKnexController;

test('simulator exposes button inputs as typed 0/1 values on ports 1 and 2', () => {
  const controller = new MockKnexController();

  assert.equal(controller.buttonValue(1), 0);
  assert.equal(controller.buttonValue(2), 0);

  controller.sensors.btn1 = true;
  assert.equal(controller.buttonValue(1), 1);
  assert.equal(controller.buttonValue(2), 0);

  controller.sensors.btn2 = true;
  assert.equal(controller.buttonValue(1), 1);
  assert.equal(controller.buttonValue(2), 1);
  controller.sensors.btn1 = false;
  assert.equal(controller.buttonValue(1), 0);
});

test('simulator button input rejects ports without a modeled button', () => {
  const controller = new MockKnexController();

  for (const port of [0, 3, 6, 1.5, '1']) {
    assert.throws(() => controller.buttonValue(port), /ports 1 and 2 only/);
  }
});

test('simulator distance sensor can be routed or disconnected without hardware', () => {
  const controller = new MockKnexController();

  const defaultSensor = controller.ultrasonicSensor(5);
  assert.equal(defaultSensor.connected, true);
  assert.equal(defaultSensor.id, 1);
  assert.equal(defaultSensor.name, 'Ultrasonic Distance');
  assert.equal(defaultSensor.mm, 350);
  assert.equal(controller.ultrasonicSensor(4), null);

  controller.setUltrasonicPort(2);
  assert.equal(controller.ultrasonicSensor(5), null);
  assert.equal(controller.ultrasonicSensor(2).mm, 350);

  controller.setUltrasonicPort(0);
  assert.equal(controller.ultrasonicSensor(2), null);
  assert.equal(controller.ultrasonicSensor(0), null);
});

test('simulator ultrasonic sensor port only accepts disconnected or valid inputs', () => {
  const controller = new MockKnexController();

  for (const port of [-1, 7, 1.5, '5']) {
    assert.throws(() => controller.setUltrasonicPort(port), /must be 0 .* between 1 and 6/);
  }
});

test('simulator button overrides are stable and automatic pulse can be restored', () => {
  const controller = new MockKnexController();
  controller.start(() => {});

  controller.setButtonState(1, true);
  controller.setButtonState(2, true);
  for (let tick = 0; tick < 45; tick++) {
    controller.processHostData(new Uint8Array());
  }
  assert.equal(controller.buttonValue(1), 1);
  assert.equal(controller.buttonValue(2), 1);

  controller.setButtonState(1, false);
  assert.equal(controller.buttonValue(1), 0);
  controller.setButton1PulseEnabled(true);
  controller.simTick = 0;
  controller.processHostData(new Uint8Array());
  assert.equal(controller.buttonValue(1), 1);
  controller.stop();
});

test('simulator ultrasonic distance can be held fixed or use moving obstacle simulation', () => {
  const controller = new MockKnexController();
  controller.start(() => {});

  controller.setUltrasonicDistance(80.5);
  controller.processHostData(new Uint8Array());
  assert.equal(controller.sensors.ultrasonicCm, 80.5);
  assert.equal(controller.ultrasonicSensor(5).mm, 805);

  controller.setUltrasonicMotionEnabled(true);
  controller.processHostData(new Uint8Array());
  assert.notEqual(controller.sensors.ultrasonicCm, 80.5);
  controller.stop();
});

test('simulator ultrasonic distance rejects invalid values', () => {
  const controller = new MockKnexController();

  for (const distance of [2.9, 250.1, NaN, Infinity, '']) {
    assert.throws(() => controller.setUltrasonicDistance(distance), /between 3 and 250 cm/);
  }
});

test('simulator sensor scenarios set deterministic distance and button states', () => {
  const controller = new MockKnexController();
  const scenarios = [
    ['near-obstacle', 10, 0, 0, false],
    ['far-obstacle', 100, 0, 0, false],
    ['button-1', 35, 1, 0, false],
    ['button-2', 35, 0, 1, false],
    ['both-buttons', 35, 1, 1, false]
  ];

  for (const [name, distance, button1, button2, moving] of scenarios) {
    controller.applySensorScenario(name);
    assert.equal(controller.sensors.ultrasonicCm, distance);
    assert.equal(controller.buttonValue(1), button1);
    assert.equal(controller.buttonValue(2), button2);
    assert.equal(controller.ultrasonicMotionEnabled, moving);
    assert.equal(controller.button1PulseEnabled, false);
  }

  controller.applySensorScenario('default');
  assert.equal(controller.ultrasonicMotionEnabled, true);
  assert.equal(controller.button1PulseEnabled, true);
  assert.throws(() => controller.applySensorScenario('unknown'), /Unknown simulator sensor scenario/);
});

test('simulator generates a periodic button-1 pulse', () => {
  const controller = new MockKnexController();
  controller.start(() => {});

  controller.processHostData(new Uint8Array());
  assert.equal(controller.buttonValue(1), 1);

  for (let tick = 0; tick < 5; tick++) {
    controller.processHostData(new Uint8Array());
  }
  assert.equal(controller.buttonValue(1), 0);
  assert.equal(controller.buttonValue(2), 0);
  controller.stop();
});
