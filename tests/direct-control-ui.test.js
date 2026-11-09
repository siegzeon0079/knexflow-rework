'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexDirectControlUi = require('../js/direct-control-ui.js');

test('KnexDirectControlUi initialization and motor updates', async () => {
  const motorEvents = [];
  const directUi = new KnexDirectControlUi({
    callbacks: {
      onMotorUpdate: async (motorId, dir, speed) => {
        motorEvents.push({ motorId, dir, speed });
      },
      onEmergencyStop: async () => {
        motorEvents.push({ action: 'emergency_stop' });
      }
    }
  });

  assert.ok(directUi);
  assert.equal(directUi.state.motors.A.dir, 'stop');

  // Command Motor A forward 75%
  await directUi.updateMotor('A', 'fwd', 75);
  assert.equal(directUi.state.motors.A.dir, 'fwd');
  assert.equal(directUi.state.motors.A.speed, 75);
  assert.equal(motorEvents.length, 1);
  assert.deepEqual(motorEvents[0], { motorId: 'A', dir: 'fwd', speed: 75 });

  // Trigger emergency stop
  await directUi.triggerEmergencyStop();
  assert.equal(directUi.state.motors.A.dir, 'stop');
  assert.equal(directUi.state.motors.A.speed, 0);
  assert.ok(motorEvents.some(e => e.action === 'emergency_stop'));
});

test('KnexDirectControlUi allForward helper', async () => {
  const motorEvents = [];
  const directUi = new KnexDirectControlUi({
    callbacks: {
      onMotorUpdate: async (motorId, dir, speed) => {
        motorEvents.push({ motorId, dir, speed });
      }
    }
  });

  await directUi.allForward(50);
  for (const m of ['A', 'B', 'C', 'D']) {
    assert.equal(directUi.state.motors[m].dir, 'fwd');
    assert.equal(directUi.state.motors[m].speed, 50);
  }
  assert.equal(motorEvents.length, 4);
});

test('KnexDirectControlUi binds and triggers motion macros when connected', async () => {
  const motorEvents = [];
  const logEvents = [];
  let isConnected = true;

  const createMockBtn = () => {
    let handler = null;
    return {
      addEventListener: (type, fn) => { handler = fn; },
      click: async () => { if (handler) await handler(); }
    };
  };

  const macroStepForward = createMockBtn();
  const macroStepRev = createMockBtn();

  const directUi = new KnexDirectControlUi({
    elements: {
      macroStepForward,
      macroStepRev
    },
    callbacks: {
      isHidConnected: () => isConnected,
      onMotorUpdate: async (motorId, dir, speed) => {
        motorEvents.push({ motorId, dir, speed });
      },
      onLog: (type, msg) => {
        logEvents.push({ type, msg });
      }
    }
  });

  // 1. Click Step Forward
  await macroStepForward.click();
  assert.ok(logEvents.some(l => l.msg.includes('STARTING MOTION MACRO: STEP 1.0s')));
  assert.ok(motorEvents.some(m => m.dir === 'fwd' && m.speed === 50));

  // 2. Click Step Rev
  await macroStepRev.click();
  assert.ok(logEvents.some(l => l.msg.includes('STARTING MOTION MACRO: PULSE REV')));
  assert.ok(motorEvents.some(m => m.motorId === 'A' && m.dir === 'rev'));
});


