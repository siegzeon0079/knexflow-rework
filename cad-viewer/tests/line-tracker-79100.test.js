import test from 'node:test';
import assert from 'node:assert/strict';
import { lineTracker79100Model } from '../src/line-tracker-79100.js';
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
