'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ControllerDiagnostics = require('../js/controller-diagnostics.js');

test('exports a copied current-state snapshot with channel-specific freshness', () => {
  const capturedAt = Date.parse('2026-11-02T20:00:00.000Z');
  const raw = [1, 2, 3];
  const telemetry = {
    batteryVoltage: 8.5,
    isHighPower: true,
    motors: [{ port: 'A', present: true, speed: 0 }],
    sensors: [{ port: 1, raw, value: 42, connected: true }],
    outputs: [{ present: false, value: 0 }],
    interpreter: {
      state: 0,
      programNumber: 255,
      errorCode: 0,
      errorParameter: 0,
      errorIndex: 0,
      stateReceivedAt: capturedAt - 1000,
      threadIndicesReceivedAt: capturedAt - 7000,
      threadIndices: [0xffff]
    }
  };
  const hid = {
    isConnected: true,
    device: { productName: 'Control Box', vendorId: 10810, productId: 1000, serialNumber: 'omit-me' },
    firmwareVersion: '1.2',
    sensorPortsReceivedAt: capturedAt - 2000,
    sensorReadingsReceivedAt: capturedAt - 3000,
    motorPortsReceivedAt: capturedAt - 4000,
    motorTelemetryReceivedAt: capturedAt - 5000
  };

  const snapshot = ControllerDiagnostics.createSnapshot({
    state: { connected: true, simulated: false, transportMode: 'hid' },
    hid,
    telemetry,
    latestTelemetryReceivedAt: capturedAt - 50,
    capturedAt
  });

  assert.equal(snapshot.format, 'knexflow-controller-diagnostics');
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.capturedAt, new Date(capturedAt).toISOString());
  assert.equal(snapshot.connection.telemetrySource, 'WebHID');
  assert.equal(snapshot.connection.device.serialNumber, undefined);
  assert.equal(snapshot.telemetry.motorReadings.fresh, true);
  assert.equal(snapshot.telemetry.threadIndices.fresh, false);
  assert.equal(snapshot.controller.interpreter.programNumber, 255);
  assert.notEqual(snapshot.controller.sensors[0].raw, raw);
  raw[0] = 9;
  assert.equal(snapshot.controller.sensors[0].raw[0], 1);
  assert.match(snapshot.interpretation, /not a historical record/);
});

test('marks missing and disconnected telemetry as not fresh', () => {
  const snapshot = ControllerDiagnostics.createSnapshot({
    state: { connected: false, simulated: false, transportMode: 'hid' },
    hid: {
      isConnected: false,
      device: null,
      firmwareVersion: null,
      sensorPortsReceivedAt: 1000,
      sensorReadingsReceivedAt: null,
      motorPortsReceivedAt: null,
      motorTelemetryReceivedAt: null
    },
    telemetry: {
      batteryVoltage: 0,
      isHighPower: false,
      motors: [],
      sensors: [],
      outputs: [],
      interpreter: null
    },
    latestTelemetryReceivedAt: 1000,
    capturedAt: 2000
  });

  assert.equal(snapshot.connection.telemetrySource, 'unavailable');
  assert.equal(snapshot.telemetry.sensorPorts.fresh, false);
  assert.equal(snapshot.telemetry.sensorReadings.receivedAt, null);
  assert.equal(snapshot.controller.interpreter, null);
});

test('does not present cached hardware packet times as fresh in simulator mode', () => {
  const snapshot = ControllerDiagnostics.createSnapshot({
    state: { connected: true, simulated: true, transportMode: 'hid' },
    hid: {
      isConnected: true,
      device: { productName: 'Previously connected controller' },
      firmwareVersion: '1.2',
      sensorPortsReceivedAt: 1000,
      sensorReadingsReceivedAt: 1000,
      motorPortsReceivedAt: 1000,
      motorTelemetryReceivedAt: 1000
    },
    telemetry: {
      batteryVoltage: 8,
      isHighPower: true,
      motors: [],
      sensors: [],
      outputs: [],
      interpreter: null
    },
    latestTelemetryReceivedAt: 1000,
    capturedAt: 2000
  });

  assert.equal(snapshot.connection.connected, true);
  assert.equal(snapshot.connection.controllerConnected, false);
  assert.equal(snapshot.connection.telemetrySource, 'simulator');
  assert.equal(snapshot.telemetry.motorReadings.fresh, false);
});
