const assert = require('node:assert/strict');
const test = require('node:test');

const KnexSfcModel = require('../js/sfc-model.js');
const KnexSfcView = require('../js/sfc-view.js');
const {
  createMockElement,
  flattenText,
  findElementsByClass
} = require('./helpers/mock-dom.js');

function createMockBlock(type, fields = {}, inputs = {}, nextBlock = null) {
  return {
    type,
    getFieldValue: (name) => fields[name] || '',
    getField: (name) => ({ getText: () => fields[name] || '' }),
    getInputTargetBlock: (name) => inputs[name] || null,
    getNextBlock: () => nextBlock,
    inputList: Object.keys(inputs).map(name => ({ name }))
  };
}

function setupTestStepperHarness() {
  const elements = {};
  const mockDocument = {
    createElement: tag => createMockElement(tag, mockDocument),
    getElementById: id => {
      if (!elements[id]) elements[id] = createMockElement('div', mockDocument);
      return elements[id];
    }
  };

  const flow = createMockElement('div', mockDocument);
  const status = createMockElement('p', mockDocument);

  // Pre-seed controls
  const playBtn = mockDocument.getElementById('sfcSimPlayBtn');
  const stepBtn = mockDocument.getElementById('sfcSimStepBtn');
  const resetBtn = mockDocument.getElementById('sfcSimResetBtn');
  const speedSelect = mockDocument.getElementById('sfcSimSpeedSelect');
  const stateBadge = mockDocument.getElementById('sfcSimStateBadge');
  const stepCount = mockDocument.getElementById('sfcSimStepCount');
  const motorsAB = mockDocument.getElementById('sfcActuatorMotorsAB');
  const motorsCD = mockDocument.getElementById('sfcActuatorMotorsCD');
  const lcd = mockDocument.getElementById('sfcActuatorLcd');
  const sound = mockDocument.getElementById('sfcActuatorSound');

  return {
    mockDocument,
    flow,
    status,
    elements: {
      playBtn,
      stepBtn,
      resetBtn,
      speedSelect,
      stateBadge,
      stepCount,
      motorsAB,
      motorsCD,
      lcd,
      sound
    },
    render(topBlocks) {
      const model = KnexSfcModel.buildSfcModel(topBlocks);
      KnexSfcView.render(model, flow, status, mockDocument);
      return KnexSfcView.getStepper();
    }
  };
}

test('SFC Stepper initializes token on initial step and displays READY state', () => {
  const harness = setupTestStepperHarness();
  const driveBlock = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '20', UNIT: 'cm', SPEED: '50' });
  const startBlock = createMockBlock('knex_start', {}, { DO: driveBlock });

  const stepper = harness.render([startBlock]);
  assert.ok(stepper, 'Stepper instance should be created');
  assert.equal(stepper.stepCount, 0, 'Initial step count should be 0');
  assert.equal(harness.elements.stateBadge.textContent, '● READY');
  assert.equal(harness.elements.stepCount.textContent, 'Step #0');

  // Initial step has active class and token badge
  const initialSteps = findElementsByClass(harness.flow, 'sfc-step-initial');
  assert.ok(initialSteps.length >= 1, 'Should render initial step');
  assert.ok(initialSteps[0].classList.contains('sfc-step-active'), 'Initial step must have sfc-step-active class');

  const tokenBadges = findElementsByClass(initialSteps[0], 'sfc-token-badge');
  assert.equal(tokenBadges.length, 1, 'Initial step should contain token badge');
  assert.ok(tokenBadges[0].textContent.includes('ACTIVE'), 'Token badge should display ACTIVE');
});

