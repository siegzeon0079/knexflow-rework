(function (root) {
  'use strict';

  function tracePrefix(block) {
    if (!block || (!block.id && !block.data && typeof block.lineNumber !== 'number')) return '';
    const info = {};
    if (block.id) info.blockId = String(block.id);
    if (typeof block.lineNumber === 'number') info.line = block.lineNumber;
    else if (block.data && /^\d+$/.test(String(block.data))) info.line = Number(block.data);
    return `if (knexRobot.traceStep) await knexRobot.traceStep(${JSON.stringify(info)}, signal);\n`;
  }

  function registerGenerators(Blockly) {
    if (!Blockly || !Blockly.JavaScript || !Blockly.JavaScript.forBlock) return;

  Blockly.JavaScript.forBlock['knex_start'] = (block, generator) =>
    `const knexVariables = Object.create(null);\n${generator.statementToCode(block, 'DO')}`;
  const runtimeExpressionCode = expression =>
    `evaluateNumericExpression(${JSON.stringify(expression)}, knexVariables)`;
  Blockly.JavaScript.forBlock['knex_variable_set'] = block => {
    const name = (block.getFieldValue('NAME') || '').trim().toLowerCase();
    if (!/^[a-z_][a-z0-9_]{0,31}$/.test(name)) {
      throw new Error('Variable names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.');
    }
    return `${tracePrefix(block)}knexVariables[${JSON.stringify(name)}] = ${runtimeExpressionCode(block.getFieldValue('VALUE') || '')};\n`;
  };
  Blockly.JavaScript.forBlock['knex_motor_run'] = (block) => {
    const motor = block.getFieldValue('MOTOR');
    const direction = block.getFieldValue('DIRECTION');
    const speed = runtimeExpressionCode(block.getFieldValue('SPEED') || '40');
    return `${tracePrefix(block)}await knexRobot.setMotor('${motor}', '${direction}', Math.max(1, Math.min(100, Number(${speed}) || 1)), signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_motor_rotations'] = (block) => {
    const motor = block.getFieldValue('MOTOR');
    const direction = block.getFieldValue('DIRECTION');
    const rotations = runtimeExpressionCode(block.getFieldValue('ROTATIONS') || '1');
    const speed = runtimeExpressionCode(block.getFieldValue('SPEED') || '40');
    return `${tracePrefix(block)}await knexRobot.rotateMotor('${motor}', '${direction}', Number(${rotations}) || 0, Math.max(1, Math.min(100, Number(${speed}) || 1)), signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_motor_pair'] = block => {
    const m1 = block.getFieldValue('MOTOR1');
    const dir1 = block.getFieldValue('DIRECTION1');
    const spd1 = runtimeExpressionCode(block.getFieldValue('SPEED1') || '40');
    const m2 = block.getFieldValue('MOTOR2');
    const dir2 = block.getFieldValue('DIRECTION2');
    const spd2 = runtimeExpressionCode(block.getFieldValue('SPEED2') || '40');
    if (block.getFieldValue('ACTION') === 'rotations') {
      const rotations = runtimeExpressionCode(block.getFieldValue('ROTATIONS') || '1');
      return `${tracePrefix(block)}await knexRobot.rotateMotorPair('${m1}', '${dir1}', Math.max(1, Math.min(100, Number(${spd1}) || 1)), '${m2}', '${dir2}', Math.max(1, Math.min(100, Number(${spd2}) || 1)), Number(${rotations}) || 0, signal);\n`;
    }
    const cmd1 = `knexRobot.setMotor('${m1}', '${dir1}', Math.max(1, Math.min(100, Number(${spd1}) || 1)), signal)`;
    const cmd2 = `knexRobot.setMotor('${m2}', '${dir2}', Math.max(1, Math.min(100, Number(${spd2}) || 1)), signal)`;
    return `${tracePrefix(block)}await Promise.all([${cmd1}, ${cmd2}]);\n`;
  };
  Blockly.JavaScript.forBlock['knex_wait'] = (block) => {
    const seconds = runtimeExpressionCode(block.getFieldValue('SECONDS') || '1');
    return `${tracePrefix(block)}await waitProgram(Math.max(0, Math.min(60, Number(${seconds}) || 0)), signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_stop_motors'] = (block) => {
    const motor = block && block.getFieldValue ? (block.getFieldValue('MOTOR') || 'all') : 'all';
    return motor === 'all'
      ? `${tracePrefix(block)}await knexRobot.stopAllMotors(signal);\n`
      : `${tracePrefix(block)}await knexRobot.stopMotor('${motor}', signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_repeat'] = (block, generator) => {
    const times = Math.max(1, Math.min(100, Math.floor(Number(block.getFieldValue('TIMES')) || 1)));
    const body = generator.statementToCode(block, 'DO');
    return `for (let repeatIndex = 0; repeatIndex < ${times}; repeatIndex++) {\n${body}}\n`;
  };
  Blockly.JavaScript.forBlock['knex_while'] = (block, generator) => {
    const condition = JSON.stringify(block.getFieldValue('CONDITION') || '');
    const maxIterations = Math.max(1, Math.min(100, Math.floor(Number(block.getFieldValue('MAX_ITERATIONS')) || 1)));
    const body = generator.statementToCode(block, 'DO');
    return `for (let whileIndex = 0; whileIndex < ${maxIterations} && evaluateRuntimeCondition(${condition}, knexVariables, (port, type) => type === 'color' ? knexRobot.colorValue(port, signal) : type === 'light' || type === 'light2' || type === 'lightdiff' ? knexRobot.lightValue(port, signal, type) : type === 'button' ? knexRobot.buttonValue(port, signal) : knexRobot.distanceValue(port, signal)); whileIndex++) {\n${body}}\nawait knexRobot.stopAllMotors(signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_if_sensor_distance'] = (block, generator) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1));
    const operator = block.getFieldValue('OPERATOR') || '<';
    const threshold = runtimeExpressionCode(block.getFieldValue('THRESHOLD') || '100');
    const thenBody = generator.statementToCode(block, 'DO');
    const elseBody = generator.statementToCode(block, 'ELSE');
    return `if (knexRobot.distanceValue(${port}, signal) ${operator} ${threshold}) {\n${thenBody}}${elseBody ? ` else {\n${elseBody}}` : ''}\n`;
  };
  Blockly.JavaScript.forBlock['knex_if_sensor_color'] = (block, generator) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1));
    const operator = block.getFieldValue('OPERATOR') === '!=' ? '!==' : '===';
    const color = JSON.stringify(block.getFieldValue('COLOR') || 'red');
    const thenBody = generator.statementToCode(block, 'DO');
    const elseBody = generator.statementToCode(block, 'ELSE');
    return `if (knexRobot.colorValue(${port}, signal) ${operator} ${color}) {\n${thenBody}}${elseBody ? ` else {\n${elseBody}}` : ''}\n`;
  };
  Blockly.JavaScript.forBlock['knex_if_sensor_light'] = (block, generator) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1));
    const operator = block.getFieldValue('OPERATOR') || '>';
    const threshold = block.getFieldValue('THRESHOLD') || '50';
    const channel = block.getFieldValue('CHANNEL') || 'light';
    const thenBody = generator.statementToCode(block, 'DO');
    const elseBody = generator.statementToCode(block, 'ELSE');
    const condition = JSON.stringify(`${channel}(${port}) ${operator} ${threshold}`);
    return `if (evaluateRuntimeCondition(${condition}, knexVariables, (sensorPort, type) => type === 'color' ? knexRobot.colorValue(sensorPort, signal) : type === 'light' || type === 'light2' || type === 'lightdiff' ? knexRobot.lightValue(sensorPort, signal, type) : knexRobot.distanceValue(sensorPort, signal))) {\n${thenBody}}${elseBody ? ` else {\n${elseBody}}` : ''}\n`;
  };
  Blockly.JavaScript.forBlock['knex_if_variable'] = (block, generator) => {
    const left = runtimeExpressionCode(block.getFieldValue('LEFT') || '0');
    const operator = block.getFieldValue('OPERATOR') || '<';
    const right = runtimeExpressionCode(block.getFieldValue('RIGHT') || '0');
    const thenBody = generator.statementToCode(block, 'DO');
    const elseBody = generator.statementToCode(block, 'ELSE');
    return `if (${left} ${operator} ${right}) {\n${thenBody}}${elseBody ? ` else {\n${elseBody}}` : ''}\n`;
  };
  Blockly.JavaScript.forBlock['knex_if_boolean'] = (block, generator) => {
    const condition = JSON.stringify(block.getFieldValue('CONDITION') || '');
    const thenBody = generator.statementToCode(block, 'DO');
    const elseBody = generator.statementToCode(block, 'ELSE');
    return `if (evaluateRuntimeCondition(${condition}, knexVariables, (port, type) => type === 'color' ? knexRobot.colorValue(port, signal) : type === 'light' || type === 'light2' || type === 'lightdiff' ? knexRobot.lightValue(port, signal, type) : type === 'button' ? knexRobot.buttonValue(port, signal) : knexRobot.distanceValue(port, signal))) {\n${thenBody}}${elseBody ? ` else {\n${elseBody}}` : ''}\n`;
  };
  Blockly.JavaScript.forBlock['knex_sensor_value'] = (block, generator) => [
    `knexRobot.distanceValue(${Number(block.getFieldValue('PORT'))}, signal)`,
    generator.ORDER_FUNCTION_CALL
  ];
  Blockly.JavaScript.forBlock['knex_button_value'] = (block, generator) => [
    `knexRobot.buttonValue(${Number(block.getFieldValue('PORT'))}, signal)`,
    generator.ORDER_FUNCTION_CALL
  ];
  Blockly.JavaScript.forBlock['knex_light_value'] = (block, generator) => [
    `knexRobot.lightValue(${Number(block.getFieldValue('PORT'))}, signal, '${block.getFieldValue('CHANNEL') || 'light'}')`,
    generator.ORDER_FUNCTION_CALL
  ];
  Blockly.JavaScript.forBlock['knex_timer_value'] = (block, generator) => [
    `knexRobot.elapsedTime()`,
    generator.ORDER_FUNCTION_CALL
  ];
  Blockly.JavaScript.forBlock['knex_random_value'] = (block, generator) => [
    `Math.random()`,
    generator.ORDER_FUNCTION_CALL
  ];
  Blockly.JavaScript.forBlock['knex_array_decl'] = block => {
    const name = (block.getFieldValue('NAME') || '').trim().toLowerCase();
    const size = Math.max(1, Math.min(64, Math.floor(Number(block.getFieldValue('SIZE')) || 1)));
    return `knexVariables[${JSON.stringify(name)}] = new Array(${size}).fill(0);\n`;
  };
  Blockly.JavaScript.forBlock['knex_array_set'] = block => {
    const name = (block.getFieldValue('NAME') || '').trim().toLowerCase();
    const index = Math.max(0, Math.floor(Number(block.getFieldValue('INDEX')) || 0));
    const value = runtimeExpressionCode(block.getFieldValue('VALUE') || '0');
    return `if (!knexVariables[${JSON.stringify(name)}]) knexVariables[${JSON.stringify(name)}] = [];\nknexVariables[${JSON.stringify(name)}][${index}] = ${value};\n`;
  };
  Blockly.JavaScript.forBlock['knex_array_get'] = (block, generator) => {
    const name = (block.getFieldValue('NAME') || '').trim().toLowerCase();
    const index = Math.max(0, Math.floor(Number(block.getFieldValue('INDEX')) || 0));
    return [
      `((knexVariables[${JSON.stringify(name)}] && knexVariables[${JSON.stringify(name)}][${index}]) || 0)`,
      generator.ORDER_MEMBER || 1
    ];
  };
  Blockly.JavaScript.forBlock['knex_array_get_dyn'] = (block, generator) => {
    const name = (block.getFieldValue('NAME') || '').trim().toLowerCase();
    const idxExpr = runtimeExpressionCode(block.getFieldValue('INDEX') || '0');
    return [
      `((knexVariables[${JSON.stringify(name)}] && knexVariables[${JSON.stringify(name)}][Math.max(0, Math.floor(${idxExpr}))]) || 0)`,
      generator.ORDER_MEMBER || 1
    ];
  };
  Blockly.JavaScript.forBlock['knex_switch_case'] = (block, generator) => {
    const expr = runtimeExpressionCode(block.getFieldValue('EXPRESSION') || block.getFieldValue('VARIABLE') || 'state');
    const case1 = (block.getFieldValue('CASE1') || '1').trim();
    const case2 = (block.getFieldValue('CASE2') || '2').trim();
    const do1 = generator.statementToCode(block, 'DO1');
    const do2 = generator.statementToCode(block, 'DO2');
    const def = generator.statementToCode(block, 'DEFAULT');
    return `switch (${expr}) {\n  case ${case1}:\n${do1}    break;\n  case ${case2}:\n${do2}    break;\n  default:\n${def}    break;\n}\n`;
  };
  Blockly.JavaScript.forBlock['knex_sensor_led'] = (block) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1)) - 1;
    const state = block.getFieldValue('STATE') === 'ON';
    return `await knexRobot.setColourSensorLED(${port}, ${state});\n`;
  };
  Blockly.JavaScript.forBlock['knex_output_value'] = (block) => {
    const output = Math.max(0, Math.min(1, Number(block.getFieldValue('OUTPUT')) || 0));
    const value = block.getFieldValue('VALUE');
    return `await knexRobot.setOutputValue(${output}, '${value}');\n`;
  };
  Blockly.JavaScript.forBlock['knex_beacon'] = (block) => {
    const raw = String(block.getFieldValue('VALUE') || block.getFieldValue('COLOR') || 'green').toLowerCase();
    const map = { ok: 'green', caution: 'yellow', alert: 'red', off: 'off' };
    const value = map[raw] || raw;
    return `await knexRobot.setOutputValue(0, '${value}');\nawait knexRobot.setOutputValue(1, '${value}');\n`;
  };
  Blockly.JavaScript.forBlock['knex_sensor_gain'] = (block) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1)) - 1;
    const gain = Number(block.getFieldValue('GAIN'));
    return `await knexRobot.setColourSensorGain(${port}, ${gain});\n`;
  };
  Blockly.JavaScript.forBlock['knex_display_text'] = (block) => {
    const line = Number(block.getFieldValue('LINE')) || 0;
    const rawText = block.getFieldValue('TEXT') || '';
    return `${tracePrefix(block)}await knexRobot.displayText(${line}, ${JSON.stringify(rawText)}, knexVariables, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_display_clear'] = (block) =>
    `${tracePrefix(block)}await knexRobot.clearDisplay(signal);\n`;
  Blockly.JavaScript.forBlock['knex_procedure_def'] = (block, generator) => {
    const name = (block.getFieldValue('NAME') || 'routine').trim().replace(/[^a-zA-Z0-9_]/g, '_');
    const body = generator.statementToCode(block, 'DO');
    return `async function proc_${name}() {\n${body}}\n`;
  };
  Blockly.JavaScript.forBlock['knex_procedure_call'] = (block) => {
    const name = (block.getFieldValue('NAME') || 'routine').trim().replace(/[^a-zA-Z0-9_]/g, '_');
    const times = Math.max(1, Math.min(100, Math.floor(Number(block.getFieldValue('TIMES')) || 1)));
    return times === 1
      ? `await proc_${name}();\n`
      : `for (let callIndex = 0; callIndex < ${times}; callIndex++) {\n  await proc_${name}();\n}\n`;
  };
  Blockly.JavaScript.forBlock['knex_procedure_return'] = () => 'return;\n';
  Blockly.JavaScript.forBlock['knex_play_sound'] = (block) => {
    const soundId = Math.max(0, Math.min(255, Math.floor(Number(block.getFieldValue('SOUND_ID')) || 0)));
    const action = Number(block.getFieldValue('ACTION'));
    const volume = Math.max(0, Math.min(100, Math.floor(Number(block.getFieldValue('VOLUME')) || 0)));
    return `await knexRobot.playSound(${soundId}, ${action}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_stop_sound'] = () =>
    'await knexRobot.playSound(0, 3, 0, signal);\n';
  Blockly.JavaScript.forBlock['knex_thread_def'] = (block, generator) =>
    `// thread ${block.getFieldValue('NAME') || 'thread'}\n${generator.statementToCode(block, 'DO')}`;
  Blockly.JavaScript.forBlock['knex_stop_thread'] = () => '/* stop thread */\n';
  Blockly.JavaScript.forBlock['knex_stop_all_threads'] = () => 'await knexRobot.stopAllMotors(signal);\n';
  Blockly.JavaScript.forBlock['knex_thread_join'] = (block) => {
    const threadName = (block.getFieldValue('NAME') || 'thread_1').trim();
    return `// wait for thread ${threadName}\nwhile (!knexVariables['__th_${threadName}_done']) { await waitProgram(0.05, signal); }\n`;
  };
  Blockly.JavaScript.forBlock['knex_loop_forever'] = (block, generator) =>
    `while (true) {\n${generator.statementToCode(block, 'DO')}\nawait waitProgram(0.01, signal);\n}\n`;
  Blockly.JavaScript.forBlock['knex_loop_break'] = () => 'break;\n';
  Blockly.JavaScript.forBlock['knex_loop_continue'] = () => 'continue;\n';
  Blockly.JavaScript.forBlock['knex_display_image'] = () => '';
  Blockly.JavaScript.forBlock['knex_image_bank'] = () => '';
  Blockly.JavaScript.forBlock['knex_wait_until'] = (block, generator) => {
    const condExpr = runtimeConditionCode(block.getFieldValue('CONDITION') || '1 == 1');
    const timeoutRaw = Number(block.getFieldValue('TIMEOUT'));
    const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.round(timeoutRaw * 1000) : 0;
    const elseCode = generator.statementToCode(block, 'ELSE');
    return [
      `{ const _wuStart = Date.now(); let _wuMet = false;`,
      `  for (let _wu = 0; _wu < 500; _wu++) {`,
      `    if (signal && signal.aborted) break;`,
      `    if (${condExpr}) { _wuMet = true; break; }`,
      timeoutMs > 0 ? `    if (Date.now() - _wuStart >= ${timeoutMs}) break;` : '',
      `    await knexRobot.wait(0.05, signal);`,
      `  }`,
      elseCode ? `  if (!_wuMet) {\n${elseCode}  }` : '',
      `}\n`
    ].filter(Boolean).join('\n');
  };
  Blockly.JavaScript.forBlock['knex_sound_output'] = (block) => {
    const soundId = Math.max(0, Math.min(255, Math.floor(Number(block.getFieldValue('SOUND_INDEX')) || 0)));
    const action = Number(block.getFieldValue('ACTION'));
    const volume = Math.max(0, Math.min(100, Math.floor(Number(block.getFieldValue('VOLUME')) || 0)));
    return `await knexRobot.playSound(${soundId}, ${action}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_audio_cue'] = (block) => {
    const cue = block.getFieldValue('CUE') || 'ready';
    const wait = block.getFieldValue('WAIT') === 'TRUE';
    const volume = Math.max(0, Math.min(100, Math.floor(Number(block.getFieldValue('VOLUME')) || 100)));
    return `await knexRobot.playAudioCue('${cue}', ${wait}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_voice_say'] = (block) => {
    const prompt = block.getFieldValue('PROMPT') || 'ready';
    const wait = block.getFieldValue('WAIT') === 'TRUE';
    const volume = Math.max(0, Math.min(100, Math.floor(Number(block.getFieldValue('VOLUME')) || 100)));
    return `await knexRobot.sayVoicePrompt('${prompt}', ${wait}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_play_synth'] = (block) => {
    const effect = block.getFieldValue('EFFECT') || 'lion_roar';
    const rawVol = block.getFieldValue('VOLUME');
    const volume = Math.max(0, Math.min(100, Math.floor(rawVol !== null && rawVol !== undefined && !isNaN(Number(rawVol)) ? Number(rawVol) : 100)));
    return `await knexRobot.playSynthEffect('${effect}', ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_play_note'] = (block) => {
    const note = block.getFieldValue('NOTE') || 'C4';
    const duration = Math.max(0.01, Number(block.getFieldValue('DURATION')) || 0.5);
    const rawVol = block.getFieldValue('VOLUME');
    const volume = Math.max(0, Math.min(100, Math.floor(rawVol !== null && rawVol !== undefined && !isNaN(Number(rawVol)) ? Number(rawVol) : 100)));
    return `await knexRobot.playNote('${note}', ${duration}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_tone'] = (block) => {
    const freq = Math.max(20, Math.min(20000, Number(block.getFieldValue('FREQ')) || 440));
    const duration = Math.max(0.01, Number(block.getFieldValue('DURATION')) || 0.5);
    const rawVol = block.getFieldValue('VOLUME');
    const volume = Math.max(0, Math.min(100, Math.floor(rawVol !== null && rawVol !== undefined && !isNaN(Number(rawVol)) ? Number(rawVol) : 100)));
    return `await knexRobot.playTone(${freq}, ${duration}, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_play_melody'] = (block) => {
    const melody = block.getFieldValue('MELODY') || 'lion_fanfare';
    const rawVol = block.getFieldValue('VOLUME');
    const volume = Math.max(0, Math.min(100, Math.floor(rawVol !== null && rawVol !== undefined && !isNaN(Number(rawVol)) ? Number(rawVol) : 100)));
    return `await knexRobot.playMelody('${melody}', ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_synth_custom'] = (block) => {
    const waveform = block.getFieldValue('WAVEFORM') || 'square';
    const startFreq = Math.max(20, Math.min(10000, Number(block.getFieldValue('START_FREQ')) || 150));
    const endFreq = Math.max(20, Math.min(10000, Number(block.getFieldValue('END_FREQ')) || 600));
    const duration = Math.max(0.05, Math.min(5, Number(block.getFieldValue('DURATION')) || 0.25));
    const rawVol = block.getFieldValue('VOLUME');
    const volume = Math.max(0, Math.min(100, Math.floor(rawVol !== null && rawVol !== undefined && !isNaN(Number(rawVol)) ? Number(rawVol) : 100)));
    return `await knexRobot.playCustomSynth({ waveform: '${waveform}', startFreq: ${startFreq}, endFreq: ${endFreq}, duration: ${duration} }, ${volume}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_drivetrain_config'] = (block) => {
    const left = block.getFieldValue('LEFT') || 'A';
    const right = block.getFieldValue('RIGHT') || 'B';
    const wheelDia = parseFloat(block.getFieldValue('WHEEL_DIAMETER')) || 54.0;
    const trackWidth = parseFloat(block.getFieldValue('TRACK_WIDTH')) || 135.0;
    return `knexRobot.setDrivetrain(${JSON.stringify(left)}, ${JSON.stringify(right)}, ${wheelDia}, ${trackWidth});\n`;
  };
  Blockly.JavaScript.forBlock['knex_drive_distance'] = (block) => {
    const dir = block.getFieldValue('DIRECTION');
    const dist = Number(block.getFieldValue('DISTANCE')) || 20;
    const unit = block.getFieldValue('UNIT') || 'cm';
    const speed = Number(block.getFieldValue('SPEED')) || 40;
    const distCm = unit === 'mm' ? dist / 10 : unit === 'inches' ? dist * 2.54 : dist;
    const mDir = dir === 'forward' ? 'fwd' : 'rev';
    const rotations = +(distCm / (Math.PI * 5.4)).toFixed(3);
    return `${tracePrefix(block)}await knexRobot.rotateMotorPair('A', '${mDir}', ${speed}, 'B', '${mDir}', ${speed}, ${rotations}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_turn_degrees'] = (block) => {
    const dir = block.getFieldValue('DIRECTION');
    const deg = Number(block.getFieldValue('DEGREES')) || 90;
    const speed = Number(block.getFieldValue('SPEED')) || 35;
    const isRight = dir === 'right';
    const rotations = +((deg / 360) * (13.5 / 5.4)).toFixed(3);
    return `${tracePrefix(block)}await knexRobot.rotateMotorPair('A', '${isRight ? 'fwd' : 'rev'}', ${speed}, 'B', '${isRight ? 'rev' : 'fwd'}', ${speed}, ${rotations}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_navigate_waypoint'] = (block) => {
    const x = Number(block.getFieldValue('X')) || 0;
    const y = Number(block.getFieldValue('Y')) || 0;
    const speed = Number(block.getFieldValue('SPEED')) || 40;
    return `${tracePrefix(block)}await knexRobot.navigateToWaypoint(${x}, ${y}, ${speed}, signal);\n`;
  };
  Blockly.JavaScript.forBlock['knex_optical_tare'] = (block) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1));
    const channel = block.getFieldValue('CHANNEL') || 'light';
    const rawVar = (block.getFieldValue('VAR') || 'baseline').trim().toLowerCase();
    if (!/^[a-z_][a-z0-9_]{0,31}$/.test(rawVar)) {
      throw new Error('Tare variable names must start with a letter or underscore and contain at most 32 letters, digits, or underscores.');
    }
    const ledOn = block.getFieldValue('LED') !== 'OFF';
    return `${tracePrefix(block)}await knexRobot.setColourSensorLED(${port - 1}, ${ledOn});\nawait waitProgram(0.1, signal);\nknexVariables[${JSON.stringify(rawVar)}] = knexRobot.lightValue(${port}, signal, ${JSON.stringify(channel)});\n`;
  };
  Blockly.JavaScript.forBlock['knex_follow_line_diff'] = (block) => {
    const port = Math.max(1, Math.min(6, Number(block.getFieldValue('PORT')) || 1));
    const margin = Math.max(1, Math.min(80, Number(block.getFieldValue('MARGIN')) || 15));
    const speed = Math.max(10, Math.min(100, Number(block.getFieldValue('SPEED')) || 40));
    const turnSpeed = Math.max(5, Math.min(90, Number(block.getFieldValue('TURN_SPEED')) || 15));
    const maxIterations = Math.max(1, Math.min(100, Math.floor(Number(block.getFieldValue('MAX_ITERATIONS')) || 20)));
    return `${tracePrefix(block)}await knexRobot.setColourSensorLED(${port - 1}, true);\nawait waitProgram(0.1, signal);\n{\n  const __diffBase = knexRobot.lightValue(${port}, signal, 'lightdiff');\n  for (let __lfIdx = 0; __lfIdx < ${maxIterations}; __lfIdx++) {\n    const __diffNow = knexRobot.lightValue(${port}, signal, 'lightdiff');\n    if (Math.abs(__diffNow - __diffBase) > ${margin}) {\n      const __lOpt = knexRobot.lightValue(${port}, signal, 'light');\n      const __rOpt = knexRobot.lightValue(${port}, signal, 'light2');\n      if (__lOpt < __rOpt) {\n        await Promise.all([knexRobot.setMotor('A', 'fwd', ${turnSpeed}, signal), knexRobot.setMotor('B', 'fwd', ${speed}, signal)]);\n      } else {\n        await Promise.all([knexRobot.setMotor('A', 'fwd', ${speed}, signal), knexRobot.setMotor('B', 'fwd', ${turnSpeed}, signal)]);\n      }\n    } else {\n      await Promise.all([knexRobot.setMotor('A', 'fwd', ${speed}, signal), knexRobot.setMotor('B', 'fwd', ${speed}, signal)]);\n    }\n    await waitProgram(0.05, signal);\n  }\n  await knexRobot.stopAllMotors(signal);\n}\n`;
  };
  }

  if (typeof root !== 'undefined' && root.Blockly) {
    registerGenerators(root.Blockly);
  }

  const api = { registerGenerators };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.KnexGenerators = api;
  }
})(typeof globalThis === 'undefined' ? window : globalThis);
