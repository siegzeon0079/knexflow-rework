import {
  buildMotorReport,
  buildStopProgramReport,
  formatBridgeTxLine,
  formatMotorInvertMask,
  normalizeMotorInvert,
} from './knex-hid-packets.js';
import {
  BOARD_PRESETS,
  validatePinmap,
} from './pinmap-validator.js';
import {
  HARDWARE_LIMITS,
  OPERATING_PROFILES,
  evaluateResourceBudget,
} from './resource-budget.js';
import { SerialStreamDemuxer } from './serial-frame-codec.js';
import { sanitizeMjpegUrl } from './mjpeg-stream-parser.js';
import { StreamMetricsTracker } from './stream-metrics.js';
import {
  applyAmbientWhiteBalance,
  calibrateAmbientWhiteBalance,
  computeVisionDriveCommand,
  detectColorBlob,
  detectLineCentroid,
  renderSyntheticScene,
  selectBestDetectionBox,
} from './edge-vision.js';
import {
  VoiceCommandController,
  formatMultiNetCommandsCsv,
} from './voice-commands.js';

const WIDTH = 320;
const HEIGHT = 240;

const SUBSYSTEM_LABELS = {
  usbHost: 'USB-OTG Host (2A3A:03E8)',
  dvpCamera: 'DVP Camera (OV2640/3660)',
  aprilTagFiducial: 'Fiducial / AprilTag Detector',
  fastColorLineVision: 'Fast Color/Line Vision',
  usbSerialStream: 'USB 0x02..0x03 Stream',
  wifiMjpeg: 'Wi-Fi + :82 MJPEG',
  bleNus: 'BLE GATT NUS',
  espSrWakeNet: 'ESP-SR WakeNet9',
  espSrMultiNet: 'ESP-SR MultiNet6',
  audioOffload: 'ISD2130 Audio Offload',
};

const state = {
  armed: false,
  serialPort: null,
  serialReader: null,
  serialWriter: null,
  ws: null,
  source: 'synthetic',
  visionMode: 'blob',
  trackingBehavior: 'chase',
  targetColor: 'red',
  targetXNorm: 0,
  targetYNorm: 0,
  radiusPx: 22,
  lineOffsetNorm: 0,
  lineCurve: 0.15,
  latestSerialFrame: null,
  ambientTare: null,
  previewWb: true,
  budgetFlags: { ...OPERATING_PROFILES.vision_wifi_mjpeg_bridge.flags },
  boardPreset: 'esp32s3_eye_n16r8_i2s',
  lastTxSentAt: 0,
  lastAutoResyncAt: 0,
  motorInvert: (() => {
    try {
      const saved = localStorage.getItem('knexEdge.motorInvert');
      return normalizeMotorInvert(saved ? JSON.parse(saved) : null);
    } catch {
      return normalizeMotorInvert(null);
    }
  })(),
};

const els = {
  neopixelDot: document.getElementById('neopixelDot'),
  serialBaudSelect: document.getElementById('serialBaudSelect'),
  connectSerialBtn: document.getElementById('connectSerialBtn'),
  wsUrlInput: document.getElementById('wsUrlInput'),
  connectWsBtn: document.getElementById('connectWsBtn'),
  themeModeBtn: document.getElementById('themeModeBtn'),
  transportStatus: document.getElementById('transportStatus'),
  armBtn: document.getElementById('armBtn'),
  estopBtn: document.getElementById('estopBtn'),

  visionSourceSelect: document.getElementById('visionSourceSelect'),
  visionFpsBadge: document.getElementById('visionFpsBadge'),
  visionModeSelect: document.getElementById('visionModeSelect'),
  trackingBehaviorSelect: document.getElementById('trackingBehaviorSelect'),
  targetColorSelect: document.getElementById('targetColorSelect'),
  houseSelectorBar: document.getElementById('houseSelectorBar'),
  tareAmbientBtn: document.getElementById('tareAmbientBtn'),
  clearTareBtn: document.getElementById('clearTareBtn'),
  pollStatusBtn: document.getElementById('pollStatusBtn'),
  wbPreviewToggle: document.getElementById('wbPreviewToggle'),
  ambientTareBadge: document.getElementById('ambientTareBadge'),
  mjpegUrlRow: document.getElementById('mjpegUrlRow'),
  mjpegUrlInput: document.getElementById('mjpegUrlInput'),
  loadMjpegBtn: document.getElementById('loadMjpegBtn'),
  syntheticSliders: document.getElementById('syntheticSliders'),
  targetXSlider: document.getElementById('targetXSlider'),
  targetXVal: document.getElementById('targetXVal'),
  targetRadiusSlider: document.getElementById('targetRadiusSlider'),
  targetRadiusVal: document.getElementById('targetRadiusVal'),
  visionCanvas: document.getElementById('visionCanvas'),
  webcamVideo: document.getElementById('webcamVideo'),
  mjpegImg: document.getElementById('mjpegImg'),
  motorALabel: document.getElementById('motorALabel'),
  motorDLabel: document.getElementById('motorDLabel'),
  motorABar: document.getElementById('motorABar'),
  motorDBar: document.getElementById('motorDBar'),
  motorInvertBar: document.getElementById('motorInvertBar'),
  visionActionBadge: document.getElementById('visionActionBadge'),
  visionMetricText: document.getElementById('visionMetricText'),
  visionTxHex: document.getElementById('visionTxHex'),

  wakeWordBtn: document.getElementById('wakeWordBtn'),
  webSpeechBtn: document.getElementById('webSpeechBtn'),
  exportMnCsvBtn: document.getElementById('exportMnCsvBtn'),
  motorNoiseToggle: document.getElementById('motorNoiseToggle'),
  voiceStateBadge: document.getElementById('voiceStateBadge'),
  voiceConfSlider: document.getElementById('voiceConfSlider'),
  voiceConfVal: document.getElementById('voiceConfVal'),
  voiceButtons: document.getElementById('voiceButtons'),
  leaseTimerText: document.getElementById('leaseTimerText'),
  leaseProgressBar: document.getElementById('leaseProgressBar'),
  voiceTxLog: document.getElementById('voiceTxLog'),

  profilePresetSelect: document.getElementById('profilePresetSelect'),
  boardPresetSelect: document.getElementById('boardPresetSelect'),
  subsystemToggles: document.getElementById('subsystemToggles'),
  budgetFeasibleBadge: document.getElementById('budgetFeasibleBadge'),
  sramText: document.getElementById('sramText'),
  sramBar: document.getElementById('sramBar'),
  psramText: document.getElementById('psramText'),
  psramBar: document.getElementById('psramBar'),
  cpuText: document.getElementById('cpuText'),
  cpuBar: document.getElementById('cpuBar'),
  serialFpsText: document.getElementById('serialFpsText'),
  gdmaText: document.getElementById('gdmaText'),
  budgetAlerts: document.getElementById('budgetAlerts'),
  pinTableBody: document.getElementById('pinTableBody'),
};