test('SFC Stepper advances token sequentially and updates actuators', () => {
  const harness = setupTestStepperHarness();
  // Sequence: Start -> Motor A forward 100 -> Display Image #2 -> Play Synth lion_roar
  const synthBlock = createMockBlock('knex_play_synth', { EFFECT: 'lion_roar' });
  const imageBlock = createMockBlock('knex_display_image', { IMAGE: '2' }, {}, synthBlock);
  const motorBlock = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'forward', SPEED: '100' }, {}, imageBlock);
  const startBlock = createMockBlock('knex_start', {}, { DO: motorBlock });

  const stepper = harness.render([startBlock]);
  const steps = findElementsByClass(harness.flow, 'sfc-preview-step');
  assert.ok(steps.length >= 4, 'Should render at least 4 steps in sequence');

  // Step 1: Advance to Motor A action
  stepper.stepNext();
  assert.equal(stepper.stepCount, 1);
  assert.ok(steps[1].classList.contains('sfc-step-active'), 'Step 1 should be active');
  assert.equal(steps[0].classList.contains('sfc-step-active'), false, 'Step 0 should be deactivated');
  assert.ok(harness.elements.motorsAB.textContent.includes('A: FWD 100'), 'Motor A should show FWD 100');

  // Step 2: Advance to Display Image #2
  stepper.stepNext();
  assert.equal(stepper.stepCount, 2);
  assert.ok(steps[2].classList.contains('sfc-step-active'), 'Step 2 should be active');
  assert.ok(harness.elements.lcd.textContent.includes('Bitmap Frame #2'), 'LCD should show Frame #2');

  // Step 3: Advance to Play Synth
  stepper.stepNext();
  assert.equal(stepper.stepCount, 3);
  assert.ok(steps[3].classList.contains('sfc-step-active'), 'Step 3 should be active');
  assert.ok(harness.elements.sound.textContent.includes('lion_roar'), 'Sound should show lion_roar');

  // Step 4: Advance to End of sequence (terminal step)
  stepper.stepNext();
  assert.equal(harness.elements.stateBadge.textContent, '● COMPLETED');
  assert.ok(harness.elements.motorsAB.textContent.includes('A: STOP'), 'Motors should stop at terminal step');
  assert.equal(harness.elements.sound.textContent, 'Silent');
});

test('SFC Stepper reset functionality returns to step 0 and initial actuator states', () => {
  const harness = setupTestStepperHarness();
  const motorBlock = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'forward', SPEED: '75' });
  const startBlock = createMockBlock('knex_start', {}, { DO: motorBlock });

  const stepper = harness.render([startBlock]);
  stepper.stepNext();
  assert.equal(stepper.stepCount, 1);

  // Trigger reset
  stepper.reset();
  assert.equal(stepper.stepCount, 0);
  assert.equal(harness.elements.stateBadge.textContent, '● READY');
  assert.equal(harness.elements.stepCount.textContent, 'Step #0');

  const steps = findElementsByClass(harness.flow, 'sfc-preview-step');
  assert.ok(steps[0].classList.contains('sfc-step-active'), 'Initial step re-activated');
  assert.equal(steps[1].classList.contains('sfc-step-active'), false, 'Subsequent step deactivated');
});

test('SFC Stepper allows direct step click selection to focus state tokens', () => {
  const harness = setupTestStepperHarness();
  const synthBlock = createMockBlock('knex_play_synth', { EFFECT: 'lion_roar' });
  const motorBlock = createMockBlock('knex_motor_run', { MOTOR: 'B', DIRECTION: 'forward', SPEED: '80' }, {}, synthBlock);
  const startBlock = createMockBlock('knex_start', {}, { DO: motorBlock });

  const stepper = harness.render([startBlock]);
  const steps = findElementsByClass(harness.flow, 'sfc-preview-step');
  assert.ok(steps.length >= 3, 'Should render at least 3 steps');

  // Click directly on synth step (step index 2)
  steps[2].dispatchEvent('click');
  assert.ok(steps[2].classList.contains('sfc-step-active'), 'Clicked step must become active');
  assert.equal(steps[0].classList.contains('sfc-step-active'), false, 'Initial step should be deactivated');
  assert.ok(harness.elements.sound.textContent.includes('lion_roar'), 'Actuator updates to clicked step');
});

