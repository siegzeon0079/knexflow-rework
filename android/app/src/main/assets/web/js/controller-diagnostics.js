(function (root) {
  const FRESHNESS_LIMIT_MS = 5000;

  function copySensor(sensor) {
    const copied = { ...sensor };
    if (Array.isArray(sensor.raw)) copied.raw = sensor.raw.slice();
    return copied;
  }

  function getReceipt(receivedAt, now, connected) {
    const valid = Number.isFinite(receivedAt);
    const ageMs = valid ? Math.max(0, now - receivedAt) : null;
    return {
      receivedAt: valid ? new Date(receivedAt).toISOString() : null,
      ageMs,
      fresh: connected && ageMs !== null && ageMs <= FRESHNESS_LIMIT_MS
    };
  }

  function createSnapshot({ state, hid, telemetry, latestTelemetryReceivedAt, capturedAt = Date.now() }) {
    const connected = Boolean(state.connected);
    const controllerConnected = Boolean(hid.isConnected) && !state.simulated;
    const interpreter = telemetry.interpreter;

    return {
      format: 'knexflow-controller-diagnostics',
      version: 1,
      capturedAt: new Date(capturedAt).toISOString(),
      interpretation: 'Current browser-visible snapshot only; not a historical record or proof of physical state.',
      connection: {
        connected,
        controllerConnected,
        simulated: Boolean(state.simulated),
        selectedTransport: state.transportMode,
        telemetrySource: state.simulated ? 'simulator' : hid.isConnected ? 'WebHID' : 'unavailable',
        device: hid.device ? {
          productName: hid.device.productName || null,
          vendorId: Number.isInteger(hid.device.vendorId) ? hid.device.vendorId : null,
          productId: Number.isInteger(hid.device.productId) ? hid.device.productId : null
        } : null,
        firmwareVersion: hid.firmwareVersion
      },
      telemetry: {
        latestPacket: getReceipt(latestTelemetryReceivedAt, capturedAt, controllerConnected),
        sensorPorts: getReceipt(hid.sensorPortsReceivedAt, capturedAt, controllerConnected),
        sensorReadings: getReceipt(hid.sensorReadingsReceivedAt, capturedAt, controllerConnected),
        motorPorts: getReceipt(hid.motorPortsReceivedAt, capturedAt, controllerConnected),
        motorReadings: getReceipt(hid.motorTelemetryReceivedAt, capturedAt, controllerConnected),
        interpreterState: getReceipt(interpreter && interpreter.stateReceivedAt, capturedAt, controllerConnected),
        threadIndices: getReceipt(interpreter && interpreter.threadIndicesReceivedAt, capturedAt, controllerConnected)
      },
      controller: {
        batteryVoltage: telemetry.batteryVoltage,
        highPower: telemetry.isHighPower,
        motors: telemetry.motors.map(motor => ({ ...motor })),
        sensors: telemetry.sensors.map(copySensor),
        outputs: Array.isArray(telemetry.outputs)
          ? telemetry.outputs.map(output => ({ ...output }))
          : [],
        interpreter: interpreter ? {
          state: interpreter.state,
          programNumber: interpreter.programNumber,
          errorCode: interpreter.errorCode,
          errorParameter: interpreter.errorParameter,
          errorIndex: interpreter.errorIndex,
          threadIndices: interpreter.threadIndices.slice()
        } : null
      }
    };
  }

  const api = { createSnapshot, FRESHNESS_LIMIT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexControllerDiagnostics = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