const ctx = els.visionCanvas.getContext('2d', { willReadFrequently: true });
const synthImageData = ctx.createImageData(WIDTH, HEIGHT);
const rawFrameRgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
let hasRawFrame = false;
const wbPreviewImageData = ctx.createImageData(WIDTH, HEIGHT);
const voiceCtrl = new VoiceCommandController();
const visionMetrics = new StreamMetricsTracker({ windowMs: 2000 });

function updateVisionMetricsBadge(nowMs = performance.now()) {
  if (!els.visionFpsBadge) return;
  const snap = visionMetrics.getSnapshot(nowMs);
  els.visionFpsBadge.textContent = `${snap.fps.toFixed(1)} FPS • ${snap.kbps.toFixed(1)} KB/s • P95 ${Math.round(snap.p95FrameIntervalMs)} ms`;
}

function appendLog(line) {
  const stamp = new Date().toLocaleTimeString();
  els.voiceTxLog.textContent = `[${stamp}] ${line}\n` + els.voiceTxLog.textContent.slice(0, 4500);
}

function setNeoPixelColor([r, g, b]) {
  els.neopixelDot.style.background = `rgb(${r}, ${g}, ${b})`;
  els.neopixelDot.style.boxShadow = r + g + b > 0 ? `0 0 8px rgb(${r}, ${g}, ${b})` : '0 0 0 1px #374151';
}

const FIRMWARE_SUPPORTED_COLORS = new Set(['red', 'green', 'blue', 'yellow']);

export const HOUSE_META = Object.freeze({
  red: { name: 'Red', stroke: '#ff545d' },
  green: { name: 'Green', stroke: '#2ad178' },
  blue: { name: 'Blue', stroke: '#4db3ff' },
  yellow: { name: 'Yellow', stroke: '#ffc746' },
  orange: { name: 'Orange', stroke: '#fb923c' },
});

function syncHouseThemeUi() {
  document.body.dataset.house = state.targetColor;
  if (!els.houseSelectorBar) return;
  for (const chip of els.houseSelectorBar.querySelectorAll('.house-chip[data-house-color]')) {
    const active = chip.dataset.houseColor === state.targetColor;
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

async function sendControlLines(lines) {
  for (const line of lines) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(`${line}\n`);
    }
    if (state.serialWriter) {
      const encoded = new TextEncoder().encode(`${line}\n`);
      await state.serialWriter.write(encoded).catch(() => {});
    }
  }
}

async function syncEdgeVisionConfig() {
  const mode = String(state.visionMode || 'off').toUpperCase();
  const track = String(state.trackingBehavior || 'chase').toUpperCase();
  const mask = formatMotorInvertMask(state.motorInvert);
  const lines = [`EDGE_MODE ${mode}`, `EDGE_TRACK ${track}`, `EDGE_INVERT ${mask}`];
  if (FIRMWARE_SUPPORTED_COLORS.has(state.targetColor)) {
    lines.push(`EDGE_COLOR ${state.targetColor.toUpperCase()}`);
  } else if (state.serialWriter || (state.ws && state.ws.readyState === WebSocket.OPEN)) {
    appendLog(`Note: firmware EDGE_COLOR supports red/green/blue/yellow (JS preview on ${state.targetColor})`);
  }
  await sendControlLines(lines);
}