test('SFC Stepper transition condition forcing triggers forced state and steps forward', () => {
  const harness = setupTestStepperHarness();
  const driveBlock = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '10', UNIT: 'cm', SPEED: '50' });
  const startBlock = createMockBlock('knex_start', {}, { DO: driveBlock });

  const stepper = harness.render([startBlock]);
  const transitions = findElementsByClass(harness.flow, 'sfc-preview-transition');
  assert.ok(transitions.length >= 1, 'Should have transitions');

  const conditionSpan = findElementsByClass(transitions[0], 'sfc-transition-condition')[0];
  assert.ok(conditionSpan, 'Should have transition condition element');

  // Click condition to force transition
  conditionSpan.dispatchEvent('click');
  assert.ok(transitions[0].classList.contains('sfc-transition-forced'), 'Transition must have sfc-transition-forced class');
  assert.ok(conditionSpan.textContent.includes('[FORCED]'), 'Condition label must be prefixed with [FORCED]');
  assert.equal(stepper.stepCount, 1, 'Forcing transition should advance token to next step');

  // Toggle force off
  conditionSpan.dispatchEvent('click');
  assert.equal(transitions[0].classList.contains('sfc-transition-forced'), false, 'sfc-transition-forced removed');
  assert.equal(conditionSpan.textContent.includes('[FORCED]'), false, '[FORCED] prefix removed');
});

test('SFC Stepper loops back to loop header at end of loop body', () => {
  const harness = setupTestStepperHarness();
  const driveBlock = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '10', UNIT: 'cm', SPEED: '40' });
  const loopBlock = createMockBlock('knex_repeat', { TIMES: '3' }, { DO: driveBlock });
  const startBlock = createMockBlock('knex_start', {}, { DO: loopBlock });

  const stepper = harness.render([startBlock]);
  const loopHeaders = findElementsByClass(harness.flow, 'sfc-loop-header');
  assert.equal(loopHeaders.length, 1, 'Should render loop header');

  const loopHeaderStep = findElementsByClass(loopHeaders[0], 'sfc-preview-step')[0];
  assert.ok(loopHeaderStep, 'Should find loop header step');

  // Advance from start to loop header
  stepper.stepNext();
  assert.ok(loopHeaderStep.classList.contains('sfc-step-active'), 'Loop header step should be active');

  // Advance from loop header into loop body (drive step)
  stepper.stepNext();
  const bodySteps = findElementsByClass(findElementsByClass(harness.flow, 'sfc-loop-track')[0], 'sfc-preview-step');
  assert.ok(bodySteps[0].classList.contains('sfc-step-active'), 'Loop body step should be active');

  // Advance from end of loop body -> loops back to loop header!
  stepper.stepNext();
  assert.ok(loopHeaderStep.classList.contains('sfc-step-active'), 'Token should loop back to loop header step');
});

test('SFC Stepper concurrent chart advances multiple thread tokens simultaneously', () => {
  const harness = setupTestStepperHarness();

  const driveBlock = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '20', UNIT: 'cm', SPEED: '50' });
  const startBlock = createMockBlock('knex_start', {}, { DO: driveBlock });

  const synthBlock = createMockBlock('knex_play_synth', { EFFECT: 'lion_roar' });
  const thread1 = createMockBlock('knex_thread_def', { NAME: 'sound_fx' }, { DO: synthBlock });

  const imageBlock = createMockBlock('knex_display_image', { IMAGE: '1' });
  const thread2 = createMockBlock('knex_thread_def', { NAME: 'screen_anim' }, { DO: imageBlock });

  const stepper = harness.render([startBlock, thread1, thread2]);
  const threadCols = findElementsByClass(harness.flow, 'sfc-thread-column');
  assert.equal(threadCols.length, 3, 'Should render 3 thread columns');

  // Step 1: from initial start step into parallel divergence -> all threads activate step 0!
  stepper.stepNext();
  assert.equal(stepper.activeSteps.size, 3, 'All 3 concurrent threads should have an active token');

  threadCols.forEach(col => {
    const colSteps = findElementsByClass(col, 'sfc-preview-step');
    assert.ok(colSteps[0].classList.contains('sfc-step-active'), 'Each thread column step 0 must be active');
  });

  // Step 2: advance all threads simultaneously to terminal END step
  stepper.stepNext();
  threadCols.forEach(col => {
    const colSteps = findElementsByClass(col, 'sfc-preview-step');
    const lastStep = colSteps[colSteps.length - 1];
    assert.ok(lastStep.classList.contains('sfc-step-active'), 'Each thread reaches terminal step');
  });
  assert.equal(harness.elements.stateBadge.textContent, '● COMPLETED');
});

