/**
 * K'NEX Flow - Text-to-XML Compiler & Blockly Decompiler Module
 * Lowers KinexBasic AST nodes into Blockly workspace XML,
 * and decompiles Blockly workspace XML trees back into KinexBasic text.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./text-lexer'], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./text-lexer'));
  } else {
    root.KnexTextXmlCompiler = factory(root.KnexTextLexer);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexTextLexer) {

  function xmlEscape(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
    })[character]);
  }

  function escapeQuotedText(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function blockXml(node, next = '') {
    let fields = '';
    let statement = '';
    switch (node.type) {
      case 'motor':
        fields = `<field name="MOTOR">${node.motor}</field><field name="DIRECTION">${node.direction}</field><field name="SPEED">${xmlEscape(node.speedExpression || node.speed)}</field>`;
        break;
      case 'rotations':
        fields = `<field name="MOTOR">${node.motor}</field><field name="DIRECTION">${node.direction}</field><field name="ROTATIONS">${xmlEscape(node.rotationsExpression || node.rotations)}</field><field name="SPEED">${xmlEscape(node.speedExpression || node.speed)}</field>`;
        break;
      case 'motor-pair':
        fields = node.motors.map((motor, index) =>
          `<field name="MOTOR${index + 1}">${motor.motor}</field><field name="DIRECTION${index + 1}">${motor.direction}</field><field name="SPEED${index + 1}">${xmlEscape(motor.speedExpression || motor.speed)}</field>`
        ).join('') + `<field name="ACTION">${node.action}</field>` +
          (node.action === 'rotations' ? `<field name="ROTATIONS">${xmlEscape(node.rotationsExpression || node.rotations)}</field>` : '');
        break;
      case 'wait':
        fields = `<field name="SECONDS">${xmlEscape(node.secondsExpression || node.seconds)}</field>`;
        break;
      case 'variable-set':
        fields = `<field name="NAME">${xmlEscape(node.name)}</field><field name="VALUE">${xmlEscape(node.expression)}</field>`;
        break;
      case 'procedure-call':
        fields = `<field name="NAME">${xmlEscape(node.name)}</field><field name="TIMES">${node.times}</field>`;
        break;
      case 'procedure-return':
        fields = '';
        break;
      case 'drivetrain-config':
        fields = `<field name="LEFT">${xmlEscape(node.left)}</field><field name="RIGHT">${xmlEscape(node.right)}</field><field name="WHEEL_DIAMETER">${node.wheelDiameter}</field><field name="TRACK_WIDTH">${node.trackWidth}</field>`;
        break;
      case 'stop':
        fields = `<field name="MOTOR">${node.motor || 'all'}</field>`;
        break;
      case 'output':
        fields = `<field name="OUTPUT">${node.output}</field><field name="VALUE">${xmlEscape(node.value)}</field>`;
        break;
      case 'beacon':
        fields = `<field name="VALUE">${xmlEscape(node.value)}</field>`;
        break;
      case 'sensor-led':
        fields = `<field name="PORT">${node.port}</field><field name="STATE">${node.state}</field>`;
        break;
      case 'optical-tare':
        fields = `<field name="PORT">${node.port}</field><field name="CHANNEL">${xmlEscape(node.channel)}</field><field name="VAR">${xmlEscape(node.varName)}</field><field name="LED">${node.led}</field>`;
        break;
      case 'follow-line-diff':
        fields = `<field name="PORT">${node.port}</field><field name="MARGIN">${node.margin}</field><field name="SPEED">${node.speed}</field><field name="TURN_SPEED">${node.turnSpeed}</field><field name="MAX_ITERATIONS">${node.maxIterations}</field>`;
        break;
      case 'sensor-gain':
        fields = `<field name="PORT">${node.port}</field><field name="GAIN">${node.gain}</field>`;
        break;
      case 'display-text':
        fields = `<field name="LINE">${node.line}</field><field name="TEXT">${xmlEscape(node.text)}</field>`;
        break;
      case 'display-clear':
        break;
      case 'display-image':
        fields = `<field name="IMAGE_INDEX">${node.imageIndex}</field>`;
        break;
      case 'image-bank':
        fields = `<field name="PRESET">${node.preset}</field>`;
        break;
      case 'drive-distance':
        fields = `<field name="DIRECTION">${node.direction}</field><field name="DISTANCE">${node.distanceExpression || node.distance}</field><field name="UNIT">${node.unit}</field><field name="SPEED">${node.speedExpression || node.speed}</field>`;
        break;
      case 'turn-degrees':
        fields = `<field name="DIRECTION">${node.direction}</field><field name="DEGREES">${node.degreesExpression || node.degrees}</field><field name="SPEED">${node.speedExpression || node.speed}</field>`;
        break;
      case 'navigate-waypoint':
        fields = `<field name="X">${node.xExpression || node.x}</field><field name="Y">${node.yExpression || node.y}</field><field name="SPEED">${node.speedExpression || node.speed}</field>`;
        break;
      case 'play-note': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="NOTE">${node.note}</field><field name="DURATION">${node.duration}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'play-synth': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="EFFECT">${node.effect}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'synth-custom': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="WAVEFORM">${xmlEscape(node.waveform || 'square')}</field><field name="START_FREQ">${node.startFreq}</field><field name="END_FREQ">${node.endFreq}</field><field name="DURATION">${node.duration}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'tone': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="FREQ">${node.frequency}</field><field name="DURATION">${node.duration}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'play-melody': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="MELODY">${xmlEscape(node.melody)}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'audio-cue': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="CUE">${xmlEscape(node.cue)}</field><field name="WAIT">${node.wait ? 'TRUE' : 'FALSE'}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'voice-say': {
        const vol = node.volume !== undefined ? node.volume : 100;
        fields = `<field name="PROMPT">${xmlEscape(node.prompt)}</field><field name="WAIT">${node.wait ? 'TRUE' : 'FALSE'}</field><field name="VOLUME">${vol}</field>`;
        break;
      }
      case 'sound-output':
        fields = `<field name="SOUND_INDEX">${node.soundId}</field><field name="ACTION">${node.action}</field><field name="VOLUME">${node.volume}</field>`;
        break;
      case 'sound-stop':
        fields = `<field name="SOUND_INDEX">0</field><field name="ACTION">3</field><field name="VOLUME">0</field>`;
        break;
      case 'thread-join':
        fields = `<field name="NAME">${xmlEscape(node.name || 'thread_1')}</field>`;
        break;
      case 'stop-thread':
        break;
      case 'stop-all-threads':
        break;
      case 'loop-forever':
        statement = `<statement name="DO">${chainXml(node.body)}</statement>`;
        break;
      case 'loop-break':
        break;
      case 'loop-continue':
        break;
      case 'repeat':
        fields = `<field name="TIMES">${node.times}</field>`;
        statement = `<statement name="DO">${chainXml(node.body)}</statement>`;
        break;
      case 'runtime-while':
        fields = `<field name="CONDITION">${xmlEscape(node.source)}</field><field name="MAX_ITERATIONS">${node.maxIterations}</field>`;
        statement = `<statement name="DO">${chainXml(node.body)}</statement>`;
        break;
      case 'runtime-if-distance':
        fields = `<field name="PORT">${node.port}</field><field name="OPERATOR">${xmlEscape(node.operator)}</field><field name="THRESHOLD">${xmlEscape(node.thresholdExpression || node.threshold)}</field>`;
        statement = `<statement name="DO">${chainXml(node.thenBody)}</statement>`;
        if (node.elseBody && node.elseBody.length) statement += `<statement name="ELSE">${chainXml(node.elseBody)}</statement>`;
        break;
      case 'runtime-if-color':
        fields = `<field name="PORT">${node.port}</field><field name="OPERATOR">${xmlEscape(node.operator)}</field><field name="COLOR">${xmlEscape(node.color)}</field>`;
        statement = `<statement name="DO">${chainXml(node.thenBody)}</statement>`;
        if (node.elseBody && node.elseBody.length) statement += `<statement name="ELSE">${chainXml(node.elseBody)}</statement>`;
        break;
      case 'runtime-if-light':
        fields = `<field name="CHANNEL">${xmlEscape(node.channel)}</field><field name="PORT">${node.port}</field><field name="OPERATOR">${xmlEscape(node.operator)}</field><field name="THRESHOLD">${xmlEscape(node.thresholdExpression || node.threshold)}</field>`;
        statement = `<statement name="DO">${chainXml(node.thenBody)}</statement>`;
        if (node.elseBody && node.elseBody.length) statement += `<statement name="ELSE">${chainXml(node.elseBody)}</statement>`;
        break;
      case 'runtime-if-variable':
        fields = `<field name="LEFT">${xmlEscape(node.leftExpression)}</field><field name="OPERATOR">${xmlEscape(node.operator)}</field><field name="RIGHT">${xmlEscape(node.rightExpression)}</field>`;
        statement = `<statement name="DO">${chainXml(node.thenBody)}</statement>`;
        if (node.elseBody && node.elseBody.length) statement += `<statement name="ELSE">${chainXml(node.elseBody)}</statement>`;
        break;
      case 'runtime-if-boolean':
        fields = `<field name="CONDITION">${xmlEscape(node.source)}</field>`;
        statement = `<statement name="DO">${chainXml(node.thenBody)}</statement>`;
        if (node.elseBody && node.elseBody.length) statement += `<statement name="ELSE">${chainXml(node.elseBody)}</statement>`;
        break;
      default:
        throw new TypeError(`Unsupported text command type: ${node.type}`);
    }
    const type = ({
      motor: 'knex_motor_run',
      rotations: 'knex_motor_rotations',
      'motor-pair': 'knex_motor_pair',
      wait: 'knex_wait',
      'variable-set': 'knex_variable_set',
      'procedure-call': 'knex_procedure_call',
      'procedure-return': 'knex_procedure_return',
      stop: 'knex_stop_motors',
      output: 'knex_output_value',
      beacon: 'knex_beacon',
      'sensor-led': 'knex_sensor_led',
      'optical-tare': 'knex_optical_tare',
      'follow-line-diff': 'knex_follow_line_diff',
      'sensor-gain': 'knex_sensor_gain',
      'display-text': 'knex_display_text',
      'display-clear': 'knex_display_clear',
      'display-image': 'knex_display_image',
      'image-bank': 'knex_image_bank',
      'drivetrain-config': 'knex_drivetrain_config',
      'drive-distance': 'knex_drive_distance',
      'turn-degrees': 'knex_turn_degrees',
      'navigate-waypoint': 'knex_navigate_waypoint',
      'play-note': 'knex_play_note',
      'play-synth': 'knex_play_synth',
      'synth-custom': 'knex_synth_custom',
      tone: 'knex_tone',
      'play-melody': 'knex_play_melody',
      'audio-cue': 'knex_audio_cue',
      'voice-say': 'knex_voice_say',
      'sound-output': 'knex_sound_output',
      'sound-stop': 'knex_sound_output',
      'thread-join': 'knex_thread_join',
      'stop-thread': 'knex_stop_thread',
      'stop-all-threads': 'knex_stop_all_threads',
      'loop-forever': 'knex_loop_forever',
      'loop-break': 'knex_loop_break',
      'loop-continue': 'knex_loop_continue',
      repeat: 'knex_repeat',
      'runtime-while': 'knex_while',
      'runtime-if-distance': 'knex_if_sensor_distance',
      'runtime-if-color': 'knex_if_sensor_color',
      'runtime-if-light': 'knex_if_sensor_light',
      'runtime-if-variable': 'knex_if_variable',
      'runtime-if-boolean': 'knex_if_boolean'
    })[node.type];
    return `<block type="${type}">${fields}${statement}${next}</block>`;
  }

  function chainXml(nodes) {
    if (!nodes || !nodes.length) return '';
    const next = nodes.length > 1 ? `<next>${chainXml(nodes.slice(1))}</next>` : '';
    return blockXml(nodes[0], next);
  }

  function toBlocklyXml(program) {
    if (!Array.isArray(program)) throw new TypeError('Parsed program must be an array.');
    if (program.length === 0) {
      return '<xml xmlns="https://developers.google.com/blockly/xml"></xml>';
    }
    const procedures = program.filter(node => node.type === 'procedure-definition');
    const threads = program.filter(node => node.type === 'thread-definition');
    const commands = program.filter(node => node.type !== 'procedure-definition' && node.type !== 'thread-definition');
    const threadXml = threads.map((thread, index) =>
      `<block type="knex_thread_def" x="650" y="${30 + index * 180}"><field name="NAME">${xmlEscape(thread.name)}</field><statement name="DO">${chainXml(thread.body)}</statement></block>`
    ).join('');
    const procedureXml = procedures.map((procedure, index) =>
      `<block type="knex_procedure_def" x="350" y="${30 + index * 180}"><field name="NAME">${xmlEscape(procedure.name)}</field><statement name="DO">${chainXml(procedure.body)}</statement></block>`
    ).join('');
    return `<xml xmlns="https://developers.google.com/blockly/xml"><block type="knex_start" x="30" y="30"><statement name="DO">${chainXml(commands)}</statement></block>${threadXml}${procedureXml}</xml>`;
  }

  function compileToXml(source, parseFn) {
    if (typeof parseFn !== 'function') {
      if (typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.parse === 'function') {
        parseFn = KnexTextProgramming.parse;
      } else {
        throw new Error('parseFn is required to compile source to XML');
      }
    }
    return toBlocklyXml(parseFn(source));
  }

  // =========================================================================
  // BLOCKLY-TO-TEXT DECOMPILER (Extracted from js/programming.js)
  // =========================================================================

  function field(element, name, fallback = '') {
    if (!element) return fallback;
    const direct = Array.from(element.children).find(child =>
      child.tagName.toLowerCase() === 'field' && child.getAttribute('name') === name
    );
    if (direct) return direct.textContent;
    const descendants = element.getElementsByTagName('field');
    const match = Array.from(descendants).find(child => child.getAttribute('name') === name);
    return match ? match.textContent : fallback;
  }

  function childElements(element) {
    if (!element) return [];
    return element.children
      ? Array.from(element.children)
      : (element.childNodes ? Array.from(element.childNodes).filter(n => n.nodeType === 1) : []);
  }

  function firstValueBlock(element, name) {
    const val = childElements(element).find(child =>
      child.tagName.toLowerCase() === 'value' && child.getAttribute('name') === name
    );
    if (!val) return null;
    const kids = childElements(val);
    return kids.find(child => child.tagName.toLowerCase() === 'block')
      || kids.find(child => child.tagName.toLowerCase() === 'shadow')
      || null;
  }

  function firstStatementBlock(element, name) {
    const st = childElements(element).find(child =>
      child.tagName.toLowerCase() === 'statement' && child.getAttribute('name') === name
    );
    if (!st) return null;
    return childElements(st).find(child => child.tagName.toLowerCase() === 'block') || null;
  }

  const LOGIC_OP_MAP = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' };
  const ARITH_OP_MAP = { ADD: '+', MINUS: '-', MULTIPLY: '*', DIVIDE: '/' };

  function valueBlockToText(valBlock, asCondition = false) {
    if (!valBlock) return asCondition ? '1 == 0' : '0';
    const btype = valBlock.getAttribute('type');

    if (btype === 'logic_compare') {
      const op = LOGIC_OP_MAP[field(valBlock, 'OP', 'EQ')] || '==';
      const left = valueBlockToText(firstValueBlock(valBlock, 'A'), false);
      const right = valueBlockToText(firstValueBlock(valBlock, 'B'), false);
      const expr = `${left} ${op} ${right}`;
      const lexer = KnexTextLexer || (typeof globalThis !== 'undefined' && globalThis.KnexTextLexer) || (typeof window !== 'undefined' && window.KnexTextLexer);
      return (lexer && typeof lexer.normalizeButtonConditionSource === 'function')
        ? lexer.normalizeButtonConditionSource(expr)
        : expr;
    }
    if (btype === 'logic_operation') {
      const op = field(valBlock, 'OP', 'AND').toUpperCase() === 'AND' ? 'and' : 'or';
      const left = valueBlockToText(firstValueBlock(valBlock, 'A'), true);
      const right = valueBlockToText(firstValueBlock(valBlock, 'B'), true);
      return `(${left}) ${op} (${right})`;
    }
    if (btype === 'logic_negate') {
      const inner = valueBlockToText(firstValueBlock(valBlock, 'BOOL'), true);
      return `not (${inner})`;
    }
    if (btype === 'logic_boolean') {
      const isTrue = field(valBlock, 'BOOL', 'TRUE').toUpperCase() === 'TRUE';
      if (asCondition) return isTrue ? '1 == 1' : '1 == 0';
      return isTrue ? '1' : '0';
    }
    if (btype === 'math_number_property') {
      const num = valueBlockToText(firstValueBlock(valBlock, 'NUMBER_TO_CHECK'), false);
      const prop = field(valBlock, 'PROPERTY', 'EVEN').toUpperCase();
      if (prop === 'EVEN') return `(${num} % 2) == 0`;
      if (prop === 'ODD') return `(${num} % 2) != 0`;
      if (prop === 'POSITIVE') return `${num} > 0`;
      if (prop === 'NEGATIVE') return `${num} < 0`;
      if (prop === 'DIVISIBLE_BY') {
        const div = valueBlockToText(firstValueBlock(valBlock, 'DIVISOR'), false);
        return `(${num} % ${div}) == 0`;
      }
      return `${num} == 0`;
    }

    let expr;
    if (btype === 'math_number') {
      expr = field(valBlock, 'NUM', '0') || '0';
    } else if (btype === 'math_arithmetic') {
      const rawOp = field(valBlock, 'OP', 'ADD').toUpperCase();
      const left = valueBlockToText(firstValueBlock(valBlock, 'A'), false);
      const right = valueBlockToText(firstValueBlock(valBlock, 'B'), false);
      if (rawOp === 'POWER') {
        expr = `pow(${left}, ${right})`;
      } else {
        const op = ARITH_OP_MAP[rawOp] || '+';
        expr = `(${left} ${op} ${right})`;
      }
    } else if (btype === 'math_single') {
      const op = field(valBlock, 'OP', 'ROOT').toUpperCase();
      const num = valueBlockToText(firstValueBlock(valBlock, 'NUM'), false);
      if (op === 'ROOT') expr = `sqrt(${num})`;
      else if (op === 'ABS') expr = `abs(${num})`;
      else if (op === 'NEG') expr = `-(${num})`;
      else expr = `${num}`;
    } else if (btype === 'variables_get') {
      expr = field(valBlock, 'VAR', 'x') || 'x';
    } else if (btype === 'knex_button_value') {
      expr = `button(${field(valBlock, 'PORT', '1')})`;
      if (asCondition) return `${expr} == 1`;
    } else if (btype === 'knex_sensor_value') {
      expr = `distance(${field(valBlock, 'PORT', '1')})`;
    } else if (btype === 'knex_light_value') {
      const ch = field(valBlock, 'CHANNEL', 'light').toLowerCase();
      expr = `${ch}(${field(valBlock, 'PORT', '1')})`;
    } else if (btype === 'knex_timer_value') {
      expr = 'elapsed_time()';
    } else if (btype === 'knex_random_value') {
      expr = 'random()';
    } else if (btype === 'knex_array_get' || btype === 'knex_array_get_dyn') {
      expr = `${field(valBlock, 'NAME', 'scores')}[${field(valBlock, 'INDEX', '0')}]`;
    } else {
      throw new Error(`Block "${btype}" is not supported as an expression in the text editor.`);
    }
    return asCondition ? `${expr} != 0` : expr;
  }

  function blockChainToText(block, indent) {
    const result = [];
    let current = block;
    while (current) {
      const type = current.getAttribute('type');
      const pad = ' '.repeat(indent);
      switch (type) {
        case 'knex_motor_run':
          result.push(`${pad}motor ${field(current, 'MOTOR', 'A')} ${field(current, 'DIRECTION') === 'rev' ? 'reverse' : 'forward'} ${field(current, 'SPEED', '40')}`);
          break;
        case 'knex_motor_rotations':
          result.push(`${pad}motor ${field(current, 'MOTOR', 'A')} ${field(current, 'DIRECTION') === 'rev' ? 'reverse' : 'forward'} rotations ${field(current, 'ROTATIONS', '1')} at ${field(current, 'SPEED', '40')}`);
          break;
        case 'knex_motor_pair': {
          const motors = [0, 1].map(index =>
            `${field(current, `MOTOR${index + 1}`, index === 0 ? 'A' : 'D')} ${field(current, `DIRECTION${index + 1}`) === 'rev' ? 'reverse' : 'forward'} ${field(current, `SPEED${index + 1}`, '80')}`
          );
          const action = field(current, 'ACTION', 'indefinite');
          const rotations = action === 'rotations' ? ` for ${field(current, 'ROTATIONS', '1')} rotations` : '';
          result.push(`${pad}motors ${motors.join(' and ')}${rotations}`);
          break;
        }
        case 'knex_if_sensor_color': {
          result.push(`${pad}if color(${field(current, 'PORT', '1')}) ${field(current, 'OPERATOR', '==')} ${field(current, 'COLOR', 'red')}:`);
          const thenInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const thenFirst = thenInput && Array.from(thenInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!thenFirst) throw new Error('Colour if blocks need at least one command in the then branch.');
          result.push(...blockChainToText(thenFirst, indent + 4));
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'knex_if_sensor_light': {
          result.push(`${pad}if ${field(current, 'CHANNEL', 'light')}(${field(current, 'PORT', '1')}) ${field(current, 'OPERATOR', '>')} ${field(current, 'THRESHOLD', '50')}:`);
          const thenInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const thenFirst = thenInput && Array.from(thenInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!thenFirst) throw new Error('Light if blocks need at least one command in the then branch.');
          result.push(...blockChainToText(thenFirst, indent + 4));
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'knex_wait':
          result.push(`${pad}wait ${field(current, 'SECONDS', '1')}`);
          break;
        case 'knex_stop_motors': {
          const motor = field(current, 'MOTOR', 'all');
          result.push(`${pad}stop${motor === 'all' ? ' all' : ` motor ${motor}`}`);
          break;
        }
        case 'knex_output_value':
          result.push(`${pad}output ${field(current, 'OUTPUT', '1')} ${field(current, 'VALUE', 'off')}`);
          break;
        case 'knex_beacon':
          result.push(`${pad}beacon ${field(current, 'VALUE', field(current, 'COLOR', 'green')).toLowerCase()}`);
          break;
        case 'knex_sensor_led':
          result.push(`${pad}sensor-led ${field(current, 'PORT', '1')} ${field(current, 'STATE', 'on')}`);
          break;
        case 'knex_optical_tare': {
          const led = field(current, 'LED', 'ON').toUpperCase();
          result.push(`${pad}tare ${field(current, 'CHANNEL', 'light')}(${field(current, 'PORT', '1')}) into ${field(current, 'VAR', 'baseline')}${led === 'OFF' ? ' led off' : ''}`);
          break;
        }
        case 'knex_follow_line_diff':
          result.push(`${pad}follow_line_diff port ${field(current, 'PORT', '1')} margin ${field(current, 'MARGIN', '15')} speed ${field(current, 'SPEED', '40')} turn ${field(current, 'TURN_SPEED', '15')} iterations ${field(current, 'MAX_ITERATIONS', '20')}`);
          break;
        case 'knex_sensor_gain':
          result.push(`${pad}sensor-gain ${field(current, 'PORT', '1')} ${field(current, 'GAIN', 'S1')}`);
          break;
        case 'knex_display_text':
          result.push(`${pad}display line ${field(current, 'LINE', '1')} "${escapeQuotedText(field(current, 'TEXT', ''))}"`);
          break;
        case 'knex_display_clear':
          result.push(`${pad}display clear`);
          break;
        case 'knex_display_image':
          result.push(`${pad}display image ${field(current, 'IMAGE_INDEX', '0')}`);
          break;
        case 'knex_image_bank':
          result.push(`${pad}images ${field(current, 'PRESET', 'robot_eyes')}`);
          break;
        case 'knex_drivetrain_config': {
          const l = field(current, 'LEFT', 'A');
          const r = field(current, 'RIGHT', 'B');
          const wd = field(current, 'WHEEL_DIAMETER', '54');
          const tw = field(current, 'TRACK_WIDTH', '135');
          result.push(`${pad}drivetrain left=${l} right=${r} wheel_diameter=${wd} track_width=${tw}`);
          break;
        }
        case 'knex_drive_distance':
          result.push(`${pad}drive ${field(current, 'DIRECTION', 'forward')} ${field(current, 'DISTANCE', '20')} ${field(current, 'UNIT', 'cm')} at ${field(current, 'SPEED', '40')}`);
          break;
        case 'knex_turn_degrees':
          result.push(`${pad}turn ${field(current, 'DIRECTION', 'right')} ${field(current, 'DEGREES', '90')} deg at ${field(current, 'SPEED', '35')}`);
          break;
        case 'knex_navigate_waypoint':
          result.push(`${pad}navigate to x ${field(current, 'X', '0')} y ${field(current, 'Y', '0')} at ${field(current, 'SPEED', '40')}`);
          break;
        case 'knex_play_note': {
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}play note ${field(current, 'NOTE', 'C4')} for ${field(current, 'DURATION', '0.5')}${volSuffix}`);
          break;
        }
        case 'knex_play_synth': {
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}play synth ${field(current, 'EFFECT', 'laser')}${volSuffix}`);
          break;
        }
        case 'knex_synth_custom': {
          const wf = field(current, 'WAVEFORM', 'square');
          const sf = field(current, 'START_FREQ', '150');
          const ef = field(current, 'END_FREQ', '600');
          const dur = field(current, 'DURATION', '0.25');
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}synth ${wf} from ${sf} to ${ef} for ${dur}s${volSuffix}`);
          break;
        }
        case 'knex_tone': {
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}tone ${field(current, 'FREQ', '440')} for ${field(current, 'DURATION', '0.5')}${volSuffix}`);
          break;
        }
        case 'knex_play_melody': {
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}play melody "${escapeQuotedText(field(current, 'MELODY', 'lion_fanfare'))}"${volSuffix}`);
          break;
        }
        case 'knex_audio_cue': {
          const cue = field(current, 'CUE', 'ready');
          const waitVal = field(current, 'WAIT', 'TRUE').toUpperCase();
          const isWait = waitVal === 'TRUE' || waitVal === '1';
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}cue ${cue}${isWait ? '' : ' nowait'}${volSuffix}`);
          break;
        }
        case 'knex_voice_say': {
          const prompt = field(current, 'PROMPT', 'ready');
          const waitVal = field(current, 'WAIT', 'TRUE').toUpperCase();
          const isWait = waitVal === 'TRUE' || waitVal === '1';
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          result.push(`${pad}say "${escapeQuotedText(prompt)}"${isWait ? '' : ' nowait'}${volSuffix}`);
          break;
        }
        case 'knex_sound_output': {
          const action = field(current, 'ACTION', '1');
          const vol = field(current, 'VOLUME', '100');
          const volSuffix = (vol && vol !== '100') ? ` at ${vol}%` : '';
          if (action === '3') {
            result.push(`${pad}stop sound`);
          } else {
            result.push(`${pad}sound ${field(current, 'SOUND_INDEX', '0')}${action === '1' ? ' wait' : action === '2' ? ' loop' : ' once'}${volSuffix}`);
          }
          break;
        }
        case 'knex_variable_set':
          result.push(`${pad}set ${field(current, 'NAME', 'variable')} = ${field(current, 'VALUE', '0')}`);
          break;
        case 'knex_array_decl': {
          const name = field(current, 'NAME', 'scores');
          const size = field(current, 'SIZE', '3');
          const vals = field(current, 'VALUES', '').trim();
          result.push(vals ? `${pad}array ${name}[${size}] = [${vals}]` : `${pad}array ${name}[${size}]`);
          break;
        }
        case 'knex_array_set':
          result.push(`${pad}set ${field(current, 'NAME', 'scores')}[${field(current, 'INDEX', '0')}] = ${field(current, 'VALUE', '0')}`);
          break;
        case 'knex_procedure_call': {
          const times = field(current, 'TIMES', '1');
          result.push(`${pad}call ${field(current, 'NAME', 'routine')}${times === '1' ? '' : ` times ${times}`}`);
          break;
        }
        case 'knex_procedure_return':
          result.push(`${pad}return`);
          break;
        case 'knex_thread_join':
          result.push(`${pad}wait for thread ${field(current, 'NAME', 'thread_1')}`);
          break;
        case 'knex_stop_thread':
          result.push(`${pad}stop thread`);
          break;
        case 'knex_stop_all_threads':
          result.push(`${pad}stop all threads`);
          break;
        case 'knex_loop_forever': {
          result.push(`${pad}loop:`);
          const body = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const bodyFirst = body && Array.from(body.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!bodyFirst) throw new Error('Loop blocks need at least one command.');
          result.push(...blockChainToText(bodyFirst, indent + 4));
          break;
        }
        case 'knex_loop_break':
          result.push(`${pad}break`);
          break;
        case 'knex_loop_continue':
          result.push(`${pad}continue`);
          break;
        case 'knex_repeat': {
          result.push(`${pad}repeat ${field(current, 'TIMES', '1')}:`);
          const body = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const bodyFirst = body && Array.from(body.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!bodyFirst) throw new Error('Repeat blocks need at least one command.');
          result.push(...blockChainToText(bodyFirst, indent + 4));
          break;
        }
        case 'knex_while': {
          result.push(`${pad}while ${field(current, 'CONDITION', 'distance(1) > 100')} max ${field(current, 'MAX_ITERATIONS', '10')}:`);
          const body = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const bodyFirst = body && Array.from(body.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!bodyFirst) throw new Error('While blocks need at least one command.');
          result.push(...blockChainToText(bodyFirst, indent + 4));
          break;
        }
        case 'knex_wait_until': {
          const cond = field(current, 'CONDITION', 'button(1) == 1');
          const timeout = field(current, 'TIMEOUT', '').trim();
          const timeoutSuffix = timeout ? ` timeout ${timeout}` : '';
          result.push(`${pad}wait until ${cond}${timeoutSuffix}:`);
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'knex_switch_case': {
          const expr = field(current, 'EXPRESSION', field(current, 'VARIABLE', 'state'));
          result.push(`${pad}Switch ${expr}`);
          const stmtFirst = (stmtName) => {
            const st = Array.from(current.children).find(element =>
              element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === stmtName
            );
            return st && Array.from(st.children).find(element => element.tagName.toLowerCase() === 'block');
          };
          const casesRaw = field(current, 'CASES', '').trim();
          if (casesRaw) {
            const parsed = JSON.parse(casesRaw);
            if (Array.isArray(parsed)) {
              parsed.forEach((entry, idx) => {
                const val = (entry && typeof entry === 'object') ? (entry.value ?? entry.case ?? idx) : entry;
                result.push(`${pad}    Case ${val}`);
                const firstBlk = stmtFirst((entry && typeof entry === 'object' && entry.input) || `CASE${idx}`) || stmtFirst(`DO${idx + 1}`);
                if (firstBlk) result.push(...blockChainToText(firstBlk, indent + 8));
              });
            }
          } else {
            for (let cIdx = 1; cIdx <= 10; cIdx++) {
              const cVal = field(current, `CASE${cIdx}`, '').trim();
              const firstBlk = stmtFirst(`DO${cIdx}`);
              if (cVal || firstBlk) {
                result.push(`${pad}    Case ${cVal || cIdx}`);
                if (firstBlk) result.push(...blockChainToText(firstBlk, indent + 8));
              }
            }
          }
          const defFirst = stmtFirst('DEFAULT');
          if (defFirst) {
            result.push(`${pad}    Default`);
            result.push(...blockChainToText(defFirst, indent + 8));
          }
          result.push(`${pad}EndSwitch`);
          break;
        }
        case 'knex_if_sensor_distance': {
          result.push(`${pad}if distance(${field(current, 'PORT', '1')}) ${field(current, 'OPERATOR', '<')} ${field(current, 'THRESHOLD', '100')}:`);
          const thenInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const thenFirst = thenInput && Array.from(thenInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!thenFirst) throw new Error('If blocks need at least one command in the then branch.');
          result.push(...blockChainToText(thenFirst, indent + 4));
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'knex_if_variable': {
          result.push(`${pad}if ${field(current, 'LEFT', 'variable')} ${field(current, 'OPERATOR', '==')} ${field(current, 'RIGHT', '0')}:`);
          const thenInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const thenFirst = thenInput && Array.from(thenInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!thenFirst) throw new Error('If blocks need at least one command in the then branch.');
          result.push(...blockChainToText(thenFirst, indent + 4));
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'knex_if_boolean': {
          result.push(`${pad}if ${field(current, 'CONDITION', 'variable == 0')}:`);
          const thenInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
          );
          const thenFirst = thenInput && Array.from(thenInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (!thenFirst) throw new Error('If blocks need at least one command in the then branch.');
          result.push(...blockChainToText(thenFirst, indent + 4));
          const elseInput = Array.from(current.children).find(element =>
            element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'ELSE'
          );
          const elseFirst = elseInput && Array.from(elseInput.children).find(element => element.tagName.toLowerCase() === 'block');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'controls_if': {
          const indices = new Set();
          for (const child of childElements(current)) {
            const name = child.getAttribute('name') || '';
            const tag = child.tagName.toLowerCase();
            if ((tag === 'value' && /^IF\d+$/.test(name)) || (tag === 'statement' && /^DO\d+$/.test(name))) {
              indices.add(parseInt(name.slice(2), 10));
            }
          }
          const sorted = indices.size > 0 ? Array.from(indices).sort((a, b) => a - b) : [0];
          sorted.forEach((idx, pos) => {
            const condBlock = firstValueBlock(current, `IF${idx}`);
            const condText = condBlock ? valueBlockToText(condBlock, true) : '1 == 1';
            const kw = pos === 0 ? 'if' : 'elseif';
            result.push(`${pad}${kw} ${condText}:`);
            const doFirst = firstStatementBlock(current, `DO${idx}`);
            if (!doFirst) throw new Error('If blocks need at least one command in each branch.');
            result.push(...blockChainToText(doFirst, indent + 4));
          });
          const elseFirst = firstStatementBlock(current, 'ELSE');
          if (elseFirst) {
            result.push(`${pad}else:`);
            result.push(...blockChainToText(elseFirst, indent + 4));
          }
          break;
        }
        case 'controls_repeat_ext': {
          const timesBlock = firstValueBlock(current, 'TIMES');
          const timesText = timesBlock ? valueBlockToText(timesBlock, false) : field(current, 'TIMES', '1');
          result.push(`${pad}repeat ${timesText}:`);
          const doFirst = firstStatementBlock(current, 'DO');
          if (!doFirst) throw new Error('Repeat blocks need at least one command.');
          result.push(...blockChainToText(doFirst, indent + 4));
          break;
        }
        case 'controls_whileUntil': {
          const mode = field(current, 'MODE', 'WHILE').toUpperCase();
          const boolBlock = firstValueBlock(current, 'BOOL');
          const condText = boolBlock ? valueBlockToText(boolBlock, true) : 'distance(1) > 100';
          result.push(`${pad}${mode === 'UNTIL' ? 'repeat until' : 'while'} ${condText} max 10:`);
          const doFirst = firstStatementBlock(current, 'DO');
          if (!doFirst) throw new Error('While/Until blocks need at least one command.');
          result.push(...blockChainToText(doFirst, indent + 4));
          break;
        }
        case 'controls_for': {
          const varName = field(current, 'VAR', 'i') || 'i';
          const fromText = valueBlockToText(firstValueBlock(current, 'FROM'), false);
          const toText = valueBlockToText(firstValueBlock(current, 'TO'), false);
          const byText = valueBlockToText(firstValueBlock(current, 'BY'), false);
          const stepSuffix = byText && byText !== '1' ? ` step ${byText}` : '';
          result.push(`${pad}for ${varName} = ${fromText} to ${toText}${stepSuffix}:`);
          const doFirst = firstStatementBlock(current, 'DO');
          if (!doFirst) throw new Error('For blocks need at least one command.');
          result.push(...blockChainToText(doFirst, indent + 4));
          break;
        }
        case 'controls_flow_statements': {
          const flow = field(current, 'FLOW', 'BREAK').toUpperCase();
          result.push(`${pad}${flow === 'CONTINUE' ? 'continue' : 'break'}`);
          break;
        }
        case 'variables_set': {
          const varName = field(current, 'VAR', 'x') || 'x';
          const valText = valueBlockToText(firstValueBlock(current, 'VALUE'), false);
          result.push(`${pad}set ${varName} = ${valText}`);
          break;
        }
        case 'math_change': {
          const varName = field(current, 'VAR', 'x') || 'x';
          const deltaText = valueBlockToText(firstValueBlock(current, 'DELTA'), false);
          result.push(`${pad}set ${varName} = ${varName} + ${deltaText}`);
          break;
        }
        case 'knex_play_sound': {
          const idx = field(current, 'SOUND_INDEX', field(current, 'SOUND', '0'));
          result.push(`${pad}sound ${idx} once`);
          break;
        }
        case 'knex_stop_sound':
          result.push(`${pad}stop sound`);
          break;
        default:
          throw new Error(`Block "${type}" is not supported by the text editor.`);
      }
      const next = Array.from(current.children).find(element => element.tagName.toLowerCase() === 'next');
      current = next && Array.from(next.children).find(element => element.tagName.toLowerCase() === 'block');
    }
    return result;
  }

  function workspaceToText(workspace) {
    if (!workspace) throw new TypeError('Workspace must be provided to decompile.');
    let xmlDom = null;
    if (typeof Blockly !== 'undefined' && Blockly.Xml && !(workspace.tagName && workspace.tagName.toLowerCase() === 'xml')) {
      xmlDom = Blockly.Xml.workspaceToDom(workspace);
    } else if (workspace.getElementsByTagName || workspace.tagName) {
      xmlDom = workspace;
    } else {
      throw new TypeError('Unsupported workspace object for decompilation.');
    }

    const root = xmlDom;
    const children = root.children
      ? Array.from(root.children)
      : (root.childNodes ? Array.from(root.childNodes).filter(element => element.nodeType === 1) : []);
    const blocks = children.filter(element =>
      element.tagName && element.tagName.toLowerCase() === 'block'
    );
    if (blocks.length === 0) return '';

    const starts = blocks.filter(element => element.getAttribute('type') === 'knex_start');
    if (starts.length > 1) throw new Error('The workspace must contain at most one "when program starts" block.');

    const threads = blocks.filter(element => element.getAttribute('type') === 'knex_thread_def');
    const procedures = blocks.filter(element => element.getAttribute('type') === 'knex_procedure_def');

    if (starts.length === 0 && threads.length === 0 && procedures.length === 0) {
      return '';
    }

    const result = [];
    if (starts.length === 1) {
      const start = starts[0];
      const startChildren = start.children
        ? Array.from(start.children)
        : (start.childNodes ? Array.from(start.childNodes).filter(element => element.nodeType === 1) : []);
      const statement = startChildren.find(element =>
        element.tagName && element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
      );
      const statementChildren = statement
        ? (statement.children ? Array.from(statement.children) : (statement.childNodes ? Array.from(statement.childNodes).filter(element => element.nodeType === 1) : []))
        : [];
      const first = statementChildren.find(element => element.tagName && element.tagName.toLowerCase() === 'block');
      if (first) {
        result.push(...blockChainToText(first, 0));
      }
    }

    for (const thread of threads) {
      const name = field(thread, 'NAME', 'worker');
      const threadChildren = thread.children
        ? Array.from(thread.children)
        : (thread.childNodes ? Array.from(thread.childNodes).filter(element => element.nodeType === 1) : []);
      const body = threadChildren.find(element =>
        element.tagName && element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
      );
      const bodyChildren = body
        ? (body.children ? Array.from(body.children) : (body.childNodes ? Array.from(body.childNodes).filter(element => element.nodeType === 1) : []))
        : [];
      const bodyFirst = bodyChildren.find(element => element.tagName && element.tagName.toLowerCase() === 'block');
      if (!bodyFirst) throw new Error(`Thread "${name}" needs at least one command.`);
      if (result.length > 0) result.push('');
      result.push(`thread ${name}:`, ...blockChainToText(bodyFirst, 4));
    }

    for (const procedure of procedures) {
      const name = field(procedure, 'NAME', 'routine');
      const procChildren = procedure.children
        ? Array.from(procedure.children)
        : (procedure.childNodes ? Array.from(procedure.childNodes).filter(element => element.nodeType === 1) : []);
      const body = procChildren.find(element =>
        element.tagName && element.tagName.toLowerCase() === 'statement' && element.getAttribute('name') === 'DO'
      );
      const bodyChildren = body
        ? (body.children ? Array.from(body.children) : (body.childNodes ? Array.from(body.childNodes).filter(element => element.nodeType === 1) : []))
        : [];
      const bodyFirst = bodyChildren.find(element => element.tagName && element.tagName.toLowerCase() === 'block');
      if (!bodyFirst) throw new Error(`Procedure "${name}" needs at least one command.`);
      if (result.length > 0) result.push('');
      result.push(`procedure ${name}:`, ...blockChainToText(bodyFirst, 4));
    }

    return result.join('\n');
  }

  function hasExecutableCode(sourceText) {
    if (!sourceText || typeof sourceText !== 'string') return false;
    return sourceText.split('\n').some(line => {
      const trimmed = line.trim();
      return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//');
    });
  }

  function workspaceXmlToText(xmlDom) {
    if (typeof Blockly !== 'undefined' && Blockly.Workspace) {
      const stagingWorkspace = new Blockly.Workspace();
      try {
        Blockly.Xml.domToWorkspace(xmlDom, stagingWorkspace);
        const source = workspaceToText(stagingWorkspace);
        if (hasExecutableCode(source) && typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.parse === 'function') {
          KnexTextProgramming.parse(source);
        }
        return source;
      } finally {
        stagingWorkspace.dispose();
      }
    }
    // Fallback: direct XML DOM decompilation
    return workspaceToText(xmlDom);
  }

  return {
    hasExecutableCode,
    xmlEscape,
    escapeQuotedText,
    blockXml,
    chainXml,
    toBlocklyXml,
    compileToXml,
    field,
    blockChainToText,
    workspaceToText,
    workspaceXmlToText
  };
});
