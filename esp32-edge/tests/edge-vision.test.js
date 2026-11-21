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
