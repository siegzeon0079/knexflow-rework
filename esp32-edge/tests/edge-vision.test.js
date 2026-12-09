import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  buildBeaconReport,
  buildMotorReport,
  buildStopProgramReport,
  formatBridgeTxLine,
} from '../src/knex-hid-packets.js';
import {
  applyAmbientWhiteBalance,
  calibrateAmbientWhiteBalance,
  computeVisionDriveCommand,
  detectColorBlob,
  detectLineCentroid,
  renderSyntheticScene,
  rgbaToRgb565,
  rgb565ToRgba,
  selectBestDetectionBox,
} from '../src/edge-vision.js';

const require = createRequire(import.meta.url);
const KnexProtocolEngine = require('../../js/protocol-knex.js');

test('64-byte HID packet builders match KnexProtocolEngine (js/protocol-knex.js) byte-for-byte', () => {
  const engine = new KnexProtocolEngine();

  const expectedMotors = engine.buildMotorPacket({
    A: { dir: 'fwd', speed: 45 },
    B: { dir: 'stop', speed: 0 },
    C: { dir: 'rev', speed: 18 },
    D: { dir: 'rev', speed: 62 },
  });
  const actualMotors = buildMotorReport({ A: 45, B: 0, C: -18, D: -62 });
  assert.deepEqual(Array.from(actualMotors), Array.from(expectedMotors));
  assert.equal(formatBridgeTxLine(actualMotors).length, 3 + 128);

  const expectedStop = engine.buildControlProgramStopPacket();
  const actualStop = buildStopProgramReport();
  assert.deepEqual(Array.from(actualStop), Array.from(expectedStop));

  const expectedOut0 = engine.buildOutputValuePacket(0, 'yellow');
  const expectedOut1 = engine.buildOutputValuePacket(1, 'yellow');
  const expectedBeacon = new Uint8Array(64);
  expectedBeacon.set(expectedOut0);
  expectedBeacon[4] = expectedOut1[4];
  expectedBeacon[5] = expectedOut1[5];
  assert.deepEqual(Array.from(buildBeaconReport('yellow')), Array.from(expectedBeacon));
});

test('rgb565ToRgba and rgbaToRgb565 round-trip color channels accurately', () => {
  const rgba = new Uint8ClampedArray([255, 255, 255, 255, 248, 0, 0, 255, 0, 252, 0, 255, 0, 0, 248, 255]);
  const rgb565 = rgbaToRgb565(rgba, 2, 2);
  assert.equal(rgb565[0], 0xFFFF);
  const back = rgb565ToRgba(rgb565, 2, 2);
  assert.equal(back[4], 255);
  assert.equal(back[5], 0);
  assert.equal(back[9], 255);
  assert.equal(back[14], 255);
});

test('generic bounding-box selection and color-blob centroid drive steering + arrival hold', () => {
  const w = 320;
  const h = 240;
  const rgba = new Uint8ClampedArray(w * h * 4);

  // Target far to the right (+0.6) -> left motor faster than right motor
  const boxesRight = renderSyntheticScene(rgba, w, h, {
    sceneType: 'target',
    targetColor: 'red',
    targetXNorm: 0.6,
    radiusPx: 20,
  });

  const bboxObs = selectBestDetectionBox(boxesRight, { targetLabel: 'red', frameWidth: w, frameHeight: h });
  assert.equal(bboxObs.detected, true);
  assert.ok(bboxObs.cxNorm > 0.45);
  const bboxDrive = computeVisionDriveCommand(bboxObs, { mode: 'bbox' });
  assert.equal(bboxDrive.action, 'TRACK_RIGHT');
  assert.ok(bboxDrive.leftSpeed > bboxDrive.rightSpeed);
  assert.deepEqual(bboxDrive.neopixelRgb, [255, 255, 255]);

  const blobObs = detectColorBlob(rgba, w, h, { targetColor: 'red' });
  assert.equal(blobObs.detected, true);
  assert.ok(blobObs.cxNorm > 0.45);
  const blobDrive = computeVisionDriveCommand(blobObs, { mode: 'blob' });
  assert.equal(blobDrive.action, 'TRACK_RIGHT');

  // Large close target exceeding stopAreaRatio -> auto-halt
  const closeBoxes = renderSyntheticScene(rgba, w, h, {
    sceneType: 'target',
    targetColor: 'green',
    targetXNorm: 0,
    radiusPx: 85,
  });
  const closeObs = selectBestDetectionBox(closeBoxes, { frameWidth: w, frameHeight: h });
  const holdCmd = computeVisionDriveCommand(closeObs, { mode: 'bbox', stopAreaRatio: 0.18 });
  assert.equal(holdCmd.action, 'TARGET_REACHED_HOLD');
  assert.equal(holdCmd.leftSpeed, 0);
  assert.equal(holdCmd.rightSpeed, 0);
});