function syncTrackingBehaviorUi() {
  if (!els.trackingBehaviorSelect) return;
  els.trackingBehaviorSelect.value = state.trackingBehavior;
  els.trackingBehaviorSelect.disabled = state.visionMode === 'line';
}

function syncMotorInvertUi() {
  const norm = normalizeMotorInvert(state.motorInvert);
  state.motorInvert = norm;
  voiceCtrl.setMotorInvert(norm);
  if (!els.motorInvertBar) return;
  for (const port of ['A', 'B', 'C', 'D']) {
    const input = els.motorInvertBar.querySelector(`input[data-motor-invert="${port}"]`);
    if (input) {
      input.checked = norm[port];
      input.closest('.motor-rev-chip')?.classList.toggle('active', norm[port]);
    }
  }
}

async function syncMotorInvertConfig() {
  const mask = formatMotorInvertMask(state.motorInvert);
  if (state.serialWriter || (state.ws && state.ws.readyState === WebSocket.OPEN)) {
    appendLog(`SYNC -> EDGE_INVERT ${mask}`);
  }
  await sendControlLines([`EDGE_INVERT ${mask}`]);
}

function handleFirmwareTelemetryLine(line) {
  if (!line) return;
  if (line.startsWith('HID READY') || line.startsWith('SR BOOT')) {
    state.armed = false;
    updateArmUi();
    syncEdgeVisionConfig();
    return;
  }
  if (line.startsWith('STATUS ')) {
    const tokens = line.slice(7).trim().split(/\s+/);
    const kv = new Map();
    for (const tok of tokens) {
      const eq = tok.indexOf('=');
      if (eq > 0 && eq < tok.length - 1) {
        kv.set(tok.slice(0, eq), tok.slice(eq + 1));
      }
    }
    const expectedTrack = String(state.trackingBehavior || 'chase').toUpperCase();
    const expectedInvert = formatMotorInvertMask(state.motorInvert);
    const fwTrack = kv.get('track')?.toUpperCase();
    const fwInvert = kv.get('invert');
    const trackMismatch = fwTrack !== undefined && fwTrack !== expectedTrack;
    const invertMismatch = fwInvert !== undefined && fwInvert !== expectedInvert;
    if (trackMismatch || invertMismatch) {
      const now = performance.now();
      if (now - state.lastAutoResyncAt >= 1500) {
        state.lastAutoResyncAt = now;
        syncEdgeVisionConfig();
        appendLog(`AUTO-RESYNC -> EDGE_TRACK ${expectedTrack}, EDGE_INVERT ${expectedInvert}`);
      }
    }
  }
}

function updateAmbientTareUi() {
  if (!els.ambientTareBadge) return;
  if (!state.ambientTare) {
    els.ambientTareBadge.textContent = 'WB: 1.00 / 1.00 / 1.00';
    els.ambientTareBadge.className = 'chip';
    return;
  }
  const { gainR, gainG, gainB, meanLuma } = state.ambientTare;
  const prefix = state.previewWb ? 'WB:' : 'WB [RAW]:';
  els.ambientTareBadge.textContent = `${prefix} ${gainR.toFixed(2)}/${gainG.toFixed(2)}/${gainB.toFixed(2)} (Y=${Math.round(meanLuma)})`;
  els.ambientTareBadge.className = 'chip chip-ok';
}

async function dispatchTxLines(txLines, force = false) {
  if (!state.armed && !force) return;
  const now = performance.now();
  if (!force && now - state.lastTxSentAt < 60) return; // Cap live bridge rate at ~16 Hz
  state.lastTxSentAt = now;
  if (txLines.length > 0) {
    visionMetrics.recordTx(now);
  }

  for (const line of txLines) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(`${line}\n`);
    }
    if (state.serialWriter) {
      const encoded = new TextEncoder().encode(`${line}\n`);
      await state.serialWriter.write(encoded).catch(() => {});
    }
  }
}

async function triggerEmergencyStop() {
  state.armed = false;
  updateArmUi();
  await sendControlLines(['EDGE_ARM 0', 'EDGE_MODE OFF']);
  const stopCb = buildStopProgramReport();
  const stopMotors = buildMotorReport({ A: 0, B: 0, C: 0, D: 0 });
  const txLines = [formatBridgeTxLine(stopCb), formatBridgeTxLine(stopMotors)];
  await dispatchTxLines(txLines, true);
  appendLog('E-STOP -> ' + txLines[0].slice(0, 24) + '... + ZERO II');
}

