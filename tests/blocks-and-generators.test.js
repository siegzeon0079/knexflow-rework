'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexBlocks = require('../js/blocks.js');
const KnexGenerators = require('../js/generators.js');

test('KnexBlocks registers all 48 custom Blockly blocks', () => {
  const dummyInput = {
    appendField() { return dummyInput; }
  };
  const statementInput = {
    appendField() { return statementInput; }
  };
  const mockBlockly = {
    Blocks: {},
    FieldDropdown: class { constructor(options) { this.options = options; } },
    FieldNumber: class { constructor(val, min, max, prec) {} },
    FieldTextInput: class { constructor(text) {} },
    FieldAngle: class { constructor(angle) {} }
  };

  KnexBlocks.registerBlocks(mockBlockly);
  const blockKeys = Object.keys(mockBlockly.Blocks);
  assert.equal(blockKeys.length, 59);
  assert.ok(mockBlockly.Blocks['knex_image_bank']);
  assert.ok(mockBlockly.Blocks['knex_wait_until']);
  assert.ok(mockBlockly.Blocks['knex_array_get_dyn']);
  assert.ok(mockBlockly.Blocks['knex_start']);
  assert.ok(mockBlockly.Blocks['knex_optical_tare']);
  assert.ok(mockBlockly.Blocks['knex_follow_line_diff']);
  assert.ok(mockBlockly.Blocks['knex_beacon']);
  assert.ok(mockBlockly.Blocks['knex_audio_cue']);
  assert.ok(mockBlockly.Blocks['knex_voice_say']);
  assert.ok(mockBlockly.Blocks['knex_if_sensor_color']);
  assert.ok(mockBlockly.Blocks['knex_if_sensor_light']);
  assert.ok(mockBlockly.Blocks['knex_procedure_return']);
  assert.ok(mockBlockly.Blocks['knex_drivetrain_config']);
  assert.ok(mockBlockly.Blocks['knex_thread_join']);
  assert.ok(mockBlockly.Blocks['knex_motor_run']);
  assert.ok(mockBlockly.Blocks['knex_drive_distance']);
  assert.ok(mockBlockly.Blocks['knex_turn_degrees']);
  assert.ok(mockBlockly.Blocks['knex_navigate_waypoint']);
  assert.ok(mockBlockly.Blocks['knex_sensor_value']);
  assert.ok(mockBlockly.Blocks['knex_button_value']);
  assert.ok(mockBlockly.Blocks['knex_light_value']);
  assert.ok(mockBlockly.Blocks['knex_timer_value']);
  assert.ok(mockBlockly.Blocks['knex_random_value']);
  assert.ok(mockBlockly.Blocks['knex_array_decl']);
  assert.ok(mockBlockly.Blocks['knex_array_set']);
  assert.ok(mockBlockly.Blocks['knex_array_get']);
  assert.ok(mockBlockly.Blocks['knex_switch_case']);
});

