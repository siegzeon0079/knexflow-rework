/**
 * K'NEX Education Robotics - Laboratory Console Application
 * Direct Hardware Orchestration Script using WebHID API
 * Reverse-Engineered from K'NEX_Control.dll
 */

document.addEventListener('DOMContentLoaded', () => {
  // Engines
  const hid = new KnexHidEngine();
  const serial = new KnexSerialEngine();
  const protocol = new KnexProtocolEngine();
  const mockBrick = new MockKnexController();
  const virtualArena = typeof KnexVirtualArena !== 'undefined'
    ? new KnexVirtualArena({ preset: 'open' })
    : null;
  if (virtualArena) {
    virtualArena.bindToController(mockBrick);
    window.virtualArena = virtualArena;
  }
  const studio = typeof KnexStudioClient !== 'undefined' ? new KnexStudioClient() : null;
  let teleop = null;

  // Application State
  const state = {
    connected: false,
    simulated: false,
    tetheredMode: false,
    transportMode: KnexHidEngine.isSupported() ? 'hid' : 'studio', // 'hid' | 'studio' | 'serial'
    syncMotors: false,
    hexView: false,
    autoScroll: true,
    sensorAutoDetect: true,
    frameCount: 0,
    lastFpsTime: Date.now(),
    motors: {
      A: { dir: 'stop', speed: 60, present: false },
      B: { dir: 'stop', speed: 60, present: false },
      C: { dir: 'stop', speed: 60, present: false },
      D: { dir: 'stop', speed: 60, present: false }
    },
    sensorConfigs: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
      6: 0
    },
    telemetryHistory: {
      port3: new Array(100).fill(0),
      port4: new Array(100).fill(0)
    }
  };
  let simulatorTimer = null;

  // DOM Elements
  const connectBtn = document.getElementById('connectBtn');
  const connectBtnText = document.getElementById('connectBtnText');
  const comStatusText = document.getElementById('comStatusText');
  const batteryVoltageVal = document.getElementById('batteryVoltageVal');
  const powerBandBadge = document.getElementById('powerBandBadge');
  const pollStatusBadge = document.getElementById('pollStatusBadge');
  const fpsCounter = document.getElementById('fpsCounter');
  const headerClock = document.getElementById('headerClock');
  const eStopBtn = document.getElementById('eStopBtn');
  const allStopBtn = document.getElementById('allStopBtn');
  const allFwdBtn = document.getElementById('allFwdBtn');
  const toneBtn = document.getElementById('toneBtn');
  const uploadPackageBtn = document.getElementById('uploadPackageBtn');
  const soundPackageInput = document.getElementById('soundPackageInput');
  const inspectProgramPackageButton = document.getElementById('inspectProgramPackageBtn');
  const inspectProgramPackageFile = document.getElementById('inspectProgramPackageFile');
  const packageInspectionPanel = document.getElementById('packageInspectionPanel');
  const packageInspectionStatus = document.getElementById('packageInspectionStatus');
  const packageInspectionDetails = document.getElementById('packageInspectionDetails');
  const startProgramBtn = document.getElementById('startProgramBtn');
  const pauseProgramBtn = document.getElementById('pauseProgramBtn');
  const resumeProgramBtn = document.getElementById('resumeProgramBtn');
  const stopProgramBtn = document.getElementById('stopProgramBtn');
  const probeMotorBtn = document.getElementById('probeMotorBtn');
  const rotationMotorSelect = document.getElementById('rotationMotorSelect');
  const rotationDirectionSelect = document.getElementById('rotationDirectionSelect');
  const rotationCountInput = document.getElementById('rotationCountInput');
  const rotationPowerInput = document.getElementById('rotationPowerInput');
  const sendRotationRequestBtn = document.getElementById('sendRotationRequestBtn');
  const rotationRequestStatus = document.getElementById('rotationRequestStatus');
  const toggleSettingsBtn = document.getElementById('toggleSettingsBtn');
  const settingsTray = document.getElementById('settingsTray');
  const transportSelect = document.getElementById('transportSelect');
  const sensorAutoDetectToggle = document.getElementById('sensorAutoDetectToggle');
  const sensorAssignmentSelects = document.querySelectorAll('.sensor-assignment-select');
  const simulatorToggle = document.getElementById('simulatorToggle');
  const simulatorSensorScenario = document.getElementById('simulatorSensorScenario');
  const simulatorUltrasonicPort = document.getElementById('simulatorUltrasonicPort');
  const simulatorUltrasonicDistance = document.getElementById('simulatorUltrasonicDistance');
  const simulatorUltrasonicMotion = document.getElementById('simulatorUltrasonicMotion');
  const simulatorButton1 = document.getElementById('simulatorButton1');
  const simulatorButton1Pulse = document.getElementById('simulatorButton1Pulse');
  const simulatorButton2 = document.getElementById('simulatorButton2');
  const syncMotorsToggle = document.getElementById('syncMotorsToggle');
  const serialLog = document.getElementById('serialLog');
  const clearLogBtn = document.getElementById('clearLogBtn');
  const hexViewToggle = document.getElementById('hexViewToggle');
  const autoScrollToggle = document.getElementById('autoScrollToggle');
  const serialInputForm = document.getElementById('serialInputForm');
  const manualCommandInput = document.getElementById('manualCommandInput');
  const manualCommandType = document.getElementById('manualCommandType');
  const canvas = document.getElementById('telemetryCanvas');
  const ctx = canvas.getContext('2d');
  const scopeCurrentValEl = document.getElementById('scopeCurrentVal');
  const controllerInterpreterStatus = document.getElementById('controllerInterpreterStatus');
  const controllerInterpreterDiagnostics = document.getElementById('controllerInterpreterDiagnostics');
  const exportControllerDiagnosticsBtn = document.getElementById('exportControllerDiagnosticsBtn');
  const diagnosticsExportStatus = document.getElementById('diagnosticsExportStatus');
  const stepProgramBtn = document.getElementById('stepProgramBtn');
  const headerInterpreterStatePill = document.getElementById('headerInterpreterStatePill');
  const debuggerInterpreterStateBadge = document.getElementById('debuggerInterpreterStateBadge');
  const dbgPauseBtn = document.getElementById('dbgPauseBtn');
  const dbgResumeBtn = document.getElementById('dbgResumeBtn');
  const dbgStepBtn = document.getElementById('dbgStepBtn');
  const dbgStopBtn = document.getElementById('dbgStopBtn');
  const threadTrackerGrid = document.getElementById('threadTrackerGrid');
  const threadTrackerFreshness = document.getElementById('threadTrackerFreshness');
  const variableWatchTbody = document.getElementById('variableWatchTbody');
  const variableInjectStatus = document.getElementById('variableInjectStatus');
  const sfcThreadTracker = document.getElementById('sfcThreadTracker');
  const sfcActiveThreadCount = document.getElementById('sfcActiveThreadCount');
  const sfcThreadBadges = document.getElementById('sfcThreadBadges');
  const headerFlashBtn = document.getElementById('headerFlashBtn');
  const headerFlashBtnText = document.getElementById('headerFlashBtnText');
  const headerFlashSlotSelect = document.getElementById('headerFlashSlotSelect');
  const headerFlashStatus = document.getElementById('headerFlashStatus');
  const tetheredModeToggle = document.getElementById('tetheredModeToggle');
  const resourceProfileBar = document.getElementById('resourceProfileBar');
  const resourceRamPill = document.getElementById('resourceRamPill');
  const resourceThreadsPill = document.getElementById('resourceThreadsPill');
  const resourceFlashPill = document.getElementById('resourceFlashPill');
  const resourceAudioPill = document.getElementById('resourceAudioPill');
  const resourceProfileWarning = document.getElementById('resourceProfileWarning');

  const sensorNames = {
    0: 'No Sensor',
    1: 'Ultrasonic Distance',
    2: 'Colour / Light Sensor',
    3: 'Push Button',
    4: 'Sound Level'
  };

  const debuggerState = {
    variables: {},
    initializedTable: false
  };

  // Modular UI & Runtime Controllers (Phase 6 Architecture)
  const audioRuntime = typeof KnexWebAudioRuntime !== 'undefined'
    ? new KnexWebAudioRuntime({
        onHardwareSound: async () => {
          if (hid.isConnected) {
            try { await hid.playSound(0, 1, 100, 0); } catch (_) {}
          }
        }
      })
    : null;

  const debuggerUi = typeof KnexDebuggerUi !== 'undefined'
    ? new KnexDebuggerUi({
        elements: {
          headerInterpreterStatePill,
          debuggerInterpreterStateBadge,
          controllerInterpreterStatus,
          controllerInterpreterDiagnostics,
          threadTrackerGrid,
          threadTrackerFreshness,
          variableWatchTbody,
          variableInjectStatus,
          sfcThreadTracker,
          sfcActiveThreadCount,
          sfcThreadBadges,
          startButtons: [startProgramBtn],
          pauseButtons: [pauseProgramBtn, dbgPauseBtn].filter(Boolean),
          resumeButtons: [resumeProgramBtn, dbgResumeBtn].filter(Boolean),
          stepButtons: [stepProgramBtn, dbgStepBtn].filter(Boolean),
          stopButtons: [stopProgramBtn, dbgStopBtn].filter(Boolean)
        },
        callbacks: {
          onInjectVariable: async (varIndex, val) => {
            await window.knexRobot.setVariable(varIndex, val);
          },
          onStart: async () => {
            await window.knexRobot.startControlProgram(false);
          },
          onPause: async () => {
            await window.knexRobot.pauseControlProgram();
          },
          onResume: async () => {
            await window.knexRobot.resumeControlProgram();
          },
          onStep: async () => {
            await window.knexRobot.singleStepControlProgram();
          },
          onStop: async () => {
            await triggerEmergencyStop();
          },
          onLog: (type, text) => appendLog(type, text),
          isConnected: () => state.connected && (hid.isConnected || Boolean(studio && studio.isConnected)),
          isSimulated: () => state.simulated
        }
      })
    : null;

  const telemetryUi = typeof KnexTelemetryUi !== 'undefined'
    ? new KnexTelemetryUi({
        canvas,
        elements: {
          batteryVoltageVal,
          powerBandBadge,
          fpsCounter,
          scopeCurrentValEl,
          sensorsContainer: document.getElementById('sensorsContainer')
        },
        sensorNames,
        callbacks: {
          getAutoDetect: () => state.sensorAutoDetect,
          getSensorConfigs: () => state.sensorConfigs,
          setSensorConfig: (port, id) => { state.sensorConfigs[port] = id; }
        }
      })
    : null;

  const directControlUi = typeof KnexDirectControlUi !== 'undefined'
    ? new KnexDirectControlUi({
        state,
        elements: {
          rotationMotorSelect,
          rotationDirectionSelect,
          rotationCountInput,
          rotationPowerInput,
          sendRotationRequestBtn,
          rotationRequestStatus,
          probeMotorBtn,
          syncMotorsToggle,
          allStopBtn,
          allFwdBtn,
          eStopBtn,
          headerFlashBtn: headerFlashBtn,
          headerFlashBtnText: headerFlashBtnText,
          headerFlashSlotSelect: headerFlashSlotSelect,
          headerFlashStatus: headerFlashStatus,
          macroStepForward: document.getElementById('macroStepForward'),
          macroStepRev: document.getElementById('macroStepRev'),
          macroOscillate: document.getElementById('macroOscillate'),
          macroRampSpeed: document.getElementById('macroRampSpeed')
        },
        callbacks: {
          onMotorUpdate: async (motorId, dir, speed) => {
            await executeMotorCommand(motorId, dir, speed);
          },
          onEmergencyStop: async () => {
            await executeEmergencyStop();
          },
          onRotationRequest: async (motorId, rotations, signedSpeed) => {
            await hid.setMotor(motorId.charCodeAt(0) - 65, 3 /* Rotations */, rotations, signedSpeed);
          },
          onTimedMotorProbe: async (motorIdx, durationSec, speed) => {
            await hid.setMotor(motorIdx, 2 /* Time */, durationSec, speed);
          },
          onHeaderFlash: async (slot, setStatus) => {
            await handleHeaderFlash(slot, setStatus);
          },
          onLog: (type, text) => appendLog(type, text),
          isHidConnected: () => hid.isConnected,
          isStudioConnected: () => studio && studio.isConnected,
          isSimulated: () => state.simulated
        }
      })
    : null;

  async function executeMotorCommand(motorId, dir, speed) {
    const motorIdx = motorId.charCodeAt(0) - 65;
    let signedSpeed = 0;
    if (dir === 'fwd' && speed > 0) signedSpeed = speed;
    else if (dir === 'rev' && speed > 0) signedSpeed = -speed;

    if (hid.isConnected) {
      try {
        await hid.setMotor(motorIdx, 1 /* Indefinite */, 0.0, signedSpeed);
      } catch (err) {
        appendLog('err', `Set Motor ${motorId} failed: ${err.message}`);
      }
    } else if (studio && studio.isConnected) {
      try {
        const payload = {};
        payload[`motor${motorId}`] = signedSpeed;
        await studio.drive(payload);
      } catch (err) {
        appendLog('err', `Studio drive Motor ${motorId} failed: ${err.message}`);
      }
    } else if (state.simulated) {
      mockBrick.setMotor(motorId, dir, speed);
    }
    if (virtualArena) {
      virtualArena.setMotor(motorId, dir, speed);
    }
  }

  async function executeEmergencyStop() {
    if (virtualArena) {
      virtualArena.setMotor('A', 'stop', 0);
      virtualArena.setMotor('B', 'stop', 0);
      virtualArena.setMotor('C', 'stop', 0);
      virtualArena.setMotor('D', 'stop', 0);
    }
    if (hid.isConnected) {
      try {
        await hid.emergencyStop();
      } catch (err) {
        appendLog('err', `Emergency-stop sequence incomplete: ${err.message}`);
      }
    }
    if (studio && studio.isConnected) {
      try {
        await studio.emergencyStop();
      } catch (err) {
        appendLog('err', `Studio emergency stop incomplete: ${err.message}`);
      }
    }
  }

  function renderOscilloscope(val) {
    if (telemetryUi) telemetryUi.renderOscilloscope(val);
  }

  function updateMotor(motorId, dir, speed, transmit = true) {
    if (directControlUi) return directControlUi.updateMotor(motorId, dir, speed, transmit);
  }

  function triggerEmergencyStop() {
    if (directControlUi) return directControlUi.triggerEmergencyStop();
  }

  // Dismiss power banner
  const dismissBtn = document.getElementById('dismissPowerBanner');
  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      const banner = document.getElementById('powerWarningBanner');
      if (banner) banner.remove();
    });
  }

  // Header Real-time Clock
  setInterval(() => {
    const now = new Date();
    headerClock.textContent = now.toTimeString().split(' ')[0];
  }, 1000);

  // Settings Tray Toggle
  toggleSettingsBtn.addEventListener('click', () => {
    settingsTray.classList.toggle('hidden');
  });

  if (transportSelect) {
    transportSelect.value = state.transportMode;
    if (!KnexHidEngine.isSupported()) {
      const hint = document.getElementById('transportModeHint');
      if (hint) {
        hint.textContent = 'WebHID unavailable in this browser — auto-configured to Local Python Studio Proxy';
        hint.className = 'text-[10px] text-amber-400 block font-bold';
      }
    }
    transportSelect.addEventListener('change', (e) => {
      state.transportMode = e.target.value;
      appendLog('sys', `Transport mode selected: ${state.transportMode.toUpperCase()}`);
    });
  }

  // Legacy & Advanced Settings Tray Controls (Studio 2.0)
  const hidProfileSelect = document.getElementById('hidProfileSelect');
  if (hidProfileSelect) {
    hidProfileSelect.addEventListener('change', (e) => {
      state.hidProfile = e.target.value;
      appendLog('sys', `HID Motor Output Profile changed to: ${e.target.value}`);
    });
  }

  const baudRateSelect = document.getElementById('baudRateSelect');
  if (baudRateSelect) {
    baudRateSelect.addEventListener('change', (e) => {
      state.baudRate = parseInt(e.target.value, 10);
      const footerBaud = document.getElementById('footerBaud');
      if (footerBaud) footerBaud.textContent = state.baudRate;
      appendLog('sys', `Serial Baud Rate set to: ${state.baudRate} bps`);
    });
  }

  const pollIntervalSlider = document.getElementById('pollIntervalSlider');
  if (pollIntervalSlider) {
    pollIntervalSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      state.pollInterval = val;
      const pollIntervalVal = document.getElementById('pollIntervalVal');
      if (pollIntervalVal) pollIntervalVal.textContent = `${val} ms`;
    });
  }

  // Interactive Membrane Keys (Simulator & Hardware Feedback)
  for (let k = 1; k <= 4; k++) {
    const keyBtn = document.getElementById(`membraneKey${k}`);
    if (keyBtn) {
      keyBtn.addEventListener('click', () => {
        if (state.simulated) {
          if (k === 1) {
            const btn1 = document.getElementById('simulatorButton1');
            if (btn1) {
              btn1.checked = !btn1.checked;
              btn1.dispatchEvent(new Event('change'));
              appendLog('sys', `Virtual Membrane Key 1 clicked -> Button 1 ${btn1.checked ? 'PRESSED' : 'RELEASED'}`);
            }
          } else if (k === 2) {
            const btn2 = document.getElementById('simulatorButton2');
            if (btn2) {
              btn2.checked = !btn2.checked;
              btn2.dispatchEvent(new Event('change'));
              appendLog('sys', `Virtual Membrane Key 2 clicked -> Button 2 ${btn2.checked ? 'PRESSED' : 'RELEASED'}`);
            }
          } else {
            appendLog('sys', `Virtual Membrane Key ${k} pressed (simulator pulse)`);
          }
        }
      });
    }
  }

  let latestTelemetry = {
    sensors: hid.sensors,
    motors: hid.motors,
    batteryVoltage: hid.batteryVoltage,
    isHighPower: hid.isHighPower,
    firmware: hid.firmwareVersion
  };
  let latestTelemetryReceivedAt = 0;
  let telemetryRenderScheduled = false;

  function scheduleTelemetryRender(data, countPacket = false) {
    latestTelemetry = data;
    latestTelemetryReceivedAt = Date.now();
    if (countPacket) {
      state.frameCount++;
      if (telemetryUi) telemetryUi.frameCount++;
    }
    if (telemetryRenderScheduled) return;

    telemetryRenderScheduled = true;
    requestAnimationFrame(() => {
      telemetryRenderScheduled = false;
      renderTelemetry(latestTelemetry);
    });
  }

  function handleVariableInject(varIndex) {
    if (debuggerUi) debuggerUi.handleVariableInject(varIndex);
  }

  function renderInterpreterStatus(interpreter) {
    if (debuggerUi) debuggerUi.renderInterpreterStatus(interpreter);
  }

  function updateSensorAssignmentControls() {
    sensorAssignmentSelects.forEach((select) => {
      select.disabled = state.sensorAutoDetect;
    });
  }

  function updateSimulatorSensorControls() {
    if (simulatorSensorScenario) simulatorSensorScenario.disabled = !state.simulated;
    if (simulatorUltrasonicPort) simulatorUltrasonicPort.disabled = !state.simulated;
    if (simulatorUltrasonicDistance) simulatorUltrasonicDistance.disabled = !state.simulated;
    if (simulatorUltrasonicMotion) simulatorUltrasonicMotion.disabled = !state.simulated;
    if (simulatorButton1) {
      simulatorButton1.disabled = !state.simulated || Boolean(simulatorButton1Pulse && simulatorButton1Pulse.checked);
    }
    if (simulatorButton1Pulse) simulatorButton1Pulse.disabled = !state.simulated;
    if (simulatorButton2) simulatorButton2.disabled = !state.simulated;
  }

  function markSimulatorSensorScenarioCustom() {
    if (simulatorSensorScenario && state.simulated) {
      simulatorSensorScenario.value = 'custom';
    }
  }

  if (simulatorSensorScenario) {
    simulatorSensorScenario.addEventListener('change', () => {
      try {
        mockBrick.applySensorScenario(simulatorSensorScenario.value);
        simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
        simulatorUltrasonicMotion.checked = mockBrick.ultrasonicMotionEnabled;
        simulatorButton1Pulse.checked = mockBrick.button1PulseEnabled;
        simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
        simulatorButton2.checked = Boolean(mockBrick.sensors.btn2);
        updateSimulatorSensorControls();
        appendLog('sys', `Applied simulator sensor scenario: ${simulatorSensorScenario.selectedOptions[0].text}.`);
      } catch (error) {
        appendLog('err', `Could not apply simulator sensor scenario: ${error.message}`);
      }
    });
  }

  if (simulatorUltrasonicPort) {
    simulatorUltrasonicPort.value = String(mockBrick.ultrasonicPort);
    simulatorUltrasonicPort.addEventListener('change', () => {
      const port = Number(simulatorUltrasonicPort.value);
      mockBrick.setUltrasonicPort(port);
      appendLog('sys', port === 0
        ? 'Simulator ultrasonic sensor disconnected.'
        : `Simulator ultrasonic sensor assigned to input port ${port}.`);
    });
  }
  if (simulatorUltrasonicDistance && simulatorUltrasonicMotion) {
    simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
    simulatorUltrasonicDistance.addEventListener('change', () => {
      try {
        mockBrick.setUltrasonicDistance(Number(simulatorUltrasonicDistance.value));
        simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
        simulatorUltrasonicMotion.checked = false;
        markSimulatorSensorScenarioCustom();
      } catch (error) {
        appendLog('err', `Invalid simulated distance: ${error.message}`);
        simulatorUltrasonicDistance.value = String(mockBrick.sensors.ultrasonicCm);
      }
    });
    simulatorUltrasonicMotion.addEventListener('change', () => {
      mockBrick.setUltrasonicMotionEnabled(simulatorUltrasonicMotion.checked);
      markSimulatorSensorScenarioCustom();
    });
  }
  if (simulatorButton1 && simulatorButton1Pulse && simulatorButton2) {
    simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
    simulatorButton2.checked = Boolean(mockBrick.sensors.btn2);
    simulatorButton1.addEventListener('change', () => {
      mockBrick.setButtonState(1, simulatorButton1.checked);
      if (simulatorButton1Pulse.checked) {
        simulatorButton1Pulse.checked = false;
        mockBrick.setButton1PulseEnabled(false);
      }
      markSimulatorSensorScenarioCustom();
    });
    simulatorButton1Pulse.addEventListener('change', () => {
      mockBrick.setButton1PulseEnabled(simulatorButton1Pulse.checked);
      simulatorButton1.checked = Boolean(mockBrick.sensors.btn1);
      updateSimulatorSensorControls();
      markSimulatorSensorScenarioCustom();
    });
    simulatorButton2.addEventListener('change', () => {
      mockBrick.setButtonState(2, simulatorButton2.checked);
      markSimulatorSensorScenarioCustom();
    });
  }
  updateSimulatorSensorControls();

  sensorAssignmentSelects.forEach((select) => {
    const port = Number(select.dataset.port);
    select.value = String(state.sensorConfigs[port]);
    select.addEventListener('change', () => {
      state.sensorConfigs[port] = Number(select.value);
      if (latestTelemetry) scheduleTelemetryRender(latestTelemetry);
    });
  });
  updateSensorAssignmentControls();

  sensorAutoDetectToggle.addEventListener('change', () => {
    state.sensorAutoDetect = sensorAutoDetectToggle.checked;
    updateSensorAssignmentControls();
    appendLog('sys', `Sensor auto-detect ${state.sensorAutoDetect ? 'enabled' : 'disabled'}`);
    if (latestTelemetry) scheduleTelemetryRender(latestTelemetry);
  });

  /* =========================================================================
     WEBHID ENGINE BINDINGS & TELEMETRY DISPATCH
     ========================================================================= */
  hid.onLog = (msg, type) => {
    appendLog(type === 'danger' ? 'err' : type === 'warning' ? 'warn' : 'sys', msg);
  };

  hid.onStateChange = ({ connected, device }) => {
    latestTelemetryReceivedAt = 0;
    updateConnectionStatus(connected, device ? `${device.productName || "K'NEX Controller"} (HID)` : 'DISCONNECTED');
  };

  hid.onTelemetry = (data) => {
    renderInterpreterStatus(data.interpreter);
    scheduleTelemetryRender(data, true);
  };

  /* =========================================================================
     STUDIO PROXY ENGINE BINDINGS & DUAL-MODE TELEMETRY DISPATCH
     ========================================================================= */
  if (studio) {
    studio.onLog = (msg, type) => {
      appendLog(type === 'danger' ? 'err' : type === 'warning' ? 'warn' : 'sys', msg);
    };

    studio.onStateChange = ({ connected }) => {
      latestTelemetryReceivedAt = 0;
      updateConnectionStatus(connected, connected ? "K'NEX BOX (STUDIO PROXY)" : 'DISCONNECTED');
    };

    studio.onTelemetry = (data) => {
      latestTelemetryReceivedAt = Date.now();
      latestTelemetry = data;
      renderInterpreterStatus(data.interpreter);
      scheduleTelemetryRender(data, true);
    };
  }

  exportControllerDiagnosticsBtn.addEventListener('click', () => {
    try {
      const snapshot = KnexControllerDiagnostics.createSnapshot({
        state,
        hid,
        telemetry: latestTelemetry,
        latestTelemetryReceivedAt,
        capturedAt: Date.now()
      });
      const date = snapshot.capturedAt.slice(0, 10);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const download = document.createElement('a');
      download.href = url;
      download.download = `knexflow-diagnostics-${date}.json`;
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      diagnosticsExportStatus.textContent = 'Current snapshot exported; this file is not historical incident evidence.';
    } catch (error) {
      diagnosticsExportStatus.textContent = `Could not export diagnostics: ${error.message}`;
      appendLog('err', `Diagnostics export failed: ${error.message}`);
    }
  });

  function renderTelemetry(data) {
    if (!data || !Array.isArray(data.sensors)) return;

    if (Array.isArray(data.motors)) {
      const motorKeys = ['A', 'B', 'C', 'D'];
      data.motors.forEach((m, idx) => {
        const key = motorKeys[idx];
        if (key && state.motors[key]) {
          state.motors[key].present = Boolean(m.present);
        }
      });

      // Synchronize live physical Control Box motor telemetry into 2D Virtual Arena twin
      if (virtualArena && !state.simulated) {
        const mA = data.motors[0];
        const mB = data.motors[1];
        if (mA && typeof mA.speed === 'number') {
          const dirA = mA.speed > 0 ? 'fwd' : mA.speed < 0 ? 'rev' : 'stop';
          virtualArena.setMotor('A', dirA, Math.abs(mA.speed));
        }
        if (mB && typeof mB.speed === 'number') {
          const dirB = mB.speed > 0 ? 'fwd' : mB.speed < 0 ? 'rev' : 'stop';
          virtualArena.setMotor('B', dirB, Math.abs(mB.speed));
        }
      }
    }

    const isHidSensors = data.sensors === hid.sensors;
    data.sensors.forEach((sensor) => {
      if (sensor.port < 1 || sensor.port > 6) return;

      const sensorId = state.sensorAutoDetect
        ? (sensor.detectedId ?? sensor.id)
        : state.sensorConfigs[sensor.port];
      const validSensorId = Object.prototype.hasOwnProperty.call(sensorNames, sensorId) ? sensorId : 0;
      const select = document.querySelector(`.sensor-assignment-select[data-port="${sensor.port}"]`);

      if (state.sensorAutoDetect) {
        state.sensorConfigs[sensor.port] = validSensorId;
        if (select) select.value = String(validSensorId);
      }

      sensor.id = validSensorId;
      sensor.name = sensorNames[validSensorId];
      sensor.connected = validSensorId !== 0;
      if (isHidSensors) {
        ['mm', 'pressed', 'light1', 'light2', 'lightDiff', 'rgb', 'hue', 'color', 'proximity'].forEach((key) => {
          delete sensor[key];
        });
        hid.calibrateSensor(sensor.port - 1);
      }
    });

    if (telemetryUi) telemetryUi.renderTelemetry(data);
  }

  const colorSensorLedStates = new Map();
  const sensorsContainer = document.getElementById('sensorsContainer');
  if (sensorsContainer) {
    sensorsContainer.addEventListener('click', async (event) => {
      const toggleButton = event.target.closest('.toggle-color-sensor-led-btn');
      if (!toggleButton) return;
      const row = toggleButton.closest('.sensor-row');
      const port = Number(row && row.dataset.port);
      if (!Number.isInteger(port) || port < 1 || port > 6) return;
      if (!hid.isConnected) {
        if (!state.simulated) {
          appendLog('warn', 'Connect the controller or enable the simulator before toggling the colour sensor LED.');
          return;
        }
      }
      const enabled = !colorSensorLedStates.get(port);
      try {
        await window.knexRobot.setColourSensorLED(port - 1, enabled);
        colorSensorLedStates.set(port, enabled);
        toggleButton.dataset.enabled = String(enabled);
        const dot = toggleButton.querySelector('.led-state-dot');
        const text = toggleButton.querySelector('.led-btn-text');
        if (dot) dot.className = `led-state-dot w-2 h-2 rounded-full ${enabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'} inline-block`;
        if (text) text.textContent = `WHITE LED: ${enabled ? 'ON' : 'OFF'}`;
        appendLog(enabled ? 'success' : 'sys', `Colour sensor illumination LED on input port ${port}: ${enabled ? 'ON' : 'OFF'}`);
      } catch (err) {
        appendLog('err', `Failed to toggle colour sensor LED on port ${port}: ${err.message}`);
      }
    });
  }

  /* =========================================================================
     CONNECTION / DISCONNECTION HANDLER
     ========================================================================= */

  connectBtn.addEventListener('click', async () => {
    if (state.connected) {
      if (state.simulated) {
        mockBrick.stop();
        window.clearInterval(simulatorTimer);
        simulatorTimer = null;
        state.connected = false;
        state.simulated = false;
        simulatorToggle.checked = false;
        updateConnectionStatus(false, 'SIMULATOR STOPPED');
      } else if (studio && studio.isConnected) {
        studio.disconnect();
        updateConnectionStatus(false, 'DISCONNECTED');
      } else {
        await hid.disconnect();
        if (serial.isConnected) await serial.disconnect();
        updateConnectionStatus(false, 'DISCONNECTED');
      }
    } else {
      if (state.transportMode === 'hid') {
        if (!KnexHidEngine.isSupported()) {
          appendLog('warn', 'WebHID API is not available in this browser. Falling back to Local Python Studio Proxy...');
          state.transportMode = 'studio';
          if (transportSelect) transportSelect.value = 'studio';
        } else {
          try {
            appendLog('sys', `Requesting USB HID connection for K'NEX Education Controller (VID: 0x2A3A, PID: 0x03E8)...`);
            await hid.connect();
            updateConnectionStatus(true, `K'NEX BOX (USB HID)`);
            return;
          } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            if (/No K'NEX Robotics Control Box was selected/i.test(msg)) {
              appendLog('warn', `${msg} Click CONNECT CONTROLLER again to select the device.`);
              return;
            }
            if (studio && await studio.checkServer()) {
              appendLog('warn', `HID Connection failed (${msg}). Local Studio server detected — falling back to Studio proxy...`);
              state.transportMode = 'studio';
              if (transportSelect) transportSelect.value = 'studio';
            } else {
              appendLog('err', `HID Connection failed: ${msg}`);
              return;
            }
          }
        }
      }

      if (state.transportMode === 'studio') {
        if (!studio) {
          appendLog('err', 'Studio client module is not loaded.');
          return;
        }
        try {
          appendLog('sys', 'Connecting to Local Python Studio Proxy (/api/telemetry)...');
          await studio.connect();
          updateConnectionStatus(true, "K'NEX BOX (STUDIO PROXY)");
        } catch (err) {
          appendLog('err', `Studio proxy connection failed: ${err.message}`);
        }
      } else if (state.transportMode === 'serial') {
        try {
          appendLog('sys', `Requesting Web Serial port...`);
          await serial.connect({ baudRate: 9600 });
          updateConnectionStatus(true, `SERIAL CONNECTED`);
        } catch (err) {
          appendLog('err', `Serial Connection failed: ${err.message}`);
        }
      }
    }
  });

  function updateConnectionStatus(connected, label) {
    state.connected = connected;
    if (!connected) latestTelemetry.interpreter = null;
    renderInterpreterStatus(latestTelemetry.interpreter);
    if (connected) {
      comStatusText.innerHTML = `
        <span class="relative flex h-2 w-2">
          <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
        </span>
        ${label}
      `;
      comStatusText.className = 'text-emerald-400 font-bold flex items-center gap-1.5';
      connectBtnText.textContent = 'DISCONNECT';
      connectBtn.classList.replace('from-orange-500', 'from-rose-600');
      connectBtn.classList.replace('to-amber-500', 'to-red-700');
      connectBtn.classList.replace('hover:from-orange-400', 'hover:from-rose-500');
      connectBtn.classList.replace('hover:to-amber-400', 'hover:to-red-600');
      connectBtn.classList.replace('text-slate-950', 'text-white');
      pollStatusBadge.textContent = 'STREAMING';
      pollStatusBadge.className = 'text-emerald-400 font-bold';
      if (powerBandBadge && powerBandBadge.textContent === 'OFFLINE') {
        powerBandBadge.textContent = 'STREAMING...';
        powerBandBadge.className = 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-800 font-bold';
      }
    } else {
      comStatusText.innerHTML = `
        <span class="relative flex h-2 w-2">
          <span class="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
        </span>
        DISCONNECTED
      `;
      comStatusText.className = 'text-rose-400 font-bold flex items-center gap-1.5';
      connectBtnText.textContent = 'CONNECT CONTROLLER';
      connectBtn.classList.replace('from-rose-600', 'from-orange-500');
      connectBtn.classList.replace('to-red-700', 'to-amber-500');
      connectBtn.classList.replace('hover:from-rose-500', 'hover:from-orange-400');
      connectBtn.classList.replace('hover:to-red-600', 'hover:to-amber-400');
      connectBtn.classList.replace('text-white', 'text-slate-950');
      pollStatusBadge.textContent = 'IDLE';
      pollStatusBadge.className = 'text-slate-400 font-semibold';
      fpsCounter.textContent = '0 Hz';
      if (batteryVoltageVal) batteryVoltageVal.textContent = '-- V';
      if (powerBandBadge) {
        powerBandBadge.textContent = 'OFFLINE';
        powerBandBadge.className = 'text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400';
      }
    }
  }

  function buildSimulatedTelemetry() {
    const sensors = [];
    for (let port = 1; port <= 6; port++) {
      if (port === mockBrick.ultrasonicPort) {
        const cm = Number(mockBrick.sensors.ultrasonicCm || 35);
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
        const pressed = port === 1 ? Boolean(mockBrick.sensors.btn1) : Boolean(mockBrick.sensors.btn2);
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
      } else if (port === 3 && virtualArena) {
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
    return {
      sensors,
      motors: ['A', 'B', 'C', 'D'].map((port, idx) => ({
        port,
        present: (mockBrick && mockBrick.motors && mockBrick.motors[idx] && (mockBrick.motors[idx].present ?? (mockBrick.motors[idx].speed > 0 || (virtualArena ? idx < (virtualArena.motorCount || 2) : idx < 2)))) || false,
        speed: mockBrick.motors[idx] ? mockBrick.motors[idx].speed : 0,
        dir: mockBrick.motors[idx] && mockBrick.motors[idx].dir === 2 ? 'rev' : 'fwd',
        appliedPower: mockBrick.motors[idx] ? mockBrick.motors[idx].speed : 0,
        error: false
      })),
      batteryVoltage: 9.0,
      isHighPower: true,
      firmware: 'SIM-1.0',
      interpreter: null
    };
  }

  simulatorToggle.addEventListener('change', () => {
    if (simulatorToggle.checked) {
      if (hid.isConnected || serial.isConnected) {
        simulatorToggle.checked = false;
        appendLog('warn', 'Disconnect the physical controller before enabling the simulator.');
        return;
      }

      state.simulated = true;
      mockBrick.start(() => {});
      updateSimulatorSensorControls();
      scheduleTelemetryRender(buildSimulatedTelemetry(), true);
      simulatorTimer = window.setInterval(() => {
        mockBrick.processHostData(new Uint8Array(), 'binary');
        scheduleTelemetryRender(buildSimulatedTelemetry(), true);
      }, 100);
      updateConnectionStatus(true, "VIRTUAL K'NEX BRICK (SIM)");
      appendLog('sys', "Virtual K'NEX Brick simulator enabled.");
      return;
    }

    if (state.simulated) {
      mockBrick.stop();
      window.clearInterval(simulatorTimer);
      simulatorTimer = null;
      state.simulated = false;
      updateSimulatorSensorControls();
      updateConnectionStatus(false, 'SIMULATOR STOPPED');
      appendLog('sys', "Virtual K'NEX Brick simulator stopped.");
    }
  });

  if (tetheredModeToggle) {
    tetheredModeToggle.addEventListener('change', () => {
      state.tetheredMode = Boolean(tetheredModeToggle.checked);
      appendLog(
        state.tetheredMode ? 'success' : 'sys',
        state.tetheredMode
          ? 'USB Tethered RPC Mode enabled: Browser execution streams 50 Hz motor/LED packets and reads live hardware sensors.'
          : 'USB Tethered RPC Mode disabled.'
      );
    });
  }

  function renderResourceProfileBar(profile) {
    if (!profile || typeof profile !== 'object') return;
    const regsUsed = Number(profile.registersUsed ?? 0);
    const regsMax = Number(profile.registersMax ?? 16);
    const threadsUsed = Number(profile.threadsUsed ?? 1);
    const threadsMax = Number(profile.threadsMax ?? 16);
    const flashUsed = Number(profile.bytecodeBytes ?? 136);
    const flashMax = Number(profile.bytecodeMax ?? 16384);
    const flashPct = ((flashUsed / Math.max(1, flashMax)) * 100).toFixed(1);
    const audioKb = (Number(profile.soundBytesUsed ?? 0) / 1024).toFixed(1);
    const audioMaxKb = (Number(profile.soundBytesMax ?? 131072) / 1024).toFixed(1);
    const warnings = Array.isArray(profile.warnings) ? profile.warnings : [];

    if (resourceRamPill) {
      resourceRamPill.textContent = `RAM: ${regsUsed}/${regsMax}`;
      resourceRamPill.className = regsUsed >= 14
        ? 'rounded bg-amber-950/80 text-amber-300 px-2 py-0.5 border border-amber-700 font-bold'
        : 'rounded bg-slate-900 px-2 py-0.5 border border-slate-800';
    }
    if (resourceThreadsPill) {
      resourceThreadsPill.textContent = `Threads: ${threadsUsed}/${threadsMax}`;
    }
    if (resourceFlashPill) {
      resourceFlashPill.textContent = `Flash: ${flashUsed}/${flashMax} B (${flashPct}%)`;
      resourceFlashPill.className = flashUsed >= flashMax * 0.8
        ? 'rounded bg-amber-950/80 text-amber-300 px-2 py-0.5 border border-amber-700 font-bold'
        : 'rounded bg-slate-900 px-2 py-0.5 border border-slate-800';
    }
    if (resourceAudioPill) {
      resourceAudioPill.textContent = `Audio: ${audioKb}/${audioMaxKb} KB`;
    }
    if (resourceProfileWarning) {
      if (warnings.length > 0) {
        resourceProfileWarning.textContent = `⚠ ${warnings[0]}`;
        resourceProfileWarning.classList.remove('hidden');
      } else {
        resourceProfileWarning.textContent = '';
        resourceProfileWarning.classList.add('hidden');
      }
    }
  }

  window.knexRobot = {
    isReady: () => hid.isConnected || (studio && studio.isConnected) || state.simulated,
    isTetheredMode: () => Boolean(state.tetheredMode),
    setTetheredMode: (enabled) => {
      state.tetheredMode = Boolean(enabled);
      if (tetheredModeToggle) tetheredModeToggle.checked = state.tetheredMode;
      return state.tetheredMode;
    },
    lastTraceStep: null,
    traceHistory: [],
    onTraceStep: null,
    traceStep: async (stepInfo, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const normalized = typeof stepInfo === 'string'
        ? { blockId: stepInfo, line: null }
        : {
            blockId: stepInfo && stepInfo.blockId ? String(stepInfo.blockId) : null,
            line: stepInfo && Number.isInteger(stepInfo.line) ? stepInfo.line : null
          };
      window.knexRobot.lastTraceStep = normalized;
      window.knexRobot.traceHistory.push(normalized);
      if (window.knexRobot.traceHistory.length > 200) {
        window.knexRobot.traceHistory.shift();
      }
      if (normalized.blockId && window.__knexWorkspace && typeof window.__knexWorkspace.highlightBlock === 'function') {
        window.__knexWorkspace.highlightBlock(normalized.blockId);
      }
      const gutter = document.getElementById('textCodeGutter');
      if (gutter && Array.isArray(gutter.children)) {
        gutter.children.forEach((child, idx) => {
          const lineNum = Number(child.getAttribute && child.getAttribute('data-line')) || (idx + 1);
          if (normalized.line !== null && lineNum === normalized.line) {
            child.classList.add('active-exec-line');
          } else {
            child.classList.remove('active-exec-line');
          }
        });
      }
      if (typeof window.knexRobot.onTraceStep === 'function') {
        await window.knexRobot.onTraceStep(normalized, signal);
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      return normalized;
    },
    clearTrace: () => {
      window.knexRobot.lastTraceStep = null;
      if (window.__knexWorkspace && typeof window.__knexWorkspace.highlightBlock === 'function') {
        window.__knexWorkspace.highlightBlock(null);
      }
      const gutter = document.getElementById('textCodeGutter');
      if (gutter && Array.isArray(gutter.children)) {
        gutter.children.forEach(child => {
          if (child && child.classList) child.classList.remove('active-exec-line');
        });
      }
    },
    updateResourceProfile: (profile) => {
      renderResourceProfileBar(profile);
      return profile;
    },
    setMotor: async (motorId, dir, speed, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected) && !state.simulated) {
        throw new Error('Connect using USB HID / Studio Proxy or enable the simulator before running a program.');
      }
      if (!Object.prototype.hasOwnProperty.call(state.motors, motorId)) {
        throw new RangeError(`Unknown motor port: ${motorId}`);
      }
      await updateMotor(motorId, dir, speed);
      if (signal && signal.aborted) throw new Error('Program stopped.');
    },
    stopAllMotors: async (signal) => {
      for (const motorId of ['A', 'B', 'C', 'D']) {
        await window.knexRobot.stopMotor(motorId, signal);
      }
    },
    stopMotor: async (motorId, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected) && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }
      if (!Object.prototype.hasOwnProperty.call(state.motors, motorId)) {
        throw new RangeError(`Unknown motor port: ${motorId}`);
      }
      await updateMotor(motorId, 'stop', 0, false);
      if (hid.isConnected) {
        await hid.stopMotor(motorId.charCodeAt(0) - 65);
      } else if (studio && studio.isConnected) {
        const payload = {};
        payload[`motor${motorId}`] = 0;
        await studio.drive(payload);
      } else {
        mockBrick.setMotor(motorId, 'stop', 0);
      }
      if (virtualArena) {
        virtualArena.setMotor(motorId, 'stop', 0);
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
    },
    stopAll: triggerEmergencyStop,
    wait: (seconds, signal) => {
      if (signal && signal.aborted) return Promise.reject(new Error('Program stopped.'));
      const ms = Math.max(0, Math.round(Number(seconds) * 1000));
      return new Promise((resolve, reject) => {
        let timer = null;
        let onAbort = null;
        onAbort = () => {
          if (timer) clearTimeout(timer);
          reject(new Error('Program stopped.'));
        };
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        timer = setTimeout(() => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
      });
    },
    rotateMotor: async (motorId, dir, rotations, speed, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (rotations <= 0) return;
      const port = (motorId || 'A').toUpperCase();
      const normDir = (dir === 'fwd' || dir === 'forward') ? 'fwd' : 'rev';
      const normSpeed = Math.max(1, Math.min(100, Number(speed) || 40));

      // Calibrated physical motor rate: 100% speed = 169.65 RPM. Revs/sec = 169.65 * (speed / 100) / 60
      const revsPerSec = (169.65 * (normSpeed / 100.0)) / 60.0;
      const durationSec = Math.max(0.02, Number(rotations) / revsPerSec);

      await window.knexRobot.setMotor(port, normDir, normSpeed, signal);
      try {
        await window.knexRobot.wait(durationSec, signal);
      } finally {
        await window.knexRobot.stopMotor(port, signal);
      }
    },
    rotateMotorPair: async (m1, dir1, spd1, m2, dir2, spd2, rotations, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (rotations <= 0) return;
      const port1 = (m1 || 'A').toUpperCase();
      const port2 = (m2 || 'B').toUpperCase();
      const normDir1 = (dir1 === 'fwd' || dir1 === 'forward') ? 'fwd' : 'rev';
      const normDir2 = (dir2 === 'fwd' || dir2 === 'forward') ? 'fwd' : 'rev';
      const normSpd1 = Math.max(1, Math.min(100, Number(spd1) || 40));
      const normSpd2 = Math.max(1, Math.min(100, Number(spd2) || 40));

      const rps1 = (169.65 * (normSpd1 / 100.0)) / 60.0;
      const rps2 = (169.65 * (normSpd2 / 100.0)) / 60.0;
      const durationSec = Math.max(0.02, Math.max(Number(rotations) / rps1, Number(rotations) / rps2));

      await Promise.all([
        window.knexRobot.setMotor(port1, normDir1, normSpd1, signal),
        window.knexRobot.setMotor(port2, normDir2, normSpd2, signal)
      ]);
      try {
        await window.knexRobot.wait(durationSec, signal);
      } finally {
        await Promise.all([
          window.knexRobot.stopMotor(port1, signal),
          window.knexRobot.stopMotor(port2, signal)
        ]);
      }
    },
    navigateToWaypoint: async (targetX, targetY, speed, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const normSpeed = Math.max(1, Math.min(100, Number(speed) || 40));

      if (virtualArena && virtualArena.robot) {
        // Differential drive heading alignment & linear pursuit
        const currentX = virtualArena.robot.x;
        const currentY = virtualArena.robot.y;
        const currentHeading = virtualArena.robot.heading;

        const deltaX = Number(targetX) - currentX;
        const deltaY = Number(targetY) - currentY;
        const distanceMm = Math.hypot(deltaX, deltaY);

        if (distanceMm < 5.0) return;

        // Desired heading angle in [-PI, PI]
        const targetHeading = Math.atan2(deltaY, deltaX);
        let headingError = targetHeading - currentHeading;
        while (headingError > Math.PI) headingError -= 2 * Math.PI;
        while (headingError < -Math.PI) headingError += 2 * Math.PI;

        const degError = headingError * (180.0 / Math.PI);
        if (Math.abs(degError) > 2.0) {
          const isRight = degError > 0;
          const turnRotations = +((Math.abs(degError) / 360.0) * (135.0 / 54.0)).toFixed(3);
          await window.knexRobot.rotateMotorPair(
            'A', isRight ? 'fwd' : 'rev', normSpeed,
            'B', isRight ? 'rev' : 'fwd', normSpeed,
            turnRotations, signal
          );
        }

        // Linear drive distance
        const driveRotations = +(distanceMm / (Math.PI * 54.0)).toFixed(3);
        await window.knexRobot.rotateMotorPair(
          'A', 'fwd', normSpeed,
          'B', 'fwd', normSpeed,
          driveRotations, signal
        );
      } else {
        const distanceCm = Math.hypot(Number(targetX), Number(targetY)) / 10.0;
        const rotations = +(distanceCm / (Math.PI * 5.4)).toFixed(3);
        await window.knexRobot.rotateMotorPair(
          'A', 'fwd', normSpeed,
          'B', 'fwd', normSpeed,
          rotations, signal
        );
      }
    },
    displayText: async (lineIndex, rawText, variables, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const lineNum = Math.max(1, Math.min(4, Math.floor(Number(lineIndex) || 0) + 1));
      let text = String(rawText || '');
      if (variables) {
        text = text.replace(/\{([a-zA-Z0-9_]+(\[[0-9]+\])?)\}/g, (match, key) => {
          if (key.includes('[')) {
            const [arrName, idxPart] = key.split('[');
            const idx = parseInt(idxPart, 10);
            if (variables[arrName] && variables[arrName][idx] !== undefined) {
              return String(variables[arrName][idx]);
            }
          }
          if (variables[key] !== undefined) {
            return String(variables[key]);
          }
          return match;
        });
      }
      if (typeof telemetryUi !== 'undefined' && telemetryUi) {
        if (!telemetryUi.lcdLines) telemetryUi.lcdLines = {};
        telemetryUi.lcdLines[lineNum] = text;
        telemetryUi.renderVirtualLcd();
      }
      appendLog('sys', `[LCD L${lineNum}] ${text}`);
      if (signal && signal.aborted) throw new Error('Program stopped.');
    },
    clearDisplay: async (signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (typeof telemetryUi !== 'undefined' && telemetryUi) {
        telemetryUi.lcdLines = { 1: '', 2: '', 3: '', 4: '' };
        telemetryUi.renderVirtualLcd();
      }
      appendLog('sys', '[LCD] Screen cleared.');
      if (signal && signal.aborted) throw new Error('Program stopped.');
    },
    setColourSensorLED: async (portIndex, turnOn, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      const port = KnexProtocolEngine.normalizeSensorPortIndex(portIndex);

      if (hid.isConnected) {
        await hid.setColourSensorLED(port, Boolean(turnOn));
      } else {
        mockBrick.setColourSensorLED(port, Boolean(turnOn));
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return Boolean(turnOn);
    },
    setColorSensorLED: async (portIndex, turnOn, signal) => {
      return window.knexRobot.setColourSensorLED(portIndex, turnOn, signal);
    },
    setOutputValue: async (outputIndex, outputValue, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      const output = KnexProtocolEngine.normalizeOutputIndex(outputIndex);

      const normalizedValue = KnexProtocolEngine.normalizeOutputValue(outputValue).enumValue;

      if (hid.isConnected) {
        await hid.setOutputValue(output, normalizedValue);
      } else {
        mockBrick.setOutputValue(output, normalizedValue);
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return normalizedValue;
    },
    startControlProgram: async (singleStep = false, signal, { force = false } = {}) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected) && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      if (hid.isConnected) {
        if (!force && !hid.stagedDevelopmentProgram) {
          throw new Error(
            'Stage or run a development program (Slot 255) first. Direct CP_Start has no slot selector and executes volatile slot 255.'
          );
        }
        await hid.startControlProgram({ force: true, singleStep });
      } else if (studio && studio.isConnected) {
        await studio.runDev({ singleStep });
      } else {
        mockBrick.log(`Control program ${singleStep ? 'single-step' : 'start'} requested (simulated).`);
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return singleStep;
    },
    stopControlProgram: async (signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      if (hid.isConnected) {
        await hid.stopControlProgram();
      } else {
        mockBrick.log('Control program stop requested (simulated).');
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    },
    pauseControlProgram: async (signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      if (hid.isConnected) {
        await hid.pauseControlProgram();
      } else {
        mockBrick.log('Control program pause requested (simulated).');
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    },
    resumeControlProgram: async (signal, { force = true } = {}) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      if (hid.isConnected) {
        await hid.resumeControlProgram({ force });
      } else {
        mockBrick.log('Control program resume requested (simulated).');
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    },
    singleStepControlProgram: async (signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      if (hid.isConnected) {
        await hid.singleStepControlProgram();
      } else {
        mockBrick.log('Control program single step requested (simulated).');
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    },
    setVariable: async (variableIndex, value, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      const idx = Number(variableIndex);
      const val = Number(value);
      if (!Number.isInteger(idx) || idx < 0 || idx > 255) {
        throw new RangeError(`Variable index must be an integer between 0 and 255 (got ${variableIndex}).`);
      }
      if (!Number.isFinite(val)) {
        throw new TypeError(`Variable value must be a finite number (got ${value}).`);
      }

      if (hid.isConnected) {
        await hid.setVariable(idx, val);
      } else {
        mockBrick.log(`Set variable ${idx} = ${val} (simulated).`);
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return { index: idx, value: val };
    },
    playSound: async (soundId, action = 1, volume = 50, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      protocol.buildOutputSoundInstruction(0, soundId, action, volume);
      let result;
      if (hid.isConnected) {
        await hid.playSound(soundId, action, volume, 0);
      } else {
        result = mockBrick.playSound(soundId, action, volume, 0);
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return result;
    },
    playSynthEffect: async (effectName, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (audioRuntime) return audioRuntime.playSynthEffect(effectName, signal);
      return true;
    },
    playCustomSynth: async (params, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (audioRuntime) return audioRuntime.playCustomSynth(params, signal);
      return true;
    },
    playTone: async (freq, durationSec = 0.5, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing tone ${freq} Hz (${durationSec}s) on computer speakers via Web Audio API.`);
      if (typeof telemetryUi !== 'undefined' && telemetryUi && (!telemetryUi.lcdLines || !telemetryUi.lcdLines[4])) {
        if (!telemetryUi.lcdLines) telemetryUi.lcdLines = {};
        const oldL4 = telemetryUi.lcdLines[4];
        telemetryUi.lcdLines[4] = `TONE: ${freq}Hz (${durationSec}s)`;
        telemetryUi.renderVirtualLcd();
        setTimeout(() => {
          if (telemetryUi.lcdLines[4] === `TONE: ${freq}Hz (${durationSec}s)`) {
            telemetryUi.lcdLines[4] = oldL4;
            telemetryUi.renderVirtualLcd();
          }
        }, Math.round(durationSec * 1000));
      }
      if (audioRuntime) return audioRuntime.playTone(freq, durationSec, signal);
      return true;
    },
    playNote: async (noteName, durationSec = 0.5, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing note ${noteName} (${durationSec}s) on computer speakers via Web Audio API.`);
      if (typeof telemetryUi !== 'undefined' && telemetryUi && (!telemetryUi.lcdLines || !telemetryUi.lcdLines[4])) {
        if (!telemetryUi.lcdLines) telemetryUi.lcdLines = {};
        const oldL4 = telemetryUi.lcdLines[4];
        telemetryUi.lcdLines[4] = `NOTE: ${noteName} (${durationSec}s)`;
        telemetryUi.renderVirtualLcd();
        setTimeout(() => {
          if (telemetryUi.lcdLines[4] === `NOTE: ${noteName} (${durationSec}s)`) {
            telemetryUi.lcdLines[4] = oldL4;
            telemetryUi.renderVirtualLcd();
          }
        }, Math.round(durationSec * 1000));
      }
      if (audioRuntime) return audioRuntime.playNote(noteName, durationSec, signal);
      return true;
    },
    playMelody: async (melodyName, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing melody "${melodyName}" on computer speakers via Web Audio API.`);
      if (audioRuntime) return audioRuntime.playMelody(melodyName, signal);
      return true;
    },
    storeCompiledProgram: async (slot, compiledProgram, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected)) {
        throw new Error('Connect the physical controller before storing a compiled program.');
      }

      if (hid.isConnected) {
        const upload = await hid.uploadCompiledProgram(slot, compiledProgram);
        if (signal && signal.aborted) throw new Error('Program stopped.');
        return upload;
      } else if (studio && studio.isConnected) {
        const encodeBase64 = (arr) => {
          if (!arr || arr.length === 0) return '';
          let binary = '';
          const bytes = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          return btoa(binary);
        };
        const manifest = {
          name: compiledProgram.name || 'Studio Program',
          slot,
          controlProgramLength: compiledProgram.controlProgramLength,
          controlProgram: encodeBase64(compiledProgram.controlProgram),
          imageLength: compiledProgram.imageLength || 0,
          imageArea: compiledProgram.imageArea ? encodeBase64(compiledProgram.imageArea) : '',
          soundLength: compiledProgram.soundLength || 0,
          soundArea: compiledProgram.soundArea ? encodeBase64(compiledProgram.soundArea) : '',
          soundChecksum: compiledProgram.soundChecksum || 0
        };
        const res = await studio.upload(slot, manifest);
        if (signal && signal.aborted) throw new Error('Program stopped.');
        return {
          slot: res.slot !== undefined ? res.slot : slot,
          nameVerified: true,
          programName: res.programName || compiledProgram.name || 'Studio Program'
        };
      }
    },
    prepareCompiledProgramPackage: (manifest, slotOverride) => {
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw new TypeError('Compiler package must be a JSON object.');
      }
      const decodeBase64 = (value, name) => {
        if (typeof value !== 'string') throw new TypeError(`${name} must be base64 text.`);
        let decoded;
        try {
          decoded = atob(value);
        } catch {
          throw new TypeError(`${name} contains invalid base64 data.`);
        }
        return Uint8Array.from(decoded, character => character.charCodeAt(0));
      };
      const controlProgram = decodeBase64(manifest.controlProgram, 'controlProgram');
      if (controlProgram.length !== 32768) {
        throw new RangeError('controlProgram must decode to exactly 32768 bytes.');
      }

      let soundArea = { bytes: new Uint8Array(), usableLength: 0, checksum: 0, soundCount: 0 };
      if (manifest.soundArea !== undefined) {
        if (manifest.compressedSounds !== undefined) {
          throw new TypeError('Provide either a compiler soundArea or compressedSounds, not both.');
        }
        soundArea = KnexProtocolEngine.validateCompiledSoundArea(
          decodeBase64(manifest.soundArea, 'soundArea'),
          manifest.soundLength,
          manifest.soundChecksum
        );
      } else if (manifest.compressedSounds !== undefined) {
        if (!Array.isArray(manifest.compressedSounds) || manifest.compressedSounds.length === 0) {
          throw new TypeError('compressedSounds must contain one or more compiler-compressed sound files in sound-ID order.');
        }
        soundArea = KnexProtocolEngine.buildSoundArea(
          manifest.compressedSounds.map((value, index) => decodeBase64(value, `compressedSounds[${index}]`))
        );
      }

      let imageArea = manifest.imageArea === undefined
        ? new Uint8Array()
        : decodeBase64(manifest.imageArea, 'imageArea');
      let imageLength = Number(manifest.imageLength || 0);

      if ((!imageArea || imageArea.length === 0 || imageLength === 0) && typeof window !== 'undefined' && window.__knexLcdStudio && typeof window.__knexLcdStudio.buildImageArea === 'function') {
        const studioImg = window.__knexLcdStudio.buildImageArea();
        if (studioImg && studioImg.usableLength > 0) {
          imageArea = studioImg.area;
          imageLength = studioImg.usableLength;
        }
      }

      if (imageArea.length !== 0 && imageArea.length !== 32768) {
        throw new RangeError('imageArea must decode to exactly 32768 bytes when provided.');
      }

      const rawSlot = Number(slotOverride === undefined ? manifest.slot : slotOverride);
      if (!Number.isInteger(rawSlot) || (rawSlot !== -1 && rawSlot !== 255 && (rawSlot < 0 || rawSlot > 9))) {
        throw new RangeError('Program slot must be an integer from 0 to 9, or 255 for development slot.');
      }
      const slot = rawSlot === 255 ? -1 : rawSlot;
      const controlProgramLength = Number(manifest.controlProgramLength);
      if (!Number.isInteger(controlProgramLength) || controlProgramLength < 1 || controlProgramLength > 32768) {
        throw new RangeError('controlProgramLength must be an integer from 1 to 32768.');
      }
      if (!Number.isInteger(imageLength) || imageLength < 0 || imageLength > imageArea.length) {
        throw new RangeError('imageLength must be an integer within the supplied image area.');
      }

      const preparedResult = {
        slot,
        name: typeof manifest.name === 'string' ? manifest.name : 'Compiled Blockly program',
        soundCount: soundArea.soundCount,
        compiledProgram: {
          controlProgram,
          controlProgramLength,
          imageArea,
          imageLength,
          soundArea: soundArea.bytes,
          soundLength: soundArea.usableLength,
          soundChecksum: soundArea.checksum,
          programName: typeof manifest.name === 'string' ? manifest.name : 'Compiled Blockly program'
        }
      };
      if (typeof KnexProgramPackageInspector !== 'undefined' && KnexProgramPackageInspector.profilePackage) {
        renderResourceProfileBar(KnexProgramPackageInspector.profilePackage(manifest, preparedResult));
      } else if (manifest.resourceProfile) {
        renderResourceProfileBar(manifest.resourceProfile);
      }
      return preparedResult;
    },
    compileBlocklyWorkspace: async (workspaceXml, programName, options = {}) => {
      if (typeof workspaceXml !== 'string' || workspaceXml.length === 0 || workspaceXml.length > 1024 * 1024) {
        throw new TypeError('Blockly workspace XML must be present and smaller than 1 MB.');
      }
      let imageArea = options && options.imageArea;
      let imageLength = options && options.imageLength;
      if (!imageArea && typeof window !== 'undefined' && window.__knexLcdStudio && typeof window.__knexLcdStudio.getImageAreaBase64 === 'function') {
        const studioImg = window.__knexLcdStudio.getImageAreaBase64();
        if (studioImg) {
          imageArea = studioImg.imageArea;
          imageLength = studioImg.imageLength;
        }
      }
      const requestPayload = { workspaceXml, programName };
      if (imageArea) {
        requestPayload.imageArea = imageArea;
        requestPayload.imageLength = imageLength;
      }
      const response = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload)
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error(`Compiler service returned an invalid response (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(result && typeof result.error === 'string'
          ? result.error
          : `Compiler service failed (HTTP ${response.status}).`);
      }
      if (imageArea && (!result.imageArea || result.imageLength === 0)) {
        result.imageArea = imageArea;
        result.imageLength = imageLength || 32768;
      }
      if (result && result.resourceProfile) {
        renderResourceProfileBar(result.resourceProfile);
      }
      return result;
    },
    isPhysicalControllerConnected: () => hid.isConnected || (studio && studio.isConnected),
    uploadCompiledProgram: async (slot, compiledProgram, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected)) {
        throw new Error('Connect the physical controller before uploading a compiled program.');
      }

      const upload = await window.knexRobot.storeCompiledProgram(slot, compiledProgram, signal);
      if (signal && signal.aborted) throw new Error('Program stopped.');
      return upload;
    },
    stageDevelopmentProgram: async (compiledProgram) => {
      if (!hid.isConnected) {
        throw new Error('Connect the physical controller before staging a development program.');
      }
      return hid.stageDevelopmentProgram(compiledProgram);
    },
    startStagedDevelopmentProgramOnce: async () => {
      if (!hid.isConnected) {
        throw new Error('Connect the physical controller before starting the staged development program.');
      }
      return hid.startStagedDevelopmentProgramOnce();
    },
    runDevelopmentProgram: async (compiledProgram, options = {}) => {
      if (!hid.isConnected && (!studio || !studio.isConnected)) {
        throw new Error('Connect the physical controller before running on hardware.');
      }
      if (hid.isConnected) {
        return hid.runDevelopmentProgram(compiledProgram, options);
      } else {
        return studio.runDev(compiledProgram, options);
      }
    },
    stopSound: async (signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (hid.isConnected) {
        await hid.stopControlProgram();
      }
      return true;
    },
    setColourSensorGain: async (portIndex, gain, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && !state.simulated) {
        throw new Error('Connect using USB HID or enable the simulator before running a program.');
      }

      const port = KnexProtocolEngine.normalizeSensorPortIndex(portIndex);
      const sensitivity = KnexProtocolEngine.normalizeColorSensorGain(gain);

      if (hid.isConnected) {
        await hid.setColourSensorGain(port, sensitivity);
      } else {
        mockBrick.setColourSensorGain(port, sensitivity);
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return sensitivity;
    },
    distanceValue: (port, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      let sensor;
      if (state.simulated) {
        sensor = mockBrick.ultrasonicSensor(port);
      } else {
        if (!state.connected || !hid.isConnected) {
          throw new Error('Distance sensor readings are unavailable while the controller is disconnected.');
        }
        if (Date.now() - latestTelemetryReceivedAt > 1500) {
          throw new Error('Distance sensor telemetry is stale; wait for a fresh controller reading.');
        }
        sensor = latestTelemetry.sensors.find(item => item.port === port);
      }
      return KnexProtocolEngine.distanceMillimeters(sensor, port);
    },
    buttonValue: (port, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (state.simulated) {
        return mockBrick.buttonValue(port);
      }
      if (!state.connected || !hid.isConnected) {
        throw new Error('Push-button readings are unavailable while the controller is disconnected.');
      }
      if (Date.now() - latestTelemetryReceivedAt > 1500) {
        throw new Error('Push-button telemetry is stale; wait for a fresh controller reading.');
      }
      const sensor = latestTelemetry.sensors.find(item => item.port === port);
      const detectedSensorId = sensor && (sensor.detectedId || sensor.reportedId || 0);
      if (!sensor || !sensor.connected || sensor.id !== 3 || detectedSensorId !== 3 ||
          (sensor.value !== 0 && sensor.value !== 1)) {
        throw new Error(`A connected push-button sensor with a valid reading is required on input port ${port}.`);
      }
      return sensor.value;
    },
    colorValue: (port, signal) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (state.simulated) {
        if (virtualArena && virtualArena.sensors) {
          return virtualArena.sensors.color.toLowerCase();
        }
        return 'white';
      }
      if (!state.connected || !hid.isConnected) {
        throw new Error('Colour sensor readings are unavailable while the controller is disconnected.');
      }
      if (Date.now() - latestTelemetryReceivedAt > 1500) {
        throw new Error('Colour sensor telemetry is stale; wait for a fresh controller reading.');
      }
      const sensor = latestTelemetry.sensors.find(item => item.port === port);
      const detectedSensorId = sensor && (sensor.detectedId || sensor.reportedId || 0);
      if (!sensor || !sensor.connected || sensor.id !== 2 ||
          (detectedSensorId !== 0 && detectedSensorId !== 2) ||
          !sensor.color || !sensor.color.name) {
        throw new Error(`A connected colour/light sensor is required on input port ${port}.`);
      }
      return sensor.color.name.toLowerCase();
    },
    lightValue: (port, signal, channel = 'light') => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (state.simulated) {
        if (virtualArena && virtualArena.sensors) {
          const s = virtualArena.sensors;
          if (channel === 'light') return Math.round((s.light1 / 1023) * 100);
          if (channel === 'light2') return Math.round((s.light2 / 1023) * 100);
          if (channel === 'lightdiff') return Math.round(((s.lightDiff + 1023) / 2046) * 100);
        }
        return 50;
      }
      if (!state.connected || !hid.isConnected) {
        throw new Error('Light sensor readings are unavailable while the controller is disconnected.');
      }
      if (Date.now() - latestTelemetryReceivedAt > 1500) {
        throw new Error('Light sensor telemetry is stale; wait for a fresh controller reading.');
      }
      const sensor = latestTelemetry.sensors.find(item => item.port === port);
      const detectedSensorId = sensor && (sensor.detectedId || sensor.reportedId || 0);
      const readingKey = {
        light: 'light1',
        light2: 'light2',
        lightdiff: 'lightDiff'
      }[channel];
      if (!readingKey) {
        throw new Error(`Unsupported light sensor channel "${channel}".`);
      }
      if (!sensor || !sensor.connected || sensor.id !== 2 ||
          (detectedSensorId !== 0 && detectedSensorId !== 2) ||
          !Number.isFinite(sensor[readingKey]) || sensor[readingKey] < 0 || sensor[readingKey] > 100) {
        throw new Error(`A connected colour/light sensor with a valid light reading is required on input port ${port}.`);
      }
      return sensor[readingKey];
    }
  };

  if (toneBtn) {
    toneBtn.addEventListener('click', async () => {
      try {
        await window.playBrowserTestTone();
        appendLog('success', 'Played a 440 Hz test tone through browser audio; no controller command was sent.');
      } catch (err) {
        appendLog('err', `Browser test tone failed: ${err.message}`);
      }
    });
  }

  if (uploadPackageBtn) {
    uploadPackageBtn.addEventListener('click', () => {
      soundPackageInput.click();
    });
  }

  if (soundPackageInput) {
    soundPackageInput.addEventListener('change', async () => {
      const file = soundPackageInput.files && soundPackageInput.files[0];
      if (!file) return;

      try {
        const manifest = JSON.parse(await file.text());
        const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest);
        const result = await window.knexRobot.uploadCompiledProgram(prepared.slot, prepared.compiledProgram);
        appendLog('success', `Uploaded compiled program to slot ${result.slot} (${prepared.soundCount} sound asset(s)); it was not started.`);
      } catch (err) {
        appendLog('err', `Compiled program load failed: ${err.message}`);
      } finally {
        soundPackageInput.value = '';
      }
    });
  }

  if (inspectProgramPackageButton && inspectProgramPackageFile) {
    inspectProgramPackageButton.addEventListener('click', () => inspectProgramPackageFile.click());
    inspectProgramPackageFile.addEventListener('change', async () => {
      const file = inspectProgramPackageFile.files && inspectProgramPackageFile.files[0];
      inspectProgramPackageFile.value = '';
      if (!file) return;

      packageInspectionPanel.hidden = false;
      packageInspectionStatus.textContent = `Validating "${file.name}" locally...`;
      packageInspectionDetails.textContent = '';
      try {
        const manifest = JSON.parse(await file.text());
        const prepared = window.knexRobot.prepareCompiledProgramPackage(manifest, 0);
        const summary = await KnexProgramPackageInspector.inspectPackage(manifest, prepared);
        packageInspectionStatus.textContent = `Inspected "${file.name}". No controller command was sent.`;
        packageInspectionDetails.textContent = [
          `Program: ${summary.name}`,
          `Declared motor ports: ${summary.motorPorts}`,
          `Compiler: ${summary.compiler}`,
          `Control program: ${summary.controlProgramLength} usable bytes`,
          `Control-program SHA-256: ${summary.controlProgramSha256}`,
          `Image data: ${summary.imageLength} usable bytes`,
          `Sound data: ${summary.soundLength} usable bytes (${summary.soundCount} asset(s))`
        ].join('\\n');
      } catch (error) {
        packageInspectionStatus.textContent = `Package inspection failed: ${error.message}`;
        appendLog('err', `Package inspection failed: ${error.message}`);
      }
    });
  }

  // Spacebar Emergency Stop
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
      e.preventDefault();
      triggerEmergencyStop();
    }
  });

  /* =========================================================================
     SERIAL LOG / CONSOLE DISPLAY
     ========================================================================= */

  function appendLog(type, text) {
    const time = new Date().toISOString().substring(11, 23);
    const div = document.createElement('div');
    div.className = `log-${type}`;
    div.innerHTML = `<span class="text-slate-600">[${time}]</span> ${escapeHtml(text)}`;
    serialLog.appendChild(div);

    if (state.autoScroll) {
      serialLog.scrollTop = serialLog.scrollHeight;
    }

    while (serialLog.children.length > 250) {
      serialLog.removeChild(serialLog.firstChild);
    }
  }

  function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  clearLogBtn.addEventListener('click', () => {
    serialLog.innerHTML = '<div class="text-slate-600">// Console buffer cleared.</div>';
  });

  autoScrollToggle.addEventListener('change', (e) => {
    state.autoScroll = e.target.checked;
  });

  // Manual Command Dispatch Form
  serialInputForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawVal = manualCommandInput.value.trim();
    if (!rawVal) return;

    if (hid.isConnected) {
      // Hex input format: "49 49 01..."
      const hexClean = rawVal.replace(/0x/g, '').replace(/[\s,-]/g, '');
      const bytes = new Uint8Array(64);
      for (let i = 0; i < Math.min(64, hexClean.length / 2); i++) {
        bytes[i] = parseInt(hexClean.substr(i * 2, 2), 16);
      }
      await hid.device.sendReport(0x00, bytes);
      appendLog('tx', `TX [HID Manual 64B]: ${rawVal}`);
    }
    manualCommandInput.value = '';
  });

  /* =========================================================================
     LIVE TELEOP CONTROLLER (GAMEPAD, WASD, TOUCH D-PAD)
     ========================================================================= */
  if (typeof KnexTeleopController !== 'undefined') {
    teleop = new KnexTeleopController({
      onDrive: async (motorA, motorB) => {
        if (studio && studio.isConnected) {
          try {
            await studio.drive({ a: motorA, b: motorB });
          } catch (err) {
            appendLog('err', `Teleop Studio drive error: ${err.message}`);
          }
        } else if (hid.isConnected) {
          try {
            const dirA = motorA > 0 ? 'fwd' : motorA < 0 ? 'rev' : 'stop';
            const dirB = motorB > 0 ? 'fwd' : motorB < 0 ? 'rev' : 'stop';
            await updateMotor('A', dirA, Math.abs(motorA), true);
            await updateMotor('B', dirB, Math.abs(motorB), true);
          } catch (err) {
            appendLog('err', `Teleop HID drive error: ${err.message}`);
          }
        } else if (state.simulated) {
          mockBrick.setMotor('A', motorA >= 0 ? 'fwd' : 'rev', Math.abs(motorA));
          mockBrick.setMotor('B', motorB >= 0 ? 'fwd' : 'rev', Math.abs(motorB));
          updateMotor('A', motorA >= 0 ? 'fwd' : 'rev', Math.abs(motorA), false);
          updateMotor('B', motorB >= 0 ? 'fwd' : 'rev', Math.abs(motorB), false);
        }
      },
      onStop: async () => {
        await triggerEmergencyStop();
      },
      onLog: (msg, type) => {
        appendLog(type === 'danger' ? 'err' : type === 'warning' ? 'warn' : 'sys', msg);
      }
    });

    const teleopToggleBtn = document.getElementById('teleopToggleBtn');
    const teleopCloseBtn = document.getElementById('teleopCloseBtn');
    const teleopSpeedSlider = document.getElementById('teleopSpeedSlider');

    if (teleopToggleBtn) {
      teleopToggleBtn.addEventListener('click', () => {
        if (teleop.enabled) {
          teleop.stop();
        } else {
          teleop.start();
        }
      });
    }

    if (teleopCloseBtn) {
      teleopCloseBtn.addEventListener('click', () => {
        teleop.stop();
      });
    }

    if (teleopSpeedSlider) {
      teleopSpeedSlider.addEventListener('input', (e) => {
        teleop.setSpeed(Number(e.target.value));
      });
    }

    // Touchscreen / Mouse Virtual D-Pad buttons
    const dpadFwd = document.getElementById('teleopBtnFwd');
    const dpadRev = document.getElementById('teleopBtnRev');
    const dpadLeft = document.getElementById('teleopBtnLeft');
    const dpadRight = document.getElementById('teleopBtnRight');
    const dpadStop = document.getElementById('teleopBtnStop');

    function bindVirtualButton(btn, key) {
      if (!btn) return;
      const startHandler = (e) => {
        e.preventDefault();
        teleop.virtualInput[key] = true;
        teleop.processInputs();
      };
      const endHandler = (e) => {
        e.preventDefault();
        teleop.virtualInput[key] = false;
        teleop.processInputs();
      };
      btn.addEventListener('mousedown', startHandler);
      btn.addEventListener('mouseup', endHandler);
      btn.addEventListener('mouseleave', endHandler);
      btn.addEventListener('touchstart', startHandler, { passive: false });
      btn.addEventListener('touchend', endHandler, { passive: false });
      btn.addEventListener('touchcancel', endHandler, { passive: false });
    }

    bindVirtualButton(dpadFwd, 'forward');
    bindVirtualButton(dpadRev, 'reverse');
    bindVirtualButton(dpadLeft, 'left');
    bindVirtualButton(dpadRight, 'right');
    if (dpadStop) {
      dpadStop.addEventListener('click', () => teleop.emergencyHalt());
    }
  }

  /* =========================================================================
     1-CLICK FLASH VIA STUDIO HEADER ACTION
     ========================================================================= */
  async function handleHeaderFlash(slot, setFlashStatus) {
    const textEditor = document.getElementById('textProgramEditor');
    const programNameInput = document.getElementById('programNameInput');
    const progName = (programNameInput && programNameInput.value.trim()) || 'Studio Program';

    let sourceText = null;
    let workspaceXml = null;

    if (textEditor && textEditor.value.trim().length > 0) {
      sourceText = textEditor.value.trim();
    } else if (typeof window.getCurrentWorkspaceXml === 'function') {
      workspaceXml = window.getCurrentWorkspaceXml();
    }

    if (!sourceText && !workspaceXml) {
      setFlashStatus('NO CODE', 'warning');
      appendLog('warn', 'No program text or Blockly blocks found to compile.');
      return;
    }

    if (headerFlashBtn) headerFlashBtn.disabled = true;
    if (headerFlashBtnText) headerFlashBtnText.textContent = '...';
    setFlashStatus('COMPILING...', 'info');
    appendLog('sys', `Compiling "${progName}" via Studio compiler...`);

    try {
      const client = studio || new KnexStudioClient();
      const manifest = await client.compile({
        workspaceXml,
        sourceText,
        programName: progName
      });
      appendLog('success', `Compilation succeeded (${manifest.controlProgramLength} bytes). Flashing to slot ${slot}...`);
      setFlashStatus(`FLASHING S${slot}...`, 'info');

      const result = await client.upload(slot, manifest);

      if (result && result.success !== false) {
        setFlashStatus(`SLOT ${slot} OK`, 'success');
        appendLog('success', `Flash verified! "${manifest.name || progName}" successfully stored in Slot ${slot}.`);
        if (typeof window.playBrowserTone === 'function') {
          try { window.playBrowserTone(659, 150); } catch (_) {}
        }
      } else {
        setFlashStatus('FLASH ERR', 'error');
        appendLog('err', `Flash error: ${(result && (result.error || result.message)) || 'Unknown upload error'}`);
      }
    } catch (err) {
      setFlashStatus('FAILED', 'error');
      appendLog('err', `Studio compilation / flash failed: ${err.message}`);
    } finally {
      if (headerFlashBtn) headerFlashBtn.disabled = false;
      if (headerFlashBtnText) headerFlashBtnText.textContent = 'FLASH';
      window.setTimeout(() => {
        if (headerFlashStatus) headerFlashStatus.classList.add('hidden');
      }, 5000);
    }
  }
  /* =========================================================================
     VISUAL WAVEFORM SYNTHESIZER & SOUND EFFECT STUDIO
     ========================================================================= */
  const synthStudioBtn = document.getElementById('synthStudioBtn');
  const synthStudioModal = document.getElementById('synthStudioModal');
  const synthStudioCloseBtn = document.getElementById('synthStudioCloseBtn');

  if (typeof KnexAudioSynth !== 'undefined' && synthStudioModal) {
    const synth = new KnexAudioSynth();
    let currentParams = Object.assign({}, RETRO_PRESETS.jump);

    const waveCanvas = document.getElementById('synthWaveCanvas');
    const specCanvas = document.getElementById('synthSpecCanvas');
    const synthPresetDesc = document.getElementById('synthPresetDesc');
    const synthStatusBadge = document.getElementById('synthStatusBadge');

    // Controls
    const waveformSelect = document.getElementById('synthWaveformSelect');
    const slideSelect = document.getElementById('synthSlideSelect');
    const bitDepthSelect = document.getElementById('synthBitDepthSelect');
    const startFreqSlider = document.getElementById('synthStartFreqSlider');
    const startFreqVal = document.getElementById('synthStartFreqVal');
    const endFreqSlider = document.getElementById('synthEndFreqSlider');
    const endFreqVal = document.getElementById('synthEndFreqVal');
    const durationSlider = document.getElementById('synthDurationSlider');
    const durationVal = document.getElementById('synthDurationVal');
    const attackSlider = document.getElementById('synthAttackSlider');
    const attackVal = document.getElementById('synthAttackVal');
    const decaySlider = document.getElementById('synthDecaySlider');
    const decayVal = document.getElementById('synthDecayVal');
    const sustainSlider = document.getElementById('synthSustainSlider');
    const sustainVal = document.getElementById('synthSustainVal');
    const releaseSlider = document.getElementById('synthReleaseSlider');
    const releaseVal = document.getElementById('synthReleaseVal');

    const synthPlayBtn = document.getElementById('synthPlayBtn');
    const synthExportWavBtn = document.getElementById('synthExportWavBtn');
    const synthExportBankBtn = document.getElementById('synthExportBankBtn');
    const synthFlashBtn = document.getElementById('synthFlashBtn');
    const synthSlotSelect = document.getElementById('synthSlotSelect');

    function updateVisualizers() {
      const wav = KnexAudioSynth.synthesizeWav(currentParams, 8000);
      if (waveCanvas) KnexAudioSynth.drawWaveform(waveCanvas, wav, '#a78bfa');
      if (specCanvas) KnexAudioSynth.drawSpectrogram(specCanvas, wav, '#38bdf8');
    }

    function syncFormWithParams() {
      if (waveformSelect) waveformSelect.value = currentParams.waveform || 'square';
      if (slideSelect) slideSelect.value = currentParams.slideType || 'exponential';
      if (bitDepthSelect) bitDepthSelect.value = String(currentParams.bitDepth || 16);
      if (startFreqSlider) {
        startFreqSlider.value = currentParams.startFreq || 150;
        if (startFreqVal) startFreqVal.textContent = `${Math.round(currentParams.startFreq || 150)} Hz`;
      }
      if (endFreqSlider) {
        endFreqSlider.value = currentParams.endFreq !== null && currentParams.endFreq !== undefined ? currentParams.endFreq : currentParams.startFreq;
        if (endFreqVal) endFreqVal.textContent = `${Math.round(endFreqSlider.value)} Hz`;
      }
      if (durationSlider) {
        durationSlider.value = currentParams.duration || 0.16;
        if (durationVal) durationVal.textContent = `${Number(currentParams.duration || 0.16).toFixed(2)} s`;
      }
      if (attackSlider) {
        attackSlider.value = currentParams.attack || 0.005;
        if (attackVal) attackVal.textContent = `${Math.round((currentParams.attack || 0.005) * 1000)}ms`;
      }
      if (decaySlider) {
        decaySlider.value = currentParams.decay || 0.12;
        if (decayVal) decayVal.textContent = `${Math.round((currentParams.decay || 0.12) * 1000)}ms`;
      }
      if (sustainSlider) {
        sustainSlider.value = currentParams.sustainLevel !== undefined ? currentParams.sustainLevel : 0.2;
        if (sustainVal) sustainVal.textContent = `${Math.round(sustainSlider.value * 100)}%`;
      }
      if (releaseSlider) {
        releaseSlider.value = currentParams.release || 0.035;
        if (releaseVal) releaseVal.textContent = `${Math.round((currentParams.release || 0.035) * 1000)}ms`;
      }
      if (synthPresetDesc) synthPresetDesc.textContent = currentParams.description || '';
      updateVisualizers();
    }

    // Toggle Modal
    if (synthStudioBtn) {
      synthStudioBtn.addEventListener('click', () => {
        const isHidden = synthStudioModal.classList.contains('hidden');
        if (isHidden) {
          synthStudioModal.classList.remove('hidden');
          syncFormWithParams();
        } else {
          synthStudioModal.classList.add('hidden');
        }
      });
    }

    if (synthStudioCloseBtn) {
      synthStudioCloseBtn.addEventListener('click', () => {
        synthStudioModal.classList.add('hidden');
      });
    }

    // Preset Pills
    const pills = document.querySelectorAll('.synth-preset-pill');
    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        const presetName = pill.getAttribute('data-preset');
        if (RETRO_PRESETS[presetName]) {
          currentParams = Object.assign({}, RETRO_PRESETS[presetName]);
          pills.forEach((p) => {
            p.className = 'synth-preset-pill px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs border border-slate-700 transition';
          });
          pill.className = 'synth-preset-pill active px-2.5 py-1 rounded bg-violet-600 text-white font-bold text-xs border border-violet-400 shadow-sm transition';
          syncFormWithParams();
          synth.play(currentParams).catch(() => {});
        }
      });
    });

    // Control Listeners
    function onParamChange() {
      if (waveformSelect) currentParams.waveform = waveformSelect.value;
      if (slideSelect) currentParams.slideType = slideSelect.value;
      if (bitDepthSelect) currentParams.bitDepth = Number(bitDepthSelect.value);
      if (startFreqSlider) {
        currentParams.startFreq = Number(startFreqSlider.value);
        if (startFreqVal) startFreqVal.textContent = `${Math.round(currentParams.startFreq)} Hz`;
      }
      if (endFreqSlider) {
        currentParams.endFreq = Number(endFreqSlider.value);
        if (endFreqVal) endFreqVal.textContent = `${Math.round(currentParams.endFreq)} Hz`;
      }
      if (durationSlider) {
        currentParams.duration = Number(durationSlider.value);
        if (durationVal) durationVal.textContent = `${currentParams.duration.toFixed(2)} s`;
      }
      if (attackSlider) {
        currentParams.attack = Number(attackSlider.value);
        if (attackVal) attackVal.textContent = `${Math.round(currentParams.attack * 1000)}ms`;
      }
      if (decaySlider) {
        currentParams.decay = Number(decaySlider.value);
        if (decayVal) decayVal.textContent = `${Math.round(currentParams.decay * 1000)}ms`;
      }
      if (sustainSlider) {
        currentParams.sustainLevel = Number(sustainSlider.value);
        if (sustainVal) sustainVal.textContent = `${Math.round(currentParams.sustainLevel * 100)}%`;
      }
      if (releaseSlider) {
        currentParams.release = Number(releaseSlider.value);
        if (releaseVal) releaseVal.textContent = `${Math.round(currentParams.release * 1000)}ms`;
      }
      updateVisualizers();
    }

    [waveformSelect, slideSelect, bitDepthSelect].forEach((el) => {
      if (el) el.addEventListener('change', onParamChange);
    });

    [startFreqSlider, endFreqSlider, durationSlider, attackSlider, decaySlider, sustainSlider, releaseSlider].forEach((el) => {
      if (el) el.addEventListener('input', onParamChange);
    });

    // Play Preview
    if (synthPlayBtn) {
      synthPlayBtn.addEventListener('click', async () => {
        try {
          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'PLAYING';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-700 animate-pulse font-semibold';
          }
          await synth.play(currentParams);
          setTimeout(() => {
            if (synthStatusBadge) {
              synthStatusBadge.textContent = 'READY';
              synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
            }
          }, Math.max(300, (currentParams.duration || 0.25) * 1000));
        } catch (err) {
          appendLog('warn', `Audio preview notice: ${err.message}`);
        }
      });
    }

    // Export WAV
    if (synthExportWavBtn) {
      synthExportWavBtn.addEventListener('click', () => {
        try {
          const wavBytes = KnexAudioSynth.synthesizeWav(currentParams, 8000);
          const name = (currentParams.name || 'retro_sfx').toLowerCase().replace(/\s+/g, '_');
          KnexAudioSynth.triggerDownload(wavBytes, `${name}.wav`, 'audio/wav');
          appendLog('success', `Exported "${name}.wav" (${wavBytes.length} bytes, 8kHz 16-bit mono).`);
        } catch (err) {
          appendLog('err', `WAV export failed: ${err.message}`);
        }
      });
    }

    // 1-Click Export .knexsound Bundle
    if (synthExportBankBtn) {
      synthExportBankBtn.addEventListener('click', async () => {
        try {
          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'EXPORTING...';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700 font-semibold';
          }
          appendLog('sys', 'Building 8-bit retro sound bank (.knexsound)...');
          const data = await synth.exportSoundBank();

          // Decode base64 to binary and trigger browser download
          const binaryStr = atob(data.soundBundleBase64);
          const len = binaryStr.length;
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          KnexAudioSynth.triggerDownload(bytes, data.filename || 'retro_sfx.knexsound');
          appendLog('success', `Exported .knexsound sound bank (${data.sizeBytes} bytes, ${data.assetCount} assets).`);

          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'EXPORTED';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold';
            setTimeout(() => {
              synthStatusBadge.textContent = 'READY';
              synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
            }, 3000);
          }
        } catch (err) {
          appendLog('err', `Sound bank export failed: ${err.message}`);
          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'ERROR';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
          }
        }
      });
    }

    // 1-Click Flash Sound Bank to Slot
    if (synthFlashBtn) {
      synthFlashBtn.addEventListener('click', async () => {
        const slot = Number(synthSlotSelect ? synthSlotSelect.value : 0);
        try {
          synthFlashBtn.disabled = true;
          if (synthStatusBadge) {
            synthStatusBadge.textContent = `FLASHING S${slot}...`;
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-700 font-bold animate-pulse';
          }
          appendLog('sys', `Flashing retro sound bank to controller Slot ${slot}...`);

          const res = await synth.flashSoundBank(slot);
          appendLog('success', `Sound bank flashed! ${res.message || `Slot ${slot} updated.`}`);

          if (synthStatusBadge) {
            synthStatusBadge.textContent = `SLOT ${slot} FLASHED`;
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold';
            setTimeout(() => {
              synthStatusBadge.textContent = 'READY';
              synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
            }, 4000);
          }
        } catch (err) {
          appendLog('err', `Flash sound bank failed: ${err.message}`);
          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'FLASH ERROR';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
          }
        } finally {
          synthFlashBtn.disabled = false;
        }
      });
    }

    // Initial setup
    syncFormWithParams();
  }

  /* =========================================================================
     2D VIRTUAL ROBOT ARENA & PHYSICS DIGITAL TWIN CONTROLLER (Milestone 50)
     ========================================================================= */
  const dockTabBrick = document.getElementById('dockTabBrick');
  const dockTabArena = document.getElementById('dockTabArena');
  const dockBrickView = document.getElementById('dockBrickView');
  const dockArenaView = document.getElementById('dockArenaView');
  const arenaPresetSelect = document.getElementById('arenaPresetSelect');
  const arenaChallengeSelect = document.getElementById('arenaChallengeSelect');
  const arenaChallengeStatus = document.getElementById('arenaChallengeStatus');
  const arenaResetBtn = document.getElementById('arenaResetBtn');
  const arenaClearTrailBtn = document.getElementById('arenaClearTrailBtn');
  const virtualArenaCanvas = document.getElementById('virtualArenaCanvas');
  const arenaUltrasonicText = document.getElementById('arenaUltrasonicText');
  const arenaOpticalText = document.getElementById('arenaOpticalText');
  const arenaBumperText = document.getElementById('arenaBumperText');
  const arenaColorText = document.getElementById('arenaColorText');

  let isArenaActive = false;
  let arenaCtx = virtualArenaCanvas && virtualArenaCanvas.getContext ? virtualArenaCanvas.getContext('2d') : null;

  function setDockView(view) {
    if (view === 'arena') {
      isArenaActive = true;
      if (dockBrickView) dockBrickView.classList.add('hidden');
      if (dockArenaView) dockArenaView.classList.remove('hidden');
      if (dockTabBrick) {
        dockTabBrick.classList.remove('active');
        dockTabBrick.setAttribute('aria-selected', 'false');
      }
      if (dockTabArena) {
        dockTabArena.classList.add('active');
        dockTabArena.setAttribute('aria-selected', 'true');
      }
      if (virtualArena) virtualArena.requestRender();
      renderArena();
    } else {
      isArenaActive = false;
      if (dockBrickView) dockBrickView.classList.remove('hidden');
      if (dockArenaView) dockArenaView.classList.add('hidden');
      if (dockTabBrick) {
        dockTabBrick.classList.add('active');
        dockTabBrick.setAttribute('aria-selected', 'true');
      }
      if (dockTabArena) {
        dockTabArena.classList.remove('active');
        dockTabArena.setAttribute('aria-selected', 'false');
      }
    }
  }

  if (dockTabBrick) dockTabBrick.addEventListener('click', () => setDockView('brick'));
  if (dockTabArena) dockTabArena.addEventListener('click', () => setDockView('arena'));

  function renderArena() {
    if (!virtualArena || !virtualArenaCanvas || !arenaCtx) return;
    virtualArena.render(virtualArenaCanvas, arenaCtx);

    // Update arena HUD text elements
    if (arenaUltrasonicText) {
      arenaUltrasonicText.textContent = `${(virtualArena.sensors.ultrasonicMm / 10).toFixed(1)} cm`;
    }
    if (arenaOpticalText) {
      arenaOpticalText.textContent = `L: ${virtualArena.sensors.light1} | R: ${virtualArena.sensors.light2}`;
    }
    if (arenaBumperText) {
      const bLeft = virtualArena.sensors.bumperLeft;
      const bRight = virtualArena.sensors.bumperRight;
      if (bLeft && bRight) arenaBumperText.textContent = 'COLLISION (P1+P2)';
      else if (bLeft) arenaBumperText.textContent = 'HIT LEFT (P1)';
      else if (bRight) arenaBumperText.textContent = 'HIT RIGHT (P2)';
      else arenaBumperText.textContent = 'RELEASED';
      arenaBumperText.className = (bLeft || bRight) ? 'text-rose-400 font-bold text-xs' : 'text-slate-300 font-bold text-xs';
    }
    if (arenaColorText) {
      arenaColorText.textContent = virtualArena.sensors.color.toUpperCase();
    }
    if (arenaChallengeStatus && typeof virtualArena.getChallengeStatus === 'function') {
      const ch = virtualArena.getChallengeStatus();
      if (ch.state === 'IDLE') {
        arenaChallengeStatus.textContent = 'Select a classroom mission to activate auto-grading.';
        arenaChallengeStatus.className = 'text-[10px] text-slate-400 font-mono truncate';
      } else {
        arenaChallengeStatus.textContent = ch.summaryText || `${ch.title}: ${ch.state}`;
        arenaChallengeStatus.className = ch.state === 'PASSED'
          ? 'text-[10px] text-emerald-400 font-mono font-bold truncate'
          : ch.state === 'FAILED'
            ? 'text-[10px] text-rose-400 font-mono font-bold truncate'
            : 'text-[10px] text-amber-300 font-mono truncate';
      }
    }
  }

  if (arenaPresetSelect && virtualArena) {
    arenaPresetSelect.addEventListener('change', () => {
      if (arenaChallengeSelect && arenaChallengeSelect.value) {
        arenaChallengeSelect.value = '';
        if (typeof virtualArena.stopChallenge === 'function') virtualArena.stopChallenge();
      }
      virtualArena.loadPreset(arenaPresetSelect.value);
      renderArena();
    });
  }

  if (arenaChallengeSelect && virtualArena) {
    arenaChallengeSelect.addEventListener('change', () => {
      const cid = arenaChallengeSelect.value;
      if (cid && typeof virtualArena.startChallenge === 'function') {
        virtualArena.startChallenge(cid);
        if (arenaPresetSelect) arenaPresetSelect.value = virtualArena.preset;
      } else if (typeof virtualArena.stopChallenge === 'function') {
        virtualArena.stopChallenge();
      }
      renderArena();
    });
  }

  if (arenaResetBtn && virtualArena) {
    arenaResetBtn.addEventListener('click', () => {
      if (arenaChallengeSelect && arenaChallengeSelect.value && typeof virtualArena.startChallenge === 'function') {
        virtualArena.startChallenge(arenaChallengeSelect.value);
      } else {
        virtualArena.resetRobot();
      }
      renderArena();
    });
  }

  if (arenaClearTrailBtn && virtualArena) {
    arenaClearTrailBtn.addEventListener('click', () => {
      virtualArena.robot.trail = [];
      renderArena();
    });
  }

  // Pointer drag and drop for virtual robot and obstacles
  if (virtualArenaCanvas && virtualArena) {
    const getCanvasPos = (evt) => {
      const rect = virtualArenaCanvas.getBoundingClientRect();
      const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
      const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
      return {
        x: (clientX - rect.left) * (virtualArenaCanvas.width / (rect.width || 1)),
        y: (clientY - rect.top) * (virtualArenaCanvas.height / (rect.height || 1))
      };
    };

    const onPointerDown = (evt) => {
      const pos = getCanvasPos(evt);
      virtualArena.handlePointerDown(pos.x, pos.y, virtualArenaCanvas.width, virtualArenaCanvas.height);
      renderArena();
    };

    const onPointerMove = (evt) => {
      if (virtualArena.isDraggingRobot || virtualArena.selectedObstacle) {
        const pos = getCanvasPos(evt);
        virtualArena.handlePointerMove(pos.x, pos.y, virtualArenaCanvas.width, virtualArenaCanvas.height);
        renderArena();
      }
    };

    const onPointerUp = () => {
      virtualArena.handlePointerUp();
      renderArena();
    };

    virtualArenaCanvas.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);

    virtualArenaCanvas.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('touchmove', onPointerMove, { passive: true });
    window.addEventListener('touchend', onPointerUp);
  }

  // 60 Hz Physics & Animation Loop for Virtual Arena with Visibility & Throttling
  let lastPhysicsTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let arenaLoopDepth = 0;
  function arenaPhysicsLoop() {
    if (arenaLoopDepth > 0) return; // Prevent synchronous re-entry in mock environments
    arenaLoopDepth++;
    try {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const rawDt = (now - lastPhysicsTime) / 1000.0;
      const dt = Math.min(0.1, Math.max(0.001, rawDt));
      lastPhysicsTime = now;

      const isDocHidden = typeof document !== 'undefined' && Boolean(document.hidden);
      const liveHardwareDock = typeof document !== 'undefined' ? document.getElementById('liveHardwareDock') : null;
      const isDockOpen = !liveHardwareDock || !liveHardwareDock.classList.contains('hidden');

      if (virtualArena && !isDocHidden) {
        const hasMotorMotion = virtualArena.robot.leftMotor.dir !== 0 || virtualArena.robot.rightMotor.dir !== 0;
        if (state.simulated || hasMotorMotion || isArenaActive) {
          virtualArena.update(dt);
          if (isArenaActive && isDockOpen && virtualArena.needsRender !== false) {
            renderArena();
          }
        }
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(arenaPhysicsLoop);
      }
    } finally {
      arenaLoopDepth--;
    }
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(arenaPhysicsLoop);
  }

  // Page Visibility API lifecycle hooks - pause canvas rendering and prevent dt spikes
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      lastPhysicsTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (!document.hidden && virtualArena) {
        virtualArena.requestRender();
        if (isArenaActive) {
          renderArena();
        }
      }
    });
  }

  // Check for already-paired HID devices on initial page load
  hid.autoConnect().catch(() => {});
});