function updateArmUi() {
  els.armBtn.classList.toggle('armed', state.armed);
  els.armBtn.textContent = state.armed ? 'ARMED (LIVE TX)' : 'DISARMED (SAFE)';
  const connected = (state.ws && state.ws.readyState === WebSocket.OPEN) || Boolean(state.serialPort);
  els.transportStatus.textContent = connected
    ? (state.armed ? 'LIVE BRIDGE' : 'CONNECTED (DRY-RUN)')
    : 'DRY-RUN ONLY';
}

function updateMotorUi(cmd) {
  els.motorALabel.textContent = String(cmd.leftSpeed);
  els.motorDLabel.textContent = String(cmd.rightSpeed);
  els.motorABar.style.width = `${Math.abs(cmd.leftSpeed)}%`;
  els.motorDBar.style.width = `${Math.abs(cmd.rightSpeed)}%`;
  els.motorABar.classList.toggle('bar-rev', cmd.leftSpeed < 0);
  els.motorDBar.classList.toggle('bar-rev', cmd.rightSpeed < 0);
  els.visionActionBadge.textContent = cmd.action;
  els.visionTxHex.textContent = cmd.txLine;
  setNeoPixelColor(cmd.neopixelRgb);
}

// --- Serial 0x02..0x03 Demuxer ---
const demuxer = new SerialStreamDemuxer({
  onVisionFrame: ({ boxes, jpegBytes }) => {
    if (state.source === 'serial') {
      visionMetrics.recordFrame(jpegBytes.byteLength, performance.now());
    }
    const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const prevUrl = state.latestSerialFrame?.url;
      state.latestSerialFrame = { img, boxes, url };
      if (prevUrl && prevUrl !== url) {
        URL.revokeObjectURL(prevUrl);
      }
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  },
  onAsciiLine: (line) => {
    if (!line.startsWith('RX FF')) {
      appendLog(`SERIAL <- ${line}`);
    }
    handleFirmwareTelemetryLine(line);
  },
  onFrameError: (err) => {
    visionMetrics.recordDrop(1);
    appendLog(`FRAME ERR: ${err.message}`);
  },
});

async function connectWebSerial() {
  if (!('serial' in navigator)) {
    appendLog('Web Serial API unavailable in this browser.');
    return;
  }
  const baudRate = Number(els.serialBaudSelect.value || 921600);
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate });
  await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
  state.serialPort = port;
  state.serialWriter = port.writable.getWriter();
  state.serialReader = port.readable.getReader();
  state.source = 'serial';
  els.visionSourceSelect.value = 'serial';
  els.mjpegUrlRow.classList.add('hidden');
  els.syntheticSliders.classList.add('hidden');
  visionMetrics.reset();
  updateVisionMetricsBadge();
  updateArmUi();
  appendLog(`USB Serial connected @ ${baudRate} baud`);

  (async () => {
    try {
      while (state.serialReader) {
        const { value, done } = await state.serialReader.read();
        if (done) break;
        if (value) demuxer.push(value);
      }
    } catch (err) {
      appendLog(`Serial read closed: ${err.message}`);
    }
  })();

  await sendControlLines(['PING', 'EDGE_ARM 0']);
  await syncEdgeVisionConfig();
  await sendControlLines(['STATUS']);
  setTimeout(() => {
    if (state.serialWriter) {
      syncEdgeVisionConfig();
      sendControlLines(['STATUS']);
    }
  }, 1500);
}

function connectWebSocket() {
  const url = els.wsUrlInput.value.trim();
  if (!url) return;
  if (state.ws) state.ws.close();
  const ws = new WebSocket(url);
  ws.onopen = async () => {
    state.ws = ws;
    updateArmUi();
    appendLog(`WebSocket connected to ${url}`);
    await sendControlLines(['PING', 'EDGE_ARM 0']);
    await syncEdgeVisionConfig();
    await sendControlLines(['STATUS']);
  };
  ws.onmessage = (ev) => {
    const text = String(ev.data || '').trim();
    if (text && !text.startsWith('RX FF')) appendLog(`WS <- ${text}`);
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) handleFirmwareTelemetryLine(trimmed);
    }
  };
  ws.onclose = () => {
    state.ws = null;
    updateArmUi();
  };
}

// --- Vision Loop ---
function renderFirmwareBoxes(boxes) {
  if (!Array.isArray(boxes) || boxes.length === 0) return;
  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.fillStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.font = '10px monospace';
  for (const box of boxes) {
    const x = Number(box.x || 0);
    const y = Number(box.y || 0);
    const w = Math.max(2, Number(box.width || 0));
    const h = Math.max(2, Number(box.height || 0));
    ctx.strokeRect(x, y, w, h);
    const label = String(box.label || 'fw');
    ctx.fillText(`fw:${label}`, x, Math.max(10, y - 3));
  }
  ctx.restore();
}