test('3-band line centroid detector tracks left/right offsets', () => {
  const w = 160;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  renderSyntheticScene(rgba, w, h, {
    sceneType: 'line',
    lineOffsetNorm: -0.45,
    lineCurve: -0.1,
  });

  const lineObs = detectLineCentroid(rgba, w, h);
  assert.equal(lineObs.detected, true);
  assert.ok(lineObs.offsetNorm < -0.3);
  const drive = computeVisionDriveCommand(lineObs, { mode: 'line' });
  assert.equal(drive.action, 'TRACK_LEFT');
  assert.ok(drive.rightSpeed > drive.leftSpeed);
});

test('calibrateAmbientWhiteBalance recovers dim and color-cast blob detection without false positives', () => {
  const w = 320;
  const h = 240;
  const rgba = new Uint8ClampedArray(w * h * 4);
  renderSyntheticScene(rgba, w, h, {
    sceneType: 'target',
    targetColor: 'red',
    targetXNorm: -0.5,
    radiusPx: 22,
  });

  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = Math.round(rgba[i] * 0.48);
    rgba[i + 1] = Math.round(rgba[i + 1] * 0.72);
    rgba[i + 2] = Math.round(rgba[i + 2] * 0.95);
  }

  assert.equal(detectColorBlob(rgba, w, h, { targetColor: 'red' }).detected, false);

  const tare = calibrateAmbientWhiteBalance(rgba, w, h);
  assert.ok(tare.gainR >= 0.6 && tare.gainR <= 1.8);
  assert.ok(tare.gainG >= 0.6 && tare.gainG <= 1.8);
  assert.ok(tare.gainB >= 0.6 && tare.gainB <= 1.8);
  assert.ok(tare.gainR > tare.gainB);

  const recovered = detectColorBlob(rgba, w, h, { targetColor: 'red', ambientTare: tare });
  assert.equal(recovered.detected, true);
  assert.ok(recovered.cxNorm < -0.35);
  assert.equal(detectColorBlob(rgba, w, h, { targetColor: 'blue', ambientTare: tare }).detected, false);
});

test('applyAmbientWhiteBalance copies raw pixels when untared, clamps channels, and preserves alpha', () => {
  const src = new Uint8ClampedArray([100, 150, 220, 200, 50, 60, 70, 128]);
  const passthrough = applyAmbientWhiteBalance(src, null);
  assert.notEqual(passthrough, src);
  assert.deepEqual(Array.from(passthrough), Array.from(src));

  const reused = new Uint8ClampedArray(src.length);
  const out = applyAmbientWhiteBalance(src, { gainR: 1.5, gainG: 0.8, gainB: 1.5 }, reused);
  assert.equal(out, reused);
  assert.deepEqual(Array.from(out), [150, 120, 255, 200, 75, 48, 105, 128]);
});