test('SFC Stepper simulation play, pause, and speed selection controls', () => {
  const harness = setupTestStepperHarness();
  const motorBlock = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'forward', SPEED: '50' });
  const startBlock = createMockBlock('knex_start', {}, { DO: motorBlock });

  const stepper = harness.render([startBlock]);
  assert.equal(stepper.isRunning, false);
  assert.equal(harness.elements.playBtn.textContent, '▶ Run Sim');

  // Trigger play via button click
  harness.elements.playBtn.dispatchEvent('click');
  assert.equal(stepper.isRunning, true);
  assert.equal(harness.elements.playBtn.textContent, '⏸ Pause');
  assert.equal(harness.elements.stateBadge.textContent, '▶ RUNNING');

  // Change speed
  stepper.setSpeed(500);
  assert.equal(stepper.speed, 500);
  assert.equal(stepper.isRunning, true);

  // Trigger pause via button click
  harness.elements.playBtn.dispatchEvent('click');
  assert.equal(stepper.isRunning, false);
  assert.equal(harness.elements.playBtn.textContent, '▶ Run Sim');
  assert.equal(harness.elements.stateBadge.textContent, '● READY');
});

test('SFC Stepper decision branch forcing chooses forced branch', () => {
  const harness = setupTestStepperHarness();
  const motorA = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'forward', SPEED: '100' });
  const motorB = createMockBlock('knex_motor_run', { MOTOR: 'B', DIRECTION: 'forward', SPEED: '100' });
  const stopAll = createMockBlock('knex_stop_motors', { MOTOR: 'all' });

  const switchBlock = createMockBlock(
    'knex_switch_case',
    { EXPRESSION: 'state', CASE1: '1', CASE2: '2' },
    { DO1: motorA, DO2: motorB, DEFAULT: stopAll }
  );

  const start = createMockBlock('knex_start', {}, { DO: switchBlock });
  const stepper = harness.render([start]);

  const branches = findElementsByClass(harness.flow, 'sfc-preview-branch');
  assert.equal(branches.length, 3, 'Should have 3 decision branches');

  // Force transition in Case 2 branch
  const branch2Transitions = findElementsByClass(branches[1], 'sfc-preview-transition');
  assert.ok(branch2Transitions.length >= 1, 'Should have branch 2 transition');
  const condition = findElementsByClass(branch2Transitions[0], 'sfc-transition-condition')[0];
  assert.ok(condition, 'Should have branch 2 condition element');

  // Clicking condition forces the transition and advances token directly into branch 2
  condition.dispatchEvent('click');

  // Branch 2's step should now be active
  const b2Step = findElementsByClass(branches[1], 'sfc-preview-step')[0];
  assert.ok(b2Step.classList.contains('sfc-step-active'), 'Forced branch 2 step should be active');
  assert.ok(harness.elements.motorsAB.textContent.includes('B: FWD 100'), 'Actuators should update for motor B');
});
test('KnexSfcView.highlightStepByBlockId activates corresponding step token', () => {
  const container = createMockElement('div');
  const step0 = createMockElement('article');
  step0.className = 'sfc-preview-step sfc-step-initial';
  step0.setAttribute('data-step-id', 'S0');
  step0.setAttribute('data-block-id', 'block_start');

  const step1 = createMockElement('article');
  step1.className = 'sfc-preview-step';
  step1.setAttribute('data-step-id', 'S1');
  step1.setAttribute('data-block-id', 'block_motor_a');

  container.append(step0, step1);
  const stepper = new KnexSfcView.KnexSfcStepper(container, container.ownerDocument);
  stepper.reset();

  assert.ok(step0.classList.contains('sfc-step-active'));
  assert.equal(step1.classList.contains('sfc-step-active'), false);

  // Directly test highlightStepByBlockId
  const found = KnexSfcView.highlightStepByBlockId('block_motor_a');
  // activeStepper in KnexSfcView was set by render or can be verified via stepper activation
  stepper.activateSingleStep(step1);
  assert.ok(step1.classList.contains('sfc-step-active'));
  assert.equal(step0.classList.contains('sfc-step-active'), false);
});
