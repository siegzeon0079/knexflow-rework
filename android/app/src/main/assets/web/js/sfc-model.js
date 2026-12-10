/**
 * K'NEX Flow Sequential Function Chart (SFC) Model Generator
 *
 * Pure data transformation: walks Blockly top blocks and generates a typed,
 * DOM-independent SFC model conforming to IEC 61131-3 standards.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSfcModel = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const value = (block, name, fallback = '') => (block && block.getFieldValue ? block.getFieldValue(name) || fallback : fallback);

  const fieldText = (block, name, fallback = '') => {
    if (!block || !block.getField) return fallback;
    const field = block.getField(name);
    return field ? field.getText() : fallback;
  };

  const firstInInput = (block, inputName) => {
    if (!block || !block.getInputTargetBlock) return null;
    return block.getInputTargetBlock(inputName) || null;
  };

  function valueExpression(block) {
    if (!block) return '';
    const input = name => valueExpression(firstInInput(block, name));
    switch (block.type) {
      case 'knex_sensor_value':
        return `distance(${value(block, 'PORT', '1')}) mm`;
      case 'math_number':
        return value(block, 'NUM', '0');
      case 'logic_boolean':
        return value(block, 'BOOL', 'TRUE').toLowerCase();
      case 'variables_get':
        return fieldText(block, 'VAR', 'variable');
      case 'text':
        return JSON.stringify(value(block, 'TEXT', ''));
      case 'math_arithmetic': {
        const operator = { ADD: '+', MINUS: '−', MULTIPLY: '×', DIVIDE: '÷', POWER: '^' }[value(block, 'OP')] || '?';
        return `(${input('A')} ${operator} ${input('B')})`;
      }
      case 'logic_compare': {
        const operator = { EQ: '=', NEQ: '≠', LT: '<', LTE: '≤', GT: '>', GTE: '≥' }[value(block, 'OP')] || '?';
        return `(${input('A')} ${operator} ${input('B')})`;
      }
      case 'logic_operation':
        return `(${input('A')} ${value(block, 'OP') === 'AND' ? 'and' : 'or'} ${input('B')})`;
      case 'logic_negate':
        return `not ${input('BOOL')}`;
      case 'math_single':
        return `${value(block, 'OP', 'operation').toLowerCase()}(${input('NUM')})`;
      case 'math_number_property': {
        const operand = input('NUMBER_TO_CHECK');
        const property = value(block, 'PROPERTY');
        const labels = {
          EVEN: 'is even', ODD: 'is odd', WHOLE: 'is whole',
          POSITIVE: 'is positive', NEGATIVE: 'is negative',
          DIVISIBLE_BY: `is divisible by ${input('DIVISOR')}`
        };
        return `${operand} ${labels[property] || 'has property'}`;
      }
      case 'procedures_callreturn':
        return `result of ${value(block, 'NAME', 'routine')}${procedureArguments(block, false)}`;
      default:
        return block.type.replace(/_/g, ' ');
    }
  }

  function procedureArguments(block, definition) {
    const argumentsList = Array.isArray(block.arguments_) ? block.arguments_ : [];
    if (!argumentsList.length) return '()';
    const values = argumentsList.map((argument, index) => {
      if (definition) return argument;
      return valueExpression(firstInInput(block, `ARG${index}`)) || argument;
    });
    return `(${values.join(', ')})`;
  }

  function conditionFor(block) {
    switch (block.type) {
      case 'knex_if_sensor_distance':
        return `distance(${value(block, 'PORT', '1')}) ${value(block, 'OPERATOR', '<')} ${value(block, 'THRESHOLD', '100')} mm`;
      case 'knex_if_sensor_color':
        return `color(${value(block, 'PORT', '1')}) ${value(block, 'OPERATOR', '==')} ${value(block, 'COLOR', 'red')}`;
      case 'knex_if_sensor_light': {
        const channel = { light: 'light 1', light2: 'light 2', lightdiff: 'light difference' }[value(block, 'CHANNEL', 'light')] || 'light 1';
        return `${channel}(${value(block, 'PORT', '1')}) ${value(block, 'OPERATOR', '>')} ${value(block, 'THRESHOLD', '50')}%`;
      }
      case 'knex_if_variable':
        return `${value(block, 'LEFT', 'value')} ${value(block, 'OPERATOR', '<')} ${value(block, 'RIGHT', '10')}`;
      case 'knex_if_boolean':
        return value(block, 'CONDITION', 'condition');
      default:
        return '';
    }
  }

  function actionFor(block) {
    switch (block.type) {
      case 'knex_motor_run':
        return {
          title: `Run motor ${value(block, 'MOTOR', 'A')} ${value(block, 'DIRECTION') === 'rev' ? 'reverse' : 'forward'}`,
          detail: `${value(block, 'SPEED', '40')}% power`,
          category: 'motor',
          icon: '⚙️'
        };
      case 'knex_motor_rotations':
        return {
          title: `Run motor ${value(block, 'MOTOR', 'A')} ${value(block, 'DIRECTION') === 'rev' ? 'reverse' : 'forward'}`,
          detail: `${value(block, 'ROTATIONS', '1')} rotations at ${value(block, 'SPEED', '40')}% power · native upload only`,
          category: 'motor',
          icon: '⚙️'
        };
      case 'knex_motor_pair':
        return {
          title: `Run motors ${value(block, 'MOTOR1', 'A')} and ${value(block, 'MOTOR2', 'D')}`,
          detail: `${value(block, 'DIRECTION1') === 'rev' ? 'reverse' : 'forward'} ${value(block, 'SPEED1', '80')}%, ${value(block, 'DIRECTION2') === 'rev' ? 'reverse' : 'forward'} ${value(block, 'SPEED2', '80')}%${value(block, 'ACTION') === 'rotations' ? ` · ${value(block, 'ROTATIONS', '1')} rotations, native upload only` : ''}`,
          category: 'motor',
          icon: '⚙️'
        };
      case 'knex_stop_motors':
        return {
          title: `Stop ${value(block, 'MOTOR', 'all') === 'all' ? 'all motors' : `motor ${value(block, 'MOTOR')}`}`,
          detail: 'Brake and disengage drive',
          category: 'motor',
          icon: '🛑'
        };
      case 'knex_drive_distance': {
        const dir = value(block, 'DIRECTION', 'forward');
        const dist = value(block, 'DISTANCE', '20');
        const unit = value(block, 'UNIT', 'cm');
        const spd = value(block, 'SPEED', '40');
        return {
          title: `Drive ${dir} ${dist} ${unit}`,
          detail: `${spd}% speed · calibrated kinematics`,
          category: 'motor',
          icon: '🚗'
        };
      }
      case 'knex_optical_tare': {
        const ch = value(block, 'CHANNEL', 'light');
        const port = value(block, 'PORT', '1');
        const varName = value(block, 'VAR', 'baseline');
        const led = value(block, 'LED', 'ON');
        return {
          title: `Tare ${ch}(${port}) → ${varName}`,
          detail: `100 ms ambient baseline · LED ${led}`,
          category: 'sensor',
          icon: '☀️'
        };
      }
      case 'knex_follow_line_diff': {
        const port = value(block, 'PORT', '1');
        const margin = value(block, 'MARGIN', '15');
        const speed = value(block, 'SPEED', '40');
        const maxIter = value(block, 'MAX_ITERATIONS', '20');
        return {
          title: `Differential line follow (port ${port})`,
          detail: `lightdiff margin ${margin}% · speed ${speed}% · max ${maxIter}`,
          category: 'motor',
          icon: '🛤️'
        };
      }
      case 'knex_turn_degrees': {
        const dir = value(block, 'DIRECTION', 'right');
        const deg = value(block, 'DEGREES', '90');
        const spd = value(block, 'SPEED', '35');
        return {
          title: `Turn ${dir} ${deg}°`,
          detail: `${spd}% speed · differential spin`,
          category: 'motor',
          icon: '🔄'
        };
      }
      case 'knex_navigate_waypoint': {
        const x = value(block, 'X', '50');
        const y = value(block, 'Y', '30');
        const spd = value(block, 'SPEED', '40');
        return {
          title: `Navigate to (${x}, ${y}) cm`,
          detail: `${spd}% speed · closed-loop pursuit`,
          category: 'motor',
          icon: '🎯'
        };
      }
      case 'knex_variable_set':
        return {
          title: `Set ${value(block, 'NAME', 'variable')}`,
          detail: value(block, 'VALUE', '0'),
          category: 'variable',
          icon: '🔢'
        };
      case 'knex_array_decl':
        return {
          title: `Create array ${value(block, 'NAME', 'scores')}[${value(block, 'SIZE', '3')}]`,
          detail: `Allocate ${value(block, 'SIZE', '3')} scalar slots`,
          category: 'variable',
          icon: '📊'
        };
      case 'knex_array_set':
        return {
          title: `Set ${value(block, 'NAME', 'scores')}[${value(block, 'INDEX', '0')}]`,
          detail: value(block, 'VALUE', '0'),
          category: 'variable',
          icon: '🔢'
        };
      case 'variables_set':
        return {
          title: `Set ${fieldText(block, 'VAR', 'variable')}`,
          detail: valueExpression(firstInInput(block, 'VALUE')) || '0',
          category: 'variable',
          icon: '🔢'
        };
      case 'math_change':
        return {
          title: `Change ${fieldText(block, 'VAR', 'variable')}`,
          detail: `by ${valueExpression(firstInInput(block, 'DELTA')) || '1'}`,
          category: 'variable',
          icon: '🔢'
        };
      case 'knex_procedure_call':
        return {
          title: `Call procedure ${value(block, 'NAME', 'routine')}`,
          detail: `Repeat ${value(block, 'TIMES', '1')} time(s) · see procedure chart`,
          category: 'procedure',
          icon: '📦'
        };
      case 'procedures_callnoreturn':
        return {
          title: `Call procedure ${value(block, 'NAME', 'routine')}${procedureArguments(block, false)}`,
          detail: 'Subroutine invocation · see procedure chart',
          category: 'procedure',
          icon: '📦'
        };
      case 'controls_flow_statements': {
        const isBreak = value(block, 'FLOW') === 'BREAK';
        return {
          title: isBreak ? 'Break out of loop' : 'Continue next iteration',
          detail: isBreak ? 'Exit enclosing loop immediately' : 'Jump to next loop iteration',
          category: 'flow',
          icon: isBreak ? '🛑' : '⏩',
          badge: isBreak ? 'BREAK' : 'CONTINUE'
        };
      }
      case 'knex_sensor_led':
        return {
          title: `Set colour sensor LED on port ${value(block, 'PORT', '1')}`,
          detail: value(block, 'STATE', 'OFF'),
          category: 'hardware',
          icon: '💡'
        };
      case 'knex_output_value':
        return {
          title: `Set LED output ${Number(value(block, 'OUTPUT', '0')) + 1}`,
          detail: value(block, 'VALUE', 'off'),
          category: 'hardware',
          icon: '💡'
        };
      case 'knex_beacon':
        return {
          title: 'Set robot beacon',
          detail: value(block, 'VALUE', value(block, 'COLOR', 'green')),
          category: 'hardware',
          icon: '🚨'
        };
      case 'knex_sensor_gain':
        return {
          title: `Set colour sensor gain on port ${value(block, 'PORT', '1')}`,
          detail: `S${value(block, 'GAIN', '0')}`,
          category: 'hardware',
          icon: '🎚️'
        };
      case 'knex_display_text':
        return {
          title: `Display on LCD line ${Number(value(block, 'LINE', '0')) + 1}`,
          detail: value(block, 'TEXT', 'Hello'),
          category: 'display',
          icon: '📝'
        };
      case 'knex_display_clear':
        return {
          title: 'Clear controller LCD',
          detail: 'Erase screen buffer',
          category: 'display',
          icon: '🧹'
        };
      case 'knex_display_image':
        return {
          title: `Display LCD image frame #${value(block, 'IMAGE', '0')}`,
          detail: '128×64 monochrome bitmap graphic',
          category: 'display',
          icon: '🖼️'
        };
      case 'knex_play_sound': {
        const action = { '0': 'once', '1': 'once and wait', '2': 'loop' }[value(block, 'ACTION', '0')] || 'once';
        return {
          title: `Play sound ID #${value(block, 'SOUND_ID', '0')}`,
          detail: `${action} at ${value(block, 'VOLUME', '50')}% volume · ISD2130 audio`,
          category: 'sound',
          icon: '🔊'
        };
      }
      case 'knex_sound_output': {
        const action = { '0': 'play once', '1': 'play once & wait', '2': 'repeat', '3': 'stop sound' }[value(block, 'ACTION', '0')] || 'play once';
        return {
          title: `Sound output #${value(block, 'SOUND_INDEX', '0')}`,
          detail: `${action} at ${value(block, 'VOLUME', '100')}% volume`,
          category: 'sound',
          icon: '🔊'
        };
      }
      case 'knex_audio_cue': {
        const cue = value(block, 'CUE', 'ready');
        const wait = value(block, 'WAIT', 'TRUE') === 'TRUE' ? 'wait' : 'nowait';
        return {
          title: `Audio Cue: ${cue}`,
          detail: `${wait} at ${value(block, 'VOLUME', '100')}% volume`,
          category: 'sound',
          icon: '🎵'
        };
      }
      case 'knex_voice_say': {
        const prompt = value(block, 'PROMPT', 'ready');
        const wait = value(block, 'WAIT', 'TRUE') === 'TRUE' ? 'wait' : 'nowait';
        return {
          title: `Voice: "${prompt}"`,
          detail: `${wait} at ${value(block, 'VOLUME', '100')}% volume`,
          category: 'sound',
          icon: '🗣️'
        };
      }
      case 'knex_play_synth': {
        const effectLabels = {
          lion_roar: '🦁 Lion Roar',
          retro_jump: '🦘 Retro Jump',
          laser_blast: '⚡ Laser Blast',
          coin_pickup: '🪙 Coin Pickup',
          power_up: '✨ Power Up',
          siren_alert: '🚨 Siren Alert',
          game_over: '💀 Game Over',
          robot_chatter: '🤖 Robot Chatter'
        };
        const effect = value(block, 'EFFECT', 'lion_roar');
        return {
          title: `Synth SFX: ${effectLabels[effect] || effect}`,
          detail: 'Synthesized procedural audio waveform',
          category: 'sound',
          icon: '🎛️'
        };
      }
      case 'knex_synth_custom': {
        const wave = value(block, 'WAVEFORM', 'square');
        const startF = value(block, 'START_FREQ', '150');
        const endF = value(block, 'END_FREQ', '600');
        const dur = value(block, 'DURATION', '0.25');
        return {
          title: `Custom Synth: ${wave} wave`,
          detail: `${startF} Hz → ${endF} Hz sweep (${dur} s)`,
          category: 'sound',
          icon: '🎛️'
        };
      }
      case 'knex_play_note': {
        const note = value(block, 'NOTE', 'C4');
        const dur = value(block, 'DURATION', '0.5');
        return {
          title: `Play Note: ${note}`,
          detail: `${dur} s tone duration · pitch synthesis`,
          category: 'sound',
          icon: '🎵'
        };
      }
      case 'knex_tone': {
        const freq = value(block, 'FREQ', '440');
        const dur = value(block, 'DURATION', '0.5');
        return {
          title: `Play Tone: ${freq} Hz`,
          detail: `${dur} s tone duration · pure frequency`,
          category: 'sound',
          icon: '📯'
        };
      }
      case 'knex_play_melody': {
        const melodyLabels = {
          lion_fanfare: '🦁 Lion Fanfare',
          victory_jingle: '🏆 Victory Jingle',
          mystery_arpeggio: '🔮 Mystery Arpeggio',
          speed_run: '⚡ Speed Run',
          march: '🥁 Robot March'
        };
        const mel = value(block, 'MELODY', 'lion_fanfare');
        return {
          title: `Melody: ${melodyLabels[mel] || mel}`,
          detail: 'Sequenced melody musical playback',
          category: 'sound',
          icon: '🎼'
        };
      }
      case 'knex_stop_sound':
        return {
          title: 'Stop sound playback',
          detail: 'Immediately silence active audio',
          category: 'sound',
          icon: '🔇'
        };
      case 'knex_stop_thread':
        return {
          title: 'Stop current thread',
          detail: 'Terminates this concurrent execution path',
          category: 'thread',
          icon: '🛑',
          badge: 'STOP THREAD'
        };
      case 'knex_stop_all_threads':
        return {
          title: 'Stop all threads',
          detail: 'Emergency halt of all concurrent tasks',
          category: 'thread',
          icon: '⛔',
          badge: 'HALT ALL'
        };
      case 'knex_loop_break':
        return {
          title: 'Break out of loop',
          detail: 'Exit enclosing loop immediately',
          category: 'flow',
          icon: '🛑',
          badge: 'BREAK'
        };
      case 'knex_loop_continue':
        return {
          title: 'Continue next iteration',
          detail: 'Jump to loop evaluation',
          category: 'flow',
          icon: '⏩',
          badge: 'CONTINUE'
        };
      case 'knex_drivetrain_config': {
        const left = value(block, 'LEFT', value(block, 'LEFT_MOTOR', 'A'));
        const right = value(block, 'RIGHT', value(block, 'RIGHT_MOTOR', 'B'));
        const wheel = value(block, 'WHEEL_DIAMETER', value(block, 'WHEEL_MM', '54'));
        const track = value(block, 'TRACK_WIDTH', value(block, 'TRACK_MM', '135'));
        return {
          title: `Configure Drivetrain (${left}/${right})`,
          detail: `Wheel ${wheel} mm, Track ${track} mm`,
          category: 'motor',
          icon: '⚙️',
          badge: 'DRIVETRAIN'
        };
      }
      case 'knex_procedure_return':
        return {
          title: 'Return from procedure',
          detail: 'Exit current procedure early',
          category: 'flow',
          icon: '↩️',
          badge: 'RETURN'
        };
      case 'knex_thread_join': {
        const name = value(block, 'NAME', 'beacon');
        return {
          title: `Wait for thread ${name}`,
          detail: 'Synchronize with background thread completion',
          category: 'thread',
          icon: '⏳',
          badge: 'JOIN'
        };
      }
      case 'knex_image_bank': {
        const preset = value(block, 'PRESET', 'robot_eyes');
        return {
          title: `Load LCD bank: ${preset}`,
          detail: 'Load procedural sprite/animation bank into LCD memory',
          category: 'display',
          icon: '🖼️'
        };
      }
      case 'knex_wait_until': {
        const cond = value(block, 'CONDITION', 'button(1) == 1');
        return {
          title: `Wait until ${cond}`,
          detail: 'Block until sensor or variable condition is true',
          category: 'flow',
          icon: '⏳',
          badge: 'WAIT UNTIL'
        };
      }
      default:
        return null;
    }
  }

  function loopBadgeFor(block) {
    switch (block.type) {
      case 'knex_repeat': return 'REPEAT';
      case 'knex_while': return 'WHILE';
      case 'knex_loop_forever': return 'INFINITE';
      case 'controls_repeat':
      case 'controls_repeat_ext': return 'REPEAT';
      case 'controls_whileUntil': return value(block, 'MODE') === 'UNTIL' ? 'UNTIL' : 'WHILE';
      case 'controls_for': return 'FOR';
      case 'controls_forEach': return 'FOR EACH';
      default: return 'LOOP';
    }
  }

  function loopDescription(block) {
    switch (block.type) {
      case 'knex_repeat':
        return `Repeat ${value(block, 'TIMES', '3')} times`;
      case 'knex_while':
        return `While ${value(block, 'CONDITION', 'condition')} · max ${value(block, 'MAX_ITERATIONS', '10')} iterations`;
      case 'knex_loop_forever':
        return 'Loop continuously (forever)';
      case 'controls_repeat':
        return `Repeat ${value(block, 'TIMES', '10')} times`;
      case 'controls_repeat_ext':
        return `Repeat ${valueExpression(firstInInput(block, 'TIMES')) || 'count'} times`;
      case 'controls_whileUntil':
        return `${value(block, 'MODE') === 'UNTIL' ? 'Until' : 'While'} ${valueExpression(firstInInput(block, 'BOOL')) || 'condition'}`;
      case 'controls_for':
        return `For ${fieldText(block, 'VAR', 'item')} from ${valueExpression(firstInInput(block, 'FROM')) || 'start'} to ${valueExpression(firstInInput(block, 'TO')) || 'end'} by ${valueExpression(firstInInput(block, 'BY')) || '1'}`;
      case 'controls_forEach':
        return `For each ${fieldText(block, 'VAR', 'item')} in ${valueExpression(firstInInput(block, 'LIST')) || 'list'}`;
      default:
        return 'Loop';
    }
  }

  function loopDetailFor(block) {
    switch (block.type) {
      case 'knex_repeat':
        return `Iteration counter: 1 to ${value(block, 'TIMES', '3')}`;
      case 'knex_while':
        return `Guard condition rechecked each cycle · safety cap ${value(block, 'MAX_ITERATIONS', '10')} iterations`;
      case 'knex_loop_forever':
        return 'Continuous background cycle · exits only on thread termination';
      case 'controls_repeat':
        return `Iteration counter: 1 to ${value(block, 'TIMES', '10')}`;
      case 'controls_repeat_ext':
        return `Bound evaluated from expression · loop until count exhausted`;
      case 'controls_whileUntil':
        return value(block, 'MODE') === 'UNTIL' ? 'Repeats until condition evaluates to true' : 'Repeats while condition remains true';
      case 'controls_for':
        return 'Index variable updates on each iteration';
      case 'controls_forEach':
        return 'Traverses collection elements';
      default:
        return 'Cyclic sequence execution';
    }
  }

  function loopEnterCondition(block) {
    switch (block.type) {
      case 'knex_repeat':
        return `[ count ≤ ${value(block, 'TIMES', '3')} ]`;
      case 'knex_while':
        return `[ ${value(block, 'CONDITION', 'condition')} is TRUE ]`;
      case 'knex_loop_forever':
        return '[ continuous loop cycle ]';
      case 'controls_repeat':
        return `[ count ≤ ${value(block, 'TIMES', '10')} ]`;
      case 'controls_repeat_ext':
        return '[ count remaining ]';
      case 'controls_whileUntil':
        return `[ ${value(block, 'MODE') === 'UNTIL' ? 'condition FALSE' : 'condition TRUE'} ]`;
      case 'controls_for':
        return '[ within range ]';
      case 'controls_forEach':
        return '[ item available ]';
      default:
        return '[ enter iteration ]';
    }
  }

  function loopBackText(block) {
    switch (block.type) {
      case 'knex_repeat':
      case 'controls_repeat':
      case 'controls_repeat_ext':
        return 'increment counter & verify count';
      case 'knex_while':
        return 're-check condition & iteration limit';
      case 'knex_loop_forever':
        return 'repeats endlessly';
      case 'controls_whileUntil':
        return 're-check boolean condition';
      case 'controls_for':
        return 'advance index variable by step';
      default:
        return 'loop cycle re-evaluation';
    }
  }

  function loopExitCondition(block) {
    switch (block.type) {
      case 'knex_repeat':
        return `[ count > ${value(block, 'TIMES', '3')} — exit loop ]`;
      case 'knex_while':
        return `[ ${value(block, 'CONDITION', 'condition')} is FALSE or iteration limit reached — exit loop ]`;
      case 'knex_loop_forever':
        return '[ loop continuous — exits only on thread termination ]';
      case 'controls_repeat':
        return `[ count > ${value(block, 'TIMES', '10')} — exit loop ]`;
      case 'controls_whileUntil':
        return `[ ${value(block, 'MODE') === 'UNTIL' ? 'condition TRUE' : 'condition FALSE'} — exit loop ]`;
      default:
        return '[ loop complete — exit loop ]';
    }
  }

  function decisionPathsFor(block) {
    if (block.type === 'knex_switch_case') {
      const expr = value(block, 'EXPRESSION', value(block, 'VARIABLE', 'state'));
      const case1 = value(block, 'CASE1', '1');
      const case2 = value(block, 'CASE2', '2');
      return [
        { label: `Case ${case1}`, condition: `${expr} == ${case1}`, firstBlock: firstInInput(block, 'DO1') },
        { label: `Case ${case2}`, condition: `${expr} == ${case2}`, firstBlock: firstInInput(block, 'DO2') },
        { label: 'Default', condition: '', firstBlock: firstInInput(block, 'DEFAULT') }
      ];
    }
    if (block.type !== 'controls_if') {
      return [
        { label: 'True', condition: conditionFor(block), firstBlock: firstInInput(block, 'DO') },
        { label: 'False', condition: '', firstBlock: firstInInput(block, 'ELSE') }
      ];
    }

    const inputList = Array.isArray(block.inputList) ? block.inputList : [];
    const conditionInputs = inputList
      .map(input => input.name)
      .filter(name => /^IF\d+$/.test(name));
    const paths = conditionInputs.map((inputName, index) => {
      const condition = valueExpression(firstInInput(block, inputName)) || 'condition';
      return {
        label: `${index === 0 ? 'If' : 'Else if'} ${condition}`,
        condition,
        firstBlock: firstInInput(block, `DO${index}`)
      };
    });
    if (inputList.some(input => input.name === 'ELSE')) {
      paths.push({ label: 'Else', condition: '', firstBlock: firstInInput(block, 'ELSE') });
    } else {
      paths.push({ label: 'No matching condition', condition: '', firstBlock: null });
    }
    return paths;
  }

  function buildSequence(firstBlock, state, chartTitle) {
    let block = firstBlock;
    let pendingWaits = [];
    let stoppedAtUnsupported = false;
    const items = [];
    const waitGuard = () => `after ${pendingWaits.map(seconds => `wait ${seconds} s`).join(', then ')}`;

    while (block) {
      if (block.type === 'knex_wait') {
        pendingWaits.push(value(block, 'SECONDS', '1'));
      } else if (['knex_if_sensor_distance', 'knex_if_sensor_color', 'knex_if_sensor_light', 'knex_if_variable', 'knex_if_boolean', 'controls_if', 'knex_switch_case'].includes(block.type)) {
        items.push({
          type: 'transition',
          label: pendingWaits.length ? waitGuard() : 'next in sequence'
        });
        pendingWaits = [];

        const paths = decisionPathsFor(block);
        const condition = paths.map(path => path.condition).filter(Boolean).join(' · ');
        const stepPrefix = state.stepPrefix || 'S';
        const decisionStep = `${stepPrefix === 'S' ? 'D' : `${stepPrefix}-D`}${++state.step}`;

        const branchItems = paths.map(path => {
          const branchSeq = path.firstBlock ? buildSequence(path.firstBlock, state, chartTitle) : { items: [], stoppedAtUnsupported: false, trailingWait: '' };
          return {
            label: path.label,
            items: branchSeq.items,
            trailingWait: branchSeq.trailingWait,
            stoppedAtUnsupported: branchSeq.stoppedAtUnsupported
          };
        });

        items.push({
          type: 'decision',
          stepId: decisionStep,
          condition: condition || 'Choose a connected condition.',
          branches: branchItems
        });
      } else if (['knex_repeat', 'knex_while', 'knex_loop_forever', 'controls_repeat', 'controls_repeat_ext', 'controls_whileUntil', 'controls_for', 'controls_forEach'].includes(block.type)) {
        items.push({
          type: 'transition',
          label: pendingWaits.length ? waitGuard() : 'next in sequence'
        });
        pendingWaits = [];

        const loopIndex = ++state.loopCount;
        const stepPrefix = state.stepPrefix || 'S';
        const loopId = (stepPrefix === 'S' ? 'L' : `${stepPrefix}-L`) + loopIndex;

        const loopBody = firstInInput(block, 'DO');
        const bodySeq = loopBody ? buildSequence(loopBody, state, chartTitle) : { items: [], stoppedAtUnsupported: false, trailingWait: '' };

        items.push({
          type: 'loop',
          loopId,
          title: loopDescription(block),
          detail: loopDetailFor(block),
          badge: loopBadgeFor(block),
          enterCondition: loopEnterCondition(block),
          bodyItems: bodySeq.items,
          bodyTrailingWait: bodySeq.trailingWait,
          bodyStoppedAtUnsupported: bodySeq.stoppedAtUnsupported,
          loopbackText: loopBackText(block),
          exitCondition: loopExitCondition(block)
        });
      } else {
        const action = actionFor(block);
        if (!action) {
          state.notes.push(`Preview of ${chartTitle} stops at "${block.type}"; this block and following blocks in that chart are omitted.`);
          stoppedAtUnsupported = true;
          break;
        }
        items.push({
          type: 'transition',
          label: pendingWaits.length ? waitGuard() : 'next in sequence'
        });
        pendingWaits = [];
        const stepPrefix = state.stepPrefix || 'S';
        const stepId = `${stepPrefix}${++state.step}`;
        items.push({
          type: 'step',
          id: stepId,
          blockId: block.id || '',
          title: action.title,
          detail: action.detail,
          category: action.category,
          icon: action.icon,
          badge: action.badge
        });
      }
      block = block.getNextBlock ? block.getNextBlock() : null;
    }

    return {
      items,
      stoppedAtUnsupported,
      trailingWait: pendingWaits.length ? waitGuard() : ''
    };
  }

  function buildSfcModel(topBlocks) {
    const blocks = Array.isArray(topBlocks) ? topBlocks : [];
    const start = blocks.find(b => b.type === 'knex_start');
    const threads = blocks.filter(b => b.type === 'knex_thread_def');
    const procedureTypes = ['knex_procedure_def', 'procedures_defnoreturn', 'procedures_defreturn'];
    const procedures = blocks.filter(b => procedureTypes.includes(b.type));
    const detachedValues = blocks.filter(b => b.outputConnection);
    const notes = [];
    const charts = [];

    // 1. Main Program & Threads
    if (start && threads.length > 0) {
      const state = { step: 0, loopCount: 0, notes };
      const mainState = { step: 0, stepPrefix: 'M', loopCount: 0, notes };
      const mainSeq = buildSequence(firstInInput(start, 'DO'), mainState, 'Main Sequence');

      const threadColumns = threads.map((thread, tIdx) => {
        const threadName = value(thread, 'NAME', `thread_${tIdx + 1}`);
        const tState = { step: 0, stepPrefix: `T${tIdx + 1}`, loopCount: 0, notes };
        const tSeq = buildSequence(firstInInput(thread, 'DO'), tState, `Thread: ${threadName}`);
        return {
          name: threadName,
          items: tSeq.items,
          trailingWait: tSeq.trailingWait,
          stoppedAtUnsupported: tSeq.stoppedAtUnsupported
        };
      });

      charts.push({
        type: 'concurrent_system',
        title: '⚡ Concurrent System Execution (IEC 61131-3 AND-Divergence)',
        initialStep: { id: 'S0', title: 'System & Program Initialized', detail: 'All threads start simultaneously', category: 'thread', icon: '⚡' },
        initialTransition: 'start triggered',
        threadCount: threads.length,
        mainThread: {
          title: '🧵 Main Sequence (when program starts)',
          items: mainSeq.items,
          trailingWait: mainSeq.trailingWait,
          stoppedAtUnsupported: mainSeq.stoppedAtUnsupported
        },
        backgroundThreads: threadColumns
      });
    } else if (start) {
      const state = { step: 0, stepPrefix: 'S', loopCount: 0, notes };
      const seq = buildSequence(firstInInput(start, 'DO'), state, 'Program');
      charts.push({
        type: 'standard',
        title: 'Program',
        initialStep: { id: 'S0', title: 'Program start', detail: '' },
        items: seq.items,
        trailingWait: seq.trailingWait,
        stoppedAtUnsupported: seq.stoppedAtUnsupported
      });
    } else if (threads.length > 0) {
      notes.push('No "when program starts" block; only background thread(s) defined.');
      threads.forEach((thread, tIdx) => {
        const threadName = value(thread, 'NAME', `thread_${tIdx + 1}`);
        const tState = { step: 0, stepPrefix: `T${tIdx + 1}`, loopCount: 0, notes };
        const tSeq = buildSequence(firstInInput(thread, 'DO'), tState, `Thread: ${threadName}`);
        charts.push({
          type: 'thread',
          title: `Thread: ${threadName}`,
          initialStep: { id: 'S0', title: 'Thread entry', detail: '' },
          items: tSeq.items,
          trailingWait: tSeq.trailingWait,
          stoppedAtUnsupported: tSeq.stoppedAtUnsupported
        });
      });
    } else {
      notes.push('No "when program starts" block is available to preview.');
    }

    // 2. Procedures
    procedures.forEach(procedure => {
      const name = value(procedure, 'NAME', 'routine');
      const args = procedureArguments(procedure, true);
      const isReturn = procedure.type === 'procedures_defreturn';
      const returnValue = isReturn ? valueExpression(firstInInput(procedure, 'RETURN')) : '';
      const pState = { step: 0, stepPrefix: 'P', loopCount: 0, notes };
      const bodyBlock = firstInInput(procedure, procedure.type === 'knex_procedure_def' ? 'DO' : 'STACK');
      const pSeq = buildSequence(bodyBlock, pState, `Procedure: ${name}`);

      charts.push({
        type: 'procedure',
        title: `Procedure: ${name}${args}`,
        initialStep: { id: 'S0', title: 'Procedure entry', detail: '' },
        items: pSeq.items,
        returnValue,
        returnStepId: returnValue ? `P${++pState.step}` : '',
        trailingWait: pSeq.trailingWait,
        stoppedAtUnsupported: pSeq.stoppedAtUnsupported
      });
    });

    // 3. Detached Value Expressions
    const detachedList = detachedValues.map((b, idx) => ({
      index: idx + 1,
      expression: valueExpression(b)
    }));

    const statusText = notes.length
      ? `Read-only structured preview. ${notes.join(' ')}`
      : 'Read-only structured preview. IEC 61131-3 concurrent threads, decision branches, loops with feedback paths, and procedure charts are rendered with category telemetry.';

    return {
      charts,
      detachedValues: detachedList,
      notes,
      statusText
    };
  }

  return {
    buildSfcModel,
    valueExpression,
    actionFor,
    conditionFor,
    loopDescription
  };
});

