/**
 * K'NEX Flow - Virtual Brick Simulator & Sensor Scenario UI Module (Phase 8 Stage 8.3)
 * Manages synthetic 7-port sensor + 4-motor telemetry generation, sensor scenario presets,
 * ultrasonic/button/pulse controls, virtual membrane keys, and simulator lifecycle timer.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSimulatorUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  function getDocElement(id) {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(id);
    }
    return null;
  }

  class KnexSimulatorUi {
    constructor(options = {}) {
      this.state = options.state || { simulated: false, connected: false };
      this.mockBrick = options.mockBrick || null;
      this.virtualArena = options.virtualArena || null;
      this.simulatorTimer = null;

      const els = options.elements || {};
      this.elements = {
        simulatorToggle: els.simulatorToggle !== undefined ? els.simulatorToggle : getDocElement('simulatorToggle'),
        simulatorSensorScenario: els.simulatorSensorScenario !== undefined ? els.simulatorSensorScenario : getDocElement('simulatorSensorScenario'),
        simulatorUltrasonicPort: els.simulatorUltrasonicPort !== undefined ? els.simulatorUltrasonicPort : getDocElement('simulatorUltrasonicPort'),
        simulatorUltrasonicDistance: els.simulatorUltrasonicDistance !== undefined ? els.simulatorUltrasonicDistance : getDocElement('simulatorUltrasonicDistance'),
        simulatorUltrasonicMotion: els.simulatorUltrasonicMotion !== undefined ? els.simulatorUltrasonicMotion : getDocElement('simulatorUltrasonicMotion'),
        simulatorButton1: els.simulatorButton1 !== undefined ? els.simulatorButton1 : getDocElement('simulatorButton1'),
        simulatorButton1Pulse: els.simulatorButton1Pulse !== undefined ? els.simulatorButton1Pulse : getDocElement('simulatorButton1Pulse'),
        simulatorButton2: els.simulatorButton2 !== undefined ? els.simulatorButton2 : getDocElement('simulatorButton2'),
        membraneKeys: els.membraneKeys !== undefined ? els.membraneKeys : [1, 2, 3, 4].map(k => getDocElement(`membraneKey${k}`))
      };

      this.callbacks = Object.assign({
        onLog: () => {},
        onScheduleTelemetry: () => {},
        onConnectionStatusChange: () => {},
        isPhysicalConnected: () => false
      }, options.callbacks || {});

      this.bindEvents();
      this.updateSimulatorSensorControls();
    }

    updateSimulatorSensorControls() {
      const {
        simulatorSensorScenario,
        simulatorUltrasonicPort,
        simulatorUltrasonicDistance,
        simulatorUltrasonicMotion,
        simulatorButton1,
        simulatorButton1Pulse,
        simulatorButton2
      } = this.elements;
      const sim = Boolean(this.state.simulated);

      if (simulatorSensorScenario) simulatorSensorScenario.disabled = !sim;
      if (simulatorUltrasonicPort) simulatorUltrasonicPort.disabled = !sim;
      if (simulatorUltrasonicDistance) simulatorUltrasonicDistance.disabled = !sim;
      if (simulatorUltrasonicMotion) simulatorUltrasonicMotion.disabled = !sim;
      if (simulatorButton1) {
        simulatorButton1.disabled = !sim || Boolean(simulatorButton1Pulse && simulatorButton1Pulse.checked);
      }
      if (simulatorButton1Pulse) simulatorButton1Pulse.disabled = !sim;
      if (simulatorButton2) simulatorButton2.disabled = !sim;
    }

    markSimulatorSensorScenarioCustom() {
      if (this.elements.simulatorSensorScenario && this.state.simulated) {
        this.elements.simulatorSensorScenario.value = 'custom';
      }
    }

    buildSimulatedTelemetry() {
      const mockBrick = this.mockBrick || {
        ultrasonicPort: 3,
        sensors: { ultrasonicCm: 35, btn1: false, btn2: false },
        motors: []
      };
      const virtualArena = this.virtualArena;
      const sensors = [];

      for (let port = 1; port <= 6; port++) {
        if (port === mockBrick.ultrasonicPort) {
          const cm = Number((mockBrick.sensors && mockBrick.sensors.ultrasonicCm) || 35);
          sensors.push({
            port,
            id: 1,
            detectedId: 1,
            reportedId: 1,
            name: 'Ultrasonic Distance',
            connected: true,
            value: cm,
            mm: Math.round(cm * 10),
            raw: [Math.round(cm * 10), 0, 0, 0, 0, 0, 0, 0],
            rawBase: Math.round(cm * 10),
            displayVal: `${cm.toFixed(1)} cm`,
            unit: 'cm',
            pct: Math.min(100, Math.max(0, Math.round((cm / 200) * 100)))
          });
        } else if (port === 1 || port === 2) {
          const pressed = port === 1
            ? Boolean(mockBrick.sensors && mockBrick.sensors.btn1)
            : Boolean(mockBrick.sensors && mockBrick.sensors.btn2);
          sensors.push({
            port,
            id: 3,
            detectedId: 3,
            reportedId: 3,
            name: 'Push Button',
            connected: true,
            value: pressed ? 1 : 0,
            pressed: pressed ? 1 : 0,
            raw: [pressed ? 0 : 1023, 0, 0, 0, 0, 0, 0, 0],
            rawBase: pressed ? 0 : 1023,
            displayVal: pressed ? 'PRESSED' : 'RELEASED',
            unit: '',
            pct: pressed ? 100 : 0
          });
        } else if (port === 3 && virtualArena && virtualArena.sensors) {
          const s = virtualArena.sensors;
          const lightPct = Math.round((s.light1 / 1023) * 100);
          sensors.push({
            port,
            id: 2,
            detectedId: 2,
            reportedId: 2,
            name: 'Colour / Light Sensor',
            connected: true,
            value: lightPct,
            light1: Math.round((s.light1 / 1023) * 100),
            light2: Math.round((s.light2 / 1023) * 100),
            lightDiff: Math.round(((s.lightDiff + 1023) / 2046) * 100),
            color: {
              name: s.color.toUpperCase(),
              hex: s.color === 'red' ? '#ef4444' : s.color === 'green' ? '#10b981' : s.color === 'blue' ? '#3b82f6' : s.color === 'yellow' ? '#eab308' : '#ffffff'
            },
            raw: [s.light1, s.light2, 0, 0, 0, 0, 0, 0],
            rawBase: s.light1,
            displayVal: `${s.color.toUpperCase()} (${lightPct}%)`,
            unit: '%',
            pct: lightPct
          });
        } else {
          sensors.push({
            port,
            id: 0,
            detectedId: 0,
            reportedId: 0,
            name: 'No Sensor',
            connected: false,
            value: 0,
            raw: [0, 0, 0, 0, 0, 0, 0, 0],
            rawBase: 0,
            displayVal: 'NO SENSOR',
            unit: '',
            pct: 0
          });
        }
      }

      sensors.push({
        port: 7,
        id: 4,
        detectedId: 4,
        reportedId: 4,
        name: 'Sound Level',
        connected: true,
        value: 12,
        raw: [26048, 0, 0, 0, 0, 0, 0, 0],
        rawBase: 26048,
        displayVal: '12% SOUND',
        unit: '%',
        pct: 12
      });

      const motorsList = (mockBrick && mockBrick.motors) || [];
      return {
        sensors,
        motors: ['A', 'B', 'C', 'D'].map((port, idx) => ({
          port,
          present: (motorsList[idx] && (motorsList[idx].present ?? (motorsList[idx].speed > 0 || (virtualArena ? idx < (virtualArena.motorCount || 2) : idx < 2)))) || false,
          speed: motorsList[idx] ? motorsList[idx].speed : 0,
          dir: motorsList[idx] && motorsList[idx].dir === 2 ? 'rev' : 'fwd',
          appliedPower: motorsList[idx] ? motorsList[idx].speed : 0,
          error: false
        })),
        batteryVoltage: 9.0,
        isHighPower: true,
        firmware: 'SIM-1.0',
        interpreter: null
      };
    }

    startSimulator() {
      const { simulatorToggle } = this.elements;
      if (this.callbacks.isPhysicalConnected && this.callbacks.isPhysicalConnected()) {
        if (simulatorToggle) simulatorToggle.checked = false;
        this.callbacks.onLog('warn', 'Disconnect the physical controller before enabling the simulator.');
        return false;
      }

      this.state.simulated = true;
      if (this.mockBrick && typeof this.mockBrick.start === 'function') {
        this.mockBrick.start(() => {});
      }
      this.updateSimulatorSensorControls();
      this.callbacks.onScheduleTelemetry(this.buildSimulatedTelemetry(), true);

      const setInt = (typeof window !== 'undefined' && typeof window.setInterval === 'function')
        ? window.setInterval.bind(window)
        : setInterval;
      this.simulatorTimer = setInt(() => {
        if (this.mockBrick && typeof this.mockBrick.processHostData === 'function') {
          this.mockBrick.processHostData(new Uint8Array(), 'binary');
        }
        this.callbacks.onScheduleTelemetry(this.buildSimulatedTelemetry(), true);
      }, 100);

      this.callbacks.onConnectionStatusChange(true, "VIRTUAL K'NEX BRICK (SIM)");
      this.callbacks.onLog('sys', "Virtual K'NEX Brick simulator enabled.");
      return true;
    }

    stopSimulator(logStop = true) {
      if (this.mockBrick && typeof this.mockBrick.stop === 'function') {
        this.mockBrick.stop();
      }
      const clearInt = (typeof window !== 'undefined' && typeof window.clearInterval === 'function')
        ? window.clearInterval.bind(window)
        : clearInterval;
      if (this.simulatorTimer !== null) {
        clearInt(this.simulatorTimer);
        this.simulatorTimer = null;
      }
      this.state.connected = false;
      this.state.simulated = false;
      if (this.elements.simulatorToggle) {
        this.elements.simulatorToggle.checked = false;
      }
      this.updateSimulatorSensorControls();
      this.callbacks.onConnectionStatusChange(false, 'SIMULATOR STOPPED');
      if (logStop) {
        this.callbacks.onLog('sys', "Virtual K'NEX Brick simulator stopped.");
      }
    }

    bindEvents() {
      const {
        simulatorToggle,
        simulatorSensorScenario,
        simulatorUltrasonicPort,
        simulatorUltrasonicDistance,
        simulatorUltrasonicMotion,
        simulatorButton1,
        simulatorButton1Pulse,
        simulatorButton2,
        membraneKeys
      } = this.elements;
      const mockBrick = this.mockBrick;

      // Interactive Membrane Keys (1..4)
      (membraneKeys || []).forEach((keyBtn, idx) => {
        const k = idx + 1;
        if (keyBtn && typeof keyBtn.addEventListener === 'function') {
          keyBtn.addEventListener('click', () => {
            if (!this.state.simulated) return;
            const EvtClass = (typeof window !== 'undefined' && window.Event) ? window.Event : (typeof Event !== 'undefined' ? Event : null);
            if (k === 1 && simulatorButton1) {
              simulatorButton1.checked = !simulatorButton1.checked;
              if (EvtClass) simulatorButton1.dispatchEvent(new EvtClass('change'));
              else if (typeof simulatorButton1.dispatchEvent === 'function') simulatorButton1.dispatchEvent({ type: 'change' });
              this.callbacks.onLog('sys', `Virtual Membrane Key 1 clicked -> Button 1 ${simulatorButton1.checked ? 'PRESSED' : 'RELEASED'}`);
            } else if (k === 2 && simulatorButton2) {
              simulatorButton2.checked = !simulatorButton2.checked;
              if (EvtClass) simulatorButton2.dispatchEvent(new EvtClass('change'));
              else if (typeof simulatorButton2.dispatchEvent === 'function') simulatorButton2.dispatchEvent({ type: 'change' });
              this.callbacks.onLog('sys', `Virtual Membrane Key 2 clicked -> Button 2 ${simulatorButton2.checked ? 'PRESSED' : 'RELEASED'}`);
            } else {
              this.callbacks.onLog('sys', `Virtual Membrane Key ${k} pressed (simulator pulse)`);
            }
          });
        }
      });

      if (simulatorSensorScenario && mockBrick && typeof simulatorSensorScenario.addEventListener === 'function') {
        simulatorSensorScenario.addEventListener('change', () => {
          try {
            mockBrick.applySensorScenario(simulatorSensorScenario.value);
            if (simulatorUltrasonicDistance) simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
            if (simulatorUltrasonicMotion) simulatorUltrasonicMotion.checked = mockBrick.ultrasonicMotionEnabled;
            if (simulatorButton1Pulse) simulatorButton1Pulse.checked = mockBrick.button1PulseEnabled;
            if (simulatorButton1) simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
            if (simulatorButton2) simulatorButton2.checked = Boolean(mockBrick.sensors.btn2);
            this.updateSimulatorSensorControls();
            const label = (simulatorSensorScenario.selectedOptions && simulatorSensorScenario.selectedOptions[0] && simulatorSensorScenario.selectedOptions[0].text) || simulatorSensorScenario.value;
            this.callbacks.onLog('sys', `Applied simulator sensor scenario: ${label}.`);
          } catch (error) {
            this.callbacks.onLog('err', `Could not apply simulator sensor scenario: ${error.message}`);
          }
        });
      }

      if (simulatorUltrasonicPort && mockBrick && typeof simulatorUltrasonicPort.addEventListener === 'function') {
        simulatorUltrasonicPort.value = String(mockBrick.ultrasonicPort);
        simulatorUltrasonicPort.addEventListener('change', () => {
          const port = Number(simulatorUltrasonicPort.value);
          mockBrick.setUltrasonicPort(port);
          this.callbacks.onLog('sys', port === 0
            ? 'Simulator ultrasonic sensor disconnected.'
            : `Simulator ultrasonic sensor assigned to input port ${port}.`);
        });
      }

      if (simulatorUltrasonicDistance && simulatorUltrasonicMotion && mockBrick) {
        simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
        if (typeof simulatorUltrasonicDistance.addEventListener === 'function') {
          simulatorUltrasonicDistance.addEventListener('change', () => {
            try {
              mockBrick.setUltrasonicDistance(Number(simulatorUltrasonicDistance.value));
              simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
              simulatorUltrasonicMotion.checked = false;
              this.markSimulatorSensorScenarioCustom();
            } catch (error) {
              this.callbacks.onLog('err', `Invalid simulated distance: ${error.message}`);
              simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
            }
          });
        }
        if (typeof simulatorUltrasonicMotion.addEventListener === 'function') {
          simulatorUltrasonicMotion.addEventListener('change', () => {
            mockBrick.setUltrasonicMotionEnabled(simulatorUltrasonicMotion.checked);
            this.markSimulatorSensorScenarioCustom();
          });
        }
      }

      if (simulatorButton1 && simulatorButton1Pulse && simulatorButton2 && mockBrick) {
        simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
        simulatorButton2.checked = Boolean(mockBrick.sensors.btn2);
        if (typeof simulatorButton1.addEventListener === 'function') {
          simulatorButton1.addEventListener('change', () => {
            mockBrick.setButtonState(1, simulatorButton1.checked);
            if (simulatorButton1Pulse.checked) {
              simulatorButton1Pulse.checked = false;
              mockBrick.setButton1PulseEnabled(false);
            }
            this.markSimulatorSensorScenarioCustom();
          });
        }
        if (typeof simulatorButton1Pulse.addEventListener === 'function') {
          simulatorButton1Pulse.addEventListener('change', () => {
            mockBrick.setButton1PulseEnabled(simulatorButton1Pulse.checked);
            simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
            this.updateSimulatorSensorControls();
            this.markSimulatorSensorScenarioCustom();
          });
        }
        if (typeof simulatorButton2.addEventListener === 'function') {
          simulatorButton2.addEventListener('change', () => {
            mockBrick.setButtonState(2, simulatorButton2.checked);
            this.markSimulatorSensorScenarioCustom();
          });
        }
      }

      if (simulatorToggle && typeof simulatorToggle.addEventListener === 'function') {
        simulatorToggle.addEventListener('change', () => {
          if (simulatorToggle.checked) {
            this.startSimulator();
            return;
          }
          if (this.state.simulated) {
            this.stopSimulator(true);
          }
        });
      }
    }
  }

  return KnexSimulatorUi;
});