test('workbench exposes ambient tare controls, off mode, and live EDGE_MODE/EDGE_COLOR/EDGE_ARM sync', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  const js = fs.readFileSync(path.resolve(__dirname, '../src/workbench.js'), 'utf8');

  for (const id of ['tareAmbientBtn', 'clearTareBtn', 'pollStatusBtn', 'wbPreviewToggle', 'ambientTareBadge', '<option value="off">']) {
    assert.ok(html.includes(id), `Expected ${id} in esp32-edge/index.html`);
  }

  for (const token of ['calibrateAmbientWhiteBalance', 'applyAmbientWhiteBalance', 'wbPreviewToggle', 'ambientTare', 'EDGE_MODE', 'EDGE_COLOR', 'EDGE_ARM 0']) {
    assert.ok(js.includes(token), `Expected ${token} in esp32-edge/src/workbench.js`);
  }
});

test('adaptive 3-band line centroid recovers dim paper tracks while rejecting uniform dim shadows (Task E6.3.2)', () => {
  const w = 160;
  const h = 120;
  const dimTrack = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const onTape = Math.abs(x - 108) <= 6; // right of center (+0.35)
      const luma = onTape ? 18 : 72; // dim paper still below legacy 90 luma threshold
      dimTrack[i] = luma;
      dimTrack[i + 1] = luma;
      dimTrack[i + 2] = luma;
      dimTrack[i + 3] = 255;
    }
  }
  const lineObs = detectLineCentroid(dimTrack, w, h);
  assert.equal(lineObs.detected, true);
  assert.ok(lineObs.offsetNorm > 0.25 && lineObs.offsetNorm < 0.45);
  const drive = computeVisionDriveCommand(lineObs, { mode: 'line' });
  assert.equal(drive.action, 'TRACK_RIGHT');

  // Uniform dim floor/shadow (low contrast 55..68) must be rejected without false positives
  const dimFloor = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = 55 + ((x + y) % 14);
      dimFloor[i] = v;
      dimFloor[i + 1] = v;
      dimFloor[i + 2] = v;
      dimFloor[i + 3] = 255;
    }
  }
  const floorObs = detectLineCentroid(dimFloor, w, h);
  assert.equal(floorObs.detected, false);
});

test('warm-lamp calibrateAmbientWhiteBalance recovers all 4 colors and matches C++ adaptive line parity (Task E6.3.2)', () => {
  const w = 160;
  const h = 120;
  for (const color of ['red', 'green', 'blue', 'yellow']) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    renderSyntheticScene(rgba, w, h, {
      sceneType: 'target',
      targetColor: color,
      targetXNorm: -0.4,
      radiusPx: 18,
    });
    // Simulate warm tungsten lamp cast ([1.0, 0.72, 0.45]) + neutral gray backdrop
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (x < 30 && y < 30) {
          rgba[i] = 160;
          rgba[i + 1] = 160;
          rgba[i + 2] = 160;
        }
        rgba[i] = Math.min(255, Math.round(rgba[i] * 1.0));
        rgba[i + 1] = Math.min(255, Math.round(rgba[i + 1] * 0.72));
        rgba[i + 2] = Math.min(255, Math.round(rgba[i + 2] * 0.45));
      }
    }
    const tare = calibrateAmbientWhiteBalance(rgba, w, h);
    const balanced = applyAmbientWhiteBalance(rgba, tare);
    const roundTripped = rgb565ToRgba(rgbaToRgb565(balanced, w, h), w, h);
    const obs = detectColorBlob(roundTripped, w, h, { targetColor: color });
    assert.equal(obs.detected, true, `Expected warm-lamp WB + RGB565 recovery for ${color}`);
    assert.ok(obs.cxNorm < -0.2);
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const visionHeader = fs.readFileSync(
    path.resolve(__dirname, '../firmware/include/edge_vision_core.h'),
    'utf8',
  );
  assert.match(visionHeader, /\(max_luma\s*-\s*min_luma\)\s*>=\s*25/);
  assert.match(visionHeader, /\(mean_luma\s*\*\s*68\)\s*\/\s*100/);
  assert.match(visionHeader, /\(count\s*\*\s*100u\)\s*<=\s*\(band_pixels\s*\*\s*60u\)/);
});

