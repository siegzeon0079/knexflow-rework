/**
 * K'NEX Education Robotics - Virtual Control Brick (Simulator)
 * Emulates the physical ARM9 / microcontroller firmware when hardware is not plugged in.
 */

class MockKnexController {
  constructor() {
    this.isActive = false;
    this.motors = {
      0: { dir: 0, speed: 0 }, // A
      1: { dir: 0, speed: 0 }, // B
      2: { dir: 0, speed: 0 }, // C
      3: { dir: 0, speed: 0 }  // D
    };

    // Virtual sensor states
    this.sensors = {
      btn1: false,
      btn2: false,
      lightValue: 450,
      ultrasonicCm: 35.0,
      adc5Voltage: 2.5
    };
    this.ultrasonicPort = 5;
    this.ultrasonicMotionEnabled = true;
    this.buttonOverrides = { 1: false, 2: false };
    this.button1PulseEnabled = true;

    this.onTxCallback = null; // Emulates data going back to host (RX)
    this.colorSensorLed = new Array(6).fill(false);
    this.outputValues = new Array(2).fill(0);
    this.colorSensorGains = new Array(6).fill(0);
    this.simTick = 0;
  }

  log(msg) {
    console.log(`[K'NEX Mock] ${msg}`);
  }

  start(onTx) {
    this.isActive = true;
    this.onTxCallback = onTx;
    this.simTick = 0;
  }

  stop() {
    this.isActive = false;
    this.onTxCallback = null;
  }

  setMotor(motorId, dir, speed) {
    const motorIndex = motorId.charCodeAt(0) - 65;
    if (motorIndex < 0 || motorIndex >= 4) {
      throw new RangeError(`Unknown motor port: ${motorId}`);
    }

    const direction = dir === 'fwd' ? 1 : dir === 'rev' ? 2 : 0;
    this.motors[motorIndex] = { dir: direction, speed: direction === 0 ? 0 : speed };
  }

  buttonValue(port) {
    if (!Number.isInteger(port) || port < 1 || port > 2) {
      throw new RangeError(`The simulator provides push-button inputs on ports 1 and 2 only; received port ${port}.`);
    }
    return this.sensors[`btn${port}`] ? 1 : 0;
  }

  setButtonState(port, pressed) {
    if (!Number.isInteger(port) || port < 1 || port > 2) {
      throw new RangeError(`The simulator provides push-button inputs on ports 1 and 2 only; received port ${port}.`);
    }
    this.buttonOverrides[port] = true;
    this.sensors[`btn${port}`] = Boolean(pressed);
    if (port === 1) this.button1PulseEnabled = false;
  }

  setButton1PulseEnabled(enabled) {
    this.button1PulseEnabled = Boolean(enabled);
    this.buttonOverrides[1] = false;
    if (this.button1PulseEnabled) this.sensors.btn1 = false;
  }

  setUltrasonicPort(port) {
    if (!Number.isInteger(port) || port < 0 || port > 6) {
      throw new RangeError('Simulated ultrasonic sensor port must be 0 (disconnected) or between 1 and 6.');
    }
    this.ultrasonicPort = port;
  }

  setUltrasonicDistance(cm) {
    const distance = Number(cm);
    if (!Number.isFinite(distance) || distance < 3 || distance > 250) {
      throw new RangeError('Simulated ultrasonic distance must be between 3 and 250 cm.');
    }
    this.sensors.ultrasonicCm = distance;
    this.ultrasonicMotionEnabled = false;
  }

  setUltrasonicMotionEnabled(enabled) {
    this.ultrasonicMotionEnabled = Boolean(enabled);
  }

  applySensorScenario(name) {
    const scenarios = {
      default: { distance: 35, moving: true, button1: false, button2: false, pulse: true },
      'near-obstacle': { distance: 10, moving: false, button1: false, button2: false, pulse: false },
      'far-obstacle': { distance: 100, moving: false, button1: false, button2: false, pulse: false },
      'button-1': { distance: 35, moving: false, button1: true, button2: false, pulse: false },
      'button-2': { distance: 35, moving: false, button1: false, button2: true, pulse: false },
      'both-buttons': { distance: 35, moving: false, button1: true, button2: true, pulse: false }
    };
    const scenario = scenarios[name];
    if (!scenario) {
      throw new RangeError(`Unknown simulator sensor scenario: ${name}.`);
    }

    this.sensors.ultrasonicCm = scenario.distance;
    this.ultrasonicMotionEnabled = scenario.moving;
    this.button1PulseEnabled = scenario.pulse;
    this.buttonOverrides[1] = !scenario.pulse;
    this.buttonOverrides[2] = true;
    this.sensors.btn1 = scenario.button1;
    this.sensors.btn2 = scenario.button2;
  }