function renderVisionOverlay(obs, isLine) {
  if (isLine) {
    for (const band of obs.bands) {
      ctx.strokeStyle = band.detected ? '#22c55e' : '#ef4444';
      ctx.lineWidth = 1;
      ctx.strokeRect(1, band.yStart, WIDTH - 2, band.yEnd - band.yStart);
      if (band.detected) {
        const cx = ((band.cxNorm + 1) * 0.5) * WIDTH;
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(cx, (band.yStart + band.yEnd) / 2, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }
  if (obs.detected && obs.bbox) {
    const { minX, minY, maxX, maxY } = obs.bbox;
    const house = HOUSE_META[state.targetColor];
    const stroke = house ? house.stroke : '#2ad178';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(minX, minY, Math.max(2, maxX - minX), Math.max(2, maxY - minY));
    ctx.fillStyle = stroke;
    ctx.font = '11px monospace';
    const tag = obs.label
      ? `${obs.label} ${(obs.confidence * 100).toFixed(0)}%`
      : (house ? `${house.name} • ${obs.color}` : `${obs.color}`);
    ctx.fillText(tag, minX, Math.max(12, minY - 4));
  }
}

function stepVisionFrame() {
  const nowMs = performance.now();
  let syntheticBoxes = [];
  if (state.source === 'synthetic') {
    syntheticBoxes = renderSyntheticScene(synthImageData.data, WIDTH, HEIGHT, {
      sceneType: state.visionMode === 'line' ? 'line' : 'target',
      targetColor: state.targetColor,
      targetXNorm: state.targetXNorm,
      targetYNorm: state.targetYNorm,
      radiusPx: state.radiusPx,
      lineOffsetNorm: state.targetXNorm,
      lineCurve: state.lineCurve,
    });
    ctx.putImageData(synthImageData, 0, 0);
    visionMetrics.recordFrame(synthImageData.data.byteLength, nowMs);
  } else if (state.source === 'serial' && state.latestSerialFrame) {
    ctx.drawImage(state.latestSerialFrame.img, 0, 0, WIDTH, HEIGHT);
    syntheticBoxes = state.latestSerialFrame.boxes || [];
  } else if (state.source === 'webcam' && els.webcamVideo.readyState >= 2) {
    ctx.drawImage(els.webcamVideo, 0, 0, WIDTH, HEIGHT);
    visionMetrics.recordFrame(WIDTH * HEIGHT * 4, nowMs);
  } else if (state.source === 'mjpeg' && els.mjpegImg.complete && els.mjpegImg.naturalWidth > 0) {
    ctx.drawImage(els.mjpegImg, 0, 0, WIDTH, HEIGHT);
    visionMetrics.recordFrame(WIDTH * HEIGHT * 4, nowMs);
  }
  updateVisionMetricsBadge(nowMs);

  // Snapshot raw source pixels before WB preview or overlays so tare/detection never double-apply gains
  const rawImgData = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  rawFrameRgba.set(rawImgData.data);
  hasRawFrame = true;

  if (state.ambientTare && state.previewWb) {
    applyAmbientWhiteBalance(rawFrameRgba, state.ambientTare, wbPreviewImageData.data);
    ctx.putImageData(wbPreviewImageData, 0, 0);
  }

  if (state.visionMode === 'off') {
    if (state.source === 'serial' && syntheticBoxes.length > 0) {
      renderFirmwareBoxes(syntheticBoxes);
    }
    els.visionMetricText.textContent =
      state.source === 'serial' && syntheticBoxes.length > 0
        ? `mode: OFF (preview) • fw_boxes: ${syntheticBoxes.length}`
        : 'mode: OFF (preview)';
    updateMotorUi({
      leftSpeed: 0,
      rightSpeed: 0,
      action: 'IDLE_OFF',
      txLine: 'EDGE_MODE OFF',
      neopixelRgb: [0, 0, 0],
    });
    return;
  }

  let obs;
  if (state.visionMode === 'bbox') {
    obs = selectBestDetectionBox(syntheticBoxes, { frameWidth: WIDTH, frameHeight: HEIGHT });
    els.visionMetricText.textContent = `conf: ${(obs.confidence || 0).toFixed(2)} • area: ${(obs.areaRatio * 100).toFixed(1)}%`;
  } else if (state.visionMode === 'blob') {
    obs = detectColorBlob(rawFrameRgba, WIDTH, HEIGHT, {
      targetColor: state.targetColor,
      ambientTare: state.ambientTare,
    });
    els.visionMetricText.textContent = `px: ${obs.pixelCount} • area: ${(obs.areaRatio * 100).toFixed(1)}%`;
  } else {
    obs = detectLineCentroid(rawFrameRgba, WIDTH, HEIGHT);
    els.visionMetricText.textContent = `offset: ${obs.offsetNorm.toFixed(2)} • dHeading: ${obs.headingDelta.toFixed(2)}`;
  }

  renderVisionOverlay(obs, state.visionMode === 'line');
  if (state.source === 'serial' && syntheticBoxes.length > 0) {
    renderFirmwareBoxes(syntheticBoxes);
    els.visionMetricText.textContent += ` • fw_boxes: ${syntheticBoxes.length}`;
  }
  const driveCmd = computeVisionDriveCommand(obs, {
    mode: state.visionMode,
    behavior: state.trackingBehavior,
    invertMotors: state.motorInvert,
  });
  updateMotorUi(driveCmd);
  if (state.armed && !voiceCtrl.activeMotionIntent) {
    dispatchTxLines([driveCmd.txLine]);
  }
}

// --- Voice Controls ---
function handleVoiceResult(res) {
  if (res.txLines && res.txLines.length > 0) {
    dispatchTxLines(res.txLines, res.status === 'EMERGENCY_STOP');
    res.txLines.forEach((l) => appendLog(`${res.status}: ${l.slice(0, 34)}...`));
  } else {
    appendLog(`${res.status} (${res.intent || ''})`);
  }
  updateVoiceUi();
}

function updateVoiceUi() {
  const now = performance.now();
  els.voiceStateBadge.textContent = voiceCtrl.state;
  els.voiceStateBadge.className = `chip ${voiceCtrl.state === 'AWAKE' ? 'chip-ok' : ''}`;
  const remaining = voiceCtrl.activeMotionIntent ? Math.max(0, Math.round(voiceCtrl.leaseExpiresAt - now)) : 0;
  els.leaseTimerText.textContent = `${remaining} ms`;
  const pct = Math.min(100, (remaining / voiceCtrl.linearLeaseMs) * 100);
  els.leaseProgressBar.style.width = `${pct}%`;
}

// --- Pinmap & Budget Analyzer ---
function renderBudgetAndPinmap() {
  const baud = Number(els.serialBaudSelect.value || 921600);
  const report = evaluateResourceBudget(state.budgetFlags, { serialBaud: baud });
  els.budgetFeasibleBadge.textContent = report.feasible ? 'FEASIBLE' : 'OVERCOMMITTED';
  els.budgetFeasibleBadge.className = `chip ${report.feasible ? 'chip-ok' : 'chip-err'}`;

  els.sramText.textContent = `${report.internalSramUsedKb} / ${HARDWARE_LIMITS.internalSramTotalKb} KB (${report.internalSramFreeKb} free)`;
  els.sramBar.style.width = `${Math.min(100, (report.internalSramUsedKb / HARDWARE_LIMITS.internalSramTotalKb) * 100)}%`;
  els.sramBar.className = `bar-fill ${report.internalSramFreeKb < HARDWARE_LIMITS.safeInternalSramHeadroomKb ? 'bar-danger' : ''}`;

  els.psramText.textContent = `${report.psramUsedKb} / ${HARDWARE_LIMITS.psramTotalKb} KB`;
  els.psramBar.style.width = `${Math.min(100, (report.psramUsedKb / HARDWARE_LIMITS.psramTotalKb) * 100)}%`;

  els.cpuText.textContent = `${report.core0LoadPct}% / ${report.core1LoadPct}%`;
  els.cpuBar.style.width = `${Math.min(100, Math.max(report.core0LoadPct, report.core1LoadPct))}%`;
  els.serialFpsText.textContent = report.maxSerialFps > 0 ? `${report.maxSerialFps} FPS @ ${baud}` : 'Disabled';
  els.gdmaText.textContent = `GDMA RX: ${report.gdmaRxChannels} / ${HARDWARE_LIMITS.gdmaRxChannelsMax}`;

  const alerts = [];
  for (const b of report.bottlenecks) alerts.push(`<div class="alert-err">&#x2716; ${b}</div>`);
  for (const r of report.recommendations) alerts.push(`<div class="alert-warn">&#x26A0; ${r}</div>`);

  const preset = BOARD_PRESETS[state.boardPreset];
  const pinValidation = validatePinmap(preset);
  for (const e of pinValidation.errors) alerts.push(`<div class="alert-err">&#x2716; ${e.signal} (GPIO${e.pin}): ${e.reason}</div>`);
  if (alerts.length === 0) alerts.push('<div class="alert-ok">&#x2714; Zero pin conflicts and healthy SRAM/PSRAM headroom.</div>');
  els.budgetAlerts.innerHTML = alerts.join('');

  const rows = [];
  const addRows = (prefix, obj) => {
    if (!obj) return;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'mode' || Array.isArray(v)) continue;
      const err = pinValidation.errors.find((e) => e.signal === `${prefix}.${k}`);
      rows.push(`<tr><td>${prefix}.${k}</td><td>GPIO${v}</td><td class="${err ? 'alert-err' : 'alert-ok'}">${err ? 'CONFLICT' : 'OK'}</td></tr>`);
    }
  };
  addRows('camera', preset.camera);
  addRows('sdmmc', preset.sdmmc);
  addRows('i2sMic', preset.i2sMic);
  rows.push(`<tr><td>neopixel</td><td>GPIO${preset.neopixel}</td><td class="alert-ok">OK</td></tr>`);
  els.pinTableBody.innerHTML = rows.join('');
}

function buildSubsystemCheckboxes() {
  els.subsystemToggles.innerHTML = '';
  for (const [key, label] of Object.entries(SUBSYSTEM_LABELS)) {
    const lbl = document.createElement('label');
    lbl.className = 'toggle-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(state.budgetFlags[key]);
    cb.addEventListener('change', () => {
      state.budgetFlags[key] = cb.checked;
      renderBudgetAndPinmap();
    });
    lbl.appendChild(cb);
    lbl.appendChild(document.createTextNode(label));
    els.subsystemToggles.appendChild(lbl);
  }
}

// --- Event Wiring ---
els.armBtn.addEventListener('click', async () => {
  state.armed = !state.armed;
  updateArmUi();
  if (state.armed) {
    await syncEdgeVisionConfig();
    if (!state.armed) return;
    await sendControlLines(['EDGE_ARM 1']);
  } else {
    await sendControlLines(['EDGE_ARM 0']);
  }
});
els.estopBtn.addEventListener('click', triggerEmergencyStop);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target.tagName !== 'INPUT') {
    e.preventDefault();
    triggerEmergencyStop();
  }
});

