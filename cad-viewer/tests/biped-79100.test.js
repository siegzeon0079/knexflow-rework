import test from 'node:test';
import assert from 'node:assert/strict';
import { biped79100Model, getBipedCables } from '../src/biped-79100.js';
import { checkLinkCoincidence, checkModelClearanceAndGround, validateSet79100Inventory } from '../src/model-validator.js';
import { parseModel, exportModel, component } from '../vendor/knex-studio/engine.js';
import { motorDrive, stepMotor } from '../vendor/knex-studio/motor.js';

const sharedRawModel = biped79100Model();
const sharedModel = parseModel(exportModel(sharedRawModel));

test('79100 Bi-Ped Robot builds cleanly with 4 ready motors, geared shoulders, 4 sensors, and valid inventory', () => {
  const parsed = sharedModel;

  assert.equal(parsed.parts.length, 95);
  assert.ok(parsed.links.length >= 102);

  // Single connected component
  const comp = component(parsed, parsed.parts[0].id);
  assert.equal(comp.size, parsed.parts.length);

  // World-space link coincidence & ground clearance
  assert.deepEqual(checkLinkCoincidence(parsed), []);
  assert.deepEqual(checkModelClearanceAndGround(parsed), []);

  // All 4 motors (2 leg + 2 shoulder) must be drive-ready and step cleanly
  const motors = parsed.parts.filter((p) => p.type === 'm-robotics-79100');
  assert.equal(motors.length, 4);
  for (const motor of motors) {
    const driveInfo = motorDrive(parsed, motor.id);
    assert.equal(driveInfo.ready, true, `motor ${motor.id} should be ready: ${driveInfo.reason}`);
    assert.ok(driveInfo.ids.size >= 2);
    stepMotor(parsed, motor.id, 0.05, { rpm: 80, direction: 1 });
  }

  // Authentic gear train & 4-sensor electronics
  assert.equal(parsed.parts.filter((p) => p.type === 'g-red82').length, 5);
  assert.equal(parsed.parts.filter((p) => p.type === 'g-blue14').length, 2);
  assert.equal(parsed.parts.filter((p) => p.type === 's-color-79100').length, 1);
  assert.equal(parsed.parts.filter((p) => p.type === 's-button-79100').length, 1);
  assert.equal(parsed.parts.filter((p) => p.type === 's-distance-79100').length, 1);
  assert.equal(parsed.parts.filter((p) => p.type === 's-led-79100').length, 1);

  // Closed-world Set 79100 inventory check
  const inv = validateSet79100Inventory(parsed);
  assert.equal(inv.valid, true);
  assert.deepEqual(inv.issues, []);
});

test('79100 Bi-Ped Robot controller, 8-cable wiring, and 3D cable splines are valid', () => {
  const model = sharedRawModel;
  assert.equal(model.controller.length, 4);
  assert.equal(model.controller.find((c) => c.channel === 'leftShoulder')?.port, 'A');
  assert.equal(model.controller.find((c) => c.channel === 'rightShoulder')?.port, 'B');
  assert.equal(model.controller.find((c) => c.channel === 'rightLeg')?.port, 'C');
  assert.equal(model.controller.find((c) => c.channel === 'leftLeg')?.port, 'D');

  assert.equal(model.wiring.length, 8);
  assert.equal(model.wiring.find((w) => w.port === 1)?.type, 'sensor');
  assert.equal(model.wiring.find((w) => w.port === 3)?.type, 'sensor');
  assert.equal(model.wiring.find((w) => w.port === 4)?.type, 'sensor');
  assert.equal(model.wiring.find((w) => w.port === 'LED1')?.type, 'led');

  const cables = getBipedCables();
  assert.equal(cables.length, 8);
  for (const c of cables) {
    assert.ok(c.points.length >= 5);
  }
  assert.equal(cables.filter((c) => c.color === 0x22262c).length, 2); // 2 black
  assert.equal(cables.filter((c) => c.color === 0xd92b2b).length, 4); // 4 red
  assert.equal(cables.filter((c) => c.color === 0x2574c7).length, 1); // 1 blue
  assert.equal(cables.filter((c) => c.color === 0xe8b923).length, 1); // 1 yellow
});
