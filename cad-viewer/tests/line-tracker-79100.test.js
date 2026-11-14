import test from 'node:test';
import assert from 'node:assert/strict';
import { lineTracker79100Model } from '../src/line-tracker-79100.js';
import { checkLinkCoincidence, checkModelClearanceAndGround } from '../src/model-validator.js';
import { renderMultiviewSvg } from '../tools/render-multiview.mjs';
import { parseModel, exportModel } from '../vendor/knex-studio/engine.js';
import { motorDrive } from '../vendor/knex-studio/motor.js';
import { createDrive, stepDrive } from '../vendor/knex-studio/playground.js';

test('79100 Line Tracker builds, validates, and drives cleanly', () => {
  const model = lineTracker79100Model();
  const parsed = parseModel(exportModel(model));

  assert.equal(parsed.parts.length, 52);
  assert.equal(parsed.links.length, 59);

  const motors = parsed.parts.filter((p) => p.type === 'm-robotics-79100');
  assert.equal(motors.length, 2);
  for (const motor of motors) {
    const driveInfo = motorDrive(parsed, motor.id);
    assert.equal(driveInfo.ready, true, `motor ${motor.id} should be ready`);
  }

  const drv = createDrive(parsed);
  assert.equal(drv.channels.length, 2);
  assert.equal(drv.groundY, 12);

  const cmds = new Map(drv.channels.map((c) => [c.motorId, 1]));
  stepDrive(drv, 0.05, cmds);
  assert.ok(drv.elapsed >= 0.049);
});

test('79100 Line Tracker passes world-space link coincidence (Test 1)', () => {
  const parsed = parseModel(exportModel(lineTracker79100Model()));
  const issues = checkLinkCoincidence(parsed);
  assert.deepEqual(issues, []);
});

test('79100 Line Tracker passes clearance, grounding, and symmetry checks (Test 2)', () => {
  const parsed = parseModel(exportModel(lineTracker79100Model()));
  const drv = createDrive(parsed);
  const issues = checkModelClearanceAndGround(parsed, drv.groundY);
  assert.deepEqual(issues, []);
});

test('renderMultiviewSvg outputs 4 orthographic/isometric panels', () => {
  const parsed = parseModel(exportModel(lineTracker79100Model()));
  const svg = renderMultiviewSvg(parsed);
  for (const label of ['Top (X→, Z↓)', 'Side (X→, Y↑)', 'Front (Z→, Y↑)', 'Isometric']) {
    assert.ok(svg.includes(label), `missing ${label} panel`);
  }
});
