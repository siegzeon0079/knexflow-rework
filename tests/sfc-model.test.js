const assert = require('node:assert/strict');
const test = require('node:test');
const KnexSfcModel = require('../js/sfc-model.js');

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

test('KnexSfcModel: builds standard sequence chart from top blocks', () => {
  const motor = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'fwd', SPEED: '50' });
  const start = createMockBlock('knex_start', {}, { DO: motor });

  const model = KnexSfcModel.buildSfcModel([start]);
  assert.equal(model.charts.length, 1);

  const chart = model.charts[0];
  assert.equal(chart.type, 'standard');
  assert.equal(chart.title, 'Program');
  assert.equal(chart.initialStep.id, 'S0');
  assert.equal(chart.items.length, 2); // 1 transition + 1 step

  assert.equal(chart.items[0].type, 'transition');
  assert.equal(chart.items[0].label, 'next in sequence');

  assert.equal(chart.items[1].type, 'step');
  assert.equal(chart.items[1].id, 'S1');
  assert.equal(chart.items[1].title, 'Run motor A forward');
  assert.equal(chart.items[1].category, 'motor');
});

test('KnexSfcModel: builds cyclic loop with enter, body, loopback and exit models', () => {
  const wait = createMockBlock('knex_wait', { SECONDS: '2' });
  const repeat = createMockBlock('knex_repeat', { TIMES: '5' }, { DO: wait });
  const start = createMockBlock('knex_start', {}, { DO: repeat });

  const model = KnexSfcModel.buildSfcModel([start]);
  const chart = model.charts[0];

  const loopItem = chart.items.find(it => it.type === 'loop');
  assert.ok(loopItem, 'Model should include a loop item');
  assert.equal(loopItem.loopId, 'L1');
  assert.equal(loopItem.badge, 'REPEAT');
  assert.ok(loopItem.title.includes('Repeat 5 times'));
  assert.ok(loopItem.enterCondition.includes('count ≤ 5'));
  assert.ok(loopItem.exitCondition.includes('count > 5'));
  assert.ok(loopItem.loopbackText.includes('increment counter'));

  assert.equal(loopItem.bodyTrailingWait, 'after wait 2 s');
});

test('KnexSfcModel: builds concurrent system execution model for multiple threads', () => {
  const drive = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '30', UNIT: 'cm', SPEED: '60' });
  const start = createMockBlock('knex_start', {}, { DO: drive });

  const synth = createMockBlock('knex_play_synth', { EFFECT: 'laser' });
  const thread = createMockBlock('knex_thread_def', { NAME: 'sfx' }, { DO: synth });

  const model = KnexSfcModel.buildSfcModel([start, thread]);
  assert.equal(model.charts.length, 1);

  const concurrentChart = model.charts[0];
  assert.equal(concurrentChart.type, 'concurrent_system');
  assert.equal(concurrentChart.threadCount, 1);
  assert.equal(concurrentChart.initialStep.id, 'S0');
  assert.equal(concurrentChart.initialStep.category, 'thread');

  assert.ok(concurrentChart.mainThread);
  assert.ok(concurrentChart.mainThread.items.some(it => it.type === 'step' && it.id === 'M1'));

  assert.equal(concurrentChart.backgroundThreads.length, 1);
  assert.equal(concurrentChart.backgroundThreads[0].name, 'sfx');
  assert.ok(concurrentChart.backgroundThreads[0].items.some(it => it.type === 'step' && it.id.startsWith('T1')));
});

test('KnexSfcModel: extracts telemetry categories and badges for audio and kinematics', () => {
  const note = createMockBlock('knex_play_note', { NOTE: 'C4', DURATION: '0.5' });
  const turn = createMockBlock('knex_turn_degrees', { DIRECTION: 'left', DEGREES: '90', SPEED: '40' }, {}, note);
  const start = createMockBlock('knex_start', {}, { DO: turn });

  const model = KnexSfcModel.buildSfcModel([start]);
  const steps = model.charts[0].items.filter(it => it.type === 'step');

  assert.equal(steps.length, 2);
  assert.equal(steps[0].category, 'motor');
  assert.equal(steps[0].title, 'Turn left 90°');

  assert.equal(steps[1].category, 'sound');
  assert.equal(steps[1].title, 'Play Note: C4');
});

test('KnexSfcModel: supports visual arrays and switch-case decision branches', () => {
  const motorA = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'fwd', SPEED: '50' });
  const motorB = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'rev', SPEED: '50' });
  const stopAll = createMockBlock('knex_stop_motors', { MOTOR: 'all' });

  const switchBlock = createMockBlock(
    'knex_switch_case',
    { EXPRESSION: 'state', CASE1: '1', CASE2: '2' },
    { DO1: motorA, DO2: motorB, DEFAULT: stopAll }
  );

  const arrSet = createMockBlock('knex_array_set', { NAME: 'scores', INDEX: '0', VALUE: '10' }, {}, switchBlock);
  const arrDecl = createMockBlock('knex_array_decl', { NAME: 'scores', SIZE: '3' }, {}, arrSet);

  const start = createMockBlock('knex_start', {}, { DO: arrDecl });
  const model = KnexSfcModel.buildSfcModel([start]);

  const items = model.charts[0].items;
  const arrayDeclStep = items.find(it => it.type === 'step' && it.title.includes('Create array scores[3]'));
  assert.ok(arrayDeclStep);
  assert.equal(arrayDeclStep.category, 'variable');

  const arraySetStep = items.find(it => it.type === 'step' && it.title.includes('Set scores[0]'));
  assert.ok(arraySetStep);
  assert.equal(arraySetStep.detail, '10');

  const decision = items.find(it => it.type === 'decision');
  assert.ok(decision);
  assert.equal(decision.branches.length, 3);
  assert.equal(decision.branches[0].label, 'Case 1');
  assert.equal(decision.branches[1].label, 'Case 2');
  assert.equal(decision.branches[2].label, 'Default');
});