test('KnexGenerators registers all 46 code generators and emits expected runtime JS', () => {
  const mockBlockly = {
    JavaScript: {
      forBlock: {}
    }
  };

  KnexGenerators.registerGenerators(mockBlockly);
  const generatorKeys = Object.keys(mockBlockly.JavaScript.forBlock);
  assert.equal(generatorKeys.length, 59);

  const tareBlock = {
    getFieldValue: (f) => ({ PORT: '2', CHANNEL: 'lightdiff', VAR: 'ambient_base', LED: 'ON' }[f] || '')
  };
  const tareCode = mockBlockly.JavaScript.forBlock['knex_optical_tare'](tareBlock);
  assert.ok(tareCode.includes('await knexRobot.setColourSensorLED(1, true);'));
  assert.ok(tareCode.includes('await waitProgram(0.1, signal);'));
  assert.ok(tareCode.includes('knexVariables["ambient_base"] = knexRobot.lightValue(2, signal, "lightdiff");'));

  const diffFollowBlock = {
    getFieldValue: (f) => ({ PORT: '2', MARGIN: '12', SPEED: '45', TURN_SPEED: '18', MAX_ITERATIONS: '10' }[f] || '')
  };
  const diffFollowCode = mockBlockly.JavaScript.forBlock['knex_follow_line_diff'](diffFollowBlock);
  assert.ok(diffFollowCode.includes("knexRobot.lightValue(2, signal, 'lightdiff')"));
  assert.ok(diffFollowCode.includes('__lfIdx < 10'));

  const beaconBlock = { getFieldValue: (f) => f === 'VALUE' ? 'ok' : '' };
  const beaconCode = mockBlockly.JavaScript.forBlock['knex_beacon'](beaconBlock);
  assert.equal(beaconCode, "await knexRobot.setOutputValue(0, 'green');\nawait knexRobot.setOutputValue(1, 'green');\n");

  // Test knex_audio_cue and knex_voice_say generators
  const cueBlock = {
    getFieldValue: (f) => f === 'CUE' ? 'ready' : f === 'WAIT' ? 'TRUE' : '80'
  };
  const cueCode = mockBlockly.JavaScript.forBlock['knex_audio_cue'](cueBlock);
  assert.equal(cueCode, "await knexRobot.playAudioCue('ready', true, 80, signal);\n");

  const sayBlock = {
    getFieldValue: (f) => f === 'PROMPT' ? 'obstacle' : f === 'WAIT' ? 'FALSE' : '100'
  };
  const sayCode = mockBlockly.JavaScript.forBlock['knex_voice_say'](sayBlock);
  assert.equal(sayCode, "await knexRobot.sayVoicePrompt('obstacle', false, 100, signal);\n");

  // Test knex_start generator
  const mockGenerator = {
    statementToCode: (block, name) => '// statements\n'
  };
  const startCode = mockBlockly.JavaScript.forBlock['knex_start']({}, mockGenerator);
  assert.ok(startCode.includes('const knexVariables = Object.create(null);'));
  assert.ok(startCode.includes('// statements'));

  // Test knex_variable_set generator
  const varBlock = {
    getFieldValue: (field) => field === 'NAME' ? 'count' : '10 + 5'
  };
  const varCode = mockBlockly.JavaScript.forBlock['knex_variable_set'](varBlock);
  assert.ok(varCode.includes('knexVariables["count"] = evaluateNumericExpression("10 + 5", knexVariables);'));

  // Test knex_drive_distance generator
  const driveBlock = {
    getFieldValue: (field) => {
      if (field === 'DIRECTION') return 'forward';
      if (field === 'DISTANCE') return '25';
      if (field === 'UNIT') return 'cm';
      if (field === 'SPEED') return '50';
      return '';
    }
  };
  const driveCode = mockBlockly.JavaScript.forBlock['knex_drive_distance'](driveBlock);
  assert.ok(driveCode.includes("knexRobot.rotateMotorPair('A', 'fwd', 50, 'B', 'fwd', 50,"));

  // Test knex_navigate_waypoint generator
  const navBlock = {
    getFieldValue: (field) => {
      if (field === 'X') return '50';
      if (field === 'Y') return '30';
      if (field === 'SPEED') return '40';
      return '';
    }
  };
  const navCode = mockBlockly.JavaScript.forBlock['knex_navigate_waypoint'](navBlock);
  assert.ok(navCode.includes('knexRobot.navigateToWaypoint(50, 30, 40, signal)'));

  // Test knex_motor_rotations generator
  const rotBlock = {
    getFieldValue: (f) => f === 'MOTOR' ? 'A' : f === 'DIRECTION' ? 'fwd' : f === 'ROTATIONS' ? '2.5' : '60'
  };
  const rotCode = mockBlockly.JavaScript.forBlock['knex_motor_rotations'](rotBlock);
  assert.ok(rotCode.includes("knexRobot.rotateMotor('A', 'fwd', Number(evaluateNumericExpression(\"2.5\", knexVariables)) || 0, Math.max(1, Math.min(100, Number(evaluateNumericExpression(\"60\", knexVariables)) || 1)), signal)"));

  // Test knex_display_text and knex_display_clear generators
  const dispBlock = {
    getFieldValue: (f) => f === 'LINE' ? '1' : 'Score: {scores[0]}'
  };
  const dispCode = mockBlockly.JavaScript.forBlock['knex_display_text'](dispBlock);
  assert.ok(dispCode.includes('knexRobot.displayText(1, "Score: {scores[0]}", knexVariables, signal)'));

  const clearDispCode = mockBlockly.JavaScript.forBlock['knex_display_clear']();
  assert.ok(clearDispCode.includes('knexRobot.clearDisplay(signal)'));

  // Test knex_procedure_def and knex_procedure_call generators
  const procDefBlock = { getFieldValue: () => 'my_sub' };
  const procDefCode = mockBlockly.JavaScript.forBlock['knex_procedure_def'](procDefBlock, mockGenerator);
  assert.ok(procDefCode.includes('async function proc_my_sub() {'));

  const procCallBlock = { getFieldValue: (f) => f === 'NAME' ? 'my_sub' : '3' };
  const procCallCode = mockBlockly.JavaScript.forBlock['knex_procedure_call'](procCallBlock);
  assert.ok(procCallCode.includes('for (let callIndex = 0; callIndex < 3; callIndex++)'));
  assert.ok(procCallCode.includes('await proc_my_sub();'));

  // Test sensor value generators
  const mockGen = { ORDER_FUNCTION_CALL: 2 };
  const btnBlock = { getFieldValue: () => '2' };
  const [btnCode] = mockBlockly.JavaScript.forBlock['knex_button_value'](btnBlock, mockGen);
  assert.equal(btnCode, 'knexRobot.buttonValue(2, signal)');

  const lightBlock = { getFieldValue: (f) => f === 'PORT' ? '3' : 'lightdiff' };
  const [lightCode] = mockBlockly.JavaScript.forBlock['knex_light_value'](lightBlock, mockGen);
  assert.equal(lightCode, "knexRobot.lightValue(3, signal, 'lightdiff')");

  const [timerCode] = mockBlockly.JavaScript.forBlock['knex_timer_value']({}, mockGen);
  assert.equal(timerCode, 'knexRobot.elapsedTime()');

  const [randomCode] = mockBlockly.JavaScript.forBlock['knex_random_value']({}, mockGen);
  assert.equal(randomCode, 'Math.random()');

  // Test array and switch generators
  const arrDeclBlock = { getFieldValue: (f) => f === 'NAME' ? 'scores' : '4' };
  const arrDeclCode = mockBlockly.JavaScript.forBlock['knex_array_decl'](arrDeclBlock);
  assert.ok(arrDeclCode.includes('knexVariables["scores"] = new Array(4).fill(0);'));

  const arrSetBlock = { getFieldValue: (f) => f === 'NAME' ? 'scores' : f === 'INDEX' ? '1' : '42' };
  const arrSetCode = mockBlockly.JavaScript.forBlock['knex_array_set'](arrSetBlock);
  assert.ok(arrSetCode.includes('knexVariables["scores"][1] = evaluateNumericExpression("42", knexVariables);'));

  const [arrGetCode] = mockBlockly.JavaScript.forBlock['knex_array_get'](
    { getFieldValue: (f) => f === 'NAME' ? 'scores' : '1' },
    mockGen
  );
  assert.ok(arrGetCode.includes('knexVariables["scores"][1]'));

  const switchBlock = {
    getFieldValue: (f) => f === 'EXPRESSION' ? 'state' : f === 'CASE1' ? '1' : f === 'CASE2' ? '2' : '',
  };
  const switchGen = { statementToCode: (b, name) => `// ${name}\n` };
  const switchCode = mockBlockly.JavaScript.forBlock['knex_switch_case'](switchBlock, switchGen);
  assert.ok(switchCode.includes('switch (evaluateNumericExpression("state", knexVariables))'));
  assert.ok(switchCode.includes('case 1:'));
  assert.ok(switchCode.includes('case 2:'));
  assert.ok(switchCode.includes('default:'));

  // Test step-by-step execution trace prefix emission when block has id and lineNumber
  const tracedMotorBlock = {
    id: 'blk_42',
    lineNumber: 7,
    getFieldValue: (f) => f === 'MOTOR' ? 'A' : f === 'DIRECTION' ? 'fwd' : '50'
  };
  const tracedCode = mockBlockly.JavaScript.forBlock['knex_motor_run'](tracedMotorBlock);
  assert.ok(tracedCode.includes('await knexRobot.traceStep({"blockId":"blk_42","line":7}, signal);'));
});