  ultrasonicSensor(port) {
    if (port !== this.ultrasonicPort || port === 0) return null;
    return {
      connected: true,
      id: 1,
      name: 'Ultrasonic Distance',
      mm: Math.round(this.sensors.ultrasonicCm * 10)
    };
  }

  setColourSensorLED(portIndex, turnOn) {
    const port = Number(portIndex);
    if (!Number.isInteger(port) || port < 0 || port > 5) {
      throw new RangeError('Colour sensor LED port must be between 0 and 5.');
    }
    this.colorSensorLed[port] = Boolean(turnOn);
    return this.colorSensorLed[port];
  }

  setColorSensorLED(portIndex, turnOn) {
    return this.setColourSensorLED(portIndex, turnOn);
  }

  setOutputValue(outputIndex, outputValue) {
    const output = Number(outputIndex);
    if (!Number.isInteger(output) || output < 0 || output > 1) {
      throw new RangeError('Output index must be 0 or 1.');
    }
    const valueMap = { black: 0, off: 0, red: 2, green: 1, yellow: 4, notset: 0, unset: 0, default: 0 };
    const enumToCode = { 0: 0, 1: 2, 4: 1, 5: 4, 128: 0 };
    const value = typeof outputValue === 'string'
      ? valueMap[outputValue.toLowerCase()]
      : enumToCode[Number(outputValue)];
    if (value === undefined) {
      throw new RangeError('Output value must be Black, Red, Green, Yellow, or NotSet.');
    }
    this.outputValues[output] = value;
    return value;
  }

  setColourSensorGain(portIndex, gain) {
    const port = Number(portIndex);
    const sensitivity = Number(gain);
    if (!Number.isInteger(port) || port < 0 || port > 5) {
      throw new RangeError('Colour sensor gain port must be between 0 and 5.');
    }
    if (!Number.isInteger(sensitivity) || sensitivity < 0 || sensitivity > 2) {
      throw new RangeError('Colour sensor gain must be 0, 1, or 2.');
    }
    this.colorSensorGains[port] = sensitivity;
    return sensitivity;
  }

  playSound(soundId = 0, action = 1, volume = 50, compileId = 0) {
    this.lastSound = { compileId, soundId, action, volume };
    this.log(`Output sound: soundId=${soundId}, action=${action}, volume=${volume}, compileId=${compileId} (simulated)`);
    return this.lastSound;
  }

  /**
   * Receive raw data from the web host and generate firmware responses
   */
  processHostData(data, protocolMode = 'binary') {
    if (!this.isActive || !this.onTxCallback) return;

    this.simTick++;

    // Update virtual physics (ambient light fluctuation, moving ultrasonic obstacle)
    this.sensors.lightValue = Math.round(420 + Math.sin(this.simTick / 8) * 60 + (Math.random() * 10 - 5));
    if (this.ultrasonicMotionEnabled) {
      this.sensors.ultrasonicCm = Math.max(5, Math.min(120, +(35 + Math.cos(this.simTick / 10) * 15 + (Math.random() * 2 - 1)).toFixed(1)));
    }
    this.sensors.adc5Voltage = +(2.5 + Math.sin(this.simTick / 15) * 1.2).toFixed(2);

    // Periodically simulate a tactile button click on Port 1 every 40 ticks (~4 seconds)
    if (this.button1PulseEnabled && !this.buttonOverrides[1]) {
      this.sensors.btn1 = this.simTick % 40 < 5;
    }

    if (protocolMode === 'binary' && data instanceof Uint8Array) {
      this._handleBinaryCommand(data);
    } else if (typeof data === 'string' || protocolMode.startsWith('ascii')) {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      this._handleAsciiCommand(text);
    }
  }

