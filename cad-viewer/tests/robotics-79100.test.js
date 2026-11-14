import test from 'node:test';
import assert from 'node:assert/strict';
import { stryder6Model } from '../src/stryder-6-79100.js';
import { biped79100Model } from '../src/biped-79100.js';
import { checkLinkCoincidence, checkModelClearanceAndGround } from '../src/model-validator.js';
import { renderMultiviewSvg } from '../tools/render-multiview.mjs';
import { parseModel, exportModel } from '../vendor/knex-studio/engine.js';
import { motorDrive } from '../vendor/knex-studio/motor.js';

test('79100 Stryder 6 builds, validates, and passes link coincidence & symmetry', () => {
  const parsed = parseModel(exportModel(stryder6Model()));
  const motors = parsed.parts.filter((p) => p.type === 'm-robotics-79100');
  assert.equal(motors.length, 2);
  for (const mot of motors) {
    assert.equal(motorDrive(parsed, mot.id).ready, true, `motor ${mot.id} should be ready`);
  }
  assert.deepEqual(checkLinkCoincidence(parsed), []);
  assert.deepEqual(checkModelClearanceAndGround(parsed, 12), []);
  assert.ok(renderMultiviewSvg(parsed).includes('Isometric'));
});

test('79100 Bi-Ped Robot builds, validates, and passes link coincidence & symmetry', () => {
  const parsed = parseModel(exportModel(biped79100Model()));
  const motors = parsed.parts.filter((p) => p.type === 'm-robotics-79100');
  assert.equal(motors.length, 4);
  for (const mot of motors) {
    assert.equal(motorDrive(parsed, mot.id).ready, true, `motor ${mot.id} should be ready`);
  }
  assert.deepEqual(checkLinkCoincidence(parsed), []);
  assert.deepEqual(checkModelClearanceAndGround(parsed, 12), []);
  assert.ok(renderMultiviewSvg(parsed).includes('Isometric'));
});