els.connectSerialBtn.addEventListener('click', connectWebSerial);
els.connectWsBtn.addEventListener('click', connectWebSocket);
els.serialBaudSelect.addEventListener('change', renderBudgetAndPinmap);

els.visionSourceSelect.addEventListener('change', async () => {
  state.source = els.visionSourceSelect.value;
  visionMetrics.reset();
  updateVisionMetricsBadge();
  els.mjpegUrlRow.classList.toggle('hidden', state.source !== 'mjpeg');
  els.syntheticSliders.classList.toggle('hidden', state.source !== 'synthetic');
  if (state.source === 'webcam' && navigator.mediaDevices?.getUserMedia) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: WIDTH, height: HEIGHT } });
    els.webcamVideo.srcObject = stream;
    await els.webcamVideo.play();
  }
});
els.loadMjpegBtn.addEventListener('click', () => {
  const safeUrl = sanitizeMjpegUrl(els.mjpegUrlInput.value);
  if (!safeUrl || !/^https?:\/\//i.test(safeUrl)) {
    appendLog('Rejected MJPEG URL: only http:// and https:// URLs are allowed.');
    return;
  }
  els.mjpegImg.src = safeUrl;
});
els.visionModeSelect.addEventListener('change', () => {
  state.visionMode = els.visionModeSelect.value;
  syncTrackingBehaviorUi();
  syncEdgeVisionConfig();
});
els.trackingBehaviorSelect?.addEventListener('change', () => {
  state.trackingBehavior = els.trackingBehaviorSelect.value || 'chase';
  if (state.serialWriter || (state.ws && state.ws.readyState === WebSocket.OPEN)) {
    appendLog(
      `SYNC -> EDGE_TRACK ${state.trackingBehavior.toUpperCase()} (EDGE_INVERT ${formatMotorInvertMask(state.motorInvert)})`
    );
  }
  syncEdgeVisionConfig();
});
els.targetColorSelect.addEventListener('change', () => {
  state.targetColor = els.targetColorSelect.value;
  syncHouseThemeUi();
  syncEdgeVisionConfig();
});
els.houseSelectorBar?.addEventListener('click', (e) => {
  const chip = e.target.closest('.house-chip[data-house-color]');
  if (!chip) return;
  const nextColor = chip.dataset.houseColor;
  if (!nextColor) return;
  state.targetColor = nextColor;
  els.targetColorSelect.value = nextColor;
  syncHouseThemeUi();
  syncEdgeVisionConfig();
  const houseName = HOUSE_META[nextColor]?.name || nextColor;
  appendLog(`Casa de Valores -> ${houseName} (${nextColor})`);
});
els.themeModeBtn?.addEventListener('click', () => {
  const isLight = document.documentElement.dataset.theme === 'light';
  if (isLight) {
    delete document.documentElement.dataset.theme;
    els.themeModeBtn.textContent = 'Light Theme';
  } else {
    document.documentElement.dataset.theme = 'light';
    els.themeModeBtn.textContent = 'Dark Theme';
  }
});
els.tareAmbientBtn?.addEventListener('click', () => {
  const sampleRgba = hasRawFrame ? rawFrameRgba : ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
  state.ambientTare = calibrateAmbientWhiteBalance(sampleRgba, WIDTH, HEIGHT);
  updateAmbientTareUi();
  appendLog(
    `Ambient WB tared -> R:${state.ambientTare.gainR.toFixed(2)} G:${state.ambientTare.gainG.toFixed(2)} B:${state.ambientTare.gainB.toFixed(2)} (luma ${state.ambientTare.meanLuma})`
  );
});
els.clearTareBtn?.addEventListener('click', () => {
  state.ambientTare = null;
  updateAmbientTareUi();
  appendLog('Ambient WB reset to unity gains.');
});
els.wbPreviewToggle?.addEventListener('change', () => {
  state.previewWb = Boolean(els.wbPreviewToggle.checked);
  updateAmbientTareUi();
  appendLog(`Vision preview: ${state.previewWb ? 'White-Balanced (WB)' : 'Raw camera'}`);
});
els.pollStatusBtn?.addEventListener('click', () => {
  sendControlLines(['STATUS']);
});
els.targetXSlider.addEventListener('input', () => {
  state.targetXNorm = Number(els.targetXSlider.value);
  els.targetXVal.textContent = state.targetXNorm.toFixed(2);
});
els.targetRadiusSlider.addEventListener('input', () => {
  state.radiusPx = Number(els.targetRadiusSlider.value);
  els.targetRadiusVal.textContent = String(state.radiusPx);
});

