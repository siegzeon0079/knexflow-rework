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
  const isOnChipEsp32Host = typeof KnexPlatformBridge !== 'undefined' && KnexPlatformBridge.isEsp32SoftApHost(window);
  const state = {
    connected: false,
    simulated: false,
    tetheredMode: false,
    transportMode: isOnChipEsp32Host ? 'esp32-ws' : (KnexHidEngine.isSupported() ? 'hid' : 'studio'), // 'hid' | 'studio' | 'serial' | 'esp32-ws' | 'esp32-ble' | 'esp32-serial'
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

  // Header Real-time Clock (visibility-gated to avoid background DOM wakeups)
  const updateHeaderClock = () => {
    if (!headerClock || (typeof document !== 'undefined' && document.hidden)) return;
    const nextStr = new Date().toTimeString().split(' ')[0];
    if (headerClock.textContent !== nextStr) {
      headerClock.textContent = nextStr;
    }
  };
  updateHeaderClock();
  setInterval(updateHeaderClock, 1000);

  // Settings Tray Toggle
  toggleSettingsBtn.addEventListener('click', () => {
    settingsTray.classList.toggle('hidden');
  });

  // Material Design 3 Theme & WIS Casas de Valores House System
  const THEME_STORAGE_KEY = 'knexflow.theme';
  const HOUSE_STORAGE_KEY = 'knexflow.house';
  const HOUSE_CHIP_IDS = {
    wis: 'houseChipWis',
    red: 'houseChipRed',
    green: 'houseChipGreen',
    blue: 'houseChipBlue',
    yellow: 'houseChipYellow'
  };
  const themeModeBtn = document.getElementById('themeModeBtn');
  let activeTheme = 'dark';
  let activeHouse = 'wis';

  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'light' || savedTheme === 'dark') {
        activeTheme = savedTheme;
      }
      const savedHouse = localStorage.getItem(HOUSE_STORAGE_KEY);
      if (savedHouse && Object.prototype.hasOwnProperty.call(HOUSE_CHIP_IDS, savedHouse)) {
        activeHouse = savedHouse;
      }
    }
  } catch (_) {}

  const applyTheme = (theme) => {
    activeTheme = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    if (root) {
      if (activeTheme === 'light') {
        if (typeof root.setAttribute === 'function') root.setAttribute('data-theme', 'light');
        if (root.classList && typeof root.classList.remove === 'function') root.classList.remove('dark');
      } else {
        if (typeof root.removeAttribute === 'function') root.removeAttribute('data-theme');
        if (root.classList && typeof root.classList.add === 'function') root.classList.add('dark');
      }
    }
    if (themeModeBtn) {
      themeModeBtn.textContent = activeTheme === 'light' ? 'Dark Theme' : 'Light Theme';
    }
  };

  const applyHouse = (house) => {
    activeHouse = Object.prototype.hasOwnProperty.call(HOUSE_CHIP_IDS, house) ? house : 'wis';
    if (document.body) {
      if (document.body.dataset) document.body.dataset.house = activeHouse;
      if (typeof document.body.setAttribute === 'function') {
        document.body.setAttribute('data-house', activeHouse);
      }
    }
    Object.entries(HOUSE_CHIP_IDS).forEach(([houseKey, chipId]) => {
      const chipEl = document.getElementById(chipId);
      if (!chipEl) return;
      const isSelected = houseKey === activeHouse;
      if (chipEl.classList && typeof chipEl.classList.toggle === 'function') {
        chipEl.classList.toggle('active', isSelected);
      }
      if (typeof chipEl.setAttribute === 'function') {
        chipEl.setAttribute('aria-pressed', String(isSelected));
      }
    });
  };

  applyTheme(activeTheme);
  applyHouse(activeHouse);
  if (activeTheme === 'light' && typeof telemetryUi !== 'undefined' && telemetryUi && typeof telemetryUi.invalidateCanvases === 'function') {
    telemetryUi.invalidateCanvases();
  }

  if (themeModeBtn) {
    themeModeBtn.addEventListener('click', () => {
      applyTheme(activeTheme === 'light' ? 'dark' : 'light');
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(THEME_STORAGE_KEY, activeTheme);
        }
      } catch (_) {}
      if (typeof telemetryUi !== 'undefined' && telemetryUi && typeof telemetryUi.invalidateCanvases === 'function') {
        telemetryUi.invalidateCanvases();
      }
    });
  }

  Object.entries(HOUSE_CHIP_IDS).forEach(([houseKey, chipId]) => {
    const chipEl = document.getElementById(chipId);
    if (!chipEl) return;
    chipEl.addEventListener('click', () => {
      applyHouse(houseKey);
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(HOUSE_STORAGE_KEY, activeHouse);
        }
      } catch (_) {}
      if (typeof telemetryUi !== 'undefined' && telemetryUi && typeof telemetryUi.invalidateCanvases === 'function') {
        telemetryUi.invalidateCanvases();
      }
    });
  });

  if (transportSelect) {
    transportSelect.value = state.transportMode;
    if (isOnChipEsp32Host) {
      const hint = document.getElementById('transportModeHint');
      if (hint) {
        hint.textContent = 'ESP32-S3 On-Chip WebSocket Bridge active (ws://192.168.4.1:81)';
        hint.className = 'text-[10px] text-cyan-400 block font-bold';
      }
    } else if (!KnexHidEngine.isSupported()) {
      const hint = document.getElementById('transportModeHint');
      if (hint) {
        hint.textContent = 'WebHID unavailable in this browser — auto-configured to Local Python Studio Proxy';
        hint.className = 'text-[10px] text-amber-400 block font-bold';
      }
    } else if (typeof window !== 'undefined' && window.KnexAndroidNative) {
      const hint = document.getElementById('transportModeHint');
      if (hint) {
        hint.textContent = 'Android USB-OTG Native Host Bridge active';
        hint.className = 'text-[10px] text-emerald-400 block font-bold';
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

  const simulatorUi = typeof KnexSimulatorUi !== 'undefined'
    ? new KnexSimulatorUi({
        state,
        mockBrick,
        virtualArena,
        elements: {
          simulatorToggle,
          simulatorSensorScenario,
          simulatorUltrasonicPort,
          simulatorUltrasonicDistance,
          simulatorUltrasonicMotion,
          simulatorButton1,
          simulatorButton1Pulse,
          simulatorButton2
        },
        callbacks: {
          onLog: (type, text) => appendLog(type, text),
          onScheduleTelemetry: (data, countPacket) => scheduleTelemetryRender(data, countPacket),
          onConnectionStatusChange: (connected, label) => updateConnectionStatus(connected, label),
          isPhysicalConnected: () => hid.isConnected || serial.isConnected
        }
      })
    : null;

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
    if (!connected) {
      hid.motors.forEach((m) => {
        m.speed = 0;
        m.appliedPower = 0;
      });
      latestTelemetry = {
        sensors: hid.sensors,
        motors: hid.motors,
        batteryVoltage: 0,
        isHighPower: false,
        firmware: hid.firmwareVersion,
        interpreter: null,
      };
      scheduleTelemetryRender(latestTelemetry, false);
    }
    updateConnectionStatus(connected, device ? `${device.productName || "K'NEX Controller"} (HID)` : 'DISCONNECTED');
  };

  if (KnexHidEngine.isSupported() && state.transportMode === 'hid') {
    hid.autoConnect().catch(() => {});
  }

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
        if (dot) dot.className = `led-state-dot w-2 h-2 rounded-full ${enabled ? 'bg-emerald-400' : 'bg-slate-600'} inline-block`;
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
        if (simulatorUi) {
          simulatorUi.stopSimulator(false);
        } else {
          mockBrick.stop();
          window.clearInterval(simulatorTimer);
          simulatorTimer = null;
          state.connected = false;
          state.simulated = false;
          simulatorToggle.checked = false;
          updateConnectionStatus(false, 'SIMULATOR STOPPED');
        }
      } else if (studio && studio.isConnected) {
        studio.disconnect();
        updateConnectionStatus(false, 'DISCONNECTED');
      } else {
        await hid.disconnect();
        if (serial.isConnected) await serial.disconnect();
        if (esp32Client && esp32Client.isConnected) await esp32Client.disconnect();
        updateConnectionStatus(false, 'DISCONNECTED');
      }
    } else {
      if (state.transportMode === 'hid') {
        if (!KnexHidEngine.isSupported()) {
          if (isOnChipEsp32Host) {
            state.transportMode = 'esp32-ws';
            if (transportSelect) transportSelect.value = 'esp32-ws';
          } else {
            appendLog('warn', 'WebHID API is not available in this browser. Falling back to Local Python Studio Proxy...');
            state.transportMode = 'studio';
            if (transportSelect) transportSelect.value = 'studio';
          }
        } else {
          try {
            appendLog('sys', `Requesting USB HID connection for K'NEX Education Controller (VID: 0x2A3A, PID: 0x03E8)...`);
            await hid.connect();
            const connLabel = (typeof window !== 'undefined' && window.KnexAndroidNative)
              ? `K'NEX BOX (ANDROID USB-OTG)`
              : `K'NEX BOX (USB HID)`;
            updateConnectionStatus(true, connLabel);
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
      } else if (state.transportMode === 'esp32-ble') {
        try {
          appendLog('sys', 'Requesting ESP32-S3 Web Bluetooth (BLE) pairing...');
          await connectEsp32Bridge({ mode: 'ble' });
        } catch (err) {
          appendLog('err', `ESP32 BLE connection failed: ${err && err.message ? err.message : err}`);
        }
      } else if (state.transportMode === 'esp32-ws') {
        const wsInput = document.getElementById('esp32WsUrlInput');
        const wsUrl = (wsInput && wsInput.value ? wsInput.value.trim() : '') || 'ws://192.168.4.1:81';
        try {
          appendLog('sys', `Connecting to ESP32-S3 WebSocket bridge (${wsUrl})...`);
          await connectEsp32Bridge({ mode: 'websocket', url: wsUrl });
        } catch (err) {
          appendLog('err', `ESP32 WebSocket connection failed: ${err && err.message ? err.message : err}`);
        }
      } else if (state.transportMode === 'esp32-serial') {
        try {
          appendLog('sys', 'Requesting ESP32-S3 Web Serial bridge port...');
          await connectEsp32Bridge({ mode: 'serial' });
        } catch (err) {
          appendLog('err', `ESP32 Serial connection failed: ${err && err.message ? err.message : err}`);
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

  const esp32AudioOffloadToggle = document.getElementById('esp32AudioOffloadToggle');
  const esp32AudioOffloadHint = document.getElementById('esp32AudioOffloadHint');
  if (typeof state.esp32AudioOffloadEnabled !== 'boolean') {
    state.esp32AudioOffloadEnabled = true;
  }

  function syncEsp32AudioOffloadUi() {
    const isEsp32Bridge = Boolean(hid && hid.isConnected && hid.device && hid.device._esp32Client);
    if (hid) {
      hid.audioOffloadEnabled = isEsp32Bridge && Boolean(state.esp32AudioOffloadEnabled);
    }
    if (esp32AudioOffloadToggle) {
      esp32AudioOffloadToggle.disabled = !isEsp32Bridge;
      esp32AudioOffloadToggle.checked = isEsp32Bridge && Boolean(state.esp32AudioOffloadEnabled);
    }
    if (esp32AudioOffloadHint) {
      if (isEsp32Bridge) {
        esp32AudioOffloadHint.textContent = state.esp32AudioOffloadEnabled
          ? 'Active: melodies synthesized & encoded on ESP32-S3'
          : 'Offload paused (transferring ADPCM over bridge)';
        esp32AudioOffloadHint.className = state.esp32AudioOffloadEnabled
          ? 'text-[10px] text-cyan-400 block font-semibold'
          : 'text-[10px] text-amber-400 block';
      } else {
        esp32AudioOffloadHint.textContent = (hid && hid.isConnected)
          ? 'Disabled (direct WebHID runs at full USB speed)'
          : 'Connect via ESP32-S3 bridge to enable';
        esp32AudioOffloadHint.className = 'text-[10px] text-slate-500 block';
      }
    }
  }

  if (esp32AudioOffloadToggle) {
    esp32AudioOffloadToggle.addEventListener('change', () => {
      state.esp32AudioOffloadEnabled = Boolean(esp32AudioOffloadToggle.checked);
      syncEsp32AudioOffloadUi();
      appendLog('sys', `ESP32-S3 audio offload ${state.esp32AudioOffloadEnabled ? 'enabled' : 'disabled'}.`);
    });
  }
  syncEsp32AudioOffloadUi();

  function updateConnectionStatus(connected, label) {
    state.connected = connected;
    syncEsp32AudioOffloadUi();
    if (!connected) latestTelemetry.interpreter = null;
    renderInterpreterStatus(latestTelemetry.interpreter);
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('knex:connection-status', {
        detail: { connected: Boolean(connected), label: label || '' },
      }));
    }
    if (connected) {
      comStatusText.innerHTML = `
        <span class="relative flex h-2 w-2">
          <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]"></span>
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

  const firmwareUi = typeof KnexFirmwareUi !== 'undefined'
    ? new KnexFirmwareUi({
        hid,
        studio,
        elements: {
          headerFlashBtn,
          headerFlashBtnText,
          headerFlashStatus,
          resourceRamPill,
          resourceThreadsPill,
          resourceFlashPill,
          resourceAudioPill,
          resourceProfileWarning,
          uploadPackageBtn,
          soundPackageInput,
          inspectProgramPackageButton,
          inspectProgramPackageFile,
          packageInspectionPanel,
          packageInspectionStatus,
          packageInspectionDetails
        },
        callbacks: {
          onLog: (type, text) => appendLog(type, text),
          onUploadCompiledProgram: async (slot, compiledProgram, signal) => window.knexRobot.uploadCompiledProgram(slot, compiledProgram, signal)
        }
      })
    : null;

  function renderResourceProfileBar(profile) {
    if (firmwareUi) firmwareUi.renderResourceProfileBar(profile);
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
      if (normalized.blockId && typeof KnexSfcView !== 'undefined' && typeof KnexSfcView.highlightStepByBlockId === 'function') {
        KnexSfcView.highlightStepByBlockId(normalized.blockId);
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
    playSynthEffect: async (effectName, volume = 100, signal) => {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (audioRuntime) return audioRuntime.playSynthEffect(effectName, volume, signal);
      return true;
    },
    playCustomSynth: async (params, volume = 100, signal) => {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (audioRuntime) return audioRuntime.playCustomSynth(params, volume, signal);
      return true;
    },
    playTone: async (freq, durationSec = 0.5, volume = 100, signal) => {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing tone ${freq} Hz (${durationSec}s at ${volume}%) on computer speakers via Web Audio API.`);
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
      if (audioRuntime) return audioRuntime.playTone(freq, durationSec, volume, signal);
      return true;
    },
    playNote: async (noteName, durationSec = 0.5, volume = 100, signal) => {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing note ${noteName} (${durationSec}s at ${volume}%) on computer speakers via Web Audio API.`);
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
      if (audioRuntime) return audioRuntime.playNote(noteName, durationSec, volume, signal);
      return true;
    },
    playMelody: async (melodyName, volume = 100, signal) => {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing melody "${melodyName}" at ${volume}% on computer speakers via Web Audio API.`);
      if (audioRuntime) return audioRuntime.playMelody(melodyName, volume, signal);
      return true;
    },
    playAudioCue: async (cueName, wait = true, volume = 100, signal) => {
      if (typeof wait === 'object' && wait && ('aborted' in wait || 'addEventListener' in wait)) {
        signal = wait;
        wait = true;
        volume = 100;
      } else if (typeof volume === 'object' && volume && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[AUDIO] Playing cue "${cueName}" (${wait ? 'wait' : 'nowait'} at ${volume}%).`);
      if (audioRuntime && audioRuntime.playAudioCue) return audioRuntime.playAudioCue(cueName, wait, volume, signal);
      return true;
    },
    sayVoicePrompt: async (promptText, wait = true, volume = 100, signal) => {
      if (typeof wait === 'object' && wait && ('aborted' in wait || 'addEventListener' in wait)) {
        signal = wait;
        wait = true;
        volume = 100;
      } else if (typeof volume === 'object' && volume && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      appendLog('sys', `[VOICE] Speaking prompt "${promptText}" (${wait ? 'wait' : 'nowait'} at ${volume}%).`);
      if (audioRuntime && audioRuntime.sayVoicePrompt) return audioRuntime.sayVoicePrompt(promptText, wait, volume, signal);
      return true;
    },
    storeCompiledProgram: async (slot, compiledProgram, signal, onProgress) => {
      if (!firmwareUi) throw new Error('Firmware UI module is not loaded.');
      return firmwareUi.storeCompiledProgram(slot, compiledProgram, signal, onProgress);
    },
    prepareCompiledProgramPackage: (manifest, slotOverride) => {
      if (!firmwareUi) throw new Error('Firmware UI module is not loaded.');
      return firmwareUi.prepareCompiledProgramPackage(manifest, slotOverride);
    },
    compileBlocklyWorkspace: async (workspaceXml, programName, options = {}) => {
      if (!firmwareUi) throw new Error('Firmware UI module is not loaded.');
      return firmwareUi.compileBlocklyWorkspace(workspaceXml, programName, options);
    },
    isPhysicalControllerConnected: () => hid.isConnected || (studio && studio.isConnected),
    uploadCompiledProgram: async (slot, compiledProgram, signal, onProgress) => {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (!hid.isConnected && (!studio || !studio.isConnected)) {
        throw new Error('Connect the physical controller before uploading a compiled program.');
      }

      const upload = await window.knexRobot.storeCompiledProgram(slot, compiledProgram, signal, onProgress);
      if (signal && signal.aborted) throw new Error('Program stopped.');
      return upload;
    },
    stageDevelopmentProgram: async (compiledProgram, onProgress = null) => {
      if (!hid.isConnected) {
        throw new Error('Connect the physical controller before staging a development program.');
      }
      const progressCallback = typeof onProgress === 'function'
        ? onProgress
        : (compiledProgram && typeof compiledProgram.onProgress === 'function' ? compiledProgram.onProgress : null);
      return hid.stageDevelopmentProgram(
        progressCallback ? { ...compiledProgram, onProgress: progressCallback } : compiledProgram
      );
    },
    startStagedDevelopmentProgramOnce: async () => {
      if (!hid.isConnected) {
        throw new Error('Connect the physical controller before starting the staged development program.');
      }
      return hid.startStagedDevelopmentProgramOnce();
    },
    runDevelopmentProgram: async (compiledProgram, options = {}, onProgress = null) => {
      if (!hid.isConnected && (!studio || !studio.isConnected)) {
        throw new Error('Connect the physical controller before running on hardware.');
      }
      const progressCallback = typeof onProgress === 'function'
        ? onProgress
        : (options && typeof options.onProgress === 'function'
          ? options.onProgress
          : (compiledProgram && typeof compiledProgram.onProgress === 'function' ? compiledProgram.onProgress : null));
      if (hid.isConnected) {
        return hid.runDevelopmentProgram(
          compiledProgram,
          progressCallback ? { ...options, onProgress: progressCallback } : options
        );
      } else {
        if (progressCallback) progressCallback(15, 'program');
        const res = await studio.runDev(compiledProgram, options);
        if (progressCallback) progressCallback(100, 'complete');
        return res;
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
    if (firmwareUi) {
      await firmwareUi.handleHeaderFlash(slot, setFlashStatus);
    }
  }
  /* =========================================================================
     VISUAL WAVEFORM SYNTHESIZER & SOUND EFFECT STUDIO
     ========================================================================= */
  const synthStudioUi = typeof KnexSynthStudioUi !== 'undefined'
    ? new KnexSynthStudioUi({
        callbacks: {
          onLog: (type, text) => appendLog(type, text)
        }
      })
    : null;
  void synthStudioUi;

  /* =========================================================================
     2D VIRTUAL ROBOT ARENA & PHYSICS DIGITAL TWIN CONTROLLER (Milestone 50)
     ========================================================================= */
  const arenaController = typeof KnexArenaController !== 'undefined'
    ? new KnexArenaController({
        virtualArena,
        callbacks: {
          isSimulated: () => state.simulated
        }
      })
    : null;
  if (arenaController) window.__knexArenaController = arenaController;
  if (telemetryUi) window.__knexTelemetryUi = telemetryUi;

  /* =========================================================================
     ESP32-S3 WIRELESS / ON-CHIP BRIDGE AUTO-ATTACH (Milestone 79 / Task 79.5)
     ========================================================================= */
  let esp32Client = null;

  async function connectEsp32Bridge({ mode = 'websocket', url = null } = {}) {
    if (typeof KnexEsp32Client === 'undefined') {
      throw new Error('KnexEsp32Client module is not loaded.');
    }
    if (esp32Client && esp32Client.isConnected) {
      await esp32Client.disconnect();
    }
    const bootHoldoffMs = mode === 'serial' ? 2500 : 0;
    esp32Client = new KnexEsp32Client({ bootHoldoffMs });
    esp32Client.onLog = (msg, type = 'sys') => appendLog(type, msg);
    esp32Client.onStateChange = (info) => {
      if (!info.connected && state.connected) {
        updateConnectionStatus(false, 'DISCONNECTED');
      }
    };

    if (mode === 'serial') {
      await esp32Client.connectSerial();
    } else if (mode === 'ble' && typeof esp32Client.connectBle === 'function') {
      await esp32Client.connectBle();
    } else {
      const host = (typeof location !== 'undefined' && location.hostname) ? location.hostname : '192.168.4.1';
      const wsUrl = url || `ws://${host}:81`;
      await esp32Client.connectWebSocket(wsUrl);
    }

    await hid.attachDevice(esp32Client.asHidDevice());
    state.transportMode = mode === 'serial' ? 'esp32-serial' : mode === 'ble' ? 'esp32-ble' : 'esp32-ws';
    if (transportSelect) transportSelect.value = state.transportMode;
    const labelMap = {
      serial: "K'NEX BOX (ESP32 SERIAL)",
      ble: "K'NEX BOX (ESP32 BLE)",
      websocket: "K'NEX BOX (ESP32 WI-FI)",
    };
    updateConnectionStatus(true, labelMap[mode] || "K'NEX BOX (ESP32 BRIDGE)");
    return esp32Client;
  }

  window.__knexConnectEsp32Bridge = connectEsp32Bridge;

  const esp32BleConnectBtn = document.getElementById('esp32BleConnectBtn');
  if (esp32BleConnectBtn) {
    esp32BleConnectBtn.addEventListener('click', async () => {
      state.transportMode = 'esp32-ble';
      if (transportSelect) transportSelect.value = 'esp32-ble';
      try {
        appendLog('sys', 'Requesting ESP32-S3 Web Bluetooth (BLE) pairing...');
        await connectEsp32Bridge({ mode: 'ble' });
      } catch (err) {
        appendLog('err', `ESP32 BLE connection failed: ${err && err.message ? err.message : err}`);
      }
    });
  }

  const esp32WsConnectBtn = document.getElementById('esp32WsConnectBtn');
  if (esp32WsConnectBtn) {
    esp32WsConnectBtn.addEventListener('click', async () => {
      state.transportMode = 'esp32-ws';
      if (transportSelect) transportSelect.value = 'esp32-ws';
      const wsInput = document.getElementById('esp32WsUrlInput');
      const wsUrl = (wsInput && wsInput.value ? wsInput.value.trim() : '') || 'ws://192.168.4.1:81';
      try {
        appendLog('sys', `Connecting to ESP32-S3 WebSocket bridge (${wsUrl})...`);
        await connectEsp32Bridge({ mode: 'websocket', url: wsUrl });
      } catch (err) {
        appendLog('err', `ESP32 WebSocket connection failed: ${err && err.message ? err.message : err}`);
      }
    });
  }

  const esp32SerialConnectBtn = document.getElementById('esp32SerialConnectBtn');
  if (esp32SerialConnectBtn) {
    esp32SerialConnectBtn.addEventListener('click', async () => {
      state.transportMode = 'esp32-serial';
      if (transportSelect) transportSelect.value = 'esp32-serial';
      try {
        appendLog('sys', 'Requesting ESP32-S3 Web Serial bridge port...');
        await connectEsp32Bridge({ mode: 'serial' });
      } catch (err) {
        appendLog('err', `ESP32 Serial connection failed: ${err && err.message ? err.message : err}`);
      }
    });
  }

  const esp32WifiApplyBtn = document.getElementById('esp32WifiApplyBtn');
  if (esp32WifiApplyBtn) {
    esp32WifiApplyBtn.addEventListener('click', async () => {
      if (!esp32Client || !esp32Client.isConnected) {
        appendLog('warn', 'Connect to the ESP32-S3 (via PAIR BLE or ESP32 USB) before configuring Wi-Fi.');
        return;
      }
      const ssidInput = document.getElementById('esp32WifiSsidInput');
      const passInput = document.getElementById('esp32WifiPassInput');
      const ssid = ssidInput && ssidInput.value ? ssidInput.value.trim() : '';
      const pass = passInput && passInput.value ? passInput.value : '';
      if (!ssid || !pass) {
        appendLog('warn', 'Enter both a 2.4 GHz Wi-Fi SSID and password.');
        return;
      }
      esp32WifiApplyBtn.disabled = true;
      try {
        appendLog('sys', `Configuring ESP32-S3 Wi-Fi STA for '${ssid}'...`);
        const res = await esp32Client.configureWifi(ssid, pass);
        if (res && res.ip) {
          const wsUrl = `ws://${res.ip}:81`;
          const wsInput = document.getElementById('esp32WsUrlInput');
          if (wsInput) wsInput.value = wsUrl;
          appendLog('success', `ESP32-S3 connected to '${ssid}'! LAN IP: ${res.ip} (WebSocket updated to ${wsUrl} — click WI-FI to switch).`);
        } else {
          appendLog('success', `ESP32-S3 Wi-Fi configured for '${ssid}'.`);
        }
      } catch (err) {
        appendLog('err', `ESP32 Wi-Fi setup failed: ${err && err.message ? err.message : err}`);
      } finally {
        esp32WifiApplyBtn.disabled = false;
      }
    });
  }

  async function probeOnChipEsp32Host() {
    if (typeof KnexPlatformBridge === 'undefined' || !KnexPlatformBridge.isEsp32SoftApHost(window)) {
      return;
    }
    const host = (typeof location !== 'undefined' && location.hostname) ? location.hostname : '192.168.4.1';
    let wsPort = 81;
    let boardName = 'ESP32-S3';
    try {
      const res = await fetch('/api/esp32/status', { cache: 'no-store' });
      if (res.ok) {
        const status = await res.json();
        wsPort = Number(status && status.ws_port) || 81;
        boardName = (status && status.board) || 'ESP32-S3';
      }
    } catch (_) {}

    const wsUrl = `ws://${host}:${wsPort}`;
    appendLog('sys', `On-chip ESP32-S3 studio detected (${boardName}). Connecting WebSocket bridge...`);
    try {
      await connectEsp32Bridge({ mode: 'websocket', url: wsUrl });
    } catch (err) {
      setTimeout(async () => {
        if (state.connected) return;
        try {
          await connectEsp32Bridge({ mode: 'websocket', url: wsUrl });
        } catch (retryErr) {
          appendLog('warn', `ESP32-S3 auto-attach skipped: ${retryErr && retryErr.message ? retryErr.message : retryErr}`);
        }
      }, 800);
    }
  }

  // Check for already-paired HID devices on initial page load, or auto-attach on-chip ESP32 bridge
  if (typeof KnexPlatformBridge !== 'undefined' && KnexPlatformBridge.isEsp32SoftApHost(window)) {
    probeOnChipEsp32Host();
  } else {
    hid.autoConnect().catch(() => {});
  }
});