test('Material Design 3 palette tokens, color target chips, and synthetic target colors stay in parity', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const css = fs.readFileSync(path.resolve(__dirname, '../styles.css'), 'utf8');
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');

  for (const token of [
    '--md-sys-color-surface-container',
    '[data-theme="light"]',
    '--house-amikoob-primary',
    '--house-lita-primary',
    '--house-reveurs-primary',
    '--house-isibindi-primary',
    'body[data-house="red"]',
    'body[data-house="green"]',
    'body[data-house="blue"]',
    'body[data-house="yellow"]',
  ]) {
    assert.ok(css.includes(token), `Expected ${token} in esp32-edge/styles.css`);
  }

  for (const token of [
    'houseSelectorBar',
    'Target Color',
    'data-house-color="red"',
    'data-house-color="green"',
    'data-house-color="blue"',
    'data-house-color="yellow"',
    'themeModeBtn',
  ]) {
    assert.ok(html.includes(token), `Expected ${token} in esp32-edge/index.html`);
  }

  for (const removed of ['Casas de Valores', 'Amikoób', 'Lì Tā Zhǔ Yì', 'Rêveurs', 'Isibindi']) {
    assert.equal(html.includes(removed), false, `Did not expect ${removed} in esp32-edge/index.html`);
  }

  const w = 160;
  const h = 120;
  for (const color of ['red', 'green', 'blue', 'yellow']) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    renderSyntheticScene(rgba, w, h, {
      sceneType: 'target',
      targetColor: color,
      targetXNorm: 0.25,
      radiusPx: 18,
    });
    const obs = detectColorBlob(rgba, w, h, { targetColor: color });
    assert.equal(obs.detected, true, `Expected synthetic palette detection for ${color}`);
  }
});

test('per-motor invert flips signed II speeds without -0 and workbench exposes Rev A..D toggles', () => {
  const normal = buildMotorReport({ A: 30, B: -20, C: 0, D: 50 });
  const inverted = buildMotorReport({ A: 30, B: -20, C: 0, D: 50 }, { invert: { A: true, D: true } });
  assert.equal(inverted[7], (-30) & 0xff);
  assert.equal(inverted[13], normal[13]);
  assert.equal(inverted[19], 0);
  assert.equal(inverted[25], (-50) & 0xff);

  const zeroInverted = buildMotorReport({ A: 0, B: 0, C: 0, D: 0 }, { invert: { A: true, B: true, C: true, D: true } });
  assert.deepEqual([zeroInverted[7], zeroInverted[13], zeroInverted[19], zeroInverted[25]], [0, 0, 0, 0]);

  const obs = { detected: true, xNorm: 0.5, yNorm: 0.5, areaRatio: 0.05 };
  const baseCmd = computeVisionDriveCommand(obs, { mode: 'track_color' });
  const invCmd = computeVisionDriveCommand(obs, {
    mode: 'track_color',
    invertMotors: { A: true, D: false },
  });
  assert.equal(invCmd.leftSpeed, -baseCmd.leftSpeed);
  assert.equal(invCmd.rightSpeed, baseCmd.rightSpeed);
  assert.equal(invCmd.txLine, formatBridgeTxLine(buildMotorReport({ A: invCmd.leftSpeed, B: 0, C: 0, D: invCmd.rightSpeed })));

  const htmlPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  for (const id of ['invertMotorA', 'invertMotorB', 'invertMotorC', 'invertMotorD']) {
    assert.ok(html.includes(id), `Expected ${id} in esp32-edge/index.html`);
  }
});