let draggingCanvas = false;
const updateCanvasPointer = (ev) => {
  const rect = els.visionCanvas.getBoundingClientRect();
  const xNorm = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  const yNorm = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
  state.targetXNorm = Math.max(-0.9, Math.min(0.9, xNorm));
  state.targetYNorm = Math.max(-0.85, Math.min(0.85, yNorm));
  els.targetXSlider.value = String(state.targetXNorm);
  els.targetXVal.textContent = state.targetXNorm.toFixed(2);
};
els.visionCanvas.addEventListener('pointerdown', (e) => {
  draggingCanvas = true;
  updateCanvasPointer(e);
});
window.addEventListener('pointermove', (e) => {
  if (draggingCanvas && state.source === 'synthetic') updateCanvasPointer(e);
});
window.addEventListener('pointerup', () => { draggingCanvas = false; });

els.wakeWordBtn.addEventListener('click', () => {
  voiceCtrl.onWakeWord(performance.now());
  updateVoiceUi();
  appendLog('WAKE WORD ("Hi ESP") -> 6000 ms window opened');
});
els.voiceConfSlider.addEventListener('input', () => {
  els.voiceConfVal.textContent = Number(els.voiceConfSlider.value).toFixed(2);
});
els.voiceButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-phrase]');
  if (!btn) return;
  const res = voiceCtrl.onCommand({
    phrase: btn.dataset.phrase,
    confidence: Number(els.voiceConfSlider.value),
    nowMs: performance.now(),
    motorsActive: Boolean(els.motorNoiseToggle?.checked),
  });
  handleVoiceResult(res);
});
els.exportMnCsvBtn?.addEventListener('click', () => {
  const csv = formatMultiNetCommandsCsv();
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mn_commands.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  appendLog('Exported mn_commands.csv (18 MultiNet6 commands)');
});
els.webSpeechBtn.addEventListener('click', () => {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) {
    appendLog('Web Speech API unavailable in this browser.');
    return;
  }
  const rec = new Rec();
  rec.lang = 'en-US';
  rec.onresult = (ev) => {
    const transcript = ev.results[0][0].transcript;
    const conf = ev.results[0][0].confidence || 0.85;
    voiceCtrl.onWakeWord(performance.now());
    handleVoiceResult(voiceCtrl.onCommand({
      phrase: transcript,
      confidence: conf,
      nowMs: performance.now(),
      motorsActive: Boolean(els.motorNoiseToggle?.checked),
    }));
  };
  rec.start();
  appendLog('Listening via browser microphone...');
});

