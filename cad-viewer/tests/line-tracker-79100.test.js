import test from 'node:test';
import assert from 'node:assert/strict';
import { lineTracker79100Model, getLineTrackerCables } from '../src/line-tracker-79100.js';
import { checkLinkCoincidence, checkModelClearanceAndGround } from '../src/model-validator.js';
import { renderMultiviewSvg } from '../tools/render-multiview.mjs';
import { parseModel, exportModel } from '../vendor/knex-studio/engine.js';
import { motorDrive } from '../vendor/knex-studio/motor.js';
import { createDrive, stepDrive } from '../vendor/knex-studio/playground.js';

test('79100 Line Tracker builds, validates, and drives cleanly', () => {
  const model = lineTracker79100Model();
  const parsed = parseModel(exportModel(model));

  assert.equal(parsed.parts.length, 63);
  assert.ok(parsed.links.length >= 70);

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

test('79100 Line Tracker controller and wiring match verified 32-step ground truth', () => {
  const model = lineTracker79100Model();

  // Controller port bindings: Left = Port D, Right = Port A (Steps 29-30)
  assert.ok(Array.isArray(model.controller), 'model.controller must be an array');
  assert.equal(model.controller.length, 2);
  const leftCtrl = model.controller.find((c) => c.channel === 'left');
  const rightCtrl = model.controller.find((c) => c.channel === 'right');
  assert.ok(leftCtrl && rightCtrl, 'must have left and right channels');
  assert.equal(leftCtrl.port, 'D', 'Left motor must be wired to Port D');
  assert.equal(rightCtrl.port, 'A', 'Right motor must be wired to Port A');

  // Wiring harness: 4 authentic modular cables (pp. 79-81 Steps 29-32)
  assert.ok(Array.isArray(model.wiring), 'model.wiring must be an array');
  assert.equal(model.wiring.length, 4);
  const portD = model.wiring.find((w) => w.port === 'D');
  const portA = model.wiring.find((w) => w.port === 'A');
  const port2 = model.wiring.find((w) => w.port === 2);
  const port4 = model.wiring.find((w) => w.port === 4);

  assert.equal(portD?.type, 'motor');
  assert.equal(portA?.type, 'motor');
  assert.equal(port2?.type, 'sensor');
  assert.equal(port4?.type, 'sensor');
  assert.equal(portD.cable, '99882R');
  assert.equal(portA.cable, '99882R');
  assert.equal(port2.cable, '99882R');
  assert.equal(port4.cable, '99882R');
});

test('79100 Line Tracker 3D cable splines generate valid smooth paths', () => {
  const benchCables = getLineTrackerCables(0, [0, 0, 0]);
  assert.equal(benchCables.length, 4);

  for (const c of benchCables) {
    assert.ok(c.points.length >= 5, `${c.id} must have at least 5 spline control points`);
    assert.equal(c.color, 0xd92b2b, `${c.id} must use authentic red cable color`);
    assert.ok(c.radius >= 1.2 && c.radius <= 2.0);

    // Verify distance span between start and end
    const p0 = c.points[0];
    const pN = c.points[c.points.length - 1];
    const dx = pN[0] - p0[0];
    const dy = pN[1] - p0[1];
    const dz = pN[2] - p0[2];
    const span = Math.hypot(dx, dy, dz);
    assert.ok(span > 30 && span < 250, `${c.id} span must be realistic (${span.toFixed(1)}mm)`);
  }

  // Drive mode offset check
  const driveCables = getLineTrackerCables(12, [10, 0, 5]);
  assert.equal(driveCables.length, 4);
  assert.equal(driveCables[0].points[0][0], benchCables[0].points[0][0] - 10);
  assert.equal(driveCables[0].points[0][1], benchCables[0].points[0][1] - 12);
  assert.equal(driveCables[0].points[0][2], benchCables[0].points[0][2] - 5);
});
