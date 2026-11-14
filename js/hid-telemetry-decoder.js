(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexHidTelemetryDecoder = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SENSOR_NAMES = {
    0: 'No Sensor',
    1: 'Ultrasonic Distance',
    2: 'Colour Sensor',
    3: 'Push Button',
    4: 'Sound Level',
    16: 'Motor',
    32: 'TriLED'
  };

  function roundToEven(value) {
    const lower = Math.floor(value);
    const fraction = value - lower;
    if (fraction < 0.5) return lower;
    if (fraction > 0.5) return lower + 1;
    return lower % 2 === 0 ? lower : lower + 1;
  }

  /**
   * Helper to copy 8 16-bit Big-Endian integers into sensor.raw.
   * Matches ConnectionComms::CopyRawSensorValues.
   */
  function copyRawSensorValues(engine, sensorIndex, data, offset) {
    const s = engine.sensors[sensorIndex];
    if (!s.raw) s.raw = new Array(8).fill(0);
    for (let j = 0; j < 8; j++) {
      s.raw[j] = (data[offset + j * 2] << 8) | data[offset + j * 2 + 1];
    }
  }

  function updateDetectedSensor(engine, sensorIndex, sensorNames = SENSOR_NAMES) {
    const sensor = engine.sensors[sensorIndex];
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
   * Maps 0-360 degree Hue to K'NEX 6 standard identified colors.
   * Reverse-engineered from ConnectionComms::g_acColourLookup.
   */
  function getKnexColorInfo(hue) {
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
   * Calibrate raw ADC readings to physical engineering units.
   * Matches ConnectionComms::Calibrate_Standard and related calibration logic.
   */
  function calibrateSensor(engine, sensorIndex) {
    const s = engine.sensors[sensorIndex];
    if (!s || !s.raw) return;
    const raw0 = s.raw[0];

    switch (s.id) {
      case 1: {
        // ADC_Min = 173, ADC_Max = 14251, Dist_Min = 30.0 mm, Dist_Max = 2500.0 mm
        const clamped = Math.max(173, Math.min(14251, raw0));
        const mm = ((clamped - 173) * (2500.0 - 30.0)) / (14251 - 173) + 30.0;
        const cm = mm / 10.0;
        s.value = Math.round(cm * 10) / 10;
        s.mm = roundToEven(mm);
        s.rawBase = raw0;
        s.displayVal = `${s.value.toFixed(1)} cm (${s.mm} mm)`;
        s.unit = 'cm';
        s.pct = Math.min(100, Math.max(0, Math.round((cm / 250) * 100)));
        s.proximity = cm < 15 ? 'danger' : cm < 30 ? 'warning' : 'safe';
        break;
      }
      case 2: {
        const light1 = Math.min(100, Math.max(0, Math.round((raw0 / 19456) * 100)));
        const raw4 = s.raw[4] || 0;
        const light2 = Math.min(100, Math.max(0, Math.round((raw4 / 19456) * 100)));
        const lightDiff = Math.abs(light1 - light2);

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

        const colorInfo = getKnexColorInfo(hue);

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
      case 3: {
        const pressed = raw0 < 32768;
        s.value = pressed ? 1 : 0;
        s.pressed = pressed;
        s.rawBase = raw0;
        s.displayVal = pressed ? 'PRESSED (ACTIVE)' : 'RELEASED (OFF)';
        s.unit = 'bool';
        s.pct = pressed ? 100 : 0;
        break;
      }
      case 4: {
        if (s.soundBaseline === undefined || s.soundBaseline === null) {
          s.soundBaseline = raw0;
          s.soundEnvelope = 0;
        } else {
          s.soundBaseline = (0.98 * s.soundBaseline) + (0.02 * raw0);
        }
        if (sensorIndex === 6) {
          engine.soundBaseline = s.soundBaseline;
        }

        const delta = Math.abs(raw0 - s.soundBaseline);
        const noiseGate = 40;
        const signal = Math.max(0, delta - noiseGate);
        const instantPct = Math.min(100, Math.max(0, Math.round((signal / 500) * 100)));

        s.soundEnvelope = instantPct >= (s.soundEnvelope || 0)
          ? instantPct
          : Math.max(0, Math.round((s.soundEnvelope || 0) * 0.88));

        if (sensorIndex === 6) {
          engine.soundEnvelope = s.soundEnvelope;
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

  function parsePacket0(engine, data) {
    for (let i = 0; i < 7; i++) {
      const id = data[2 + i];
      const sensor = engine.sensors[i];
      sensor.reportedId = id;
      sensor.port = i + 1;
      updateDetectedSensor(engine, i, SENSOR_NAMES);
    }
    engine.sensorPortsReceivedAt = Date.now();

    for (let i = 0; i < 4; i++) {
      const id = data[9 + i];
      engine.motors[i].present = id === 16;
      engine.motors[i].id = id;
    }
    engine.motorPortsReceivedAt = Date.now();

    for (let i = 0; i < 2; i++) {
      engine.outputs[i].present = data[13 + i] === 32;
    }

    copyRawSensorValues(engine, 0, data, 15);
    copyRawSensorValues(engine, 1, data, 31);
    copyRawSensorValues(engine, 2, data, 47);

    for (let i = 0; i < 3; i++) {
      updateDetectedSensor(engine, i, SENSOR_NAMES);
      calibrateSensor(engine, i);
    }
  }

  function parsePacket1(engine, data) {
    copyRawSensorValues(engine, 3, data, 2);
    copyRawSensorValues(engine, 4, data, 18);
    copyRawSensorValues(engine, 5, data, 34);

    const soundRaw = (data[50] << 8) | data[51];
    if (!engine.sensors[6].raw) engine.sensors[6].raw = new Array(8).fill(0);
    engine.sensors[6].raw[0] = soundRaw;
    calibrateSensor(engine, 6);

    for (let i = 0; i < 7; i++) {
      updateDetectedSensor(engine, i, SENSOR_NAMES);
      calibrateSensor(engine, i);
    }

    for (let i = 0; i < 2; i++) {
      const state = data[52 + i];
      engine.outputs[i].value = state === 1 ? 4 : state === 2 ? 1 : state === 4 ? 5 : 0;
    }
    engine.keyboardState = (data[54] || 0) ^ 0x0F;
    engine.wifiFitted = (data[55] || 0) > 0;
    engine.sensorReadingsReceivedAt = Date.now();
  }

  function parsePacket2(engine, data) {
    for (let i = 0; i < 4; i++) {
      engine.motors[i].speed = (data[2 + i] << 24) >> 24;
      engine.motors[i].appliedPower = (data[6 + i] << 24) >> 24;
      engine.motors[i].error = (data[14] & (1 << i)) > 0;
    }

    const rawV = data[15];
    engine.batteryVoltage = Math.round((rawV / 16.0) * 100) / 100;
    engine.isHighPower = data[16] !== 0;
    engine.motorTelemetryReceivedAt = Date.now();
    engine.interpreter.state = data[17];
    engine.interpreter.programNumber = data[18];
    engine.interpreter.errorCode = data[19];
    engine.interpreter.errorParameter = data[20];
    engine.interpreter.errorIndex = (data[21] << 8) | data[22];
    engine.interpreter.stateReceivedAt = Date.now();
  }

  function parsePacket3(engine, data) {
    if (data.length < 59) {
      throw new RangeError('ProcessPacket3 must contain at least 59 bytes.');
    }

    for (let i = 0; i < 16; i++) {
      engine.interpreter.threadIndices[i] = (data[2 + i * 2] << 8) | data[3 + i * 2];
    }
    engine.interpreter.threadIndicesReceivedAt = Date.now();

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
        index: index,
        value: new DataView(bytes.buffer).getFloat32(0, true)
      });
    }
    engine.interpreter.variables = variables;
  }

  return {
    SENSOR_NAMES: SENSOR_NAMES,
    roundToEven: roundToEven,
    parsePacket0: parsePacket0,
    parsePacket1: parsePacket1,
    updateDetectedSensor: updateDetectedSensor,
    copyRawSensorValues: copyRawSensorValues,
    getKnexColorInfo: getKnexColorInfo,
    calibrateSensor: calibrateSensor,
    parsePacket2: parsePacket2,
    parsePacket3: parsePacket3
  };
});