els.profilePresetSelect.addEventListener('change', () => {
  const prof = OPERATING_PROFILES[els.profilePresetSelect.value];
  if (prof) {
    state.budgetFlags = { ...prof.flags };
    buildSubsystemCheckboxes();
    renderBudgetAndPinmap();
  }
});
els.boardPresetSelect.addEventListener('change', () => {
  state.boardPreset = els.boardPresetSelect.value;
  renderBudgetAndPinmap();
});

els.motorInvertBar?.addEventListener('change', (ev) => {
  const target = ev.target;
  if (!(target instanceof HTMLInputElement)) return;
  const port = target.dataset.motorInvert;
  if (!port) return;
  state.motorInvert = normalizeMotorInvert({ ...state.motorInvert, [port]: target.checked });
  try {
    localStorage.setItem('knexEdge.motorInvert', JSON.stringify(state.motorInvert));
  } catch {
    // ignore storage quota/privacy mode errors
  }
  syncMotorInvertUi();
  syncMotorInvertConfig();
});

buildSubsystemCheckboxes();
renderBudgetAndPinmap();
syncHouseThemeUi();
syncTrackingBehaviorUi();
syncMotorInvertUi();
updateArmUi();

setInterval(() => {
  stepVisionFrame();
  const events = voiceCtrl.tick(performance.now());
  for (const ev of events) {
    if (ev.txLines.length > 0) {
      dispatchTxLines(ev.txLines, true);
      appendLog(`${ev.status} -> ZERO II`);
    }
  }
  updateVoiceUi();
}, 65);
