import test from 'node:test';
import assert from 'node:assert/strict';
import { biped79100Model, getBipedCables } from '../src/biped-79100.js';
import { checkLinkCoincidence, validateSet79100Inventory } from '../src/model-validator.js';
import { parseModel, exportModel, component } from '../vendor/knex-studio/engine.js';
import { motorDrive, stepMotor } from '../vendor/knex-studio/motor.js';

test('79100 Bi-Ped Robot builds cleanly with dual ready hip motors and valid inventory', () => {
  const model = biped79100Model();
  const parsed = parseModel(exportModel(model));

  assert.equal(parsed.parts.length, 53);
  assert.ok(parsed.links.length >= 58);

  // Single connected component
  const comp = component(parsed, parsed.parts[0].id);
  assert.equal(comp.size, parsed.parts.length);

  // World-space link coincidence
  const issues = checkLinkCoincidence(parsed);
  assert.deepEqual(issues, []);

  // Both hip motors must be drive-ready and step cleanly
  const motors = parsed.parts.filter((p) => p.type === 'm-robotics-79100');
  assert.equal(motors.length, 2);
  for (const motor of motors) {
    const driveInfo = motorDrive(parsed, motor.id);
    assert.equal(driveInfo.ready, true, `motor ${motor.id} should be ready: ${driveInfo.reason}`);
    assert.equal(driveInfo.ids.size, 7);
    stepMotor(parsed, motor.id, 0.05, { rpm: 80, direction: 1 });
  }

  // Closed-world Set 79100 inventory check
  const inv = validateSet79100Inventory(parsed);
  assert.equal(inv.valid, true);
  assert.deepEqual(inv.issues, []);
});

test('79100 Bi-Ped Robot controller, wiring, and 3D cable splines are valid', () => {
  const model = biped79100Model();
  assert.equal(model.controller.length, 2);
  assert.equal(model.controller.find((c) => c.channel === 'left')?.port, 'D');
  assert.equal(model.controller.find((c) => c.channel === 'right')?.port, 'A');

  assert.equal(model.wiring.length, 4);
  assert.equal(model.wiring.find((w) => w.port === 2)?.type, 'sensor');
  assert.equal(model.wiring.find((w) => w.port === 4)?.type, 'sensor');

  const cables = getBipedCables(0, [0, 0, 0]);
  assert.equal(cables.length, 4);
  for (const c of cables) {
    assert.ok(c.points.length >= 5);
    assert.equal(c.color, 0xd92b2b);
  }
});