  _handleBinaryCommand(bytes) {
    if (bytes.length >= 6 && bytes[0] === 0x0A) {
      const compileId = (bytes[1] << 8) | bytes[2];
      const soundId = bytes[3] & 0xFF;
      const action = bytes[4] & 0xFF;
      const volume = bytes[5] & 0xFF;
      this.lastSound = { compileId, soundId, action, volume };
      this.log(`Output sound: soundId=${soundId}, action=${action}, volume=${volume}, compileId=${compileId} (0A)`);
      return;
    }

    if (bytes.length >= 4 && bytes[0] === 0x49 && bytes[1] === 0x4B) {
      const port = bytes[2] & 0xFF;
      const enabled = bytes[3] !== 0;
      this.colorSensorLed[port] = enabled;
      this.log(`Colour sensor LED port ${port + 1}: ${enabled ? 'ON' : 'OFF'} (IK)`);
      return;
    }

    if (bytes.length >= 6 && bytes[0] === 0x49 && bytes[1] === 0x4A) {
      for (let output = 0; output < 2; output++) {
        const offset = 2 + output * 2;
        if (bytes[offset] !== 0) this.outputValues[output] = bytes[offset + 1] & 0xFF;
      }
      this.log(`Output values: ${this.outputValues.join(', ')} (IJ)`);
      return;
    }

    if (bytes.length >= 4 && bytes[0] === 0x49 && bytes[1] === 0x4C) {
      const port = bytes[2] & 0xFF;
      const gain = bytes[3] & 0xFF;
      this.setColourSensorGain(port, gain);
      this.log(`Colour sensor gain port ${port + 1}: ${gain} (IL)`);
      return;
    }

    if (bytes.length < 4 || bytes[0] !== 0x55 || bytes[1] !== 0xAA) return;

    const cmd = bytes[2];
    const len = bytes[3];

    // CMD 0x01: SET_MOTOR
    if (cmd === 0x01 && len >= 3) {
      const motorIdx = bytes[4];
      const dir = bytes[5];
      const speed = bytes[6];
      this.motors[motorIdx] = { dir, speed };

      // Return Motor ACK [0x55, 0xAA, 0x01, 0x01, motorIdx, CHK]
      const ackPayload = [0x55, 0xAA, 0x01, 0x01, motorIdx];
      let chk = 0;
      for (const b of ackPayload) chk = (chk + b) & 0xFF;
      ackPayload.push(chk);
      this.onTxCallback(new Uint8Array(ackPayload));
    }
    // CMD 0x03: EMERGENCY STOP
    else if (cmd === 0x03) {
      for (let i = 0; i < 4; i++) {
        this.motors[i] = { dir: 0, speed: 0 };
      }
      const ack = new Uint8Array([0x55, 0xAA, 0x03, 0x00, 0x02]);
      this.onTxCallback(ack);
    }
    // CMD 0x10: POLL_SENSORS_REQ
    else if (cmd === 0x10) {
      // Build SENSORS_RESP (CMD 0x11, LEN 0x0B = 11 bytes)
      let digitalMask = 0;
      if (this.sensors.btn1) digitalMask |= (1 << 0);
      if (this.sensors.btn2) digitalMask |= (1 << 1);

      const adc1 = this.sensors.btn1 ? 1023 : 0;
      const adc2 = this.sensors.btn2 ? 1023 : 0;
      const adc3 = this.sensors.lightValue;
      const adc4 = Math.round(this.sensors.ultrasonicCm * 10);
      const adc5 = Math.round((this.sensors.adc5Voltage / 5.0) * 1023);

      const payload = [
        0x55, 0xAA, 0x11, 0x0B,
        digitalMask,
        (adc1 >> 8) & 0xFF, adc1 & 0xFF,
        (adc2 >> 8) & 0xFF, adc2 & 0xFF,
        (adc3 >> 8) & 0xFF, adc3 & 0xFF,
        (adc4 >> 8) & 0xFF, adc4 & 0xFF,
        (adc5 >> 8) & 0xFF, adc5 & 0xFF
      ];

      let chk = 0;
      for (const b of payload) chk = (chk + b) & 0xFF;
      payload.push(chk);

      this.onTxCallback(new Uint8Array(payload));
    }
  }

  _handleAsciiCommand(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith('?IN') || trimmed === '?') {
      const digStr = `${this.sensors.btn1 ? '1' : '0'}${this.sensors.btn2 ? '1' : '0'}000`;
      const adc3 = this.sensors.lightValue;
      const adc4 = Math.round(this.sensors.ultrasonicCm);
      const adc5 = Math.round((this.sensors.adc5Voltage / 5.0) * 1023);

      const resp = `IN:${digStr}:0:0:${adc3}:${adc4}:${adc5}\r\n`;
      this.onTxCallback(new TextEncoder().encode(resp));
    } else if (trimmed.startsWith('M:')) {
      this.onTxCallback(new TextEncoder().encode(`OK:MOTOR\r\n`));
    } else if (trimmed.startsWith('!')) {
      this.onTxCallback(new TextEncoder().encode(`I00000\r\n`));
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MockKnexController;
}
if (typeof window !== 'undefined') {
  window.MockKnexController = MockKnexController;
}