test('turret tracking behavior rotates in place, ignores stopAreaRatio, and locks inside deadband', () => {
  const rightObs = { detected: true, cxNorm: 0.5, areaRatio: 0.05 };
  const rightCmd = computeVisionDriveCommand(rightObs, { mode: 'blob', behavior: 'turret' });
  assert.ok(rightCmd.leftSpeed > 0);
  assert.equal(rightCmd.rightSpeed, -rightCmd.leftSpeed);
  assert.equal(rightCmd.action, 'TURRET_RIGHT');

  const leftObs = { detected: true, cxNorm: -0.5, areaRatio: 0.05 };
  const leftCmd = computeVisionDriveCommand(leftObs, { mode: 'blob', behavior: 'turret' });
  assert.ok(leftCmd.leftSpeed < 0);
  assert.equal(leftCmd.rightSpeed, -leftCmd.leftSpeed);
  assert.equal(leftCmd.action, 'TURRET_LEFT');

  const lockedObs = { detected: true, cxNorm: 0.02, areaRatio: 0.05 };
  const lockedCmd = computeVisionDriveCommand(lockedObs, { mode: 'blob', behavior: 'turret' });
  assert.equal(lockedCmd.leftSpeed, 0);
  assert.equal(lockedCmd.rightSpeed, 0);
  assert.equal(lockedCmd.action, 'TURRET_LOCKED');

  const closeObs = { detected: true, cxNorm: 0.4, areaRatio: 0.45 };
  const chaseClose = computeVisionDriveCommand(closeObs, { mode: 'blob', behavior: 'chase' });
  assert.equal(chaseClose.action, 'TARGET_REACHED_HOLD');
  assert.equal(chaseClose.leftSpeed, 0);
  assert.equal(chaseClose.rightSpeed, 0);

  const turretClose = computeVisionDriveCommand(closeObs, { mode: 'blob', behavior: 'turret' });
  assert.equal(turretClose.action, 'TURRET_RIGHT');
  assert.ok(turretClose.leftSpeed > 0);

  const turretInverted = computeVisionDriveCommand(rightObs, {
    mode: 'blob',
    behavior: 'turret',
    invertMotors: { A: true },
  });
  assert.equal(turretInverted.leftSpeed, -rightCmd.leftSpeed);
  assert.equal(turretInverted.rightSpeed, rightCmd.rightSpeed);

  const htmlPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(html.includes('trackingBehaviorSelect'));
  assert.ok(html.includes('<option value="turret">'));
});

test('turret mode with mirrored-rover single-motor invert rotates in place and workbench syncs EDGE_INVERT with config', () => {
  const rightObs = { detected: true, cxNorm: 0.5, areaRatio: 0.05 };
  const baseCmd = computeVisionDriveCommand(rightObs, { mode: 'blob', behavior: 'turret' });
  assert.equal(baseCmd.leftSpeed, -baseCmd.rightSpeed);

  const invDCmd = computeVisionDriveCommand(rightObs, {
    mode: 'blob',
    behavior: 'turret',
    invertMotors: { D: true },
  });
  assert.equal(invDCmd.leftSpeed, baseCmd.leftSpeed);
  assert.equal(invDCmd.rightSpeed, baseCmd.leftSpeed);

  const invACmd = computeVisionDriveCommand(rightObs, {
    mode: 'blob',
    behavior: 'turret',
    invertMotors: { A: true },
  });
  assert.equal(invACmd.leftSpeed, baseCmd.rightSpeed);
  assert.equal(invACmd.rightSpeed, baseCmd.rightSpeed);

  const workbenchPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'workbench.js');
  const workbench = fs.readFileSync(workbenchPath, 'utf8');
  assert.match(workbench, /function\s+syncEdgeVisionConfig[\s\S]*?EDGE_INVERT/);
  assert.match(workbench, /armBtn\.addEventListener\('click',\s*async[\s\S]*?syncEdgeVisionConfig\(\)[\s\S]*?if\s*\(!state\.armed\)\s*return;[\s\S]*?EDGE_ARM 1/);
  assert.ok(workbench.includes('handleFirmwareTelemetryLine'));
  assert.ok(workbench.includes('AUTO-RESYNC'));
});
