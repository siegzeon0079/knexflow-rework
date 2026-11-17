/**
 * K'NEX Flow - KinexBasic Live Browser AST Runtime & Evaluator
 * Autocomplete completions, runtime expression evaluation, condition evaluation,
 * and live browser execution hooks.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./text-lexer'], factory);
  } else if (typeof module === 'object' && module.exports) {
    let lexer;
    try {
      lexer = require('./text-lexer');
    } catch {
      lexer = null;
    }
    module.exports = factory(lexer);
  } else {
    root.KnexTextRuntime = factory(root.KnexTextLexer);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexTextLexer) {

  function getLexer() {
    if (KnexTextLexer) return KnexTextLexer;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextLexer) return globalThis.KnexTextLexer;
    if (typeof window !== 'undefined' && window.KnexTextLexer) return window.KnexTextLexer;
    return null;
  }

  const completions = [
    'array values[4]',
    'set values[0] = 10',
    'set speed = 30',
    'set count = 3',
    'set dist = distance(1)',
    'set btn = button(1)',
    'set speed = abs(-30)',
    'set min_dist = min(distance(1), distance(2))',
    'set max_speed = max(speed, 50)',
    'set target = clamp(raw_val, 0, 100)',
    'set remainder = count % 4',
    'set y = sin(30)',
    'set x = cos(60)',
    'set root = sqrt(dist)',
    'set lg = log2(dist)',
    'set p = pow(speed, 2)',
    'const LIMIT = 80',
    'motor A forward 30',
    'motor A forward speed * 2',
    'motor A reverse 30',
    'motors A forward 80 and D reverse 80',
    'motors A forward 80 and D reverse 80 for 1.5 rotations',
    'wait 1',
    'wait speed / 10',
    'Wait Until button(1) == 1 Max 20',
    'Wait Until distance(1) < 100 Timeout 3.0',
    'EndWaitUntil',
    'Switch state',
    'Case 1, 3, 5',
    'Case 1 To 5',
    'Default',
    'EndSwitch',
    'display line 1 "Speed: {speed}"',
    'display clear',
    'stop',
    'stop all',
    'stop motor A',
    'repeat 3:',
    'for 3 times:',
    'For index = 1 To 5 Step 2',
    'For 3 Times',
    'EndFor',
    'for count times:',
    'while distance(1) > 100 max 10:',
    'While distance(1) > 100 Max 10',
    'EndWhile',
    'EndRepeat',
    'if speed > 50:',
    'If speed > 50 Then',
    'ElseIf distance(1) < 100 Then',
    'Else',
    'EndIf',
    'if distance(1) < 100:',
    'if color(1) == red:',
    'if light(1) > 50:',
    'if light2(1) < 20:',
    'if lightdiff(1) > 30:',
    'if speed > 20 and distance(1) < 100:',
    'if not (speed > 50 or distance(1) < 100):',
    'else:',
    'procedure routine:',
    'Procedure routine',
    'EndProcedure',
    'call routine',
    'call routine times 2',
    'output 1 red',
    'sensor-led 1 on',
    'sensor-gain 1 S1',
    'procedure startup:',
    'call startup',
    'call startup times 2',
    'drive forward 20 cm',
    'drive reverse 150 mm at 50',
    'turn right 90 deg',
    'turn left 45 deg at 35',
    'navigate to x 50 y 30 at 40',
    'play note C4 for 0.5',
    'play synth laser',
    'play melody "star_wars"',
    'tone 440 for 0.5',
    'sound 0 wait',
    'stop sound',
    'display image 0',
    'display image neutral',
    'display image happy',
    'display image blink',
    'display image alert',
    'display image clear',
    'images robot_eyes',
    'images dashboard',
    'images radar',
    'images lion',
    'loop:',
    'break',
    'continue',
    'thread beacon:',
    'stop thread',
    'stop all threads',
    'when started:',
    'when button(1) pressed:',
    'when distance(2) < 150:',
    'every 1.0 seconds:'
  ];

  for (const motor of ['A', 'B', 'C', 'D']) {
    for (const direction of ['forward', 'reverse']) {
      completions.push(`motor ${motor} ${direction} 30`);
      completions.push(`motor ${motor} ${direction} rotations 1 at 30`);
    }
  }
  for (const output of [1, 2]) {
    for (const color of ['off', 'red', 'green', 'yellow', 'notset']) {
      completions.push(`output ${output} ${color}`);
      completions.push(`set LED output ${output} to ${color}`);
    }
  }
  for (const b of ['green', 'yellow', 'red', 'off']) {
    completions.push(`beacon ${b}`);
  }
  for (const s of ['ok', 'caution', 'alert', 'off']) {
    completions.push(`beacon status ${s}`);
  }
  for (let port = 1; port <= 6; port++) {
    for (const state of ['on', 'off']) completions.push(`sensor-led ${port} ${state}`);
    for (const gain of ['S0', 'S1', 'S2']) completions.push(`sensor-gain ${port} ${gain}`);
  }

  const AVAILABLE_MELODIES = [
    'lion_fanfare',
    'lion_roar',
    'fanfare',
    'star_wars',
    'imperial_march',
    'tetris',
    'mario',
    'pacman',
    'beethoven',
    'siren',
    'charge',
    'oiia_oiia',
    'zelda_secret',
    'megalovania',
    'pink_panther',
    'happy_birthday',
    'axel_f'
  ];

  const AVAILABLE_SYNTHS = [
    'lion_roar',
    'jump',
    'laser',
    'coin',
    'alarm',
    'siren',
    'robot_chirp',
    'powerup',
    'explosion'
  ];

  for (const m of AVAILABLE_MELODIES) {
    completions.push(`play melody "${m}"`);
    completions.push(`melody "${m}"`);
  }
  for (const s of AVAILABLE_SYNTHS) {
    completions.push(`play synth ${s}`);
    completions.push(`synth ${s}`);
  }
  for (const note of ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']) {
    completions.push(`play note ${note} for 0.5`);
  }

  function getCompletions(line) {
    const prefix = String(line || '').trim().toLowerCase();
    if (!prefix) {
      return [...new Set(completions)];
    }
    const unquotedPrefix = prefix.replace(/"/g, '');
    return [...new Set(completions.filter(item => {
      const lower = item.toLowerCase();
      if (lower.startsWith(prefix)) return true;
      if (lower.replace(/"/g, '').startsWith(unquotedPrefix)) return true;
      return false;
    }))];
  }

  function evaluateRuntimeExpression(expression, variables = {}) {
    const lexer = getLexer();
    if (!lexer || typeof lexer.evaluateExpression !== 'function') {
      throw new Error('KnexTextLexer is required to evaluate expressions.');
    }
    const values = variables instanceof Map ? variables : new Map(Object.entries(variables));
    return lexer.evaluateExpression(String(expression), 1, values, String(expression));
  }

  function evaluateRuntimeCondition(expression, variables = {}, sensorValue = () => {
    throw new Error('Sensor readings are unavailable.');
  }) {
    const lexer = getLexer();
    if (!lexer || typeof lexer.parseCondition !== 'function') {
      throw new Error('KnexTextLexer is required to evaluate conditions.');
    }
    const colorNames = lexer.colorNames || new Set(['red', 'orange', 'yellow', 'green', 'blue', 'violet']);
    const values = variables instanceof Map ? variables : new Map(Object.entries(variables));
    const tree = lexer.parseCondition(String(expression), 1, values, String(expression));

    function evaluate(node) {
      if (node.type === 'and') {
        for (const child of node.children) if (!evaluate(child)) return false;
        return true;
      }
      if (node.type === 'or') {
        for (const child of node.children) if (evaluate(child)) return true;
        return false;
      }
      if (node.type === 'not') return !evaluate(node.child);
      const lightReading = node.type === 'light' ? sensorValue(node.port, node.channel) : null;
      if (node.type === 'light' &&
          (typeof lightReading !== 'number' || !Number.isFinite(lightReading) || lightReading < 0 || lightReading > 100)) {
        throw new Error(`Light sensor reading on port ${node.port} is unavailable or invalid.`);
      }
      const colorReading = node.type === 'color' ? sensorValue(node.port, 'color') : null;
      if (node.type === 'color' &&
          (typeof colorReading !== 'string' || !colorNames.has(colorReading.toLowerCase()))) {
        throw new Error(`Colour sensor reading on port ${node.port} is unavailable or invalid.`);
      }
      const left = node.type === 'color'
        ? colorReading.toLowerCase()
        : node.type === 'light'
          ? Number(lightReading)
          : node.type === 'distance' || node.type === 'button'
          ? Number(sensorValue(node.port, node.type))
        : lexer.evaluateExpression(node.left, 1, values, String(expression));
      const right = node.type === 'color'
        ? node.color
        : lexer.evaluateExpression(node.right, 1, values, String(expression));
      if (node.type === 'light' &&
          (right === null || !Number.isFinite(right) || right < 0 || right > 100)) {
        throw new RangeError('Light thresholds must be from 0 to 100 percent.');
      }
      if (left === null || right === null) throw new Error('Runtime condition uses a variable without a current value.');
      return node.operator === '==' ? left === right
        : node.operator === '!=' ? left !== right
          : node.operator === '<' ? left < right
            : node.operator === '<=' ? left <= right
              : node.operator === '>' ? left > right
                : left >= right;
    }
    return evaluate(tree);
  }

  return {
    completions,
    getCompletions,
    evaluateRuntimeExpression,
    evaluateRuntimeCondition,
    AVAILABLE_MELODIES,
    AVAILABLE_SYNTHS
  };
});

